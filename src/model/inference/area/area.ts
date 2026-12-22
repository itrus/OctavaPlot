/**
 * The area under the fitted curve (contract 51): the integral of the curve of a nonlinear regression between two values of X, kept in the settings of the nonlinear
 * regression (`area`) and typed in Options. X is the X of the fit: the log10 of the concentration when the dose-response curve is fitted on that scale.
 */
export interface AreaSetting {
  from: number;
  to: number;
}

/** The setting as it is kept: two finite numbers with `from` below `to`, or undefined. */
export function normalArea(a: unknown): AreaSetting | undefined {
  if (typeof a !== 'object' || a === null) return undefined;
  const { from, to } = a as { from?: unknown; to?: unknown };
  return typeof from === 'number' && typeof to === 'number' && Number.isFinite(from) && Number.isFinite(to) && from < to ? { from, to } : undefined;
}
