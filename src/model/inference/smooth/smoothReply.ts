import { isObj } from '../../../util/isObj';
import { need, num, readNum, readPlotNumbers, ShapeError, str, strings, type RNum } from '../rReply';

/** Reading the smooth trend of a linear result (contract 55, scripts/plumber2.R): a penalised regression spline (mgcv::gam, REML) with its confidence band. */
export interface SmoothResult {
  /** The method (contract 70): the penalised spline (a reply from before it is one), or loess. */
  method?: 'gam' | 'loess';
  /** loess: the span, the equivalent number of parameters, and R squared (1 - RSS / TSS). */
  span?: number;
  enp?: RNum;
  rSquared?: RNum;
  /** The approximate F test of the spline against a straight line (anova.gam), with the residual sums of squares of the line and of the smooth. */
  linearTest?: { statistic: RNum; df1: RNum; df2: RNum; p: RNum; sumSqLine: RNum; sumSqSmooth: RNum; unavailable?: undefined } | { unavailable: string };
  /** The effective degrees of freedom are close to the most the basis allows: k may be too small. */
  kLimited?: boolean;
  /** The basis dimension of the spline (10, or the number of different X when fewer). */
  k?: number;
  /** The effective degrees of freedom of the smooth: about 1 is a straight line, more is more bend. */
  edf?: RNum;
  refDf?: RNum;
  /** The F test of the smooth against no trend, and its P (approximate). */
  statistic?: RNum;
  p?: RNum;
  rSquaredAdjusted?: RNum;
  devianceExplained?: RNum;
  sigma?: RNum;
  df?: number;
  converged?: boolean;
  curve?: { x: number[]; fit: number[]; confLower: number[]; confUpper: number[] };
  points?: { x: number[]; y: number[] };
  warnings?: string[];
  output?: string;
  unavailable?: string;
}

export function readSmooth(s: unknown, at: string): SmoothResult | undefined {
  if (s === undefined) return undefined;
  if (!isObj(s)) throw new ShapeError(at);
  const why = str(s.unavailable);
  if (why !== undefined) return { unavailable: why };
  const c = isObj(s.curve) ? s.curve : undefined;
  const loess = s.method === 'loess';
  const out: SmoothResult = loess
    ? { method: 'loess', edf: readNum(s.edf, `${at}.edf`), enp: readNum(s.enp, `${at}.enp`), rSquared: readNum(s.rSquared, `${at}.rSquared`), sigma: readNum(s.sigma, `${at}.sigma`), converged: true, warnings: strings(s.warnings) }
    : {
      method: 'gam',
      k: need(num(s.k), `${at}.k`),
      edf: readNum(s.edf, `${at}.edf`), refDf: readNum(s.refDf, `${at}.refDf`), statistic: readNum(s.statistic, `${at}.statistic`), p: readNum(s.p, `${at}.p`),
      rSquaredAdjusted: readNum(s.rSquaredAdjusted, `${at}.rSquaredAdjusted`), devianceExplained: readNum(s.devianceExplained, `${at}.devianceExplained`), sigma: readNum(s.sigma, `${at}.sigma`),
      converged: s.converged === true,
      warnings: strings(s.warnings),
    };
  if (loess) out.span = need(num(s.span), `${at}.span`);
  if (s.kLimited === true) out.kLimited = true;
  if (isObj(s.linearTest) && typeof s.linearTest.unavailable === 'string') out.linearTest = { unavailable: s.linearTest.unavailable };
  else if (isObj(s.linearTest)) {
    const t = s.linearTest;
    out.linearTest = { statistic: readNum(t.statistic, `${at}.linearTest.statistic`), df1: readNum(t.df1, `${at}.linearTest.df1`), df2: readNum(t.df2, `${at}.linearTest.df2`), p: readNum(t.p, `${at}.linearTest.p`), sumSqLine: readNum(t.sumSqLine, `${at}.linearTest.sumSqLine`), sumSqSmooth: readNum(t.sumSqSmooth, `${at}.linearTest.sumSqSmooth`) };
  }
  if (typeof s.df === 'number') out.df = s.df;
  if (c) out.curve = { x: readPlotNumbers(c.x, `${at}.curve.x`), fit: readPlotNumbers(c.fit, `${at}.curve.fit`), confLower: readPlotNumbers(c.confLower, `${at}.curve.confLower`), confUpper: readPlotNumbers(c.confUpper, `${at}.curve.confUpper`) };
  if (isObj(s.points)) out.points = { x: readPlotNumbers(s.points.x, `${at}.points.x`), y: readPlotNumbers(s.points.y, `${at}.points.y`) };
  if (str(s.output) !== undefined) out.output = str(s.output);
  return out;
}
