import type { Id, StarsConvention } from '../types';
import type { Sheet, SheetRow } from '../project/resultSheet';
import { PROCEDURE_INFO } from './oneSample';
import { ALPHA, ciText, effectText, fineDigits, fmt, n, exact, PRECISION_DEFAULT, pct, pRows, pSentence, pUsed, sheetRows, sidesPhrase, span, spanExact } from './report';
import { hasLognormality, normalityNote, normalityNotes, normalityRows } from './normality';
import { adjustmentMethods, b, buildInterpretation, r, type Interpretation, type Rich } from './methods';
import type { GroupResult, OneSampleReply } from './oneSampleReply';

/** The results of a one-sample test as R sent them, as a sheet and as a paragraph to read. */




/** The results sheet: one column for each group of the run, one row for each number. */
export function oneSampleSheet(reply: OneSampleReply, labels: Record<Id, string>, counts: Record<Id, { missing: number; excluded: number }> = {}, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const t = reply.procedure === 'one_sample_t';
  const sign = reply.procedure === 'sign_test';
  const gs = reply.results;
  const level = reply.options.level;
  const { row, gap } = sheetRows(gs);
  const adjust = reply.options.adjust;
  const rows: SheetRow[] = [
    row('n', 'Number of values', (g) => String(g.n)),
    row('left', 'Left out: empty, excluded', (g) => `${counts[g.id]?.missing ?? 0}, ${counts[g.id]?.excluded ?? 0}`),
    ...(t ? [] : [row('zeros', 'Equal to the test value', (g) => String(g.zeros ?? 0))]),
    ...(sign ? [row('above', 'Above the test value', (g) => String(g.signs?.above ?? '')), row('below', 'Below the test value', (g) => String(g.signs?.below ?? ''))] : []),
    row('mu', 'Test value', () => fmt(reply.options.mu, 15), () => String(reply.options.mu)),
    gap('g1'),
    row('mean', 'Mean', (g) => n(g.describe.mean, precision), (g) => exact(g.describe.mean)),
    row('sd', 'SD', (g) => n(g.describe.sd, precision), (g) => exact(g.describe.sd)),
    ...(t ? [row('sem', 'SEM', (g) => n(g.estimate?.se, precision), (g) => exact(g.estimate?.se))] : []),
    row('median', 'Median', (g) => n(g.describe.median, precision), (g) => exact(g.describe.median)),
    ...(t
      ? [row('ci', `${pct(level)} CI of the mean`, (g) => span(g.estimate?.interval, precision), (g) => spanExact(g.estimate?.interval))]
      : sign
        ? [row('ci', `${pct(level)} CI of the median`, (g) => span(g.estimate?.interval, precision), (g) => spanExact(g.estimate?.interval))]
        : [
          row('est', 'Pseudo-median (Hodges-Lehmann)', (g) => n(g.estimate?.value, precision), (g) => exact(g.estimate?.value)),
          row('ci', `${pct(level)} CI of the pseudo-median`, (g) => span(g.estimate?.interval, precision), (g) => spanExact(g.estimate?.interval)),
        ]),
    gap('g2'),
    row('stat', t ? 't' : sign ? 'S (values above the test value)' : 'V', (g) => n(g.statistic?.value, precision), (g) => exact(g.statistic?.value)),
    ...(t ? [row('df', 'df', (g) => n(g.statistic?.df[0], precision), (g) => exact(g.statistic?.df[0]))] : []),
    ...pRows(row, { sides: reply.options.sides, adjust, convention, calculation: !t }),
    gap('g3'),
    ...(t
      ? [
          row('d', "Cohen's d", (g) => n(g.effect?.value, precision), (g) => exact(g.effect?.value)),
          row('magnitude', 'Magnitude of d', (g) => g.effect?.magnitude ?? ''),
        ]
      : sign
        ? []
        : [row('r', 'Rank-biserial r', (g) => n(g.effect?.value, precision), (g) => exact(g.effect?.value))]),
    ...(reply.options.normality ? [gap('g4'), ...normalityRows(gs, 'normality', convention, precision)] : []),
    ...(hasLognormality(gs) ? [gap('g5'), ...normalityRows(gs, 'lognormality', convention, precision)] : []),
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
    ...normalityNotes(g),
  ];
}


/** How the centre compared with the test value, in words: significant or not (the adjusted p-value when there is one). */
const relationWords = (sides: 'two' | 'less' | 'greater', significant: boolean) =>
  sides === 'two' ? (significant ? 'different from' : 'not statistically significantly different from') : sides === 'less' ? (significant ? 'less than' : 'not statistically significantly less than') : significant ? 'greater than' : 'not statistically significantly greater than';

