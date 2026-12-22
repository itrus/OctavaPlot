import { isObj } from '../../../util/isObj';
import { need, num, readNum, ShapeError, str, strings, type RNum } from '../rReply';

/** Reading the smooth trend of a linear result (contract 55, scripts/plumber2.R): a penalised regression spline (mgcv::gam, REML) with its confidence band. */
export interface SmoothResult {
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

const numbers = (v: unknown, at: string): number[] => {
  if (!Array.isArray(v)) throw new ShapeError(at);
  return v.map((q) => (typeof q === 'number' ? q : NaN));
};

export function readSmooth(s: unknown, at: string): SmoothResult | undefined {
  if (s === undefined) return undefined;
  if (!isObj(s)) throw new ShapeError(at);
  const why = str(s.unavailable);
  if (why !== undefined) return { unavailable: why };
  const c = isObj(s.curve) ? s.curve : undefined;
  const out: SmoothResult = {
    k: need(num(s.k), `${at}.k`),
    edf: readNum(s.edf, `${at}.edf`), refDf: readNum(s.refDf, `${at}.refDf`), statistic: readNum(s.statistic, `${at}.statistic`), p: readNum(s.p, `${at}.p`),
    rSquaredAdjusted: readNum(s.rSquaredAdjusted, `${at}.rSquaredAdjusted`), devianceExplained: readNum(s.devianceExplained, `${at}.devianceExplained`), sigma: readNum(s.sigma, `${at}.sigma`),
    converged: s.converged === true,
    warnings: strings(s.warnings),
  };
  if (typeof s.df === 'number') out.df = s.df;
  if (c) out.curve = { x: numbers(c.x, `${at}.curve.x`), fit: numbers(c.fit, `${at}.curve.fit`), confLower: numbers(c.confLower, `${at}.curve.confLower`), confUpper: numbers(c.confUpper, `${at}.curve.confUpper`) };
  if (isObj(s.points)) out.points = { x: numbers(s.points.x, `${at}.points.x`), y: numbers(s.points.y, `${at}.points.y`) };
  if (str(s.output) !== undefined) out.output = str(s.output);
  return out;
}
