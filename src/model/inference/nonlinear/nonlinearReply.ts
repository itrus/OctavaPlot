import type { FitWeighting, NonlinearModel, NonlinearXScale, ParameterConstraint } from '../../types';
import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';
import { readCoefficient, readCurve, type Coefficient, type LmCurve } from '../regressionReply';
import { readDiagnostics, type FitDiagnostics } from '../diagnostics/diagnosticsReply';
import { readIrls, readRout, type IrlsFit, type RoutResult } from '../rout/routReply';
import { readModelComparison, type ModelComparisonResult } from '../models/modelComparisonReply';
import { readPredicted, type PredictedResult } from '../predict/predictReply';
import { readArea, type AreaResult } from '../area/areaReply';
import { readQuantities, type QuantityResult } from '../quantities/quantitiesReply';
import { readBootstrap, type BootstrapResult } from '../bootstrap/bootstrapReply';
import { readPotency } from '../potency/potencyReply';
import { readUnknowns, type UnknownsResult } from '../unknowns/unknownsReply';
import { isWeighting } from '../models/weighting';
import { readVariancePower, type VariancePower } from '../models/variancePower';

/** Reading the reply of R to a nonlinear regression (protocol 1, procedure "nonlinear", scripts/plumber2.R), on the readers of rReply.ts and regressionReply.ts. */

/** A quantity worked out from the coefficients (EC50, the span, an ECx, the half-life): its value and interval, and how the interval was made. */
interface Derived {
  name: string;
  value: RNum;
  interval: RInterval;
  method: string;
}

/** A coefficient the curve fixes (the Hill slope of the three-parameter curve). */
interface Fixed {
  name: string;
  value: RNum;
  reason: string;
  /** Fixed in the Options (contract 42), not by the curve itself. */
  byUser: boolean;
}

/** A parameter kept between bounds (contract 42), and the bound the fit reached, if any: its standard error and interval then assume it was free. */
interface Bound {
  name: string;
  key: string;
  lower?: number;
  upper?: number;
  reached?: 'lower' | 'upper';
}

/** The profile-likelihood intervals of the parameters (contract 43): by name, and an end that was cut at the bound of a bounded parameter. */
interface ProfileResult {
  coefficients: Array<{ name: string; key: string; interval: RInterval; cut: Array<'lower' | 'upper'> }>;
  /** The EC50 from the profile of LogEC50 (a log10 scale of X). */
  ec50?: { value: RNum; interval: RInterval };
  warnings: string[];
  unavailable?: string;
}

export interface NonlinearResult {
  id: string;
  /** The points fitted (those with an X the curve cannot take are left out: see `dropped`). */
  n: number;
  dropped: number;
  /** Set by the app when it took log10 of X itself and left those rows out before R saw them. */
  droppedByLog?: boolean;
  df?: number;
  model?: NonlinearModel;
  formula?: string;
  fixed: Fixed[];
  /** The parameters bounded in the Options (contract 42; empty before it and when none is). */
  bounds: Bound[];
  /** The variance power of weights estimated from the data (contract 68), when asked for. */
  variancePower?: VariancePower;
  coefficients: Coefficient[];
  derived: Derived[];
  sumSq?: RNum;
  rSquared?: RNum;
  adjustedRSquared?: RNum;
  sigma?: RNum;
  curve?: LmCurve;
  /** Profile-likelihood intervals (contract 43; absent unless asked for). */
  profile?: ProfileResult;
  /** The checks of the fit (contract 38; absent before). */
  diagnostics?: FitDiagnostics;
  /** What ROUT removed before the fit (contract 95), when asked for. */
  rout?: RoutResult;
  /** The robust fit alone (contract 95): the coefficients then have no standard errors, and there are no checks. */
  irls?: IrlsFit;
  /** The comparison with the second curve of the analysis (contract 41; absent when none was asked for). */
  modelComparison?: ModelComparisonResult;
  /** The X of each measured Y read off the curve (contract 49), when unknowns were asked for. */
  unknowns?: UnknownsResult;
  /** The area under the fitted curve between two X (contract 51), when asked for. */
  area?: AreaResult;
  /** The own quantities, formulas in the parameters, with delta-method intervals (contract 81), when asked for. */
  quantities?: QuantityResult[];
  /** Bootstrap intervals of the parameters and the own quantities (contract 82), when asked for. */
  bootstrap?: BootstrapResult;
  /** The fitted Y at the chosen X (contract 52), when asked for. */
  predicted?: PredictedResult;
  unavailable?: string;
  unavailableCode?: 'too_few_points' | 'constant_x' | 'constant_y' | 'no_convergence' | 'error';
  warnings: string[];
  output: string;
}

/** A parameter of the fit that shares a parameter among the series (contract 69): the shared one has no `series`; the others are the value of that series. */
interface SharedParameter {
  key: string;
  name: string;
  series?: string;
  estimate: RNum;
  se: RNum;
  statistic: RNum;
  p: RNum;
  interval: RInterval;
}

