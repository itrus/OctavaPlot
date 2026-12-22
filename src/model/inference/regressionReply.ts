import { isObj, type Obj } from '../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from './rReply';
import { readDiagnostics, type FitDiagnostics } from './diagnostics/diagnosticsReply';
import { readModelComparison, type ModelComparisonResult } from './models/modelComparisonReply';
import { isWeighting } from './models/weighting';
import type { FitWeighting } from '../types';
import { readSegmented, type SegmentedResult } from './segmented/segmentedReply';
import { readSmooth, type SmoothResult } from './smooth/smoothReply';
import { readQuantile, type QuantileResult } from './quantile/quantileReply';
import { readRobust, type RobustResult } from './robust/robustReply';
import { readUnknowns, type UnknownsResult } from './unknowns/unknownsReply';

/** Reading the reply of R to a linear regression (protocol 1, procedure "lm", scripts/plumber2.R), on the readers of rReply.ts. */

export interface Coefficient {
  name: string;
  estimate: RNum;
  se: RNum;
  /** The t statistic of the test of the coefficient against 0, and its P value. */
  statistic: RNum;
  p: RNum;
  interval: RInterval;
}

/** A row of the analysis of variance table; the residuals have no F and no P. */
interface AnovaRow {
  source: string;
  df: number;
  sumSq: RNum;
  meanSq: RNum;
  statistic: RNum;
  p: RNum;
}

/** The fitted line over a grid of x (the data and half of its range beyond each end), with the limits of its bands. */
export interface LmCurve {
  x: number[];
  fit: number[];
  confLower: number[];
  confUpper: number[];
  predLower: number[];
  predUpper: number[];
  /** The range of the data. */
  from: number;
  to: number;
}

export interface LmResult {
  id: string;
  n: number;
  /** Residual degrees of freedom. */
  df?: number;
  coefficients: Coefficient[];
  anova: AnovaRow[];
  rSquared?: RNum;
  adjustedRSquared?: RNum;
  sigma?: RNum;
  curve?: LmCurve;
  /** The checks of the fit (contract 36); absent in a result kept from before. */
  diagnostics?: FitDiagnostics;
  /** The comparison with the second model of the analysis (contract 41; absent when none was asked for). */
  modelComparison?: ModelComparisonResult;
  /** The X of each measured Y read off the line (contract 49), when unknowns were asked for. */
  unknowns?: UnknownsResult;
  /** The robust refit of the line (contract 53), when asked for. */
  robust?: RobustResult;
  /** The line at chosen quantiles (contract 54), when asked for. */
  quantile?: QuantileResult;
  /** The smooth trend with its band (contract 55), when asked for. */
  smooth?: SmoothResult;
  /** The segmented regression (two lines joined at a breakpoint, contract 56), when asked for. */
  segmented?: SegmentedResult;
  unavailable?: string;
  unavailableCode?: 'too_few_points' | 'constant_x' | 'error';
  warnings: string[];
  output: string;
}

const column = (v: unknown, at: string): number[] => {
  if (!Array.isArray(v)) throw new ShapeError(at);
  return v.map((x) => readNum(x, at).value);
};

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

function readAnovaRow(c: unknown, at: string): AnovaRow {
  if (!isObj(c)) throw new ShapeError(at);
  return { source: need(str(c.source), `${at}.source`), df: need(num(c.df), `${at}.df`), sumSq: readNum(c.sumSq, `${at}.sumSq`), meanSq: readNum(c.meanSq, `${at}.meanSq`), statistic: readNum(c.statistic, `${at}.statistic`), p: readNum(c.p, `${at}.p`) };
}

export function readCurve(c: Obj, at: string): LmCurve {
  return {
    x: column(c.x, `${at}.x`),
    fit: column(c.fit, `${at}.fit`),
    confLower: column(c.confLower, `${at}.confLower`),
    confUpper: column(c.confUpper, `${at}.confUpper`),
    predLower: column(c.predLower, `${at}.predLower`),
    predUpper: column(c.predUpper, `${at}.predUpper`),
    from: readNum(c.from, `${at}.from`).value,
    to: readNum(c.to, `${at}.to`).value,
  };
}

function readResult(g: unknown, i: number): LmResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: LmResult = {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    coefficients: (Array.isArray(g.coefficients) ? g.coefficients : []).map((c, k) => readCoefficient(c, `${at}.coefficients[${k}]`)),
    anova: (Array.isArray(g.anova) ? g.anova : []).map((c, k) => readAnovaRow(c, `${at}.anova[${k}]`)),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  if (typeof g.df === 'number') out.df = g.df;
  if (g.rSquared !== undefined) out.rSquared = readNum(g.rSquared, `${at}.rSquared`);
  if (g.adjustedRSquared !== undefined) out.adjustedRSquared = readNum(g.adjustedRSquared, `${at}.adjustedRSquared`);
  if (g.sigma !== undefined) out.sigma = readNum(g.sigma, `${at}.sigma`);
  if (isObj(g.curve)) out.curve = readCurve(g.curve, `${at}.curve`);
  const diagnostics = readDiagnostics(g.diagnostics, `${at}.diagnostics`);
  if (diagnostics) out.diagnostics = diagnostics;
  const compared = readModelComparison(g.modelComparison, `${at}.modelComparison`);
  if (compared) out.modelComparison = compared;
  const unknowns = readUnknowns(g.unknowns, `${at}.unknowns`);
  if (unknowns) out.unknowns = unknowns;
  const robust = readRobust(g.robust, `${at}.robust`);
  if (robust) out.robust = robust;
  const quantile = readQuantile(g.quantile, `${at}.quantile`);
  if (quantile) out.quantile = quantile;
  const smooth = readSmooth(g.smooth, `${at}.smooth`);
  if (smooth) out.smooth = smooth;
  const segmented = readSegmented(g.segmented, `${at}.segmented`);
  if (segmented) out.segmented = segmented;
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_points', 'constant_x', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readRegressionReply = (reply: unknown) =>
  readTestReply(reply, ['lm'] as const, (o): { level: number; origin?: true; degree?: number; power?: number; weighting?: FitWeighting; compareWith?: { origin: boolean; degree: number } } => ({
    level: need(num(o.level), 'options.level'),
    ...(o.origin === true ? { origin: true as const } : {}),
    ...(typeof o.degree === 'number' && o.degree > 1 ? { degree: o.degree } : {}),
    ...(typeof o.power === 'number' && o.power !== 1 ? { power: o.power } : {}),
    ...(isWeighting(o.weighting) ? { weighting: o.weighting } : {}),
    ...(isObj(o.compareWith) ? { compareWith: { origin: o.compareWith.origin === true, degree: num(o.compareWith.degree) ?? 1 } } : {}),
  }), readResult);
export type RegressionReply = Extract<ReturnType<typeof readRegressionReply>, { ok: true }>['reply'];
