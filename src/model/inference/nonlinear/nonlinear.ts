import type { Analysis, DataTable, NonlinearModel, NonlinearTest, ParameterConstraint } from '../../types';
import { regressionInput, type RegressionInput } from '../regression';
import { STATS_PROTOCOL } from '../rReply';
import { normalWeighting } from '../models/weighting';

/**
 * The input of a nonlinear regression of an XY table, and the request sent to R (protocol 1, procedure "nonlinear"): the pairs are those of
 * the linear regression (the Y of each series on the X column; a row with X or Y empty or excluded is left out; replicates are pooled), and
 * the curve, the scale of X and the ECx are the settings. A table that holds means and spreads, and a date, time or duration X, are refused
 * with a reason, never guessed.
 */

export const DEFAULT_NONLINEAR_TEST: NonlinearTest = { model: 'dr4', xScale: 'conc' };

/** The curves: what each is about (a card of the Options window) and its equation. */
export const NONLINEAR_INFO: Record<NonlinearModel, { label: string; about: string; equation: string; doseResponse: boolean }> = {
  dr4: {
    label: 'Dose-response, four parameters',
    about: 'A sigmoid curve with a bottom, a top, the EC50 (the concentration halfway between them) and a Hill slope: for the response to a drug, or to an inhibitor (a negative slope)',
    equation: 'Y = Bottom + (Top - Bottom) / (1 + (EC50 / X)^HillSlope)',
    doseResponse: true,
  },
  dr3: {
    label: 'Dose-response, three parameters (Hill slope 1)',
    about: 'The same curve with the Hill slope fixed at 1, or at -1 when the response falls with the dose (chosen by the trend of the data): fewer parameters, for few points',
    equation: 'Y = Bottom + (Top - Bottom) / (1 + EC50 / X)',
    doseResponse: true,
  },
  hyperbola: {
    label: 'Hyperbola (one-site binding, Michaelis-Menten)',
    about: 'A curve that rises towards a maximum: Bmax (Vmax) and the Kd (Km), the X at half of it; X from 0 up',
    equation: 'Y = Bmax * X / (Kd + X)',
    doseResponse: false,
  },
  expDecay: {
    label: 'Exponential decay (one phase)',
    about: 'A fall from Y0 to a plateau at the rate K, with its half-life',
    equation: 'Y = Plateau + (Y0 - Plateau) * exp(-K * X)',
    doseResponse: false,
  },
  expGrowth: {
    label: 'Exponential growth',
    about: 'A rise from Y0 at the rate K, with its doubling time (the Y values must be above 0 to start the fit)',
    equation: 'Y = Y0 * exp(K * X)',
    doseResponse: false,
  },
};

/** The settings of a nonlinear regression, with the defaults where it has none (an analysis of another kind has none). */
export const nonlinearTestOf = (analysis: Pick<Analysis, 'nonlinear'>): NonlinearTest => ({ ...DEFAULT_NONLINEAR_TEST, ...analysis.nonlinear });

export interface NonlinearInput extends RegressionInput {
  /** The table is the same as for a linear regression; the reason it is refused is worded for the curve. */
}

export function nonlinearInput(table: DataTable): NonlinearInput {
  const input = regressionInput(table);
  return { ...input, refusal: input.refusal === null ? null : input.refusal.replace('A linear regression needs', 'A nonlinear regression needs').replace('fit a line to', 'fit a curve to') };
}

