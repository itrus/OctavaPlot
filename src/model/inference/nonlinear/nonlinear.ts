import type { Analysis, DataTable, NonlinearModel, NonlinearTest, ParameterConstraint } from '../../types';
import { regressionInput, type RegressionInput } from '../regression';
import { STATS_PROTOCOL } from '../rReply';
import { normalWeighting } from '../models/weighting';
import { normalIrlsMax, normalRout } from '../rout/rout';
import { normalUnknowns } from '../unknowns/unknowns';
import { potencyFor } from '../potency/potency';
import { normalArea } from '../area/area';
import { normalQuantities } from '../quantities/quantities';
import { normalNlBootstrap } from '../bootstrap/bootstrap';

/**
 * The input of a nonlinear regression of an XY table, and the request sent to R (protocol 1, procedure "nonlinear"): the pairs are those of
 * the linear regression (the Y of each series on the X column; a row with X or Y empty or excluded is left out; replicates are pooled), and
 * the curve, the scale of X and the ECx are the settings. A table that holds means and spreads, and a date, time or duration X, are refused
 * with a reason, never guessed.
 */

export const DEFAULT_NONLINEAR_TEST: NonlinearTest = { model: 'dr4', xScale: 'conc' };

/** What a curve the user makes now starts with: the robust fit (contract 95). Settings with none (an older file) stay least squares. */
export const NEW_NONLINEAR_TEST: NonlinearTest = { ...DEFAULT_NONLINEAR_TEST, irls: true };

/** The settings of the robust fit alone: the curve, the scale of X, the ECx and the constraints go with it, nothing that needs a standard error. */
export const irlsNonlinear = (t: NonlinearTest): NonlinearTest => ({ model: t.model, xScale: t.xScale, ...(t.logX ? { logX: true as const } : {}), ...(t.ecx !== undefined ? { ecx: t.ecx } : {}), ...(t.constraints ? { constraints: t.constraints } : {}), irls: true, ...(normalIrlsMax(t.irlsMax) !== undefined ? { irlsMax: t.irlsMax } : {}) });