/** The fit of the series together with a parameter (or all of them) shared, the one the F test used, as a result of its own (contract 69). */
interface SharedFit {
  df: number;
  sumSq: RNum;
  sigma: RNum;
  parameters: SharedParameter[];
}

/** The F test of one parameter (or all of them) being the same in all the series. */
export interface ComparisonRow {
  parameter: string;
  /** The fit that shares the parameter (absent in a reply from before contract 69). */
  shared?: SharedFit;
  sumSqShared?: RNum;
  sumSqSeparate?: RNum;
  df1?: number;
  df2?: number;
  statistic?: RNum;
  p?: RNum;
  unavailable?: string;
}

function readDerived(d: unknown, at: string): Derived {
  if (!isObj(d)) throw new ShapeError(at);
  return { name: need(str(d.name), `${at}.name`), value: readNum(d.value, `${at}.value`), interval: readInterval(d.interval, `${at}.interval`), method: str(d.method) ?? '' };
}

function readProfile(p: unknown, at: string): ProfileResult {
  if (!isObj(p)) throw new ShapeError(at);
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const out: ProfileResult = {
    coefficients: list(p.coefficients).map((c, k) => {
      if (!isObj(c)) throw new ShapeError(`${at}.coefficients[${k}]`);
      return { name: str(c.name) ?? '', key: str(c.key) ?? '', interval: readInterval(c.interval, `${at}.coefficients[${k}].interval`), cut: list(c.cut).filter((e): e is 'lower' | 'upper' => e === 'lower' || e === 'upper') };
    }),
    warnings: strings(p.warnings),
  };
  if (isObj(p.ec50)) out.ec50 = { value: readNum(p.ec50.value, `${at}.ec50.value`), interval: readInterval(p.ec50.interval, `${at}.ec50.interval`) };
  if (typeof p.unavailable === 'string') out.unavailable = p.unavailable;
  return out;
}

