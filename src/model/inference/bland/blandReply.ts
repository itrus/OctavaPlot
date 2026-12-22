import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';

/** Reading the reply of R to a Bland-Altman analysis (protocol 1, procedure "bland", scripts/plumber2.R), on the readers of rReply.ts. */

/** The Deming regression of B on A (contract 48): the line with its jackknife standard errors and intervals, or why there is none. */
export interface DemingResult {
  errorRatio?: RNum;
  slope?: RNum;
  slopeSe?: RNum;
  slopeInterval?: RInterval;
  intercept?: RNum;
  interceptSe?: RNum;
  interceptInterval?: RInterval;
  df?: number;
  unavailable?: string;
}

/** The Passing-Bablok regression (contract 48): the line with its intervals, the number of slopes it used, the pairs of points left out for a shared A value, and the shift K. */
export interface PassingBablokResult {
  slope?: RNum;
  slopeInterval?: RInterval;
  intercept?: RNum;
  interceptInterval?: RInterval;
  slopes?: number;
  excluded?: number;
  shifted?: number;
  unavailable?: string;
}

export interface BlandResult {
  id: string;
  n: number;
  scale?: 'difference' | 'ratio';
  /** The bias (a ratio B / A on the ratio scale), its standard error (on the scale analysed: the logarithms for a ratio), interval and t test of no bias. */
  bias?: RNum;
  biasSe?: RNum;
  biasInterval?: RInterval;
  t?: RNum;
  df?: number;
  p?: RNum;
  /** The SD of the differences (on the scale analysed), the limits of agreement with their intervals and the standard error of a limit. */
  sd?: RNum;
  lower?: RNum;
  lowerInterval?: RInterval;
  upper?: RNum;
  upperInterval?: RInterval;
  limitSe?: RNum;
  multiplier?: RNum;
  /** The proportional bias: the line of the difference on the mean. */
  slope?: RNum;
  slopeSe?: RNum;
  slopeInterval?: RInterval;
  slopeP?: RNum;
  intercept?: RNum;
  /** Shapiro-Wilk of the differences: W and P, or why there is none. */
  normality?: { w?: RNum; p?: RNum; unavailable?: string };
  /** The mean and the difference of each pair, on the scale analysed. */
  points?: { mean: number[]; difference: number[] };
  /** The lines of the comparison of the two methods, when asked for (contract 48), and the values of A and B they were fitted to. */
  deming?: DemingResult;
  passingBablok?: PassingBablokResult;
  pairs?: { a: number[]; b: number[] };
  unavailable?: string;
  unavailableCode?: 'too_few_points' | 'nonpositive' | 'error';
  warnings: string[];
  output: string;
}

const column = (v: unknown, at: string): number[] => {
  if (!Array.isArray(v)) throw new ShapeError(at);
  return v.map((x) => readNum(x, at).value);
};

const LINE_NUMS = ['errorRatio', 'slope', 'slopeSe', 'intercept', 'interceptSe'] as const;

function readDeming(g: unknown, at: string): DemingResult {
  if (!isObj(g)) throw new ShapeError(at);
  const out: DemingResult = {};
  for (const k of LINE_NUMS) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  for (const k of ['slopeInterval', 'interceptInterval'] as const) if (g[k] !== undefined) out[k] = readInterval(g[k], `${at}.${k}`);
  if (typeof g.df === 'number') out.df = g.df;
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  return out;
}

function readPassingBablok(g: unknown, at: string): PassingBablokResult {
  if (!isObj(g)) throw new ShapeError(at);
  const out: PassingBablokResult = {};
  for (const k of ['slope', 'intercept'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  for (const k of ['slopeInterval', 'interceptInterval'] as const) if (g[k] !== undefined) out[k] = readInterval(g[k], `${at}.${k}`);
  for (const k of ['slopes', 'excluded', 'shifted'] as const) if (typeof g[k] === 'number') out[k] = g[k];
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  return out;
}

function readResult(g: unknown, i: number): BlandResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: BlandResult = { id: need(str(g.id), `${at}.id`), n: need(num(g.n), `${at}.n`), warnings: strings(g.warnings), output: str(g.output) ?? '' };
  if (g.scale === 'difference' || g.scale === 'ratio') out.scale = g.scale;
  for (const k of ['bias', 'biasSe', 't', 'p', 'sd', 'lower', 'upper', 'limitSe', 'multiplier', 'slope', 'slopeSe', 'slopeP', 'intercept'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  for (const k of ['biasInterval', 'lowerInterval', 'upperInterval', 'slopeInterval'] as const) if (g[k] !== undefined) out[k] = readInterval(g[k], `${at}.${k}`);
  if (typeof g.df === 'number') out.df = g.df;
  if (isObj(g.normality)) {
    out.normality = { ...(g.normality.W !== undefined ? { w: readNum(g.normality.W, `${at}.normality.W`) } : {}), ...(g.normality.p !== undefined ? { p: readNum(g.normality.p, `${at}.normality.p`) } : {}), ...(typeof g.normality.unavailable === 'string' ? { unavailable: g.normality.unavailable } : {}) };
  }
  if (isObj(g.points)) out.points = { mean: column(g.points.mean, `${at}.points.mean`), difference: column(g.points.difference, `${at}.points.difference`) };
  if (g.deming !== undefined) out.deming = readDeming(g.deming, `${at}.deming`);
  if (g.passingBablok !== undefined) out.passingBablok = readPassingBablok(g.passingBablok, `${at}.passingBablok`);
  if (isObj(g.pairs)) out.pairs = { a: column(g.pairs.a, `${at}.pairs.a`), b: column(g.pairs.b, `${at}.pairs.b`) };
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_points', 'nonpositive', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readBlandReply = (reply: unknown) =>
  readTestReply(reply, ['bland'] as const, (o): { level: number; scale: 'difference' | 'ratio'; deming?: number; passingBablok: boolean } => ({
    level: need(num(o.level), 'options.level'),
    scale: o.scale === 'ratio' ? 'ratio' : 'difference',
    ...(typeof o.deming === 'number' ? { deming: o.deming } : {}),
    passingBablok: o.passingBablok === true,
  }), readResult);
export type BlandReply = Extract<ReturnType<typeof readBlandReply>, { ok: true }>['reply'];

/** What the comparison plot of a series is drawn from (chart/export/comparisonPlot.ts): B against A with the lines asked for, each as an intercept and a slope. */
export interface ComparisonPlotFit {
  label: string;
  a: number[];
  b: number[];
  deming?: { intercept: number; slope: number };
  passingBablok?: { intercept: number; slope: number };
}

/** What the Bland-Altman plot of a series is drawn from (chart/export/blandPlot.ts). */
export interface BlandPlotFit {
  label: string;
  mean: number[];
  difference: number[];
  /** The bias and the limits on the scale of the points, each with its interval. */
  bias: number;
  biasInterval: [number, number];
  lower: number;
  lowerInterval: [number, number];
  upper: number;
  upperInterval: [number, number];
  /** The line of the difference on the mean, when it differs from 0 at 5%. */
  trend?: { intercept: number; slope: number };
  ratio: boolean;
}
