import { isObj } from '../../../util/isObj';
import { readPairs, type PairResult } from '../pvalues/pairwise';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';

/** Reading the reply of R to growth curves with random slopes (protocol 1, procedure "growth", scripts/plumber2.R, contract 94). */

/** A coefficient or a combination of them (the slope of a group, its height at time 0) with its Kenward-Roger standard error and degrees of freedom. */
export interface GrowthEstimate {
  id: string;
  estimate: RNum;
  se: RNum;
  df: RNum;
  statistic: RNum;
  p: RNum;
  interval: RInterval;
}

export interface GrowthResult {
  n: number;
  subjects: number;
  groups: Array<{ id: string; subjects: number; n: number }>;
  /** The rate of change of each group, and its value at time 0. */
  slopes: GrowthEstimate[];
  intercepts: GrowthEstimate[];
  /** The slope of the second group of each pair minus that of the first (Holm over the pairs); absent with one group. */
  differences?: PairResult[];
  /** The Kenward-Roger F test that the slopes are the same in every group; absent with one group. */
  test?: { statistic: RNum; df: [RNum, RNum]; p: RNum };
  random?: {
    sdIntercept: RNum;
    sdResidual: RNum;
    singular: boolean;
    sdSlope?: RNum;
    correlation?: RNum;
    /** The likelihood-ratio test of the random slope against a random intercept only (chi-squared on 2 df; conservative), or why it has none. */
    slopeTest?: { statistic: RNum; df: number; p: RNum } | { unavailable: string };
  };
  /** The line of each subject: the group's coefficients plus the subject's predicted deviations. */
  subjectSlopes: Array<{ group: string; id: string; n: number; intercept: RNum; slope: RNum }>;
  unavailable?: string;
  unavailableCode?: 'too_few_subjects' | 'too_few_points' | 'constant_time' | 'constant_y' | 'error';
  warnings: string[];
  output: string;
}

const list = (v: unknown) => (Array.isArray(v) ? v : []);

function readEstimate(e: unknown, at: string): GrowthEstimate {
  if (!isObj(e)) throw new ShapeError(at);
  return { id: need(str(e.id), `${at}.id`), estimate: readNum(e.estimate, `${at}.estimate`), se: readNum(e.se, `${at}.se`), df: readNum(e.df, `${at}.df`), statistic: readNum(e.statistic, `${at}.statistic`), p: readNum(e.p, `${at}.p`), interval: readInterval(e.interval, `${at}.interval`) };
}

function readResult(g: unknown, i: number): GrowthResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: GrowthResult = {
    n: need(num(g.n), `${at}.n`),
    subjects: need(num(g.subjects), `${at}.subjects`),
    groups: list(g.groups).map((x, k) => {
      if (!isObj(x)) throw new ShapeError(`${at}.groups[${k}]`);
      return { id: need(str(x.id), `${at}.groups[${k}].id`), subjects: need(num(x.subjects), `${at}.groups[${k}].subjects`), n: need(num(x.n), `${at}.groups[${k}].n`) };
    }),
    slopes: list(g.slopes).map((e, k) => readEstimate(e, `${at}.slopes[${k}]`)),
    intercepts: list(g.intercepts).map((e, k) => readEstimate(e, `${at}.intercepts[${k}]`)),
    subjectSlopes: list(g.subjectSlopes).map((s, k) => {
      const w = `${at}.subjectSlopes[${k}]`;
      if (!isObj(s)) throw new ShapeError(w);
      return { group: need(str(s.group), `${w}.group`), id: need(str(s.id), `${w}.id`), n: need(num(s.n), `${w}.n`), intercept: readNum(s.intercept, `${w}.intercept`), slope: readNum(s.slope, `${w}.slope`) };
    }),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  if (g.differences !== undefined) out.differences = readPairs(g.differences, `${at}.differences`);
  if (isObj(g.test) && isObj(g.test.statistic) && Array.isArray(g.test.statistic.df)) {
    const s = g.test.statistic;
    out.test = { statistic: readNum(s.value, `${at}.test.statistic`), df: [readNum((s.df as unknown[])[0], `${at}.test.df`), readNum((s.df as unknown[])[1], `${at}.test.df`)], p: readNum(g.test.p, `${at}.test.p`) };
  }
  if (isObj(g.random)) {
    const r = g.random;
    const random: NonNullable<GrowthResult['random']> = { sdIntercept: readNum(r.sdIntercept, `${at}.random.sdIntercept`), sdResidual: readNum(r.sdResidual, `${at}.random.sdResidual`), singular: r.singular === true };
    if (r.sdSlope !== undefined) random.sdSlope = readNum(r.sdSlope, `${at}.random.sdSlope`);
    if (r.correlation !== undefined) random.correlation = readNum(r.correlation, `${at}.random.correlation`);
    if (isObj(r.slopeTest)) random.slopeTest = typeof r.slopeTest.unavailable === 'string' ? { unavailable: r.slopeTest.unavailable } : { statistic: readNum(r.slopeTest.statistic, `${at}.random.slopeTest`), df: need(num(r.slopeTest.df), `${at}.random.slopeTest.df`), p: readNum(r.slopeTest.p, `${at}.random.slopeTest.p`) };
    out.random = random;
  }
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_subjects', 'too_few_points', 'constant_time', 'constant_y', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readGrowthReply = (reply: unknown) =>
  readTestReply(reply, ['growth'] as const, (o): { level: number; random: string } => ({ level: need(num(o.level), 'options.level'), random: need(str(o.random), 'options.random') }), readResult);
export type GrowthReply = Extract<ReturnType<typeof readGrowthReply>, { ok: true }>['reply'];
