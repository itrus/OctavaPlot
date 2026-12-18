/**
 * The summary shown over the sheet of results, in plain words: what was analysed, a conclusion for each result, and the checks
 * of the conditions of the test. A check never blocks a test: it says whether its condition seems to hold and, when it may
 * not, what to use instead. A result that is not significant never says that the groups are the same: it says that the data
 * don't show a difference, and how large one could be (its confidence interval).
 */
import type { TestSides } from '../../types';
import { b, type Interpretation, type Rich } from '../methods';
import { ALPHA, fmt, pct, pText } from '../report';
import type { NormalityResult, RInterval, RNum } from '../rReply';

/** A condition of the test: whether it seems to hold, and the sentence that says so (and what to use when it may not). */
export interface Check {
  ok: boolean;
  /** What the condition is and how it was checked: "Normality (Shapiro-Wilk)". */
  label: string;
  text: string;
}

/** The conclusion of one result; the label names it when there are several (a comparison, a column). */
export interface Conclusion {
  label?: string;
  text: string;
}

export interface ResultSummary {
  /** Which data the result covers and how they were compared, and what was left out. */
  analysed: string;
  conclusions: Conclusion[];
  checks: Check[];
}

/** A sentence that starts with words of the summary ("the differences …") gets its capital; one that starts with a name keeps the name as it is. */
export const capital = (s: string): string => (s.startsWith('the ') ? `The ${s.slice(4)}` : s);

/** "A", "A and B", "A, B and C". */
export const listWords = (names: readonly string[]): string =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** The p-value in words, adjusted when there is an adjusted one ("adjusted p = .012"). */
export const pWords = (p: { raw: RNum; adjusted?: RNum }): string => (p.adjusted ? `adjusted ${pText(p.adjusted.value)}` : pText(p.raw.value));

/** The p-value that decides: the adjusted one when there is one. */
const pDecides = (p: { raw: RNum; adjusted?: RNum }): number => p.adjusted?.value ?? p.raw.value;

/** Where an interval puts a quantity: "anywhere from 1.2 to 3.4", or "at least 1.2" / "at most 3.4" for a one-sided bound; '' when it says nothing. */
export function rangeWords(i: RInterval, digits: number): string {
  const [lo, hi] = [i[0].value, i[1].value];
  if (Number.isNaN(lo) || Number.isNaN(hi) || (lo === -Infinity && hi === Infinity)) return '';
  if (lo === -Infinity) return `at most ${fmt(hi, digits)}`;
  if (hi === Infinity) return `at least ${fmt(lo, digits)}`;
  return `anywhere from ${fmt(lo, digits)} to ${fmt(hi, digits)}`;
}

/** One comparison (or a value against a test value) and the words to state its conclusion. */
export interface Contrast {
  /** What a two-sided test looks for, as a noun phrase: "a difference between the means of A and B". */
  difference: string;
  /** What a one-sided test looks for, as clauses: "the mean of A is greater than that of B". */
  greater: string;
  less: string;
  /** The estimate and its direction: "the difference of the means (A − B)". */
  quantity: string;
  /** The estimate with its interval, when R gave one. */
  estimate?: { value: RNum; interval: RInterval; level: number };
  /** What a significant two-sided result means in direction, by the sign of the estimate against `none`. */
  direction?: { none: number; above: string; below: string };
  /** What a result that is not significant does not prove ("there is none" by default). */
  notProven?: string;
  p: { raw: RNum; adjusted?: RNum };
  sides: TestSides;
  digits: number;
}

/**
 * The conclusion of a comparison in plain words. Significant: what the data show, which way, and the estimate with its interval.
 * Not significant: that the data don't show it, that this doesn't prove there is none, and how large it could be (the interval).
 */
export function contrastConclusion(c: Contrast): string {
  const claim = c.sides === 'two' ? c.difference : `that ${c.sides === 'greater' ? c.greater : c.less}`;
  const p = pDecides(c.p);
  if (Number.isNaN(p)) return `R gave no p-value, so the data can't say whether there is ${c.sides === 'two' ? c.difference : `evidence ${claim}`}.`;
  const e = c.estimate;
  const range = e ? rangeWords(e.interval, c.digits) : '';
  const ci = e ? `${pct(e.level)} CI` : '';
  if (p <= ALPHA) {
    const v = e?.value.value;
    const way = c.sides === 'two' && c.direction && v !== undefined && Number.isFinite(v) && v !== c.direction.none ? `: ${v > c.direction.none ? c.direction.above : c.direction.below}` : '';
    const estimate = e && Number.isFinite(e.value.value) ? `${way ? '; ' : ': '}${c.quantity} is ${fmt(e.value.value, c.digits)}${range ? ` (${ci}: ${range.replace(/^anywhere /, '')})` : ''}` : '';
    return `The data show ${claim} (${pWords(c.p)})${way}${estimate}.`;
  }
  const notProven = c.notProven ?? (c.sides === 'two' ? 'there is none' : 'the opposite');
  return `The data don't show ${claim} (${pWords(c.p)}). That doesn't prove ${notProven}${range ? `: ${c.quantity} could be ${range} (${ci})` : ''}.`;
}

