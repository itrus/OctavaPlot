import type { TestSides } from '../types';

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
export interface RAdjustment {
  method: string;
  controls: string;
  family: string[];
  size: number;
}

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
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
const readInterval = (v: unknown, what: string): RInterval => {
  if (!Array.isArray(v) || v.length !== 2) throw new ShapeError(what);
  return [readNum(v[0], what), readNum(v[1], what)];
};
const SIDES: readonly TestSides[] = ['two', 'less', 'greater'];
export const sidesOf = (v: unknown, what: string): TestSides => need(SIDES.find((s) => s === v), what);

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

/** The status of a reply: ok when every group has its result, partial when some have none, failed when none do. */
export const readStatus = (reply: Obj): 'ok' | 'partial' | 'failed' => need((['ok', 'partial', 'failed'] as const).find((s) => s === reply.status), 'status');

export function readAdjustment(v: unknown): RAdjustment | null {
  return isObj(v) ? { method: str(v.method) ?? '', controls: str(v.controls) ?? '', family: strings(v.family), size: num(v.size) ?? 0 } : null;
}

export const readErrors = (v: unknown): Array<{ code: string; message: string }> =>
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
export function readStatistic(s: Obj, at: string): { name: string; value: RNum; df: RNum[] } {
  return { name: str(s.name) ?? '', value: readNum(s.value, `${at}.value`), df: (Array.isArray(s.df) ? s.df : []).map((x) => readNum(x, `${at}.df`)) };
}

/** The p-value of a result: raw, how it was calculated, and the adjusted one when there is one. */
export function readP(p: Obj, at: string): { raw: RNum; adjusted?: RNum; calculation: string } {
  const out: { raw: RNum; adjusted?: RNum; calculation: string } = { raw: readNum(p.raw, `${at}.raw`), calculation: str(p.calculation) ?? '' };
  const adjusted = optNum(p.adjusted, `${at}.adjusted`);
  if (adjusted) out.adjusted = adjusted;
  return out;
}

/** The estimate of a result: its name, value, interval at the level and sides, and its standard error when there is one. */
export function readEstimate(e: Obj, at: string): { name: string; value: RNum; interval: RInterval; level: number; reachedLevel?: RNum; sides: TestSides; se?: RNum } {
  const out: { name: string; value: RNum; interval: RInterval; level: number; reachedLevel?: RNum; sides: TestSides; se?: RNum } = {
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
export function readEffect(e: Obj, at: string): { name: string; definition: string; value: RNum; magnitude?: string; interval?: RInterval; intervalMethod?: string } {
  const out: { name: string; definition: string; value: RNum; magnitude?: string; interval?: RInterval; intervalMethod?: string } = { name: str(e.name) ?? '', definition: str(e.definition) ?? '', value: readNum(e.value, `${at}.value`) };
  if (typeof e.magnitude === 'string') out.magnitude = e.magnitude;
  if (e.interval !== undefined) out.interval = readInterval(e.interval, `${at}.interval`);
  if (typeof e.intervalMethod === 'string') out.intervalMethod = e.intervalMethod;
  return out;
}
