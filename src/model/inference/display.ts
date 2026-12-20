import type { Analysis, StarsConvention } from '../types';

/** The asterisk conventions offered in Options, with how each is written. */
export const STARS_INFO: Record<StarsConvention, { label: string }> = {
  four: { label: '* ≤ 0.05, ** ≤ 0.01, *** ≤ 0.001, **** ≤ 0.0001' },
  three: { label: '* ≤ 0.05, ** ≤ 0.01, *** ≤ 0.001' },
  none: { label: 'No asterisks' },
};
export const STARS_CONVENTIONS = Object.keys(STARS_INFO) as StarsConvention[];
export const isStarsConvention = (v: unknown): v is StarsConvention => STARS_CONVENTIONS.includes(v as StarsConvention);

/**
 * The asterisks of a P value by a convention: "ns" when it is above the first level, and "" when the convention is
 * none or the P value is not a number.
 */
export function stars(p: number, convention: StarsConvention = 'four'): string {
  if (convention === 'none' || Number.isNaN(p)) return '';
  // Both conventions count a P value equal to a level as below it, as the verdicts do (p ≤ α), so that p = 0.05 is never "ns" beside "significant".
  if (convention === 'three') return p <= 0.001 ? '***' : p <= 0.01 ? '**' : p <= 0.05 ? '*' : 'ns';
  return p <= 0.0001 ? '****' : p <= 0.001 ? '***' : p <= 0.01 ? '**' : p <= 0.05 ? '*' : 'ns';
}

/** The asterisks of an analysis: its own choice, else the default of the Settings (three levels unless changed there). */
export const starsOf = (analysis: Pick<Analysis, 'stars'>, defaults: { statsStars: StarsConvention }): StarsConvention => analysis.stars ?? defaults.statsStars;

/** The significant digits of an analysis: its own choice, else the default of the Settings. */
export const precisionOf = (analysis: Pick<Analysis, 'precision'>, defaults: { statsPrecision: number }): number => analysis.precision ?? defaults.statsPrecision;

/** Whether the normality test starts on: on for a test (one-sample, two groups, three or more), off for descriptive statistics. */
const normalityStart = (kind: Analysis['kind']): boolean => kind === 'onesample' || kind === 'twogroup' || kind === 'multigroup';

/** Whether the normality test is asked for: the analysis's own choice, else the start for its kind. */
export const normalityOf = (analysis: Pick<Analysis, 'kind' | 'normality'>): boolean => analysis.normality ?? normalityStart(analysis.kind);

/** Whether the lognormality test (Shapiro-Wilk of the logarithms) is asked for: the analysis's own choice, else off for every kind. */
export const lognormalityOf = (analysis: Pick<Analysis, 'lognormality'>): boolean => analysis.lognormality ?? false;

/**
 * The choices of an Options window as a change of the analysis: a choice equal to the default (the Settings for the
 * asterisks and the precision, the start of its kind for the normality tests) is not kept (undefined), so the analysis goes on following it; a
 * different one is kept as its own.
 */
export function displayPatch(
  choice: { normality: boolean; lognormality: boolean; stars: StarsConvention; precision: number },
  kind: Analysis['kind'],
  defaults: { statsStars: StarsConvention; statsPrecision: number },
): Pick<Analysis, 'normality' | 'lognormality' | 'stars' | 'precision'> {
  return {
    normality: choice.normality === normalityStart(kind) ? undefined : choice.normality,
    lognormality: choice.lognormality ? true : undefined,
    stars: choice.stars === defaults.statsStars ? undefined : choice.stars,
    precision: choice.precision === defaults.statsPrecision ? undefined : choice.precision,
  };
}
