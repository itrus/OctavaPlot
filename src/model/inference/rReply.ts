import type { PAdjust, TestSides } from '../types';

const ADJUST_NAMES: readonly PAdjust[] = ['none', 'holm', 'bonferroni', 'hochberg', 'hommel', 'bh'];
import { isObj, type Obj } from '../../util/isObj';

/**
 * Reading what every reply of R has in common (protocol 1, scripts/plumber2.R). A number is a JSON number or a typed
 * special value {"special": "NA" | "NaN" | "Inf" | "-Inf", "reason": ...}: here it becomes NaN or an infinity with its
 * reason. A reply that does not have the shape is not guessed at: the reader says what is wrong, and the run keeps the
 * reply as it came. The readers of each test (one-sample, two-group) build on these.
 */

/** A number of the reply; NaN for NA and NaN, ±Infinity for the open end of a one-sided interval; `reason` says why it is not a plain number. */
export interface RNum {
  value: number;
  reason?: string;
}
export type RInterval = [RNum, RNum];

/** A Shapiro-Wilk test of one column: W and P, or why there is none. */
export interface NormalityResult {
  test: string;
  W?: RNum;
  p?: RNum;
  unavailable?: string;
  warnings: string[];
}

/** What R said about itself in a reply: the versions, the platform and the times. */
export interface Provenance {
  r?: string;
  platform?: string;
  lapack?: string;
  blas?: string;
  build?: string;
  protocol?: number;
  contract?: number;
  time?: string;
  durationMs?: number;
  requestId?: string;
  packages: Record<string, string>;
}

/** What a test says about itself in a reply: how its p-values were adjusted, and the errors. */
interface RAdjustment {
  method: string;
  controls: string;
  family: string[];
  size: number;
}

/**
 * What R printed, headed by what printed it: the version of R and of the packages the script uses (stats, which comes with R, and
 * rstatix when the script loads it), as the server reported them, and when. `script` is the R input shown beside the output.
 */
export function withSoftware(output: string, p: { r?: string; platform?: string; time?: string; packages?: Record<string, string> }, script: string): string {
  const used = ['stats', ...['rstatix', 'survival', 'lme4', 'pbkrtest', 'lmtest', 'nlme'].filter((name) => script.includes(`library(${name})`))];
  const versions = used.map((n) => `${n} ${p.packages?.[n] ?? 'version not reported'}`).join(', ');
  const head = [`# R version ${p.r ?? 'not reported'}${p.platform ? ` (${p.platform})` : ''}`, `# Packages: ${versions}`, ...(p.time ? [`# Calculated ${p.time}`] : [])];
  return `${head.join('\n')}\n\n${output}`;
}

export const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
export const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);
/** R writes a vector of one string as a string and an empty one as []: both are read as a list. */
export const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export class ShapeError extends Error {}
export const need = <T>(v: T | undefined, what: string): T => {
  if (v === undefined) throw new ShapeError(what);
  return v;
};

export function readNum(v: unknown, what = 'a number'): RNum {
  if (typeof v === 'number') return { value: v };
  if (isObj(v) && typeof v.special === 'string') {
    const reason = str(v.reason);
    const value = v.special === 'Inf' ? Infinity : v.special === '-Inf' ? -Infinity : NaN;
    return reason === undefined ? { value } : { value, reason };
  }
  throw new ShapeError(what);
}
const optNum = (v: unknown, what: string): RNum | undefined => (v === undefined ? undefined : readNum(v, what));
export const readInterval = (v: unknown, what: string): RInterval => {
  if (!Array.isArray(v) || v.length !== 2) throw new ShapeError(what);
  return [readNum(v[0], what), readNum(v[1], what)];
};
const SIDES: readonly TestSides[] = ['two', 'less', 'greater'];
const sidesOf = (v: unknown, what: string): TestSides => need(SIDES.find((s) => s === v), what);