/** The curves: what each is about (a card of the Options window) and its equation. */
export const NONLINEAR_INFO: Record<NonlinearModel, { label: string; about: string; equation: string; doseResponse: boolean }> = {
  dr4: {
    label: 'Dose-response, 4PL (4 parameters)',
    about: 'A sigmoid curve with a bottom, a top, the EC50 (the concentration halfway between them) and a Hill slope: for the response to a drug, or to an inhibitor (a negative slope)',
    equation: 'Y = Bottom + (Top - Bottom) / (1 + (EC50 / X)^HillSlope)',
    doseResponse: true,
  },
  dr3: {
    label: 'Dose-response, 3PL (3 parameters, Hill slope 1)',
    about: 'The same curve with the Hill slope fixed at 1, or at -1 when the response falls with the dose (chosen by the trend of the data): fewer parameters, for few points',
    equation: 'Y = Bottom + (Top - Bottom) / (1 + EC50 / X)',
    doseResponse: true,
  },
  dr5: {
    label: 'Dose-response, 5PL (5 parameters)',
    about: 'The sigmoid curve with an asymmetry S as well, for a curve whose two bends differ (S = 1 is the 4PL curve). EC50 is still the concentration halfway between Bottom and Top. Needs many doses that reach both plateaus',
    equation: 'Y = Bottom + (Top - Bottom) / (1 + (2^(1/S) - 1) * (EC50 / X)^HillSlope)^S',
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
  logistic: {
    label: 'Logistic growth (sigmoid)',
    about: 'An S-shaped rise (or fall, with a negative scale) to an asymptote, Xmid being the X at half of it: growth curves, with no baseline',
    equation: 'Y = Asymptote / (1 + exp((Xmid - X) / Scale))',
    doseResponse: false,
  },
  gompertz: {
    label: 'Gompertz growth',
    about: 'An asymmetric S-shaped rise to an asymptote, the fastest growth at the X of the inflection (Xi), at 1/e of the asymptote',
    equation: 'Y = Asymptote * exp(-exp(-K * (X - Xi)))',
    doseResponse: false,
  },
  gaussian: {
    label: 'Gaussian peak',
    about: 'A bell-shaped peak with its height (amplitude), position (mean) and width (SD), and the full width at half maximum; no baseline, so subtract one first',
    equation: 'Y = Amplitude * exp(-(X - Mean)^2 / (2 * SD^2))',
    doseResponse: false,
  },
  substrate: {
    label: 'Substrate inhibition',
    about: 'A hyperbola that falls again at high X: Vmax, Km, the inhibition constant Ki and the X of the highest Y; X from 0 up',
    equation: 'Y = Vmax * X / (Km + X * (1 + X / Ki))',
    doseResponse: false,
  },
  weibull: {
    label: 'Weibull growth',
    about: 'A rise from Asymptote - Drop at X = 0 to the asymptote, steeper or flatter than an exponential by the power; X from 0 up',
    equation: 'Y = Asymptote - Drop * exp(-exp(Lrc) * X^Pwr)',
    doseResponse: false,
  },
  twoPhase: {
    label: 'Two-phase decay',
    about: 'A fall in two phases, a fast and a slow one, to a plateau; the fast rate is the slow rate plus dK (above 0), so the phases are not swapped. Gives both rates, half-lives and the percent fast. A rise to a plateau is the one-phase association: use the exponential decay (the same equation, K above 0)',
    equation: 'Y = Plateau + SpanFast * exp(-(Kslow + dK) * X) + SpanSlow * exp(-Kslow * X)',
    doseResponse: false,
  },
  twoSite: {
    label: 'Two-site binding',
    about: 'Two hyperbolas added: a high-affinity site (Bmax1, Kd1) and a lower-affinity one (Bmax2, Kd2 = Kd1 + dKd, dKd above 0); gives Kd2 and the total Bmax. Needs many points over a wide range of X; X from 0 up',
    equation: 'Y = Bmax1 * X / (Kd1 + X) + Bmax2 * X / (Kd1 + dKd + X)',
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
    case 'dr5': return [{ key: 'bottom', name: 'Bottom' }, { key: 'top', name: 'Top' }, ec50, { key: 'hill', name: 'HillSlope' }, { key: 'sym', name: 'Asymmetry (S)' }];
    case 'hyperbola': return [{ key: 'bmax', name: 'Bmax (Vmax)' }, { key: 'kd', name: 'Kd (Km)' }];
    case 'expDecay': return [{ key: 'y0', name: 'Y0' }, { key: 'plateau', name: 'Plateau' }, { key: 'k', name: 'K' }];
    case 'expGrowth': return [{ key: 'y0', name: 'Y0' }, { key: 'k', name: 'K' }];
    case 'logistic': return [{ key: 'asym', name: 'Asymptote' }, { key: 'xmid', name: 'Xmid' }, { key: 'scal', name: 'Scale' }];
    case 'gompertz': return [{ key: 'asym', name: 'Asymptote' }, { key: 'k', name: 'K' }, { key: 'xi', name: 'Xi (inflection X)' }];
    case 'gaussian': return [{ key: 'amp', name: 'Amplitude' }, { key: 'mu', name: 'Mean' }, { key: 'sdev', name: 'SD' }];
    case 'substrate': return [{ key: 'vmax', name: 'Vmax' }, { key: 'km', name: 'Km' }, { key: 'ki', name: 'Ki (inhibition)' }];
    case 'weibull': return [{ key: 'asym', name: 'Asymptote' }, { key: 'drop', name: 'Drop' }, { key: 'lrc', name: 'Lrc (log rate)' }, { key: 'pwr', name: 'Pwr' }];
    case 'twoPhase': return [{ key: 'plateau', name: 'Plateau' }, { key: 'afast', name: 'Span fast' }, { key: 'aslow', name: 'Span slow' }, { key: 'kslow', name: 'K slow' }, { key: 'dk', name: 'K fast - K slow' }];
    case 'twoSite': return [{ key: 'bmax1', name: 'Bmax1 (high affinity)' }, { key: 'kd1', name: 'Kd1 (high affinity)' }, { key: 'bmax2', name: 'Bmax2' }, { key: 'dkd', name: 'Kd2 - Kd1' }];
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
    if (key === 'ec50' || key === 'kd' || key === 'km' || key === 'ki' || key === 'sym') {
      if (v.fixed !== undefined && !(v.fixed > 0)) return key === 'sym' ? `${name} must be fixed above 0.` : `${name} is a concentration: it must be fixed above 0.`;
      if (v.upper !== undefined && !(v.upper > 0)) return `The upper bound of ${name} must be above 0.`;
    }
  }
  if (parameters.every(({ key }) => c[key]?.fixed !== undefined)) return 'At least one parameter must be left free.';
  return null;
}

/** The curve to compare with (contract 41), or undefined when there is none or it is the curve fitted. */
export const comparedCurve = (test: Pick<NonlinearTest, 'model' | 'compareWith'> & Partial<Pick<NonlinearTest, 'weighting' | 'logX'>>): NonlinearModel | undefined =>
  test.weighting !== 'power' && test.compareWith !== undefined && test.compareWith !== test.model && Object.prototype.hasOwnProperty.call(NONLINEAR_INFO, test.compareWith)
    // With log10 of X taken by the app, a curve that is not a dose-response curve would be fitted to the logarithms: not offered.
    && (test.logX !== true || !NONLINEAR_INFO[test.model].doseResponse || NONLINEAR_INFO[test.compareWith].doseResponse) ? test.compareWith : undefined;

/** Whether the app takes log10 of the X column itself before the fit: a dose-response curve with a log X asked for. The other curves are the same fit on either axis. */
export const logTransforms = (test: Pick<NonlinearTest, 'model' | 'logX'>): boolean => test.logX === true && NONLINEAR_INFO[test.model].doseResponse;

/** The pairs sent to R: as they are, or with log10 of X, where a row with X of 0 or less has none and is left out (and a series with no row left). */
export function fittedSeries(test: Pick<NonlinearTest, 'model' | 'logX'>, input: NonlinearInput): Array<{ id: string; x: number[]; y: number[] }> {
  const points = fittedPoints(test, input);
  return logTransforms(test) ? points.map((s) => ({ ...s, x: s.x.map(Math.log10) })) : points;
}

/** The same pairs with X as the table has it, in the order R counts them. */
function fittedPoints(test: Pick<NonlinearTest, 'model' | 'logX'>, input: NonlinearInput): Array<{ id: string; x: number[]; y: number[] }> {
  return fittedInput(test, input).series.map((s) => ({ id: s.id, x: s.x, y: s.y }));
}

/** The table as R sees it, so that a position in its reply is a position here: with a log X asked for, without the rows that have no logarithm. */
export function fittedInput(test: Pick<NonlinearTest, 'model' | 'logX'>, input: NonlinearInput): NonlinearInput {
  if (!logTransforms(test)) return input;
  const series = input.series
    .map((s) => ({ ...s, x: s.x.filter((v) => v > 0), y: s.y.filter((_, i) => s.x[i] > 0) }))
    .filter((s) => s.x.length > 0);
  return { ...input, series };
}

/** The request of protocol 1 (null when the table is refused). The scale of X matters when either curve is a dose-response curve. */
export function nonlinearRequest(test: NonlinearTest, level: number, input: NonlinearInput) {
  if (input.refusal) return null;
  if (test.irls) test = irlsNonlinear(test);
  const dose = NONLINEAR_INFO[test.model].doseResponse;
  const other = comparedCurve(test);
  const scaled = dose || (other !== undefined && NONLINEAR_INFO[other].doseResponse);
  const constraints = normalConstraints({ ...test, xScale: dose ? test.xScale : 'conc' });
  const potency = dose && test.model !== 'dr5' && !constraints && !normalWeighting(test.weighting) ? potencyFor(test.potency, input.series.map((s) => s.id)) : undefined;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'nonlinear' as const,
    options: { level, model: test.model, xScale: scaled ? test.xScale : ('conc' as const), ...(dose && test.ecx !== undefined ? { ecx: test.ecx } : {}), ...(other ? { compareWith: { model: other } } : {}), ...(constraints ? { constraints } : {}), ...(test.profile === true ? { profile: true } : {}), ...(test.irls ? { irls: true as const } : {}), ...(test.irls && test.irlsMax !== undefined ? { irlsMax: test.irlsMax } : {}), ...(!normalWeighting(test.weighting) && normalRout(test.rout) !== undefined ? { rout: normalRout(test.rout) } : {}), ...(normalWeighting(test.weighting) ? { weighting: normalWeighting(test.weighting) } : {}), ...(!normalWeighting(test.weighting) && normalUnknowns(test.unknowns) ? { unknowns: normalUnknowns(test.unknowns) } : {}), ...(potency ? { potency } : {}), ...(normalArea(test.area) ? { area: normalArea(test.area) } : {}), ...(normalQuantities(test.quantities) ? { quantities: normalQuantities(test.quantities) } : {}), ...(normalNlBootstrap(test.bootstrap) !== undefined && normalWeighting(test.weighting) !== 'power' ? { bootstrap: normalNlBootstrap(test.bootstrap) } : {}), ...(normalUnknowns(test.predict) ? { predict: normalUnknowns(test.predict) } : {}) },
    input: { design: 'xy' as const, series: fittedSeries(test, input) },
  };
}
export type NonlinearRequest = NonNullable<ReturnType<typeof nonlinearRequest>>;
