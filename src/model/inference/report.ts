import type { SheetRow } from '../project/resultSheet';
import type { PAdjust, StarsConvention, TestSides } from '../types';
import { ADJUST_INFO } from './pvalues/adjust';
import { stars } from './display';
import type { RInterval, RNum } from './rReply';

/**
 * How every analysis calculated by R writes its numbers, for the sheet and for the Interpretation, so that a new test
 * looks like the others: the same number of significant digits (the precision of the Settings or of the analysis, 4 unless
 * changed), NA and ∞ in words, P values in
 * the sheet with 4 decimals and in a sentence in the style of a report (no zero before the point).
 */

/** A number of a reply as a percentage (a proportion times 100), with its reason when it has none. */
export const times100 = (x: RNum): RNum => ({ ...x, value: x.value * 100 });
export const times100Interval = (i: RInterval): RInterval => [times100(i[0]), times100(i[1])];

/** One line under the results of an analysis: what R said or what the browser left out, with the place it is about (the name of a column, or a heading). */
export interface ResultNote {
  id: string;
  label: string;
  text: string;
}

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
/** A confidence level in percent, as precise as it was typed (99.99 stays 99.99; rounding to one decimal made it 100). */
export const levelPercent = (level: number): number => Number((level * 100).toPrecision(12));
export const pct = (level: number) => `${levelPercent(level)}%`;
/** A proportion of a count in percent, to one decimal (66.7%): a rate, not a level typed by the user. */
export const ratePct = (x: number) => `${Math.round(x * 1000) / 10}%`;

/** The significance level the verdicts of the Interpretation and the summary of the sheet use. */
export const ALPHA = 0.05;

/**
 * The decimals of a P value: `fewest`, or more when rounding to them would write α for a P value that is not α, or carry it across α
 * (0.0496 is not written .050 beside "significant", nor 0.0504 beside "not significant"); at most 6.
 */
function pDecimals(p: number, fewest: number): number {
  let d = fewest;
  for (; d < 6; d++) {
    const shown = Number(p.toFixed(d));
    if ((shown <= ALPHA) === (p <= ALPHA) && (shown !== ALPHA || p === ALPHA)) break;
  }
  return d;
}

/** A P value for the sheet: 4 decimals (more next to 0.05, see pDecimals), or "< 0.0001". */
export const pCell = (p: number): string => (Number.isNaN(p) ? 'NA' : p < 0.0001 ? '< 0.0001' : p.toFixed(pDecimals(p, 4)));
/** A P value for a sentence, as a report writes it (no zero before the point): "p = .009", "p < .001", "p > .999"; more decimals next to .05. */
export const pText = (p: number): string => (Number.isNaN(p) ? 'p not available' : p < 0.001 ? 'p < .001' : p > 0.999 ? 'p > .999' : `p = ${p.toFixed(pDecimals(p, 3)).replace(/^0/, '')}`);

/** The P value that decides a verdict (and is shown beside it): the adjusted one when there is one. */
export const decidingP = (p: { raw: RNum; adjusted?: RNum } | undefined): RNum | undefined => p?.adjusted ?? p?.raw;
/** The P value a verdict uses, as a number (NaN when there is none). */
export const pUsed = (g: { p?: { raw: RNum; adjusted?: RNum } }): number => decidingP(g.p)?.value ?? NaN;

/** The sides of a test as the sheet words them. */
const SIDE_WORDS = { two: 'two-sided', less: 'one-sided, less', greater: 'one-sided, greater' } as const;

/** A blank row of a results sheet, one empty cell for each column (the gap between groups of rows). */
export const blankRow = (key: string, columns: number): SheetRow => ({ key, label: '', cells: Array.from({ length: columns }, () => ''), blank: true });

/** A row of a results sheet: the cell of each column (the screen) and its exact value (the copy). */
export type RowFn<T> = (key: string, label: string, cell: (g: T) => string, full?: (g: T) => string, more?: Partial<SheetRow>) => SheetRow;

/** The row and gap builders of a sheet with one column for each of `items`. */
export function sheetRows<T>(items: readonly T[]): { row: RowFn<T>; gap: (key: string) => SheetRow } {
  return {
    row: (key, label, cell, full = cell, more = {}) => ({ key, label, cells: items.map((g) => cell(g)), exact: items.map((g) => full(g)), ...more }),
    gap: (key) => blankRow(key, items.length),
  };
}