/** Reads a normality or lognormality result of R's reply; `at` names the place for a message. */
export function readNormality(s: Record<string, unknown>, at: string): NormalityResult {
  const out: NormalityResult = { test: typeof s.test === 'string' ? s.test : 'Shapiro-Wilk', warnings: strings(s.warnings) };
  if (typeof s.unavailable === 'string') out.unavailable = s.unavailable;
  else {
    out.W = readNum(s.W, `${at}.W`);
    out.p = readNum(s.p, `${at}.p`);
  }
  return out;
}

/** Levene's test of equal variances as R sent it: F, its degrees of freedom and P, or why there is none. */
export interface LeveneResult {
  statistic?: RNum;
  df: RNum[];
  p?: RNum;
  unavailable?: string;
}

export function readLevene(l: Obj, at: string): LeveneResult {
  if (typeof l.unavailable === 'string') return { df: [], unavailable: l.unavailable };
  return { statistic: readNum(l.statistic, `${at}.statistic`), df: (Array.isArray(l.df) ? l.df : []).map((x) => readNum(x, `${at}.df`)), p: readNum(l.p, `${at}.p`) };
}

/** The status of a reply: ok when every group has its result, partial when some have none, failed when none do. */
const readStatus = (reply: Obj): 'ok' | 'partial' | 'failed' => need((['ok', 'partial', 'failed'] as const).find((s) => s === reply.status), 'status');

function readAdjustment(v: unknown): RAdjustment | null {
  return isObj(v) ? { method: str(v.method) ?? '', controls: str(v.controls) ?? '', family: strings(v.family), size: num(v.size) ?? 0 } : null;
}

const readErrors = (v: unknown): Array<{ code: string; message: string }> =>
  (Array.isArray(v) ? v : []).filter(isObj).map((e) => ({ code: str(e.code) ?? '', message: str(e.message) ?? '' }));

export function readProvenance(raw: unknown): Provenance {
  const p = isObj(raw) ? raw : {};
  const packages: Record<string, string> = {};
  if (isObj(p.packages)) for (const [k, v] of Object.entries(p.packages)) if (typeof v === 'string') packages[k] = v;
  return {
    packages,
    ...(str(p.r) ? { r: str(p.r) } : {}),
    ...(str(p.platform) ? { platform: str(p.platform) } : {}),
    ...(str(p.lapack) ? { lapack: str(p.lapack) } : {}),
    ...(str(p.blas) ? { blas: str(p.blas) } : {}),
    ...(str(p.build) ? { build: str(p.build) } : {}),
    ...(num(p.protocol) !== undefined ? { protocol: num(p.protocol) } : {}),
    ...(num(p.contract) !== undefined ? { contract: num(p.contract) } : {}),
    ...(str(p.time) ? { time: str(p.time) } : {}),
    ...(num(p.durationMs) !== undefined ? { durationMs: num(p.durationMs) } : {}),
    ...(str(p.requestId) ? { requestId: str(p.requestId) } : {}),
  };
}

/** The statistic of a result: its name, value and degrees of freedom. */
function readStatistic(s: Obj, at: string): { name: string; value: RNum; df: RNum[] } {
  return { name: str(s.name) ?? '', value: readNum(s.value, `${at}.value`), df: (Array.isArray(s.df) ? s.df : []).map((x) => readNum(x, `${at}.df`)) };
}

/** The p-value of a result: raw, how it was calculated, and the adjusted one when there is one. */
function readP(p: Obj, at: string): { raw: RNum; adjusted?: RNum; calculation: string } {
  const out: { raw: RNum; adjusted?: RNum; calculation: string } = { raw: readNum(p.raw, `${at}.raw`), calculation: str(p.calculation) ?? '' };
  const adjusted = optNum(p.adjusted, `${at}.adjusted`);
  if (adjusted) out.adjusted = adjusted;
  return out;
}

