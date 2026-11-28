import type { Sheet, SheetRow } from '../project/resultSheet';
import type { Id, StarsConvention, TestSides } from '../types';
import { stars } from './display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from './methods';
import { normalityNote, normalityRows } from './normality';
import { ALPHA, blankRow, exact, fineDigits, fmt, n, pCell, PRECISION_DEFAULT, pct, pText, pUsed, SIDE_WORDS, span, spanExact } from './report';
import type { TwoGroupComparison } from './twoGroup';
import type { NormalityResult } from './rReply';
import type { ComparisonResult, TwoGroupReply } from './twoGroupReply';

/** The results of a test of two groups as R sent them, as a sheet and as a report to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;
/** What the browser left out of each comparison (by its ID), for the sheet. */
export type TwoGroupLeft = Record<string, Pick<TwoGroupComparison, 'a' | 'b' | 'pairsLeftOut'>>;

/** The name of a comparison, as the table's own names: "Drug 1 vs Drug 2". */
const compared = (g: ComparisonResult, labels: Labels) => `${labels[g.a.id] ?? g.a.id} vs ${labels[g.b.id] ?? g.b.id}`;

/** What the estimate is called in the sheet, by the test. */
const estimateLabel = (reply: TwoGroupReply): string =>
  reply.procedure === 'two_sample_t' ? (reply.options.paired ? 'Mean of the differences (first - second)' : 'Mean difference (first - second)') : reply.options.paired ? 'Pseudo-median of the differences (Hodges-Lehmann)' : 'Location shift (Hodges-Lehmann)';