/** The sentence added to a check that flags a departure: how much the test can be trusted to flag one. */
const SMALL_LARGE = 'A small sample seldom shows a departure, and a large one shows even a trivial one.';

/**
 * The check of normality of the sets the test assumes normal, from their Shapiro-Wilk tests: one check for all of them, which
 * names those that may not be normal and the test that doesn't assume it. Null when none was tested.
 */
export function normalityCheck(sets: ReadonlyArray<{ name: string; normality?: NormalityResult }>, instead: string): Check | null {
  const tested = sets.flatMap((s) => (s.normality && !s.normality.unavailable && s.normality.p && Number.isFinite(s.normality.p.value) ? [{ name: s.name, p: s.normality.p.value }] : []));
  if (tested.length === 0) return null;
  const label = 'Normality (Shapiro-Wilk)';
  const flagged = tested.filter((s) => s.p <= ALPHA);
  if (flagged.length === 0) {
    const smallest = Math.min(...tested.map((s) => s.p));
    return {
      ok: true,
      label,
      text: tested.length === 1
        ? `Nothing suggests that ${tested[0].name} is not normal (${pText(tested[0].p)}).`
        : `Nothing suggests that any of ${listWords(tested.map((s) => s.name))} is not normal (smallest ${pText(smallest)}).`,
    };
  }
  return {
    ok: false,
    label,
    text: `${capital(listWords(flagged.map((s) => `${s.name} (${pText(s.p)})`)))} may not be normal. ${instead} doesn't assume it. ${SMALL_LARGE}`,
  };
}

/**
 * The check of equal SDs from Levene's test. When the test used does not assume them equal the check holds whatever Levene says;
 * when it does and they may differ, it names the test that doesn't assume it. Null without a p-value.
 */
export function equalSdCheck(c: { p?: RNum; of: string; assumed: boolean; used: string; instead: string }): Check | null {
  if (!c.p || !Number.isFinite(c.p.value)) return null;
  const label = 'Equal SDs (Levene)';
  const p = c.p.value;
  if (!c.assumed) {
    return { ok: true, label, text: p <= ALPHA ? `The SDs of ${c.of} may differ (${pText(p)}), and ${c.used} doesn't assume they are equal.` : `Nothing suggests that the SDs of ${c.of} differ (${pText(p)}); ${c.used} doesn't assume they are equal anyway.` };
  }
  return p <= ALPHA
    ? { ok: false, label, text: `The SDs of ${c.of} may differ (${pText(p)}). ${c.instead} doesn't assume they are equal.` }
    : { ok: true, label, text: `Nothing suggests that the SDs of ${c.of} differ (${pText(p)}).` };
}

/** "A (n = 8)". */
export const named = (name: string, n: number): string => `${name} (n = ${n})`;

/** What was left out of a set, in words ("2 missing and 1 excluded"), or ''. */
export function leftOutWords(missing = 0, excluded = 0): string {
  const parts = [...(missing > 0 ? [`${missing} missing`] : []), ...(excluded > 0 ? [`${excluded} excluded`] : [])];
  return parts.join(' and ');
}

/** The summary as the first blocks of the Interpretation, so that Copy, export and the pages of a layout have it too. */
export function withSummary(i: Interpretation, s: ResultSummary | null): Interpretation {
  if (!s) return i;
  const conclusions: Rich[] = s.conclusions.map((c) => (c.label ? [b(c.label), `: ${c.text}`] : [c.text]));
  const blocks = [
    { heading: [b('In plain words')] as Rich, items: [[`Analysed: ${s.analysed}`] as Rich, ...conclusions] },
    ...(s.checks.length > 0 ? [{ heading: [b('Conditions')] as Rich, items: s.checks.map((c): Rich => [b(c.label), `: ${c.ok ? '' : 'may not hold. '}${c.text}`]) }] : []),
  ];
  return { ...i, results: [...blocks, ...i.results] };
}

/** The fields of a view's content for a summary: the Interpretation with the summary first, and the summary for the Results tab. */
export const summarised = (interpretation: Interpretation, summary: ResultSummary | null) => ({ interpretation: withSummary(interpretation, summary), summary });