/** The estimate of a result: its name, value, interval at the level and sides, and its standard error when there is one. */
function readEstimate(e: Obj, at: string): { name: string; value: RNum; interval: RInterval; level: number; sides: TestSides; se?: RNum } {
  const out: { name: string; value: RNum; interval: RInterval; level: number; sides: TestSides; se?: RNum } = {
    name: str(e.name) ?? '',
    value: readNum(e.value, `${at}.value`),
    interval: readInterval(e.interval, `${at}.interval`),
    level: need(num(e.level), `${at}.level`),
    sides: sidesOf(e.sides, `${at}.sides`),
  };
  const se = optNum(e.se, `${at}.se`);
  if (se) out.se = se;
  return out;
}

/** The effect size of a result; `magnitude` is rstatix's word for a Cohen's d (negligible, small, moderate, large); `interval` and how it was calculated when there is one. */
function readEffect(e: Obj, at: string): { name: string; definition: string; value: RNum; magnitude?: string; interval?: RInterval; intervalMethod?: string } {
  const out: { name: string; definition: string; value: RNum; magnitude?: string; interval?: RInterval; intervalMethod?: string } = { name: str(e.name) ?? '', definition: str(e.definition) ?? '', value: readNum(e.value, `${at}.value`) };
  if (typeof e.magnitude === 'string') out.magnitude = e.magnitude;
  if (e.interval !== undefined) out.interval = readInterval(e.interval, `${at}.interval`);
  if (typeof e.intervalMethod === 'string') out.intervalMethod = e.intervalMethod;
  return out;
}

/** The protocol of the requests to R (scripts/plumber2.R refuses another with 409). */
export const STATS_PROTOCOL = 1;

/** What a test of one group or comparison has in common in every reply: the test result, or why there is none, and R's words. */
export interface TestFields {
  /** Wilcoxon: the values (or differences) equal to the test value, and what the test did with them (ranked, or left out). */
  zeros?: number;
  /** The sign test: how many values (or pairs) were above and below the test value, the others being left out. */
  signs?: { above: number; below: number };
  zerosHandling?: string;
  /** Why there is no test result (then only the description and the Shapiro-Wilk tests are there). */
  unavailable?: string;
  method?: string;
  statistic?: ReturnType<typeof readStatistic>;
  p?: ReturnType<typeof readP>;
  estimate?: ReturnType<typeof readEstimate>;
  effect?: ReturnType<typeof readEffect>;
  warnings: string[];
  /** R's printed output, word for word. */
  output: string;
}

export function readTestFields(g: Obj, at: string): TestFields {
  const out: TestFields = { warnings: strings(g.warnings), output: str(g.output) ?? '' };
  if (typeof g.zeros === 'number') out.zeros = g.zeros;
  if (typeof g.zerosHandling === 'string') out.zerosHandling = g.zerosHandling;
  if (isObj(g.signs) && typeof g.signs.above === 'number' && typeof g.signs.below === 'number') out.signs = { above: g.signs.above, below: g.signs.below };
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  if (typeof g.method === 'string') out.method = g.method;
  if (isObj(g.statistic)) out.statistic = readStatistic(g.statistic, `${at}.statistic`);
  if (isObj(g.p)) out.p = readP(g.p, `${at}.p`);
  if (isObj(g.estimate)) out.estimate = readEstimate(g.estimate, `${at}.estimate`);
  if (isObj(g.effect)) out.effect = readEffect(g.effect, `${at}.effect`);
  return out;
}

/** A group as described by R: its ID, number of values, mean, SD and median, and its Shapiro-Wilk tests when asked for. */
export interface Described {
  id: string;
  n: number;
  describe: { mean: RNum; sd: RNum; median: RNum };
  normality?: NormalityResult;
  lognormality?: NormalityResult;
}

