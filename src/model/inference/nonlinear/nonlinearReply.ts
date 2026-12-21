import type { NonlinearModel, NonlinearXScale } from '../../types';
import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';
import { readCoefficient, readCurve, type Coefficient, type LmCurve } from '../regressionReply';
import { readDiagnostics, type FitDiagnostics } from '../diagnostics/diagnosticsReply';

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
}

export interface NonlinearResult {
  id: string;
  /** The points fitted (those with an X the curve cannot take are left out: see `dropped`). */
  n: number;
  dropped: number;
  df?: number;
  model?: NonlinearModel;
  formula?: string;
  fixed: Fixed[];
  coefficients: Coefficient[];
  derived: Derived[];
  sumSq?: RNum;
  rSquared?: RNum;
  adjustedRSquared?: RNum;
  sigma?: RNum;
  curve?: LmCurve;
  /** The checks of the fit (contract 38; absent before). */
  diagnostics?: FitDiagnostics;
  unavailable?: string;
  unavailableCode?: 'too_few_points' | 'constant_x' | 'constant_y' | 'no_convergence' | 'error';
  warnings: string[];
  output: string;
}

/** The F test of one parameter (or all of them) being the same in all the series. */
interface ComparisonRow {
  parameter: string;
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
      return { name: str(f.name) ?? '', value: readNum(f.value, `${at}.fixed[${k}].value`), reason: str(f.reason) ?? '' };
    }),
    coefficients: list(g.coefficients).map((c, k) => readCoefficient(c, `${at}.coefficients[${k}]`)),
    derived: list(g.derived).map((d, k) => readDerived(d, `${at}.derived[${k}]`)),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  if (typeof g.df === 'number') out.df = g.df;
  const model = (['dr4', 'dr3', 'hyperbola', 'expDecay', 'expGrowth'] as const).find((m) => m === g.model);
  if (model) out.model = model;
  if (typeof g.formula === 'string') out.formula = g.formula;
  for (const k of ['sumSq', 'rSquared', 'adjustedRSquared', 'sigma'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (isObj(g.curve)) out.curve = readCurve(g.curve, `${at}.curve`);
  const diagnostics = readDiagnostics(g.diagnostics, `${at}.diagnostics`);
  if (diagnostics) out.diagnostics = diagnostics;
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_points', 'constant_x', 'constant_y', 'no_convergence', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

function readComparison(v: unknown): ComparisonRow[] {
  if (!isObj(v)) return [];
  return (Array.isArray(v.rows) ? v.rows : []).map((x, k): ComparisonRow => {
    const at = `comparison.rows[${k}]`;
    if (!isObj(x)) throw new ShapeError(at);
    const row: ComparisonRow = { parameter: need(str(x.parameter), `${at}.parameter`) };
    if (typeof x.unavailable === 'string') return { ...row, unavailable: x.unavailable };
    return { ...row, sumSqShared: readNum(x.sumSqShared, `${at}.sumSqShared`), sumSqSeparate: readNum(x.sumSqSeparate, `${at}.sumSqSeparate`), df1: need(num(x.df1), `${at}.df1`), df2: need(num(x.df2), `${at}.df2`), statistic: readNum(x.statistic, `${at}.statistic`), p: readNum(x.p, `${at}.p`) };
  });
}

const MODELS: readonly NonlinearModel[] = ['dr4', 'dr3', 'hyperbola', 'expDecay', 'expGrowth'];
const SCALES: readonly NonlinearXScale[] = ['conc', 'log10'];

/** The reply as typed values, or what about its shape this version cannot read. */
export function readNonlinearReply(reply: unknown) {
  const read = readTestReply(
    reply,
    ['nonlinear'] as const,
    (o): { level: number; model: NonlinearModel; xScale: NonlinearXScale; ecx?: number } => ({
      level: need(num(o.level), 'options.level'),
      model: need(MODELS.find((m) => m === o.model), 'options.model'),
      xScale: need(SCALES.find((s) => s === o.xScale), 'options.xScale'),
      ...(num(o.ecx) !== undefined ? { ecx: num(o.ecx) } : {}),
    }),
    readResult,
  );
  if (!read.ok) return read;
  return { ok: true as const, reply: { ...read.reply, comparison: isObj(reply) ? readComparison(reply.comparison) : [] } };
}
export type NonlinearReply = Extract<ReturnType<typeof readNonlinearReply>, { ok: true }>['reply'];
