import type { Analysis, DataTable, NonlinearModel, NonlinearTest } from '../../types';
import { regressionInput, type RegressionInput } from '../regression';
import { STATS_PROTOCOL } from '../rReply';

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

/** The request of protocol 1 (null when the table is refused). */
export function nonlinearRequest(test: NonlinearTest, level: number, input: NonlinearInput) {
  if (input.refusal) return null;
  const dose = NONLINEAR_INFO[test.model].doseResponse;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'nonlinear' as const,
    options: { level, model: test.model, xScale: dose ? test.xScale : ('conc' as const), ...(dose && test.ecx !== undefined ? { ecx: test.ecx } : {}) },
    input: { design: 'xy' as const, series: input.series.map((s) => ({ id: s.id, x: s.x, y: s.y })) },
  };
}
export type NonlinearRequest = NonNullable<ReturnType<typeof nonlinearRequest>>;