/**
 * The interpretation of a one-sample test. Results: a heading and an item for each column, in the style of a report
 * ("the mean was greater than the test value of 3.5 (M = 4.5, SD = 0.7), t(30) = 8.01, p < .001, d = 1.44"), with the names
 * of the columns and the test value in bold. Methods: the test, its options (in bold), the adjustment, the Shapiro-Wilk
 * diagnostic and the software, with numbered citations.
 */
export function interpretation(reply: OneSampleReply, labels: Record<Id, string>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const t = reply.procedure === 'one_sample_t';
  const sign = reply.procedure === 'sign_test';
  const { mu, sides, level } = reply.options;
  const gs = reply.results;
  const tested = gs.filter((g) => !g.unavailable && g.p);
  const many = gs.length > 1;
  const name = (g: { id: string }) => labels[g.id] ?? g.id;
  const m = fmt(mu, 15);
  const centre = t ? 'mean' : sign ? 'median' : 'location';

  const items: Rich[] = [];
  for (const g of gs) {
    if (g.unavailable || !g.p || !g.statistic || !g.estimate) {
      items.push(r`${b(name(g))} (n = ${g.n}): no test, because ${g.unavailable ?? 'R gave no result'}.`);
      continue;
    }
    const e = g.estimate;
    const p = g.p;
    const relation = relationWords(sides, pUsed(g) <= ALPHA);
    const pWords = pSentence(p, !t && !sign, reply.options.adjust);
    const ci = ciText(level, e.interval, precision);
    if (t) {
      const d = effectText(g.effect, 'd', fineDigits(precision));
      items.push(r`${b(name(g))} (n = ${g.n}): the mean was ${relation} the test value of ${b(m)} (M = ${F(e.value.value)}, SD = ${F(g.describe.sd.value)}, ${ci}), t${g.statistic.df[0] ? `(${F(g.statistic.df[0].value)})` : ''} = ${F(g.statistic.value.value)}, ${pWords}${d}.`);
    } else if (sign) {
      const above = g.signs?.above ?? 0;
      const used = above + (g.signs?.below ?? 0);
      const zeros = g.zeros ? `; ${g.zeros} value${g.zeros === 1 ? '' : 's'} equal to ${m}, ${g.zerosHandling ?? 'left out'}` : '';
      items.push(r`${b(name(g))} (n = ${g.n}${zeros}): the median was ${relation} the test value of ${b(m)} (median = ${F(e.value.value)}, ${ci}), ${above} of ${used} values above it, S = ${F(g.statistic.value.value)}, ${pWords}.`);
    } else {
      const zeros = g.zeros ? `; ${g.zeros} value${g.zeros === 1 ? '' : 's'} equal to ${m}, ${g.zerosHandling ?? 'left out'}` : '';
      const rb = effectText(g.effect, 'r', fineDigits(precision));
      items.push(r`${b(name(g))} (n = ${g.n}${zeros}): the location was ${relation} the test value of ${b(m)} (pseudo-median = ${F(e.value.value)}, ${ci}), V = ${F(g.statistic.value.value)}, ${pWords}${rb}.`);
    }
  }
  const methods: Rich[] = [];
  methods.push(
    t
      ? r`The mean of ${many ? 'each column' : 'the column'} was compared with the test value of ${b(m)} using a ${b(sidesPhrase(sides, `the ${centre}`, m))} one-sample t test, with ${b(pct(level))} confidence intervals. Cohen's d was calculated as the difference between the mean and the test value divided by the standard deviation.`
      : sign
        ? r`The median of ${many ? 'each column' : 'the column'} was compared with the test value of ${b(m)} using a ${b(sidesPhrase(sides, `the ${centre}`, m))} ${b('sign test')}: an exact binomial test of how many values are above the test value, which makes no assumption about the shape of the distribution; values equal to the test value are left out. The median is given with its ${b(pct(level))} confidence interval from the order statistics (its level is at least the one asked for).`
      : r`The location of ${many ? 'each column' : 'the column'} was compared with the test value of ${b(m)} using a ${b(sidesPhrase(sides, `the ${centre}`, m))} Wilcoxon signed-rank test, with the pseudo-median (the Hodges-Lehmann estimator) and its ${b(pct(level))} confidence interval; the p-value is exact under 50 values and the normal approximation with a continuity correction from 50 values. The rank-biserial correlation r was calculated as (R+ - R-) / (R+ + R-) from the ranks used.`,
  );
  methods.push(...adjustmentMethods(reply.options.adjust, tested.length, 'column'));

  return buildInterpretation({ heading: t ? 'One-sample t test' : sign ? 'Sign test' : 'Wilcoxon signed-rank test', items: items.map((item, i) => [...item, ...normalityNote(gs[i], precision)]), tested: gs, methods, software: reply.provenance, usesRstatix: true });
}