/**
 * The rows of the fitted parameters by statistic: the values of all of them first, then all their standard errors, all their intervals and so on.
 * Each block is one parameter: the row of its value, then its other rows, labelled with what they are (the label that heads their group).
 */
export function byStatistic(blocks: ReadonlyArray<readonly SheetRow[]>, columns: number): SheetRow[] {
  if (blocks.length === 0) return [];
  const statistics = [...new Set(blocks.flatMap((block) => block.slice(1).map((row) => row.label)))];
  return [
    blankRow('g-par', columns),
    ...blocks.map((block) => block[0]),
    ...statistics.flatMap((statistic, i) => [
      blankRow(`g-stat${i}`, columns),
      { key: `stat${i}`, label: statistic, cells: Array.from({ length: columns }, () => '') },
      ...blocks.flatMap((block) => block.slice(1).filter((row) => row.label === statistic).map((row) => ({ ...row, label: block[0].label, indent: true }))),
    ]),
  ];
}

/** The rows of the P value of every test: raw, Holm-adjusted when asked, the asterisks, and how a Wilcoxon p was calculated. */
export function pRows<T extends { p?: { raw: RNum; adjusted?: RNum; calculation: string } }>(
  row: RowFn<T>,
  o: { sides: TestSides; adjust: PAdjust; convention: StarsConvention; calculation: boolean },
): SheetRow[] {
  return [
    row('p', `P value (${SIDE_WORDS[o.sides]})`, (g) => (g.p ? pCell(g.p.raw.value) : ''), (g) => exact(g.p?.raw)),
    ...(o.adjust !== 'none' ? [row('padj', `P value, ${ADJUST_INFO[o.adjust].short}-adjusted`, (g) => (g.p?.adjusted ? pCell(g.p.adjusted.value) : ''), (g) => exact(g.p?.adjusted))] : []),
    ...(o.convention === 'none' ? [] : [row('stars', `P value summary${o.adjust !== 'none' ? ' (adjusted)' : ''}`, (g) => (g.p ? stars(pUsed(g), o.convention) : ''))]),
    ...(o.calculation ? [row('calc', 'Calculation of P', (g) => g.p?.calculation ?? '')] : []),
  ];
}

/** The p-value of a bullet: then in one bracket how it was calculated (Wilcoxon) and the adjusted p-value. */
export function pSentence(p: { raw: RNum; adjusted?: RNum; calculation: string }, withCalculation: boolean, adjust: PAdjust = 'holm'): string {
  const notes = [...(withCalculation ? [p.calculation] : []), ...(p.adjusted ? [`${ADJUST_INFO[adjust === 'none' ? 'holm' : adjust].short}-adjusted ${pText(p.adjusted.value)}`] : [])];
  return `${pText(p.raw.value)}${notes.length > 0 ? ` (${notes.join('; ')})` : ''}`;
}

/** The statistic of an overall test as a sentence writes it, with a comma after it ("chi-squared(2) = 5.12, "); '' when the test has none. */
export const statText = (s: { name: string; value: RNum; df: RNum[] } | undefined, digits: number): string =>
  s ? `${s.name}(${s.df.map((x) => fmt(x.value, digits)).join(', ')}) = ${fmt(s.value.value, digits)}, ` : '';

/** The interval of a bullet: "95% CI [a, b]". */
export const ciText = (level: number, interval: RInterval, digits: number): string => `${pct(level)} CI [${fmt(interval[0].value, digits)}, ${fmt(interval[1].value, digits)}]`;

/** The effect size of a bullet: ", d = 1.44", or nothing when R gave none or it is not a number (a SD of 0). */
export const effectText = (effect: { value: RNum } | undefined, label: string, digits: number): string =>
  effect && Number.isFinite(effect.value.value) ? `, ${label} = ${fmt(effect.value.value, digits)}` : '';

/** The sides of a test in the methods: "two-sided" or "one-sided (alternative: the mean is below 3.5)". */
export const sidesPhrase = (sides: TestSides, subject: string, reference: string): string =>
  sides === 'two' ? 'two-sided' : `one-sided (alternative: ${subject} is ${sides === 'less' ? 'below' : 'above'} ${reference})`;
