import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkStatsServer, fetchStatsBenchmark, fetchStatsVersion, parseStatsBenchmark, parseStatsVersion, pingStatsServer, postStatsRun } from './statsServer';

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('checkStatsServer', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('is true for an OK status with {"status":"ok"}, asking /api/stats/health without the cache', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => reply(200, { status: 'ok' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(checkStatsServer()).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/stats/health');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
  });

  it('is false for an error status, another body or a body that is not JSON', async () => {
    const answers = [() => reply(500, { status: 'ok' }), () => reply(200, { status: 'down' }), () => reply(200, ['ok']), () => reply(200, null), () => new Response('<html>', { status: 200 })];
    for (const answer of answers) {
      vi.stubGlobal('fetch', vi.fn(async () => answer()));
      await expect(checkStatsServer()).resolves.toBe(false);
    }
  });

  it('is false when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(checkStatsServer()).resolves.toBe(false);
  });

  it('gives up after the timeout or when the caller aborts, and sends nothing for a signal already aborted', async () => {
    // Never answers; rejects only when its signal aborts, as fetch does.
    const hanging = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    vi.stubGlobal('fetch', hanging);
    await expect(checkStatsServer(undefined, 20)).resolves.toBe(false);

    const caller = new AbortController();
    const pending = checkStatsServer(caller.signal, 60_000);
    caller.abort();
    await expect(pending).resolves.toBe(false);

    const already = new AbortController();
    already.abort();
    await expect(checkStatsServer(already.signal)).resolves.toBe(false);
    expect(hanging).toHaveBeenCalledTimes(2);
  });
});

/** The answer of scripts/plumber2.R on Windows (R 4.6.0), as curl received it. */
const WINDOWS_ANSWER = {
  r: { version: '4.6.0', date: '2026-04-24', platform: 'x86_64-w64-mingw32', bits: 64, lapack: '3.12.1', blas: '' },
  packages: { plumber2: '0.2.0' },
  machine: { os: 'Windows 11 x64 (build 26300)', cpu: '11th Gen Intel(R) Core(TM) i7-1185G7 @ 3.00GHz', cores: 4, threads: 8, memory: 16808509440 },
};
const NO_MACHINE = { os: null, cpu: null, cores: null, threads: null, memory: null, memoryAvailable: null };

describe('parseStatsVersion', () => {
  it('reads the answer of the R server; an empty BLAS (R uses its own) is null, and so is the available memory Windows does not give', () => {
    expect(parseStatsVersion(WINDOWS_ANSWER)).toEqual({
      r: '4.6.0', date: '2026-04-24', platform: 'x86_64-w64-mingw32', bits: 64, lapack: '3.12.1', blas: null,
      packages: [{ name: 'plumber2', version: '0.2.0' }],
      machine: { os: 'Windows 11 x64 (build 26300)', cpu: '11th Gen Intel(R) Core(TM) i7-1185G7 @ 3.00GHz', cores: 4, threads: 8, memory: 16808509440, memoryAvailable: null },
    });
  });

  it('needs the version of R; the other parts may be missing or of another type, and are then left out', () => {
    expect(parseStatsVersion({ r: { version: '4.5.1', bits: '64', date: 3 }, packages: { plumber2: 2, fiery: '1.5.0' }, protocol: [1] })).toEqual({
      r: '4.5.1', date: null, platform: null, bits: null, lapack: null, blas: null, packages: [{ name: 'fiery', version: '1.5.0' }], machine: NO_MACHINE,
    });
    expect(parseStatsVersion({ r: { version: '4.5.1' }, machine: { os: '', cpu: 7, cores: 0, threads: -2, memory: '8 GB', memoryAvailable: Number.NaN } })?.machine).toEqual(NO_MACHINE);
    for (const body of [null, 'R 4.6.0', [], { r: '4.6.0' }, { r: {} }, { r: { version: '' } }, { r: { version: 4.6 } }]) {
      expect(parseStatsVersion(body)).toBeNull();
    }
  });
});

