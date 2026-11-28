import type { SheetRow } from '../project/resultSheet';
import type { RInterval, RNum } from './rReply';

/**
 * How every analysis calculated by R writes its numbers, for the sheet and for the Interpretation, so that a new test
 * looks like the others: the same number of significant digits (the precision of the Settings or of the analysis, 4 unless
 * changed), NA and ∞ in words, P values in
 * the sheet with 4 decimals and in a sentence in the style of a report (no zero before the point).
 */

/** The significant digits offered as the precision of the numbers shown. */
export const PRECISION_MIN = 2;
export const PRECISION_MAX = 10;
export const PRECISION_DEFAULT = 4;

/** Whether a value is a precision that can be chosen: a whole number of significant digits from the minimum to the maximum. */
export const isPrecision = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= PRECISION_MIN && v <= PRECISION_MAX;

/** The digits of the secondary numbers (W, effect sizes, skewness, kurtosis, CV): one fewer than the precision, at least 2. */
export const fineDigits = (precision: number): number => Math.max(2, precision - 1);

/** A number for the screen with that many significant digits; NA, ∞ and −∞ for the special values. */
export function fmt(v: number, digits = PRECISION_DEFAULT): string {
  if (Number.isNaN(v)) return 'NA';
  if (v === Infinity) return '∞';
  if (v === -Infinity) return '-∞';
  if (v === 0) return '0';
  return String(Number(v.toPrecision(digits)));
}
export const n = (x: RNum | undefined, digits = PRECISION_DEFAULT) => (x ? fmt(x.value, digits) : '');
export const exact = (x: RNum | undefined) => (x && Number.isFinite(x.value) ? String(x.value) : x ? fmt(x.value) : '');
export const span = (i: RInterval | undefined, digits = PRECISION_DEFAULT) => (i ? `${fmt(i[0].value, digits)} to ${fmt(i[1].value, digits)}` : '');
export const spanExact = (i: RInterval | undefined) => (i ? `${exact(i[0])} to ${exact(i[1])}` : '');
export const pct = (level: number) => `${Math.round(level * 1000) / 10}%`;

/** A P value for the sheet: 4 decimals, or "< 0.0001". */
export const pCell = (p: number): string => (Number.isNaN(p) ? 'NA' : p < 0.0001 ? '< 0.0001' : p.toFixed(4));
/** A P value for a sentence, as a report writes it (no zero before the point): "p = .009", "p < .001", "p > .999". */
export const pText = (p: number): string => (Number.isNaN(p) ? 'p not available' : p < 0.001 ? 'p < .001' : p > 0.999 ? 'p > .999' : `p = ${p.toFixed(3).replace(/^0/, '')}`);

/** The significance level the verdicts of the Interpretation and the summary of the sheet use. */
export const ALPHA = 0.05;

/** The P value a verdict uses: the adjusted one when there is one. */
export const pUsed = (g: { p?: { raw: RNum; adjusted?: RNum } }): number => g.p?.adjusted?.value ?? g.p?.raw.value ?? NaN;

/** The sides of a test as the sheet words them. */
export const SIDE_WORDS = { two: 'two-sided', less: 'one-sided, less', greater: 'one-sided, greater' } as const;

/** A blank row of a results sheet, one empty cell for each column (the gap between groups of rows). */
export const blankRow = (key: string, columns: number): SheetRow => ({ key, label: '', cells: Array.from({ length: columns }, () => ''), blank: true });
