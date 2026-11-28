import type { Id, StarsConvention } from '../types';
import type { Sheet, SheetRow } from '../project/resultSheet';
import { PROCEDURE_INFO } from './oneSample';
import { stars } from './display';
import { ALPHA, blankRow, exact, fineDigits, fmt, n, pCell, PRECISION_DEFAULT, pText, pUsed, pct, SIDE_WORDS, span, spanExact } from './report';
import { normalityNote, normalityRows } from './normality';
import { b, buildInterpretation, r, type Interpretation, type Rich } from './methods';
import type { GroupResult, OneSampleReply } from './oneSampleReply';

/** The results of a one-sample test as R sent them, as a sheet and as a paragraph to read. */




/** The results sheet: one column for each group of the run, one row for each number. */
export function oneSampleSheet(reply: OneSampleReply, labels: Record<Id, string>, counts: Record<Id, { missing: number; excluded: number }> = {}, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const t = reply.procedure === 'one_sample_t';
  const gs = reply.results;
  const level = reply.options.level;
  const row = (key: string, label: string, cell: (g: GroupResult) => string, full: (g: GroupResult) => string = cell, more: Partial<SheetRow> = {}): SheetRow => ({
    key,
    label,
    cells: gs.map((g) => cell(g)),
    exact: gs.map((g) => full(g)),
    ...more,
  });
  const gap = (key: string): SheetRow => blankRow(key, gs.length);
  const holm = reply.options.adjust === 'holm';
  const rows: SheetRow[] = [
    row('n', 'Number of values', (g) => String(g.n)),
    row('left', 'Left out: empty, excluded', (g) => `${counts[g.id]?.missing ?? 0}, ${counts[g.id]?.excluded ?? 0}`),
    ...(t ? [] : [row('zeros', 'Equal to the test value', (g) => String(g.zeros ?? 0))]),
    row('mu', 'Test value', () => fmt(reply.options.mu, 15), () => String(reply.options.mu)),
    gap('g1'),
    row('mean', 'Mean', (g) => n(g.describe.mean, precision), (g) => exact(g.describe.mean)),
    row('sd', 'SD', (g) => n(g.describe.sd, precision), (g) => exact(g.describe.sd)),
    ...(t ? [row('sem', 'SEM', (g) => n(g.estimate?.se, precision), (g) => exact(g.estimate?.se))] : []),
    row('median', 'Median', (g) => n(g.describe.median, precision), (g) => exact(g.describe.median)),
    ...(t
      ? [row('ci', `${pct(level)} CI of the mean`, (g) => span(g.estimate?.interval, precision), (g) => spanExact(g.estimate?.interval))]
      : [
          row('est', 'Pseudo-median (Hodges-Lehmann)', (g) => n(g.estimate?.value, precision), (g) => exact(g.estimate?.value)),
          row('ci', `${pct(level)} CI of the pseudo-median`, (g) => span(g.estimate?.interval, precision), (g) => spanExact(g.estimate?.interval)),
        ]),
    gap('g2'),
    row('stat', t ? 't' : 'V', (g) => n(g.statistic?.value, precision), (g) => exact(g.statistic?.value)),
    ...(t ? [row('df', 'df', (g) => n(g.statistic?.df[0], precision), (g) => exact(g.statistic?.df[0]))] : []),
    row('p', `P value (${SIDE_WORDS[reply.options.sides]})`, (g) => (g.p ? pCell(g.p.raw.value) : ''), (g) => exact(g.p?.raw)),
    ...(holm ? [row('padj', 'P value, Holm-adjusted', (g) => (g.p?.adjusted ? pCell(g.p.adjusted.value) : ''), (g) => exact(g.p?.adjusted))] : []),
    ...(convention === 'none' ? [] : [row('stars', `P value summary${holm ? ' (adjusted)' : ''}`, (g) => (g.p ? stars(pUsed(g), convention) : ''))]),
    ...(t ? [] : [row('calc', 'Calculation of P', (g) => g.p?.calculation ?? '')]),
    gap('g3'),
    ...(t
      ? [
          row('d', "Cohen's d", (g) => n(g.effect?.value, precision), (g) => exact(g.effect?.value)),
          row('magnitude', 'Magnitude of d', (g) => g.effect?.magnitude ?? ''),
        ]
      : [row('r', 'Rank-biserial r', (g) => n(g.effect?.value, precision), (g) => exact(g.effect?.value))]),
    ...(reply.options.normality ? [gap('g4'), ...normalityRows(gs, 'normality', convention, precision), gap('g5'), ...normalityRows(gs, 'lognormality', convention, precision)] : []),
  ];
  // The notes (notesOf) are listed under the sheet: a cell of the sheet does not wrap, and a note is a sentence.
  return {
    corner: PROCEDURE_INFO[reply.procedure].label,
    columns: gs.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })),
    rows,
  };
}

/** What R said about a group besides its numbers: why there is no result, what was done with values equal to the test value, and R's warnings. */
export function notesOf(g: GroupResult): string[] {
  return [
    ...(g.unavailable ? [`No test: ${g.unavailable}.`] : []),
    ...(g.zeros && g.zerosHandling ? [`${g.zeros} value${g.zeros === 1 ? '' : 's'} equal to the test value: ${g.zerosHandling}.`] : []),
    ...g.warnings.map((w) => `R: ${w}.`),
    ...(g.normality?.unavailable ? [`No Shapiro-Wilk test: ${g.normality.unavailable}.`] : []),
    ...(g.normality?.warnings ?? []).map((w) => `R (Shapiro-Wilk): ${w}.`),
    ...(g.lognormality?.unavailable && g.lognormality.unavailable !== g.normality?.unavailable ? [`No lognormality test: ${g.lognormality.unavailable}.`] : []),
    ...(g.lognormality?.warnings ?? []).map((w) => `R (lognormality): ${w}.`),
  ];
}


