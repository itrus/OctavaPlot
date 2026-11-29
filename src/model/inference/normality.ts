import type { SheetRow } from '../project/resultSheet';
import type { StarsConvention } from '../types';
import { stars } from './display';
import type { NormalityResult } from './rReply';
import type { Rich } from './methods';
import { exact, fineDigits, fmt, n, pCell, PRECISION_DEFAULT, pText } from './report';

/** The Shapiro-Wilk tests any analysis can add to its results when asked for: the rows of the sheet, a sentence for each column, and a sentence for the methods. */

/**
 * The rows of a Shapiro-Wilk test of each column (W, P value and, unless the convention is none, the asterisks): of the
 * values (`normality`) or of their logarithms (`lognormality`). A column without the test has empty cells.
 */
export function normalityRows(gs: ReadonlyArray<{ normality?: NormalityResult; lognormality?: NormalityResult }>, which: 'normality' | 'lognormality', convention: StarsConvention, precision = PRECISION_DEFAULT, tag: { label: string; key: string } = { label: '', key: '' }): SheetRow[] {
  const name = `${which === 'normality' ? 'Normality, Shapiro-Wilk' : 'Lognormality, Shapiro-Wilk'}`;
  const key = `${which === 'normality' ? 'sw' : 'lsw'}${tag.key}`;
  const of = (g: { normality?: NormalityResult; lognormality?: NormalityResult }) => g[which];
  const row = (k: string, label: string, cell: (t: NormalityResult | undefined) => string, full: (t: NormalityResult | undefined) => string = cell): SheetRow => ({ key: k, label, cells: gs.map((g) => cell(of(g))), exact: gs.map((g) => full(of(g))) });
  return [
    row(key, `${name} W${tag.label}`, (t) => n(t?.W, precision), (t) => exact(t?.W)),
    row(`${key}p`, `${name} P value${tag.label}`, (t) => (t?.p ? pCell(t.p.value) : ''), (t) => exact(t?.p)),
    ...(convention === 'none' ? [] : [row(`${key}s`, `${name} P value summary${tag.label}`, (t) => (t?.p ? stars(t.p.value, convention) : ''))]),
  ];
}

/**
 * The Shapiro-Wilk results of a column, as a sentence added to its bullet (so the results are one list): normality of the
 * values and lognormality of their logarithms. They report; they never choose the test. Empty when there is no result.
 */
export function normalityNote(g: { normality?: NormalityResult; lognormality?: NormalityResult }, precision = PRECISION_DEFAULT, who?: string): Rich {
  const part = (which: 'normality' | 'lognormality'): string[] => {
    const x = g[which];
    return x?.W && x.p ? [`${which} W = ${fmt(x.W.value, fineDigits(precision))}, ${pText(x.p.value)}`] : [];
  };
  const parts = [...part('normality'), ...part('lognormality')];
  if (parts.length === 0) return [];
  return who === undefined ? [` Shapiro-Wilk test: ${parts.join('; ')}.`] : [' Shapiro-Wilk test of ', { bold: who }, `: ${parts.join('; ')}.`];
}

/** Whether any column has a lognormality result or the reason for none: it is asked for on its own, apart from the normality test, so the rows of the sheet follow what came back. */
export const hasLognormality = (gs: ReadonlyArray<{ lognormality?: NormalityResult }>): boolean => gs.some((g) => g.lognormality !== undefined);

/** The sentence of the methods about the Shapiro-Wilk tests (of the values, of their logarithms, or both), or none when no column has a result. */
export function normalityMethods(gs: ReadonlyArray<{ normality?: NormalityResult; lognormality?: NormalityResult }>): string[] {
  const values = gs.some((g) => g.normality?.W);
  const logs = gs.some((g) => g.lognormality?.W);
  if (!values && !logs) return [];
  return [`The Shapiro-Wilk test was used as a normality diagnostic, on ${values && logs ? 'the values and on their logarithms (lognormality)' : values ? 'the values' : 'the logarithms of the values (lognormality)'}.`];
}

/** What R said about the Shapiro-Wilk tests of a column (or of `which`, "first group", "differences"), as notes under the sheet. */
export function normalityNotes(g: { normality?: NormalityResult; lognormality?: NormalityResult }, which?: string): string[] {
  const of = which === undefined ? '' : ` of the ${which}`;
  const by = which === undefined ? '' : `, ${which}`;
  return [
    ...(g.normality?.unavailable ? [`No Shapiro-Wilk test${of}: ${g.normality.unavailable}.`] : []),
    ...(g.normality?.warnings ?? []).map((w) => `R (Shapiro-Wilk${by}): ${w}.`),
    ...(g.lognormality?.unavailable && g.lognormality.unavailable !== g.normality?.unavailable ? [`No lognormality test${of}: ${g.lognormality.unavailable}.`] : []),
    ...(g.lognormality?.warnings ?? []).map((w) => `R (lognormality${by}): ${w}.`),
  ];
}
