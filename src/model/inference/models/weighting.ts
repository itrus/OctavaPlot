import type { FitWeighting } from '../../types';
import { b, r, type Rich } from '../methods';

/**
 * Fixed weights of a least-squares fit (contract 45): each point counts 1/Y, 1/Y², 1/X or 1/X² of its own observed value, so that data whose scatter grows
 * with the value (most assays) do not let the high points decide the fit. The weights are those of the observed values, not refitted.
 */

/** The weights the server takes, with the words of the Options window. */
export const WEIGHTINGS: ReadonlyArray<{ value: FitWeighting; label: string; text: string; basis: 'x' | 'y' }> = [
  { value: '1/y', label: '1/Y', text: '1/Y', basis: 'y' },
  { value: '1/y2', label: '1/Y²', text: '1/Y²', basis: 'y' },
  { value: '1/x', label: '1/X', text: '1/X', basis: 'x' },
  { value: '1/x2', label: '1/X²', text: '1/X²', basis: 'x' },
];

export const isWeighting = (v: unknown): v is FitWeighting => WEIGHTINGS.some((w) => w.value === v);

/** The weights in words ("1/Y²"). */
export const weightingName = (w: FitWeighting): string => WEIGHTINGS.find((e) => e.value === w)?.text ?? w;

/** The weights of the settings, or undefined when they are not one the server takes. */
export const normalWeighting = (v: unknown): FitWeighting | undefined => (isWeighting(v) ? v : undefined);

/** The methods of a weighted fit, as a paragraph. */
export const weightingMethods = (weighting: FitWeighting): Rich => {
  const name = weightingName(weighting);
  const basis = WEIGHTINGS.find((e) => e.value === weighting)?.basis === 'y' ? 'Y' : 'X';
  return r`The fit was ${b('weighted')}: each point counted ${b(name)}, from its own observed ${basis} (every ${basis} must be above 0), so that points with a large ${basis} weigh less. The weights are fixed, not estimated, and were scaled to a mean of 1, so the sums of squares and the residual standard error stay on the scale of Y; the estimates and their standard errors do not depend on that scale. ${b('R²')}, the sums of squares, the F tests, the information criteria and the checks of the fit are those of the weighted fit (the residuals checked are sqrt(weight) × (Y − fit)), and the variance of a new value in the prediction band is s² divided by its weight (the weight of the X asked, or of the curve at that X, where it is above 0). The assumption of an equal spread is then that of the weighted residuals.`;
};

/** The choices of the Options windows: none, or one of the weights. */
export const WEIGHTING_CHOICES: ReadonlyArray<readonly ['none' | FitWeighting, string]> = [
  ['none', 'None (every point counts the same)'],
  ...WEIGHTINGS.map((w): readonly [FitWeighting, string] => [w.value, `Weight by ${w.label}`]),
];

/** What a choice of weights does, for the Options window. */
export const weightingAbout = (w: FitWeighting): string => {
  const basis = WEIGHTINGS.find((e) => e.value === w)?.basis === 'y' ? 'Y' : 'X';
  return `Each point counts ${weightingName(w)} of its own ${basis}, so a large ${basis} weighs less: for data whose scatter grows with the value. Every ${basis} must be above 0. The weights are fixed (not estimated); the checks of the fit show whether they were right.`;
};