export function readDescribed(g: Obj, at: string): Described {
  const d = isObj(g.describe) ? g.describe : {};
  const na = (v: unknown) => readNum(v ?? { special: 'NA' });
  const out: Described = { id: need(str(g.id), `${at}.id`), n: need(num(g.n), `${at}.n`), describe: { mean: na(d.mean), sd: na(d.sd), median: na(d.median) } };
  if (isObj(g.normality)) out.normality = readNormality(g.normality, `${at}.normality`);
  if (isObj(g.lognormality)) out.lognormality = readNormality(g.lognormality, `${at}.lognormality`);
  return out;
}

/** The options every test has: the sides, the confidence level, the adjustment and the Shapiro-Wilk tests. */
export interface CommonOptions {
  sides: TestSides;
  level: number;
  adjust: PAdjust;
  normality: boolean;
}

export const readCommonOptions = (o: Obj): CommonOptions => ({
  sides: sidesOf(o.sides, 'options.sides'),
  level: need(num(o.level), 'options.level'),
  adjust: ADJUST_NAMES.find((a) => a === o.adjust) ?? 'none',
  normality: o.normality === true,
});

/** The reply of any test: what it has in common, with the options and results of the test itself. */
export interface TestReply<P extends string, O, R> {
  status: 'ok' | 'partial' | 'failed';
  procedure: P;
  options: O;
  results: R[];
  adjustment: RAdjustment | null;
  errors: Array<{ code: string; message: string }>;
  provenance: Provenance;
}

/** Reads a reply on its shape: `readOptions` and `readResult` read what is the test's own. What cannot be read is said, not guessed. */
export function readTestReply<P extends string, O, R>(
  reply: unknown,
  procedures: readonly P[],
  readOptions: (o: Obj) => O,
  readResult: (g: unknown, i: number) => R,
): { ok: true; reply: TestReply<P, O, R> } | { ok: false; error: string } {
  try {
    if (!isObj(reply)) throw new ShapeError('the reply');
    return {
      ok: true,
      reply: {
        status: readStatus(reply),
        procedure: need(procedures.find((x) => x === reply.procedure), 'procedure'),
        options: readOptions(isObj(reply.options) ? reply.options : {}),
        results: (Array.isArray(reply.results) ? reply.results : []).map(readResult),
        adjustment: readAdjustment(reply.adjustment),
        errors: readErrors(reply.errors),
        provenance: readProvenance(reply.provenance),
      },
    };
  } catch (e) {
    if (e instanceof ShapeError) return { ok: false, error: `This version cannot read ${e.message} of the reply.` };
    throw e;
  }
}

/** A column of numbers of a reply: every item must be a number (or "NA", which reads as NaN). */
export const readColumn = (v: unknown, at: string): number[] => {
  if (!Array.isArray(v)) throw new ShapeError(at);
  return v.map((x) => readNum(x, at).value);
};

/** A list of numbers of a reply for a plot (a curve or its band): a non-number reads as NaN, which breaks the line there. */
export const readPlotNumbers = (v: unknown, at: string): number[] => {
  if (!Array.isArray(v)) throw new ShapeError(at);
  return v.map((q) => (typeof q === 'number' ? q : NaN));
};

/** A coefficient of a model: its estimate, standard error, test statistic, P value and interval. */
export interface Coefficient {
  name: string;
  estimate: RNum;
  se: RNum;
  /** The t statistic of the test of the coefficient against 0, and its P value. */
  statistic: RNum;
  p: RNum;
  interval: RInterval;
}

export function readCoefficient(c: unknown, at: string): Coefficient {
  if (!isObj(c)) throw new ShapeError(at);
  return {
    name: need(str(c.name), `${at}.name`),
    estimate: readNum(c.estimate, `${at}.estimate`),
    se: readNum(c.se, `${at}.se`),
    statistic: readNum(c.statistic, `${at}.statistic`),
    p: readNum(c.p, `${at}.p`),
    interval: readInterval(c.interval, `${at}.interval`),
  };
}
