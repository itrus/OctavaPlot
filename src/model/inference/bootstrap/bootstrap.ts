/**
 * The bootstrap intervals of a nonlinear fit (contract 82, plan item 2.2): the number of resamples of the pairs of points, kept in the settings of the nonlinear regression (`bootstrap`)
 * and typed in Options. R refits the curve to each resample and gives percentile and BCa intervals of every parameter and every own quantity.
 */
export const BOOTSTRAP_MIN = 200;
export const BOOTSTRAP_DEFAULT = 1000;
export const NL_BOOTSTRAP_MAX = 5000;

/** The check of a number of resamples: a whole number from 200 to `max` (each analysis has its own most), or undefined. Shared by the bootstraps of the nonlinear fit and of the agreement lines. */
export const resamplesUpTo = (max: number) => (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= BOOTSTRAP_MIN && v <= max ? v : undefined);

/** A number of resamples of a nonlinear fit: a whole number from 200 to 5000. */
export const normalNlBootstrap = resamplesUpTo(NL_BOOTSTRAP_MAX);
