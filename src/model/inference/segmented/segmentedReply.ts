import { isObj } from '../../../util/isObj';
import { need, num, readCoefficient, readInterval, readPlotNumbers, readNum, ShapeError, str, strings, type Coefficient, type RInterval, type RNum } from '../rReply';

/** Reading the segmented regression of a linear result (contract 56, scripts/plumber2.R): two straight lines joined at a breakpoint. */
export interface SegmentedResult {
  breakpoint?: {
    estimate: RNum;
    /** From nls on the four parameters, or from the fit at the breakpoint found ("conditional": too small, as it ignores the search). */
    se: RNum;
    interval: RInterval;
    /** The interval is from the profile of the residual sum of squares over the breakpoint. */
    intervalMethod: string;
    lowerAtEdge: boolean;
    upperAtEdge: boolean;
    seMethod: 'nls' | 'conditional';
    /** Contract 71: the breakpoint was given, not searched (no standard error and no interval). */
    fixed: boolean;
  };
  /** Intercept, Slope before, Slope change and Slope after, and Jump when one is fitted (contract 71). */
  coefficients?: Coefficient[];
  df?: number;
  sumSq?: RNum;
  sigma?: RNum;
  rSquared?: RNum;
  /** One straight line against the segmented fit: the extra sum-of-squares F test on df1 (2, or 1 with a given breakpoint, plus 1 for a jump) and df2 (approximate). */
  comparison?: { sumSqLine: RNum; statistic: RNum; df1: number; df2: number; p: RNum };
  curve?: { x: number[]; fit: number[] };
  points?: { x: number[]; y: number[] };
  warnings?: string[];
  output?: string;
  unavailable?: string;
}

export function readSegmented(s: unknown, at: string): SegmentedResult | undefined {
  if (s === undefined) return undefined;
  if (!isObj(s)) throw new ShapeError(at);
  const why = str(s.unavailable);
  if (why !== undefined) return { unavailable: why };
  const b = isObj(s.breakpoint) ? s.breakpoint : undefined;
  if (!b || !Array.isArray(s.coefficients)) throw new ShapeError(at);
  const cmp = isObj(s.comparison) ? s.comparison : undefined;
  const c = isObj(s.curve) ? s.curve : undefined;
  const out: SegmentedResult = {
    breakpoint: {
      estimate: readNum(b.estimate, `${at}.breakpoint.estimate`), se: readNum(b.se, `${at}.breakpoint.se`), interval: readInterval(b.interval, `${at}.breakpoint.interval`),
      intervalMethod: need(str(b.intervalMethod), `${at}.breakpoint.intervalMethod`), lowerAtEdge: b.lowerAtEdge === true, upperAtEdge: b.upperAtEdge === true, seMethod: b.seMethod === 'nls' ? 'nls' : 'conditional', fixed: b.fixed === true,
    },
    coefficients: s.coefficients.map((k, i) => readCoefficient(k, `${at}.coefficients[${i}]`)),
    sumSq: readNum(s.sumSq, `${at}.sumSq`), sigma: readNum(s.sigma, `${at}.sigma`), rSquared: readNum(s.rSquared, `${at}.rSquared`),
    warnings: strings(s.warnings),
  };
  if (typeof s.df === 'number') out.df = s.df;
  if (cmp) out.comparison = { sumSqLine: readNum(cmp.sumSqLine, `${at}.comparison.sumSqLine`), statistic: readNum(cmp.statistic, `${at}.comparison.statistic`), df1: need(num(cmp.df1), `${at}.comparison.df1`), df2: need(num(cmp.df2), `${at}.comparison.df2`), p: readNum(cmp.p, `${at}.comparison.p`) };
  if (c) out.curve = { x: readPlotNumbers(c.x, `${at}.curve.x`), fit: readPlotNumbers(c.fit, `${at}.curve.fit`) };
  if (isObj(s.points)) out.points = { x: readPlotNumbers(s.points.x, `${at}.points.x`), y: readPlotNumbers(s.points.y, `${at}.points.y`) };
  if (str(s.output) !== undefined) out.output = str(s.output);
  return out;
}
