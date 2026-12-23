import type { FitWeighting } from '../../types';
import { b, r, type Rich } from '../methods';

/**
 * Weights of a least-squares fit. Fixed (contract 45): each point counts 1/Y, 1/Y², 1/X or 1/X² of its own observed value, so that data whose scatter grows
 * with the value (most assays) do not let the high points decide the fit; the weights are those of the observed values, not refitted. Estimated (contract 68,
 * 'power'): the variance is σ² |fit|^(2θ), θ is estimated with the fit, and each point counts |fit|^(−2θ) of its own fitted value.
 */

/** The weights the server takes, with the words of the Options window. */
export const WEIGHTINGS: ReadonlyArray<{ value: FitWeighting; label: string; text: string; basis: 'x' | 'y' | 'fit' }> = [
  { value: '1/y', label: '1/Y', text: '1/Y', basis: 'y' },
  { value: '1/y2', label: '1/Y²', text: '1/Y²', basis: 'y' },
  { value: '1/x', label: '1/X', text: '1/X', basis: 'x' },
  { value: '1/x2', label: '1/X²', text: '1/X²', basis: 'x' },
  { value: 'power', label: 'a power of the fit, estimated', text: '|fit|^(−2θ)', basis: 'fit' },
];

export const isWeighting = (v: unknown): v is FitWeighting => WEIGHTINGS.some((w) => w.value === v);

/** The weights in words ("1/Y²"). */
export const weightingName = (w: FitWeighting): string => WEIGHTINGS.find((e) => e.value === w)?.text ?? w;

/** The weights of the settings, or undefined when they are not one the server takes. */
export const normalWeighting = (v: unknown): FitWeighting | undefined => (isWeighting(v) ? v : undefined);

/** The methods of a weighted fit, as a paragraph. */
export const weightingMethods = (weighting: FitWeighting): Rich => {
  if (weighting === 'power') {
    return r`The fit was ${b('weighted by an estimated power of the fitted value')}: the variance of a point is taken as σ²·|fit|^(2θ), the weights are |fit|^(−2θ), and ${b('θ is estimated from the data')} together with the fit (maximum likelihood, as nlme does with varPower on the fitted values: the fit is repeated with new weights until θ stops changing). θ = 0 is the unweighted fit, θ = 1 a spread in proportion to the value, θ = 0.5 a variance in proportion to it. The interval of θ is the profile likelihood and the test of θ = 0 compares the maximum-likelihood fits with and without the weights. The weights were scaled to a mean of 1, so the sums of squares and the residual standard error stay on the scale of Y; ${b('R²')}, the sums of squares, the F tests and the checks of the fit are those of the weighted fit, and the standard errors take θ as known (they do not allow for its being estimated). The variance of a new value in the prediction band is s² divided by its weight, that of the curve at that X.`;
  }
  const name = weightingName(weighting);
  const basis = WEIGHTINGS.find((e) => e.value === weighting)?.basis === 'y' ? 'Y' : 'X';
  return r`The fit was ${b('weighted')}: each point counted ${b(name)}, from its own observed ${basis} (every ${basis} must be above 0), so that points with a large ${basis} weigh less. The weights are fixed, not estimated, and were scaled to a mean of 1, so the sums of squares and the residual standard error stay on the scale of Y; the estimates and their standard errors do not depend on that scale. ${b('R²')}, the sums of squares, the F tests, the information criteria and the checks of the fit are those of the weighted fit (the residuals checked are sqrt(weight) × (Y − fit)), and the variance of a new value in the prediction band is s² divided by its weight (the weight of the X asked, or of the curve at that X, where it is above 0). The assumption of an equal spread is then that of the weighted residuals.`;
};

/** The choices of the Options windows: none, or one of the weights. */
export const WEIGHTING_CHOICES: ReadonlyArray<readonly ['none' | FitWeighting, string]> = [
  ['none', 'None (every point counts the same)'],
  ...WEIGHTINGS.map((w): readonly [FitWeighting, string] => [w.value, w.value === 'power' ? 'Weight by |fit|^(−2θ), θ estimated' : `Weight by ${w.label}`]),
];

/** What a choice of weights does, for the Options window. */
export const weightingAbout = (w: FitWeighting): string => {
  if (w === 'power') return 'The variance is taken as proportional to |fit|^(2θ) and θ is estimated from the data, so the weights follow the spread instead of a guess (nlme varPower, maximum likelihood). The fitted values must not be 0. Not with a comparison of models; the standard errors take θ as known.';
  const basis = WEIGHTINGS.find((e) => e.value === w)?.basis === 'y' ? 'Y' : 'X';
  return `Each point counts ${weightingName(w)} of its own ${basis}, so a large ${basis} weighs less: for data whose scatter grows with the value. Every ${basis} must be above 0. The weights are fixed (not estimated); the checks of the fit show whether they were right.`;
};