/** The results sheet: one column for each comparison, one row for each number. */
export function twoGroupSheet(reply: TwoGroupReply, labels: Labels, left: TwoGroupLeft = {}, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const t = reply.procedure === 'two_sample_t';
  const paired = reply.options.paired;
  const gs = reply.results;
  const level = reply.options.level;
  const holm = reply.options.adjust === 'holm';
  const hedges = reply.options.hedges;
  const row = (key: string, label: string, cell: (g: ComparisonResult) => string, full: (g: ComparisonResult) => string = cell, more: Partial<SheetRow> = {}): SheetRow => ({
    key,
    label,
    cells: gs.map((g) => cell(g)),
    exact: gs.map((g) => full(g)),
    ...more,
  });
  const gap = (key: string): SheetRow => blankRow(key, gs.length);
  const side = (w: 'a' | 'b') => (g: ComparisonResult) => g[w];
  const both = (key: string, label: string, pick: (s: ComparisonResult['a']) => string, pickExact: (s: ComparisonResult['a']) => string = pick): SheetRow[] => [
    row(`${key}1`, `${label}, first group`, (g) => pick(side('a')(g)), (g) => pickExact(side('a')(g))),
    row(`${key}2`, `${label}, second group`, (g) => pick(side('b')(g)), (g) => pickExact(side('b')(g))),
  ];
  const rows: SheetRow[] = [
    row('first', 'First group', (g) => labels[g.a.id] ?? g.a.id),
    row('second', 'Second group', (g) => labels[g.b.id] ?? g.b.id),
    ...(paired
      ? [row('n', 'Number of pairs', (g) => String(g.a.n)), row('left', 'Pairs left out: an empty or excluded value', (g) => String(left[g.id]?.pairsLeftOut ?? 0))]
      : [
          ...both('n', 'Number of values', (s) => String(s.n)),
          row('left', 'Left out: empty, excluded (first; second)', (g) => `${left[g.id]?.a.missing ?? 0}, ${left[g.id]?.a.excluded ?? 0}; ${left[g.id]?.b.missing ?? 0}, ${left[g.id]?.b.excluded ?? 0}`),
        ]),
    gap('g1'),
    ...both('mean', 'Mean', (s) => n(s.describe.mean, precision), (s) => exact(s.describe.mean)),
    ...both('sd', 'SD', (s) => n(s.describe.sd, precision), (s) => exact(s.describe.sd)),
    ...both('median', 'Median', (s) => n(s.describe.median, precision), (s) => exact(s.describe.median)),
    gap('g2'),
    row('est', estimateLabel(reply), (g) => n(g.estimate?.value, precision), (g) => exact(g.estimate?.value)),
    ...(t ? [row('se', 'SE of the difference', (g) => n(g.estimate?.se, precision), (g) => exact(g.estimate?.se))] : []),
    row('ci', `${pct(level)} CI of the ${t ? 'difference' : 'estimate'}`, (g) => span(g.estimate?.interval, precision), (g) => spanExact(g.estimate?.interval)),
    ...(t && !paired
      ? [
          gap('gl'),
          row('levF', "Levene's test, F", (g) => n(g.levene?.statistic, precision), (g) => exact(g.levene?.statistic)),
          row('levdf', "Levene's test, df", (g) => (g.levene && g.levene.df.length === 2 ? `${n(g.levene.df[0], precision)}, ${n(g.levene.df[1], precision)}` : '')),
          row('levp', "Levene's test, P value", (g) => (g.levene?.p ? pCell(g.levene.p.value) : ''), (g) => exact(g.levene?.p)),
          row('used', 't test used', (g) => (g.variances === 'student' ? "Student's (equal variances)" : g.variances === 'welch' ? "Welch's" : '')),
        ]
      : []),
    gap('g3'),
    row('stat', t ? 't' : paired ? 'V' : 'W', (g) => n(g.statistic?.value, precision), (g) => exact(g.statistic?.value)),
    ...(t ? [row('df', 'df', (g) => n(g.statistic?.df[0], precision), (g) => exact(g.statistic?.df[0]))] : []),
    row('p', `P value (${SIDE_WORDS[reply.options.sides]})`, (g) => (g.p ? pCell(g.p.raw.value) : ''), (g) => exact(g.p?.raw)),
    ...(holm ? [row('padj', 'P value, Holm-adjusted', (g) => (g.p?.adjusted ? pCell(g.p.adjusted.value) : ''), (g) => exact(g.p?.adjusted))] : []),
    ...(convention === 'none' ? [] : [row('stars', `P value summary${holm ? ' (adjusted)' : ''}`, (g) => (g.p ? stars(pUsed(g), convention) : ''))]),
    ...(t ? [] : [row('calc', 'Calculation of P', (g) => g.p?.calculation ?? '')]),
    gap('g4'),
    ...(t
      ? [
          row('d', hedges ? "Hedges' g" : "Cohen's d", (g) => n(g.effect?.value, precision), (g) => exact(g.effect?.value)),
          row('dci', `${pct(level)} CI of ${hedges ? 'g' : 'd'}`, (g) => span(g.effect?.interval, precision), (g) => spanExact(g.effect?.interval)),
          row('magnitude', `Magnitude of ${hedges ? 'g' : 'd'}`, (g) => g.effect?.magnitude ?? ''),
        ]
      : [row('r', 'Rank-biserial r', (g) => n(g.effect?.value, precision), (g) => exact(g.effect?.value))]),
  ];
  if (reply.options.normality) {
    rows.push(gap('g5'));
    if (paired) {
      rows.push(...normalityRows(gs.map((g) => g.differences ?? {}), 'normality', convention, precision, { label: ' (differences)', key: 'd' }));
    } else {
      rows.push(
        ...normalityRows(gs.map((g) => g.a), 'normality', convention, precision, { label: ' (first group)', key: '1' }),
        ...normalityRows(gs.map((g) => g.b), 'normality', convention, precision, { label: ' (second group)', key: '2' }),
        gap('g6'),
        ...normalityRows(gs.map((g) => g.a), 'lognormality', convention, precision, { label: ' (first group)', key: '1' }),
        ...normalityRows(gs.map((g) => g.b), 'lognormality', convention, precision, { label: ' (second group)', key: '2' }),
      );
    }
  }
  return { corner: reply.procedure === 'two_sample_t' ? 't test of two groups' : 'Wilcoxon test of two groups', columns: gs.map((g) => ({ id: g.id, label: compared(g, labels) })), rows };
}

