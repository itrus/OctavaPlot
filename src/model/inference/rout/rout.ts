/**
 * Outliers of a curve or line removed by ROUT before the fit (contract 95; Motulsky and Brown 2006): a robust fit with Lorentzian weights, a test of the points
 * farthest from it with the false discovery rate Q, and least squares on the points kept. The setting (`rout`, of a linear or a nonlinear regression) is Q in percent.
 */
export const DEFAULT_ROUT_Q = 1;
export const MAX_ROUT_Q = 10;

/** The setting as it is kept: a percent above 0 and at most 10, or undefined. */
export const normalRout = (v: unknown): number | undefined => (typeof v === 'number' && v > 0 && v <= MAX_ROUT_Q ? v : undefined);
