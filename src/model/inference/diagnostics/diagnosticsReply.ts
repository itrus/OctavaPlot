import { isObj, type Obj } from '../../../util/isObj';
import { need, num, readInterval, readNormality, readNum, ShapeError, str, type NormalityResult, type RInterval, type RNum } from '../rReply';

/**
 * Reading the checks of a fit that R sends with a linear or multiple regression (`diagnostics`, contract 36, scripts/plumber2.R) and with a nonlinear
 * regression (contract 38): the residual and the influence of each point, and the tests of the residuals. A result kept from an earlier contract has none.
 * A nonlinear fit has fewer: no covariance ratio or DFBETAS; until contract 39 no studentised residuals, Cook's distance, DFFITS or outlier test either, and
 * its points were flagged by their leverage only (that of the tangent plane). Since contract 40 it has those of the tangent plane, and its points are flagged by
 * them (DFFITS, Cook's distance, leverage). Since contract 39 a linear fit also has the Box-Cox power of Y (`boxCox`).
 */

/** Each point of the fit, in the order of the values sent; above 1000 points only the influential ones (`allPoints` false). */
interface FitPoints {
  /** The place of the point in the values sent, from 0 (a multiple regression: the row of the table). */
  position: number[];
  fitted: number[];
  residual: number[];
  standardized: number[];
  leverage: number[];
  /** The influence measures of a linear fit (of a nonlinear fit since contract 40: no covariance ratio). */
  studentized?: number[];
  cooks?: number[];
  dffits?: number[];
  covRatio?: number[];
  /** The DFBETAS of each coefficient, by its name (none for a nonlinear fit). */
  dfbetas: Array<{ name: string; values: number[] }>;
  /** The quantile of the normal distribution at the place of the standardised residual among all of them (contract 37; absent before). */
  normalQuantile?: number[];
  /** The measures that flag the point as influential (none: it is not). */
  flags: string[][];
}

interface Unavailable {
  unavailable?: string;
}
interface VarianceCheck extends Unavailable { test?: string; statistic?: RNum; df?: number; p?: RNum }
interface DurbinWatsonCheck extends Unavailable { statistic?: RNum; p?: RNum }
interface RunsCheck extends Unavailable { runs?: number; expected?: RNum; above?: number; below?: number; p?: RNum }
interface LackOfFitCheck extends Unavailable { statistic?: RNum; df1?: number; df2?: number; p?: RNum; groups?: number }
interface OutlierCheck extends Unavailable { position?: number; studentized?: RNum; df?: number; p?: RNum; bonferroni?: RNum }
/** A likelihood-ratio test of one power of Y against the best, on 1 degree of freedom. */
interface PowerTest { statistic: RNum; p: RNum }
/**
 * The Box-Cox power of Y (contract 39): the power λ the same model fits best by the profile likelihood, its likelihood-ratio interval at `level` (an end
 * beyond the range searched, -5 to 5, is not a number), the tests of λ = 1 (Y as it is) and λ = 0 (log Y), and the power suggested from the usual ladder
 * (-2, -1, -0.5, 0, 0.5, 1, 2; absent when none is in the interval). Since contract 40 `profile`: the log-likelihood less its maximum at 81 values of λ around
 * the interval, and `cut`, the level the interval is cut at, for a plot.
 */
export interface BoxCoxCheck extends Unavailable { lambda?: RNum; interval?: RInterval; level?: number; none?: PowerTest; log?: PowerTest; suggested?: number; profile?: BoxCoxProfile }
interface BoxCoxProfile { lambda: number[]; logLik: number[]; cut: number }

export interface FitDiagnostics {
  /** A linear fit (lm) or a nonlinear one (nls, contract 38). */
  fit: 'lm' | 'nls';
  /** The residuals are taken in the order of x, or of the rows (a multiple regression), for Durbin-Watson and the runs test. */
  order: 'x' | 'rows';
  influential: number;
  allPoints: boolean;
  points: FitPoints;
  /** False when the fit goes through every point: there is nothing to plot (contract 37; absent before). */
  scatter?: boolean;
  /** Every point for the plots when only the influential ones are in `points` (above 1000 points, up to 5000; contract 37; `position` from contract 38, before it the index). */
  plot?: { fitted: number[]; standardized: number[]; normalQuantile: number[]; position?: number[] };
  normality: NormalityResult;
  variance: VarianceCheck;
  durbinWatson: DurbinWatsonCheck;
  runs: RunsCheck;
  lackOfFit: LackOfFitCheck;
  /** The test of the largest studentised residual (a linear fit; a nonlinear fit since contract 40). */
  outlier?: OutlierCheck;
  /** The Box-Cox power of Y (a linear fit, contract 39; absent before and for a nonlinear fit). */
  boxCox?: BoxCoxCheck;
}

/** A nonlinear fit from before contract 40: its points are flagged by their leverage only, and it has no influence measures or outlier test. */
export const leverageOnly = (d: Pick<FitDiagnostics, 'fit' | 'outlier'> | undefined): boolean => d?.fit === 'nls' && d.outlier === undefined;

const values = (v: unknown, at: string): number[] => {
  if (!Array.isArray(v)) throw new ShapeError(at);
  return v.map((x) => readNum(x, at).value);
};

const opt = (o: Obj, key: string, at: string): RNum | undefined => (o[key] === undefined ? undefined : readNum(o[key], `${at}.${key}`));