/** What R said about a comparison besides its numbers: why there is no result, what was done with differences equal to 0, and R's warnings. */
export function twoGroupNotes(g: ComparisonResult): string[] {
  return [
    ...(g.unavailable ? [`No test: ${g.unavailable}.`] : []),
    ...(g.zeros && g.zerosHandling ? [`${g.zeros} difference${g.zeros === 1 ? '' : 's'} equal to 0: ${g.zerosHandling}.`] : []),
    ...g.warnings.map((w) => `R: ${w}.`),
    ...(['a', 'b'] as const).flatMap((w) => {
      const side = g[w];
      const which = w === 'a' ? 'first group' : 'second group';
      return [
        ...(side.normality?.unavailable ? [`No Shapiro-Wilk test of the ${which}: ${side.normality.unavailable}.`] : []),
        ...(side.normality?.warnings ?? []).map((x) => `R (Shapiro-Wilk, ${which}): ${x}.`),
      ];
    }),
    ...(g.differences?.normality?.unavailable ? [`No Shapiro-Wilk test of the differences: ${g.differences.normality.unavailable}.`] : []),
    ...(g.differences?.normality?.warnings ?? []).map((x) => `R (Shapiro-Wilk, differences): ${x}.`),
  ];
}

/** How the first group compared with the second, in words (the adjusted p-value decides when there is one). */
const relationWords = (sides: TestSides, significant: boolean, plural: string, singular: string) =>
  sides === 'two'
    ? significant ? `the ${plural} differed` : `the ${plural} did not differ statistically significantly`
    : `the ${singular} of the first group was ${significant ? '' : 'not '}${sides === 'less' ? 'less' : 'greater'} than that of the second`;

const sidesWords = (sides: TestSides) => (sides === 'two' ? 'two-sided' : `one-sided (alternative: the first group is ${sides === 'less' ? 'below' : 'above'} the second)`);

/**
 * The Interpretation of a test of two groups: a heading and a bullet for each comparison, in the style of a report ("A (M = 5.9,
 * SD = 0.8) vs. B (M = 4.9, SD = 0.6), n = 7 and 7: the means differed (…), t(11.07) = 2.45, p = .032, d = 1.31"), with the
 * names of the columns in bold; the methods (the test and its options in bold, Cohen's d or r, the adjustment, the Shapiro-Wilk
 * diagnostic, the software) and the references.
 */