function readResult(g: unknown, i: number): NonlinearResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const out: NonlinearResult = {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    dropped: num(g.dropped) ?? 0,
    fixed: list(g.fixed).map((f, k) => {
      if (!isObj(f)) throw new ShapeError(`${at}.fixed[${k}]`);
      return { name: str(f.name) ?? '', value: readNum(f.value, `${at}.fixed[${k}].value`), reason: str(f.reason) ?? '', byUser: f.byUser === true };
    }),
    bounds: list(g.bounds).map((b, k) => {
      if (!isObj(b)) throw new ShapeError(`${at}.bounds[${k}]`);
      const edge = (v: unknown, to: string) => (v === undefined ? {} : { [to]: readNum(v, `${at}.bounds[${k}].${to}`).value });
      return { name: str(b.name) ?? '', key: str(b.key) ?? '', ...edge(b.lower, 'lower'), ...edge(b.upper, 'upper'), ...(b.reached === 'lower' || b.reached === 'upper' ? { reached: b.reached } : {}) };
    }),
    coefficients: list(g.coefficients).map((c, k) => readCoefficient(c, `${at}.coefficients[${k}]`)),
    derived: list(g.derived).map((d, k) => readDerived(d, `${at}.derived[${k}]`)),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  if (typeof g.df === 'number') out.df = g.df;
  const model = (['dr4', 'dr3', 'dr5', 'hyperbola', 'expDecay', 'expGrowth', 'logistic', 'gompertz', 'gaussian', 'substrate', 'weibull', 'twoPhase', 'twoSite'] as const).find((m) => m === g.model);
  if (model) out.model = model;
  if (typeof g.formula === 'string') out.formula = g.formula;
  for (const k of ['sumSq', 'rSquared', 'adjustedRSquared', 'sigma'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (isObj(g.curve)) out.curve = readCurve(g.curve, `${at}.curve`);
  if (g.profile !== undefined) out.profile = readProfile(g.profile, `${at}.profile`);
  const diagnostics = readDiagnostics(g.diagnostics, `${at}.diagnostics`);
  if (diagnostics) out.diagnostics = diagnostics;
  const rout = readRout(g.rout, `${at}.rout`);
  if (rout) out.rout = rout;
  const irls = readIrls(g.irls, `${at}.irls`);
  if (irls) out.irls = irls;
  const variance = readVariancePower(g.variancePower, `${at}.variancePower`);
  if (variance) out.variancePower = variance;
  const compared = readModelComparison(g.modelComparison, `${at}.modelComparison`);
  if (compared) out.modelComparison = compared;
  const unknowns = readUnknowns(g.unknowns, `${at}.unknowns`);
  if (unknowns) out.unknowns = unknowns;
  const area = readArea(g.area, `${at}.area`);
  if (area) out.area = area;
  const quantities = readQuantities(g.quantities, `${at}.quantities`);
  if (quantities) out.quantities = quantities;
  const bootstrap = readBootstrap(g.bootstrap, `${at}.bootstrap`);
  if (bootstrap) out.bootstrap = bootstrap;
  const predicted = readPredicted(g.predicted, `${at}.predicted`);
  if (predicted) out.predicted = predicted;
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_points', 'constant_x', 'constant_y', 'no_convergence', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

function readShared(v: unknown, at: string): SharedFit | undefined {
  if (v === undefined || v === null) return undefined;
  if (!isObj(v)) throw new ShapeError(at);
  return {
    df: need(num(v.df), `${at}.df`),
    sumSq: readNum(v.sumSq, `${at}.sumSq`),
    sigma: readNum(v.sigma, `${at}.sigma`),
    parameters: (Array.isArray(v.parameters) ? v.parameters : []).map((p, k): SharedParameter => {
      const pa = `${at}.parameters[${k}]`;
      if (!isObj(p)) throw new ShapeError(pa);
      return {
        key: need(str(p.key), `${pa}.key`), name: need(str(p.name), `${pa}.name`), ...(typeof p.series === 'string' ? { series: p.series } : {}),
        estimate: readNum(p.estimate, `${pa}.estimate`), se: readNum(p.se, `${pa}.se`), statistic: readNum(p.statistic, `${pa}.statistic`), p: readNum(p.p, `${pa}.p`), interval: readInterval(p.interval, `${pa}.interval`),
      };
    }),
  };
}

function readComparison(v: unknown): ComparisonRow[] {
  if (!isObj(v)) return [];
  return (Array.isArray(v.rows) ? v.rows : []).map((x, k): ComparisonRow => {
    const at = `comparison.rows[${k}]`;
    if (!isObj(x)) throw new ShapeError(at);
    const shared = readShared(x.shared, `${at}.shared`);
    const row: ComparisonRow = { parameter: need(str(x.parameter), `${at}.parameter`), ...(shared ? { shared } : {}) };
    if (typeof x.unavailable === 'string') return { ...row, unavailable: x.unavailable };
    return { ...row, sumSqShared: readNum(x.sumSqShared, `${at}.sumSqShared`), sumSqSeparate: readNum(x.sumSqSeparate, `${at}.sumSqSeparate`), df1: need(num(x.df1), `${at}.df1`), df2: need(num(x.df2), `${at}.df2`), statistic: readNum(x.statistic, `${at}.statistic`), p: readNum(x.p, `${at}.p`) };
  });
}

/** The constraints R echoes: by key, a fixed value or bounds (numbers only). */
function readConstraints(c: Record<string, unknown>): Record<string, ParameterConstraint> {
  const out: Record<string, ParameterConstraint> = {};
  for (const [key, v] of Object.entries(c)) {
    if (!isObj(v)) continue;
    out[key] = { ...(typeof v.fixed === 'number' ? { fixed: v.fixed } : {}), ...(typeof v.lower === 'number' ? { lower: v.lower } : {}), ...(typeof v.upper === 'number' ? { upper: v.upper } : {}) };
  }
  return out;
}

const MODELS: readonly NonlinearModel[] = ['dr4', 'dr3', 'dr5', 'hyperbola', 'expDecay', 'expGrowth', 'logistic', 'gompertz', 'gaussian', 'substrate', 'weibull', 'twoPhase', 'twoSite'];
const SCALES: readonly NonlinearXScale[] = ['conc', 'log10'];

/** The reply as typed values, or what about its shape this version cannot read. */
export function readNonlinearReply(reply: unknown) {
  const read = readTestReply(
    reply,
    ['nonlinear'] as const,
    (o): { level: number; model: NonlinearModel; xScale: NonlinearXScale; ecx?: number; compareWith?: NonlinearModel; constraints?: Record<string, ParameterConstraint>; profile?: boolean; weighting?: FitWeighting } => ({
      level: need(num(o.level), 'options.level'),
      model: need(MODELS.find((m) => m === o.model), 'options.model'),
      xScale: need(SCALES.find((s) => s === o.xScale), 'options.xScale'),
      ...(num(o.ecx) !== undefined ? { ecx: num(o.ecx) } : {}),
      ...(isObj(o.compareWith) && MODELS.includes(o.compareWith.model as NonlinearModel) ? { compareWith: o.compareWith.model as NonlinearModel } : {}),
      ...(isObj(o.constraints) ? { constraints: readConstraints(o.constraints) } : {}),
      ...(o.profile === true ? { profile: true } : {}),
      ...(isWeighting(o.weighting) ? { weighting: o.weighting } : {}),
    }),
    readResult,
  );
  if (!read.ok) return read;
  return { ok: true as const, reply: { ...read.reply, comparison: isObj(reply) ? readComparison(reply.comparison) : [], potency: isObj(reply) ? readPotency(reply.potency) : undefined } };
}
export type NonlinearReply = Extract<ReturnType<typeof readNonlinearReply>, { ok: true }>['reply'];