const sidesWords = (sides: 'two' | 'less' | 'greater', centre: string, m: string) => (sides === 'two' ? 'two-sided' : `one-sided (alternative: the ${centre} is ${sides === 'less' ? 'below' : 'above'} ${m})`);

/** How the centre compared with the test value, in words: significant or not (the adjusted p-value when there is one). */
const relationWords = (sides: 'two' | 'less' | 'greater', significant: boolean) =>
  sides === 'two' ? (significant ? 'different from' : 'not statistically significantly different from') : sides === 'less' ? (significant ? 'less than' : 'not less than') : significant ? 'greater than' : 'not greater than';

/**
 * The interpretation of a one-sample test. Results: a heading and an item for each column, in the style of a report
 * ("the mean was greater than the test value of 3.5 (M = 4.5, SD = 0.7), t(30) = 8.01, p < .001, d = 1.44"), with the names
 * of the columns and the test value in bold. Methods: the test, its options (in bold), the adjustment, the Shapiro-Wilk
 * diagnostic and the software, with numbered citations.
 */
export function interpretation(reply: OneSampleReply, labels: Record<Id, string>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const fine = (v: number) => fmt(v, fineDigits(precision));
  const t = reply.procedure === 'one_sample_t';
  const { mu, sides, level } = reply.options;
  const gs = reply.results;
  const tested = gs.filter((g) => !g.unavailable && g.p);
  const many = gs.length > 1;
  const name = (g: { id: string }) => labels[g.id] ?? g.id;
  const m = fmt(mu, 15);
  const centre = t ? 'mean' : 'location';

  const items: Rich[] = [];
  for (const g of gs) {
    if (g.unavailable || !g.p || !g.statistic || !g.estimate) {
      items.push(r`${b(name(g))} (n = ${g.n}): no test, because ${g.unavailable ?? 'R gave no result'}.`);
      continue;
    }
    const e = g.estimate;
    const p = g.p;
    const relation = relationWords(sides, pUsed(g) <= ALPHA);
    // The p-value, then in one bracket how it was calculated (Wilcoxon) and the adjusted p-value.
    const pNotes = [...(t ? [] : [p.calculation]), ...(p.adjusted ? [`Holm-adjusted ${pText(p.adjusted.value)}`] : [])];
    const pWords = `${pText(p.raw.value)}${pNotes.length > 0 ? ` (${pNotes.join('; ')})` : ''}`;
    const ci = `${pct(level)} CI [${F(e.interval[0].value)}, ${F(e.interval[1].value)}]`;
    if (t) {
      const d = g.effect ? `, d = ${fine(g.effect.value.value)}` : '';
      items.push(r`${b(name(g))} (n = ${g.n}): the mean was ${relation} the test value of ${b(m)} (M = ${F(e.value.value)}, SD = ${F(g.describe.sd.value)}, ${ci}), t(${F(g.statistic.df[0]?.value ?? NaN)}) = ${fmt(g.statistic.value.value, 3)}, ${pWords}${d}.`);
    } else {
      const zeros = g.zeros ? `; ${g.zeros} value${g.zeros === 1 ? '' : 's'} equal to ${m}, ${g.zerosHandling ?? 'left out'}` : '';
      const rb = g.effect ? `, r = ${fine(g.effect.value.value)}` : '';
      items.push(r`${b(name(g))} (n = ${g.n}${zeros}): the location was ${relation} the test value of ${b(m)} (pseudo-median = ${F(e.value.value)}, ${ci}), V = ${F(g.statistic.value.value)}, ${pWords}${rb}.`);
    }
  }
  const methods: Rich[] = [];
  methods.push(
    t
      ? r`The mean of ${many ? 'each column' : 'the column'} was compared with the test value of ${b(m)} using a ${b(sidesWords(sides, centre, m))} one-sample t test, with ${b(pct(level))} confidence intervals. Cohen's d was calculated as the difference between the mean and the test value divided by the standard deviation.`
      : r`The location of ${many ? 'each column' : 'the column'} was compared with the test value of ${b(m)} using a ${b(sidesWords(sides, centre, m))} Wilcoxon signed-rank test, with the pseudo-median (the Hodges-Lehmann estimator) and its ${b(pct(level))} confidence interval; the p-value is exact under 50 values and the normal approximation with a continuity correction from 50 values. The rank-biserial correlation r was calculated as (R+ - R-) / (R+ + R-) from the ranks used.`,
  );
  if (reply.options.adjust === 'holm' && tested.length > 1) {
    methods.push(r`The p-values were adjusted for the ${tested.length} columns tested by ${b("Holm's method")}, which controls the family-wise error rate, and the verdicts use the adjusted p-values.`);
  } else if (tested.length > 1) {
    methods.push([`The p-values were not adjusted for testing ${tested.length} columns.`]);
  }

  return buildInterpretation({ heading: t ? 'One-sample t test' : 'Wilcoxon signed-rank test', items: items.map((item, i) => [...item, ...normalityNote(gs[i], precision)]), tested: gs, methods, software: reply.provenance, usesRstatix: true });
}