export function twoGroupInterpretation(reply: TwoGroupReply, labels: Labels, heading: string, comparisons: 'pairs' | 'all', precision = PRECISION_DEFAULT): Interpretation {
  const t = reply.procedure === 'two_sample_t';
  const { sides, level, paired, variances, hedges } = reply.options;
  const gs = reply.results;
  const F = (v: number) => fmt(v, precision);
  const fine = (v: number) => fmt(v, fineDigits(precision));
  const [plural, singular] = t ? ['means', 'mean'] : ['locations', 'location'];
  const name = (id: string) => labels[id] ?? id;
  const tested = gs.filter((g) => !g.unavailable && g.p);

  const items: Rich[] = gs.map((g) => {
    const head = r`${b(name(g.a.id))} (M = ${F(g.a.describe.mean.value)}, SD = ${F(g.a.describe.sd.value)}) vs. ${b(name(g.b.id))} (M = ${F(g.b.describe.mean.value)}, SD = ${F(g.b.describe.sd.value)}), ${paired ? `n = ${g.a.n} pairs` : `n = ${g.a.n} and ${g.b.n}`}`;
    if (g.unavailable || !g.p || !g.statistic || !g.estimate) {
      return [...head, `: no test, because ${g.unavailable ?? 'R gave no result'}.`];
    }
    const e = g.estimate;
    const p = g.p;
    const relation = relationWords(sides, pUsed(g) <= ALPHA, plural, singular);
    const pNotes = [...(t ? [] : [p.calculation]), ...(p.adjusted ? [`Holm-adjusted ${pText(p.adjusted.value)}`] : [])];
    const pWords = `${pText(p.raw.value)}${pNotes.length > 0 ? ` (${pNotes.join('; ')})` : ''}`;
    const ci = `${pct(level)} CI [${F(e.interval[0].value)}, ${F(e.interval[1].value)}]`;
    const zeros = !t && g.zeros ? `; ${g.zeros} difference${g.zeros === 1 ? '' : 's'} equal to 0, ${g.zerosHandling ?? 'left out'}` : '';
    const dfText = g.statistic.df[0] ? `(${F(g.statistic.df[0].value)})` : '';
    const effectInterval = g.effect?.interval ? ` (${pct(level)} CI [${fine(g.effect.interval[0].value)}, ${fine(g.effect.interval[1].value)}])` : '';
    const effect = g.effect && Number.isFinite(g.effect.value.value) ? `, ${t ? (hedges ? 'g' : 'd') : 'r'} = ${fine(g.effect.value.value)}${effectInterval}` : '';
    const estimateName = t ? 'mean difference' : paired ? 'pseudo-median of the differences' : 'location shift';
    return [...head, `${zeros}: ${relation} (${estimateName} = ${F(e.value.value)}, ${ci}), ${g.statistic.name}${dfText} = ${F(g.statistic.value.value)}, ${pWords}${effect}.`, ...leveneNote(g, variances, precision), ...normalityParts(g, name, precision)];
  });

  const methods: Rich[] = [];
  const groupsWords = comparisons === 'all' ? 'every column was compared with every other' : 'the columns were compared in pairs: the first with the second, the third with the fourth, and so on';
  const tTest = paired ? 'a paired t test' : variances === 'student' ? "Student's t test" : variances === 'levene' ? "Welch's or Student's t test" : "Welch's t test";
  methods.push(
    t
      ? r`The means of two groups were compared by ${b(tTest)}, ${b(sidesWords(sides))}, with ${b(pct(level))} confidence intervals of the ${paired ? 'mean of the differences' : 'difference between the means'} (first group minus second); ${groupsWords}.`
      : paired
        ? r`The two groups were compared by ${b('a Wilcoxon signed-rank test of the differences of the pairs')}, ${b(sidesWords(sides))}, with the pseudo-median of the differences (the Hodges-Lehmann estimator) and its ${b(pct(level))} confidence interval; ${groupsWords}.`
        : r`The locations of two groups were compared by ${b('a Wilcoxon rank-sum (Mann-Whitney) test')}, ${b(sidesWords(sides))}, with the location shift (the Hodges-Lehmann estimator: the median of the differences between a value of the first group and a value of the second) and its ${b(pct(level))} confidence interval; ${groupsWords}.`,
  );
  if (t && !paired) {
    methods.push([variances === 'student' ? "The variances of the two groups were assumed equal. Levene's test of equal variances (centred on the medians) is reported for information." : variances === 'levene' ? "For each comparison the test was chosen by Levene's test of equal variances (centred on the medians, the Brown-Forsythe form): Student's t test when p > .05, Welch's t test otherwise." : "The test does not assume equal variances. Levene's test of equal variances (centred on the medians) is reported for information."]);
  }
  if (paired) methods.push(['A pair with a value missing or excluded in either column was left out.']);
  methods.push(
    t
      ? [effectMethods(reply, gs)]
      : paired
        ? ['The p-values are exact below 50 pairs without ties and otherwise use the normal approximation with a continuity correction. The rank-biserial correlation r was calculated as (R+ - R-) / (R+ + R-) from the ranks used.']
        : ['The p-values are exact below 50 values in each group without ties and otherwise use the normal approximation with a continuity correction. The rank-biserial correlation r was calculated as 2U / (n1 n2) - 1.'],
  );
  if (reply.options.adjust === 'holm' && tested.length > 1) {
    methods.push(r`The p-values were adjusted for the ${tested.length} comparisons by ${b("Holm's method")}, which controls the family-wise error rate, and the verdicts use the adjusted p-values.`);
  } else if (tested.length > 1) {
    methods.push([`The p-values were not adjusted for ${tested.length} comparisons.`]);
  }
  return buildInterpretation({
    heading,
    items,
    tested: gs.flatMap((g): Array<{ normality?: NormalityResult; lognormality?: NormalityResult }> => (paired ? [{ normality: g.differences?.normality }] : [g.a, g.b])),
    methods,
    software: reply.provenance,
    usesRstatix: true,
  });
}

