import { isObj } from '../../util/isObj';
/**
 * The R statistics server (plumber2), reached on the app's own origin: Caddy on the VPS and Vite in development forward
 * /api/stats/<route> to R with the prefix removed (vite.config.ts, scripts/plumber2.R).
 */
const HEALTH_URL = '/api/stats/health';
const VERSION_URL = '/api/stats/version';
const BENCHMARK_URL = '/api/stats/benchmark';

/** How long a question to the server waits before it counts as no answer. */
const HEALTH_TIMEOUT_MS = 5000;
/** The benchmark takes a few seconds on the server, longer on a slow or busy one. */
const BENCHMARK_TIMEOUT_MS = 60_000;

/** The machine R runs on. Memory is in bytes; `memoryAvailable` is given on Linux only. */
interface StatsMachine {
  os: string | null;
  cpu: string | null;
  cores: number | null;
  threads: number | null;
  memory: number | null;
  memoryAvailable: number | null;
}

/** What the R server runs, from GET /version. A part the server did not give is null; `blas` is null when R uses its own. */
export interface StatsVersion {
  r: string;
  date: string | null;
  platform: string | null;
  bits: number | null;
  lapack: string | null;
  blas: string | null;
  packages: Array<{ name: string; version: string }>;
  machine: StatsMachine;
}

/**
 * Asks `url` and reads the answer as JSON: the HTTP status and the body (undefined when it is not JSON); null for a
 * network error, the timeout or `signal` aborting (nothing is sent if it had already aborted). `body`, when given, is
 * sent as JSON in a POST. `why.timedOut` is set when it was the timeout that gave up.
 */