describe('pingStatsServer', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('times each health check after one to warm up', async () => {
    const fetchMock = vi.fn(async () => reply(200, { status: 'ok' }));
    vi.stubGlobal('fetch', fetchMock);
    // The warm-up is not timed; then the start and end of three timed checks.
    const clock = [100, 104, 200, 203, 300, 305];
    let i = 0;
    await expect(pingStatsServer(3, undefined, () => clock[i++])).resolves.toEqual([4, 3, 5]);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('is null as soon as a check is not answered, and asks no more', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(200, { status: 'ok' })).mockResolvedValueOnce(reply(503, {}));
    vi.stubGlobal('fetch', fetchMock);
    await expect(pingStatsServer(5)).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

/** The answer of scripts/plumber2.R to GET /benchmark (shortened to two steps), as curl received it. */
const BENCH_ANSWER = {
  runs: 3,
  steps: [
    { id: 'crossprod', label: 'Cross-product of a 500 × 500 matrix', mean: 53.5564, se: 0.5588, n: 3, gflops: 2.334 },
    { id: 'sort', label: 'Sort of 500,000 random numbers', mean: 34.0553, se: 1.5629, n: 3 },
  ],
};

describe('parseStatsBenchmark', () => {
  it('reads the steps, with GFLOP/s only where R gives them', () => {
    expect(parseStatsBenchmark(BENCH_ANSWER)).toEqual({
      steps: [
        { id: 'crossprod', label: 'Cross-product of a 500 × 500 matrix', mean: 53.5564, se: 0.5588, n: 3, gflops: 2.334 },
        { id: 'sort', label: 'Sort of 500,000 random numbers', mean: 34.0553, se: 1.5629, n: 3, gflops: null },
      ],
    });
  });

  it('leaves out a step without a label or a time, and needs one step at least', () => {
    const got = parseStatsBenchmark({ steps: [{ label: 'FFT', mean: 8.7, se: 'x' }, { label: '', mean: 1 }, { label: 'Sort', mean: -1 }, 'loops'] });
    expect(got).toEqual({ steps: [{ id: 'FFT', label: 'FFT', mean: 8.7, se: 0, n: 1, gflops: null }] });
    for (const body of [null, {}, { steps: [] }, { steps: [{ label: 'Sort' }] }, { steps: 'none' }]) {
      expect(parseStatsBenchmark(body)).toBeNull();
    }
  });
});

describe('fetchStatsBenchmark', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('asks /api/stats/benchmark without the cache; null for an error status or a network failure', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => reply(200, BENCH_ANSWER));
    vi.stubGlobal('fetch', fetchMock);
    expect((await fetchStatsBenchmark())?.steps.map((s) => s.id)).toEqual(['crossprod', 'sort']);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/stats/benchmark');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
    vi.stubGlobal('fetch', vi.fn(async () => reply(500, {})));
    await expect(fetchStatsBenchmark()).resolves.toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(fetchStatsBenchmark()).resolves.toBeNull();
  });
});

describe('fetchStatsVersion', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('asks /api/stats/version without the cache and reads the answer', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => reply(200, WINDOWS_ANSWER));
    vi.stubGlobal('fetch', fetchMock);
    await expect(fetchStatsVersion()).resolves.toMatchObject({ r: '4.6.0', platform: 'x86_64-w64-mingw32' });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/stats/version');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
  });

  it('is null for an error status, a body it cannot read or a network failure', async () => {
    for (const answer of [() => reply(404, WINDOWS_ANSWER), () => reply(200, { status: 'ok' }), () => new Response('<html>', { status: 200 })]) {
      vi.stubGlobal('fetch', vi.fn(async () => answer()));
      await expect(fetchStatsVersion()).resolves.toBeNull();
    }
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(fetchStatsVersion()).resolves.toBeNull();
  });
});

describe('postStatsRun: what the message says when the test cannot be run', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const message = async (answer: () => Response | Promise<Response>, timeoutMs?: number, signal?: AbortSignal) => {
    vi.stubGlobal('fetch', vi.fn(async () => answer()));
    const run = await postStatsRun({ protocol: 1 }, signal, timeoutMs);
    return run.ok ? 'ok' : run.message;
  };

  it('returns the reply of R as it came', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, { status: 'ok' })));
    await expect(postStatsRun({ protocol: 1 })).resolves.toEqual({ ok: true, reply: { status: 'ok' } });
  });

  it('says that R is not reachable when the network fails', async () => {
    expect(await message(() => { throw new TypeError('Failed to fetch'); })).toBe('The statistics server (R) is not reachable. It may be switched off, or the connection may be down.');
  });

  it('says that R is not answering, with the status, when the server in front of it answers with an error of its own (Vite or Caddy with R off)', async () => {
    for (const status of [500, 502, 503, 504]) {
      expect(await message(() => new Response('', { status }))).toBe(`The statistics server (R) is not answering (HTTP ${status}). It may be switched off or restarting.`);
    }
    expect(await message(() => new Response('<html>Bad gateway</html>', { status: 502 }))).toMatch(/not answering \(HTTP 502\)/);
  });

  it('says that R took too long, with the seconds, when the timeout gives up; and that the run was stopped when the caller aborts', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    })));
    const slow = await postStatsRun({}, undefined, 20);
    expect(slow).toEqual({ ok: false, message: 'R did not answer within 0 seconds. The statistics server may be busy.' });
    const caller = new AbortController();
    const pending = postStatsRun({}, caller.signal, 60_000);
    caller.abort();
    expect(await pending).toEqual({ ok: false, message: 'The run was stopped.' });
  });

  it('keeps R\'s own words when R answers with an error: it could not finish (5xx) or refused (4xx), and the protocol 409', async () => {
    const body = { status: 'failed', errors: [{ code: 'busy', message: 'try later' }] };
    expect(await message(() => reply(503, body))).toBe('R could not finish the test (HTTP 503). R said: try later');
    expect(await message(() => reply(400, { errors: [{ code: 'procedure', message: 'unknown procedure' }] }))).toBe('The R server refused the test (HTTP 400). R said: unknown procedure');
    expect(await message(() => reply(409, { errors: [{ code: 'protocol', message: 'reload' }] }))).toMatch(/another version of the protocol: reload the page\. R said: reload/);
    expect(await message(() => new Response('not json', { status: 200 }))).toBe('The answer of the R server could not be read.');
  });
});