/** The parameters a curve fits, by the key the server uses, with their names (the EC50 is the LogEC50 when X is the logarithm of the concentration). */
export function nonlinearParameters(model: NonlinearModel, xScale: NonlinearTest['xScale']): Array<{ key: string; name: string }> {
  const ec50 = NONLINEAR_INFO[model].doseResponse && xScale === 'log10' ? { key: 'logec50', name: 'LogEC50' } : { key: 'ec50', name: 'EC50' };
  switch (model) {
    case 'dr4': return [{ key: 'bottom', name: 'Bottom' }, { key: 'top', name: 'Top' }, ec50, { key: 'hill', name: 'HillSlope' }];
    case 'dr3': return [{ key: 'bottom', name: 'Bottom' }, { key: 'top', name: 'Top' }, ec50];
    case 'hyperbola': return [{ key: 'bmax', name: 'Bmax (Vmax)' }, { key: 'kd', name: 'Kd (Km)' }];
    case 'expDecay': return [{ key: 'y0', name: 'Y0' }, { key: 'plateau', name: 'Plateau' }, { key: 'k', name: 'K' }];
    case 'expGrowth': return [{ key: 'y0', name: 'Y0' }, { key: 'k', name: 'K' }];
  }
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * The constraints as they are kept: only the parameters this curve has (on the scale of X it is fitted on), only finite numbers, a fixed value alone (a parameter
 * is fixed or bounded, not both), nothing for a parameter with no constraint. Undefined when none is left. A bound that makes no sense (lower not below upper, a
 * concentration fixed at 0 or less) is kept: the server refuses it with its reason, and the Options window says so before it is asked.
 */
export function normalConstraints(test: Pick<NonlinearTest, 'model' | 'xScale' | 'constraints'>): Record<string, ParameterConstraint> | undefined {
  if (!test.constraints) return undefined;
  const out: Record<string, ParameterConstraint> = {};
  for (const { key } of nonlinearParameters(test.model, test.xScale)) {
    const c = test.constraints[key];
    if (!c) continue;
    const kept: ParameterConstraint = finite(c.fixed) ? { fixed: c.fixed } : { ...(finite(c.lower) ? { lower: c.lower } : {}), ...(finite(c.upper) ? { upper: c.upper } : {}) };
    if (Object.keys(kept).length > 0) out[key] = kept;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Why the constraints cannot be used, in words (the server's own refusals), or null when they can. */
export function constraintsProblem(test: Pick<NonlinearTest, 'model' | 'xScale' | 'constraints'>): string | null {
  const parameters = nonlinearParameters(test.model, test.xScale);
  const c = normalConstraints(test) ?? {};
  for (const { key, name } of parameters) {
    const v = c[key];
    if (!v) continue;
    if (v.lower !== undefined && v.upper !== undefined && !(v.lower < v.upper)) return `The lower bound of ${name} must be below its upper bound.`;
    if (key === 'ec50' || key === 'kd') {
      if (v.fixed !== undefined && !(v.fixed > 0)) return `${name} is a concentration: it must be fixed above 0.`;
      if (v.upper !== undefined && !(v.upper > 0)) return `The upper bound of ${name} must be above 0.`;
    }
  }
  if (parameters.every(({ key }) => c[key]?.fixed !== undefined)) return 'At least one parameter must be left free.';
  return null;
}

/** The curve to compare with (contract 41), or undefined when there is none or it is the curve fitted. */
export const comparedCurve = (test: Pick<NonlinearTest, 'model' | 'compareWith'>): NonlinearModel | undefined =>
  test.compareWith !== undefined && test.compareWith !== test.model && Object.prototype.hasOwnProperty.call(NONLINEAR_INFO, test.compareWith) ? test.compareWith : undefined;

/** The request of protocol 1 (null when the table is refused). The scale of X matters when either curve is a dose-response curve. */
export function nonlinearRequest(test: NonlinearTest, level: number, input: NonlinearInput) {
  if (input.refusal) return null;
  const dose = NONLINEAR_INFO[test.model].doseResponse;
  const other = comparedCurve(test);
  const scaled = dose || (other !== undefined && NONLINEAR_INFO[other].doseResponse);
  const constraints = normalConstraints({ ...test, xScale: dose ? test.xScale : 'conc' });
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'nonlinear' as const,
    options: { level, model: test.model, xScale: scaled ? test.xScale : ('conc' as const), ...(dose && test.ecx !== undefined ? { ecx: test.ecx } : {}), ...(other ? { compareWith: { model: other } } : {}), ...(constraints ? { constraints } : {}), ...(test.profile === true ? { profile: true } : {}), ...(normalWeighting(test.weighting) ? { weighting: normalWeighting(test.weighting) } : {}) },
    input: { design: 'xy' as const, series: input.series.map((s) => ({ id: s.id, x: s.x, y: s.y })) },
  };
}
export type NonlinearRequest = NonNullable<ReturnType<typeof nonlinearRequest>>;