/** A test: its numbers (the keys given, as numbers of R or whole numbers), or why there is none. */
function readCheck<T extends Unavailable>(v: unknown, at: string, rnums: readonly string[], counts: readonly string[], texts: readonly string[] = []): T {
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable } as T;
  const out: Record<string, unknown> = {};
  for (const k of rnums) out[k] = opt(v, k, at);
  for (const k of counts) out[k] = num(v[k]);
  for (const k of texts) out[k] = str(v[k]);
  return out as T;
}

/** The columns that only some fits or contracts have: each one present is read. */
function optional<K extends string>(p: Obj, keys: readonly K[], at: string): Partial<Record<K, number[]>> {
  const out: Partial<Record<K, number[]>> = {};
  for (const k of keys) if (p[k] !== undefined) out[k] = values(p[k], `${at}.${k}`);
  return out;
}

function readPoints(p: unknown, at: string): FitPoints {
  if (!isObj(p)) throw new ShapeError(at);
  const dfbetas = Array.isArray(p.dfbetas) ? p.dfbetas : [];
  const flags = Array.isArray(p.flags) ? p.flags : [];
  return {
    position: values(p.position, `${at}.position`),
    fitted: values(p.fitted, `${at}.fitted`),
    residual: values(p.residual, `${at}.residual`),
    standardized: values(p.standardized, `${at}.standardized`),
    leverage: values(p.leverage, `${at}.leverage`),
    ...optional(p, ['studentized', 'cooks', 'dffits', 'covRatio', 'normalQuantile'], at),
    dfbetas: dfbetas.map((d, k) => {
      if (!isObj(d)) throw new ShapeError(`${at}.dfbetas[${k}]`);
      return { name: need(str(d.name), `${at}.dfbetas[${k}].name`), values: values(d.values, `${at}.dfbetas[${k}].values`) };
    }),
    flags: flags.map((f) => (Array.isArray(f) ? f.filter((s): s is string => typeof s === 'string') : [])),
  };
}

function readPowerTest(v: unknown, at: string): PowerTest {
  if (!isObj(v)) throw new ShapeError(at);
  return { statistic: readNum(v.statistic, `${at}.statistic`), p: readNum(v.p, `${at}.p`) };
}

function readBoxCox(v: unknown, at: string): BoxCoxCheck {
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  return {
    lambda: readNum(v.lambda, `${at}.lambda`),
    interval: readInterval(v.interval, `${at}.interval`),
    level: need(num(v.level), `${at}.level`),
    none: readPowerTest(v.none, `${at}.none`),
    log: readPowerTest(v.log, `${at}.log`),
    ...(typeof v.suggested === 'number' ? { suggested: v.suggested } : {}),
    ...(isObj(v.profile) ? { profile: readProfile(v.profile, `${at}.profile`) } : {}),
  };
}

function readProfile(p: Obj, at: string): BoxCoxProfile {
  const lambda = values(p.lambda, `${at}.lambda`);
  const logLik = values(p.logLik, `${at}.logLik`);
  if (lambda.length !== logLik.length) throw new ShapeError(at);
  return { lambda, logLik, cut: readNum(p.cut, `${at}.cut`).value };
}

/** The checks of a result, or undefined when the result has none (an earlier contract, or no fit). */
export function readDiagnostics(d: unknown, at: string): FitDiagnostics | undefined {
  if (d === undefined) return undefined;
  if (!isObj(d)) throw new ShapeError(at);
  return {
    fit: d.fit === 'nls' ? 'nls' : 'lm',
    order: d.order === 'rows' ? 'rows' : 'x',
    influential: num(d.influential) ?? 0,
    allPoints: d.allPoints !== false,
    points: readPoints(d.points, `${at}.points`),
    ...(typeof d.scatter === 'boolean' ? { scatter: d.scatter } : {}),
    ...(isObj(d.plot) ? { plot: { fitted: values(d.plot.fitted, `${at}.plot.fitted`), standardized: values(d.plot.standardized, `${at}.plot.standardized`), normalQuantile: values(d.plot.normalQuantile, `${at}.plot.normalQuantile`), ...optional(d.plot, ['position'], `${at}.plot`) } } : {}),
    normality: isObj(d.normality) ? readNormality(d.normality, `${at}.normality`) : { test: 'Shapiro-Wilk (residuals)', unavailable: 'not sent', warnings: [] },
    variance: readCheck<VarianceCheck>(d.variance, `${at}.variance`, ['statistic', 'p'], ['df'], ['test']),
    durbinWatson: readCheck<DurbinWatsonCheck>(d.durbinWatson, `${at}.durbinWatson`, ['statistic', 'p'], []),
    runs: readCheck<RunsCheck>(d.runs, `${at}.runs`, ['expected', 'p'], ['runs', 'above', 'below']),
    lackOfFit: readCheck<LackOfFitCheck>(d.lackOfFit, `${at}.lackOfFit`, ['statistic', 'p'], ['df1', 'df2', 'groups']),
    ...(d.outlier === undefined ? {} : { outlier: readCheck<OutlierCheck>(d.outlier, `${at}.outlier`, ['studentized', 'p', 'bonferroni'], ['position', 'df']) }),
    ...(d.boxCox === undefined ? {} : { boxCox: readBoxCox(d.boxCox, `${at}.boxCox`) }),
  };
}