async function askJson(url: string, signal: AbortSignal | undefined, timeoutMs: number, body?: unknown, why: { timedOut?: boolean } = {}): Promise<{ status: number; body: unknown } | null> {
  if (signal?.aborted) return null;
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(() => {
    why.timedOut = true;
    stop();
  }, timeoutMs);
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      ...(body === undefined ? { headers: { Accept: 'application/json' } } : { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    let json: unknown;
    try {
      json = (await response.json()) as unknown;
    } catch {
      json = undefined;
    }
    return { status: response.status, body: json };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

/** GET `url` as JSON: the body, or undefined for another status than OK, a body that is not JSON or no answer. Sends no data. */
async function getJson(url: string, signal: AbortSignal | undefined, timeoutMs: number): Promise<unknown> {
  const answer = await askJson(url, signal, timeoutMs);
  return answer && answer.status >= 200 && answer.status < 300 ? answer.body : undefined;
}

const RUN_URL = '/api/stats/v1/run';
/** A test can take a while on a busy server. */
const RUN_TIMEOUT_MS = 120_000;

/** What came of sending a test to R: the reply (its body as it came), or what went wrong in words. */
export type RunAnswer = { ok: true; reply: unknown } | { ok: false; message: string };

/**
 * Sends a statistical test to R (POST /v1/run) and waits for its reply. Only an OK status with a JSON body is a reply;
 * otherwise the message says what went wrong, in one of four ways: R cannot be reached (the network failed, or the proxy
 * in front of R answered with an error of its own: no JSON `errors` from R), R took too long, R answered with an error
 * (its own message is added), or R refused the request.
 */
export async function postStatsRun(request: unknown, signal?: AbortSignal, timeoutMs = RUN_TIMEOUT_MS): Promise<RunAnswer> {
  const why: { timedOut?: boolean } = {};
  const answer = await askJson(RUN_URL, signal, timeoutMs, request, why);
  if (!answer) {
    if (signal?.aborted) return { ok: false, message: 'The run was stopped.' };
    if (why.timedOut) return { ok: false, message: `R did not answer within ${Math.round(timeoutMs / 1000)} seconds. The statistics server may be busy.` };
    return { ok: false, message: 'The statistics server (R) is not reachable. It may be switched off, or the connection may be down.' };
  }
  const errors = isObj(answer.body) && Array.isArray(answer.body.errors) ? answer.body.errors.filter(isObj).map((e) => text(e.message)).filter((m): m is string => m !== null) : [];
  if (answer.status >= 200 && answer.status < 300 && answer.body !== undefined) return { ok: true, reply: answer.body };
  // An error of the server in front of R (Vite in development, Caddy on the VPS) when R is off or restarting: R's own errors have a JSON body.
  if (answer.status >= 500 && errors.length === 0) return { ok: false, message: `The statistics server (R) is not answering (HTTP ${answer.status}). It may be switched off or restarting.` };
  const what =
    answer.status === 409 ? 'The R server speaks another version of the protocol: reload the page.'
    : answer.status >= 200 && answer.status < 300 ? 'The answer of the R server could not be read.'
    : answer.status >= 500 ? `R could not finish the test (HTTP ${answer.status}).`
    : `The R server refused the test (HTTP ${answer.status}).`;
  return { ok: false, message: errors.length > 0 ? `${what} R said: ${errors.join('; ')}` : what };
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);
const positive = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/**
 * Asks the R server whether it answers. True only for an OK status with the body {"status":"ok"}; another status or
 * body, a network error, the timeout or `signal` aborting give false. Sends no data.
 */
export async function checkStatsServer(signal?: AbortSignal, timeoutMs = HEALTH_TIMEOUT_MS): Promise<boolean> {
  const body = await getJson(HEALTH_URL, signal, timeoutMs);
  return isObj(body) && body.status === 'ok';
}

/** Reads the body of GET /version; null unless it names at least the version of R. Unknown fields are ignored. */
export function parseStatsVersion(body: unknown): StatsVersion | null {
  if (!isObj(body) || !isObj(body.r)) return null;
  const r = body.r;
  const version = text(r.version);
  if (version === null) return null;
  const packages = isObj(body.packages)
    ? Object.entries(body.packages).flatMap(([name, v]) => (text(v) !== null ? [{ name, version: v as string }] : []))
    : [];
  const m = isObj(body.machine) ? body.machine : {};
  return {
    r: version,
    date: text(r.date),
    platform: text(r.platform),
    bits: positive(r.bits),
    lapack: text(r.lapack),
    blas: text(r.blas),
    packages,
    machine: {
      os: text(m.os),
      cpu: text(m.cpu),
      cores: positive(m.cores),
      threads: positive(m.threads),
      memory: positive(m.memory),
      memoryAvailable: positive(m.memoryAvailable),
    },
  };
}

/** Asks the R server what it runs (GET /version); null when it does not answer or the answer cannot be read. Sends no data. */
export async function fetchStatsVersion(signal?: AbortSignal, timeoutMs = HEALTH_TIMEOUT_MS): Promise<StatsVersion | null> {
  return parseStatsVersion(await getJson(VERSION_URL, signal, timeoutMs));
}

/**
 * The round trip to the R server: the time of each of `repeats` health checks after one to warm up (the connection), in ms;
 * null as soon as one is not answered. The checks run one after the other.
 */
export async function pingStatsServer(repeats: number, signal?: AbortSignal, now: () => number = () => performance.now()): Promise<number[] | null> {
  if (!(await checkStatsServer(signal))) return null;
  const times: number[] = [];
  for (let i = 0; i < repeats; i++) {
    const t0 = now();
    if (!(await checkStatsServer(signal))) return null;
    times.push(now() - t0);
  }
  return times;
}

/** One workload of the R benchmark, timed by R: mean and standard error in ms of `n` runs; GFLOP/s for the matrix products. */
interface RBenchStep { id: string; label: string; mean: number; se: number; n: number; gflops: number | null }
/** The R benchmark: its steps. */
export interface RBenchmark { steps: RBenchStep[] }

/** Reads the body of GET /benchmark; null unless it has at least one step with a label and a time. */
export function parseStatsBenchmark(body: unknown): RBenchmark | null {
  if (!isObj(body) || !Array.isArray(body.steps)) return null;
  const steps = body.steps.flatMap((s): RBenchStep[] => {
    if (!isObj(s)) return [];
    const label = text(s.label);
    const mean = typeof s.mean === 'number' && Number.isFinite(s.mean) && s.mean >= 0 ? s.mean : null;
    if (label === null || mean === null) return [];
    const se = typeof s.se === 'number' && Number.isFinite(s.se) && s.se >= 0 ? s.se : 0;
    return [{ id: text(s.id) ?? label, label, mean, se, n: positive(s.n) ?? 1, gflops: positive(s.gflops) }];
  });
  if (steps.length === 0) return null;
  return { steps };
}

/**
 * Asks the R server to run its benchmark (GET /benchmark; it runs each time); null when it does not answer or the answer cannot be read. Sends no data.
 */
export async function fetchStatsBenchmark(signal?: AbortSignal, timeoutMs = BENCHMARK_TIMEOUT_MS): Promise<RBenchmark | null> {
  return parseStatsBenchmark(await getJson(BENCHMARK_URL, signal, timeoutMs));
}