/** The Shapiro-Wilk results of a comparison as sentences added to its bullet: of each group, or of the differences when paired. */
function normalityParts(g: ComparisonResult, name: (id: string) => string, precision: number): Rich {
  if (g.differences) return normalityNote(g.differences.normality ? { normality: g.differences.normality } : {}, precision, 'the differences');
  return [...normalityNote(g.a, precision, name(g.a.id)), ...normalityNote(g.b, precision, name(g.b.id))];
}

/** The sentences of the methods about the t test's effect size: Cohen's d or Hedges' g, and how its interval was calculated. */
function effectMethods(reply: TwoGroupReply, gs: ComparisonResult[]): string {
  const { paired, variances, hedges } = reply.options;
  const usedStudent = variances === 'student' || (variances === 'levene' && gs.some((g) => g.variances === 'student'));
  const how = paired
    ? 'the mean of the differences divided by their standard deviation'
    : variances === 'levene'
      ? "the difference between the means divided by the pooled standard deviation (Student's test) or by the root mean square of the two standard deviations (Welch's test)"
      : usedStudent
        ? 'the difference between the means divided by the pooled standard deviation'
        : 'the difference between the means divided by the root mean square of the two standard deviations';
  const name = hedges ? `Hedges' g was calculated as Cohen's d, which is ${how}, times the small-sample correction J = 1 - 3 / (4 df - 1).` : `Cohen's d was calculated as ${how}.`;
  const methodsOfInterval = new Set(gs.flatMap((g) => (g.effect?.intervalMethod ? [g.effect.intervalMethod] : [])));
  const exactInterval = methodsOfInterval.has('noncentral t distribution');
  const approx = methodsOfInterval.has('normal approximation (Hedges and Olkin)');
  const interval = methodsOfInterval.size === 0 ? [] : [
    `The confidence interval of ${hedges ? 'g' : 'd'} was calculated ${exactInterval ? 'from the noncentral t distribution' : ''}${exactInterval && approx ? ' and, for Welch\'s test, whose d has no exact interval, ' : ''}${approx ? 'by the normal approximation of Hedges and Olkin' : ''}${hedges ? ' (the interval of d times J)' : ''}.`,
  ];
  return [name, ...interval].join(' ');
}

/** Levene's test of the variances as a sentence added to the bullet of a t test of independent groups, with the test it chose when that was asked for. */
function leveneNote(g: ComparisonResult, variances: 'welch' | 'student' | 'levene', precision: number): Rich {
  if (!g.levene?.statistic || !g.levene.p) return [];
  const df = g.levene.df.map((x) => fmt(x.value, precision));
  const chosen = variances === 'levene' && g.variances ? ` ${g.variances === 'student' ? "Student's" : "Welch's"} test was used.` : '';
  return [` Levene's test: F(${df.join(', ')}) = ${fmt(g.levene.statistic.value, precision)}, ${pText(g.levene.p.value)}.${chosen}`];
}
