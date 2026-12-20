import type { Sheet, SheetRow } from '../project/resultSheet';
import type { Id, StarsConvention, TestSides } from '../types';
import { adjustmentMethods, b, buildInterpretation, r, type Interpretation, type Rich } from './methods';
import { hasLognormality, normalityNote, normalityNotes, normalityRows } from './normality';
import { ALPHA, ciText, effectText, exact, fineDigits, fmt, n, pCell, PRECISION_DEFAULT, pct, pText, pRows, pSentence, pUsed, sheetRows, sidesPhrase, span, spanExact } from './report';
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
  reply.procedure === 'paired_sign_test' ? 'Median of the differences (first - second)' : reply.procedure === 'two_sample_t' ? (reply.options.paired ? 'Mean of the differences (first - second)' : 'Mean difference (first - second)') : reply.options.paired ? 'Pseudo-median of the differences (Hodges-Lehmann)' : 'Location shift (Hodges-Lehmann)';

/** The results sheet: one column for each comparison, one row for each number. */
export function twoGroupSheet(reply: TwoGroupReply, labels: Labels, left: TwoGroupLeft = {}, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const t = reply.procedure === 'two_sample_t';
  const sign = reply.procedure === 'paired_sign_test';
  const paired = reply.options.paired;
  const gs = reply.results;
  const level = reply.options.level;
  const adjust = reply.options.adjust;
  const hedges = reply.options.hedges;
  const { row, gap } = sheetRows(gs);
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
          row('used', 't test used', (g) => (g.variances === 'student' ? "Student's (equal variances)" : g.variances === 'welch' ? "Welch's" : g.variances === 'pooled' ? "Student's, one SD pooled over the categories" : '')),
          ...(gs.some((g) => g.pooled)
            ? [
                row('pooledSd', 'Pooled SD (all the categories)', (g) => (g.pooled ? fmt(g.pooled.sd, precision) : ''), (g) => (g.pooled ? String(g.pooled.sd) : '')),
                row('pooledN', 'Categories sharing it', (g) => (g.pooled ? String(g.pooled.comparisons) : '')),
              ]
            : []),
        ]
      : []),
    gap('g3'),
    ...(sign ? [row('above', 'Pairs with the first above the second', (g) => String(g.signs?.above ?? '')), row('below', 'Pairs with the first below the second', (g) => String(g.signs?.below ?? ''))] : []),
    row('stat', t ? 't' : sign ? 'S (pairs with the first above)' : paired ? 'V' : 'W', (g) => n(g.statistic?.value, precision), (g) => exact(g.statistic?.value)),
    ...(t ? [row('df', 'df', (g) => n(g.statistic?.df[0], precision), (g) => exact(g.statistic?.df[0]))] : []),
    ...pRows(row, { sides: reply.options.sides, adjust, convention, calculation: !t }),
    gap('g4'),
    ...(t
      ? [
          row('d', hedges ? "Hedges' g" : "Cohen's d", (g) => n(g.effect?.value, precision), (g) => exact(g.effect?.value)),
          row('dci', `${pct(level)} CI of ${hedges ? 'g' : 'd'}`, (g) => span(g.effect?.interval, precision), (g) => spanExact(g.effect?.interval)),
          row('magnitude', `Magnitude of ${hedges ? 'g' : 'd'}`, (g) => g.effect?.magnitude ?? ''),
        ]
      : sign
        ? []
        : [row('r', 'Rank-biserial r', (g) => n(g.effect?.value, precision), (g) => exact(g.effect?.value))]),
  ];
  if (reply.options.normality) {
    rows.push(gap('g5'));
    rows.push(
      ...(paired
        ? normalityRows(gs.map((g) => g.differences ?? {}), 'normality', convention, precision, { label: ' (differences)', key: 'd' })
        : [
            ...normalityRows(gs.map((g) => g.a), 'normality', convention, precision, { label: ' (first group)', key: '1' }),
            ...normalityRows(gs.map((g) => g.b), 'normality', convention, precision, { label: ' (second group)', key: '2' }),
          ]),
    );
  }
  // The lognormality test is of the values of each group (not of the differences of pairs).
  if (!paired && hasLognormality(gs.flatMap((g) => [g.a, g.b]))) {
    rows.push(
      gap('g6'),
      ...normalityRows(gs.map((g) => g.a), 'lognormality', convention, precision, { label: ' (first group)', key: '1' }),
      ...normalityRows(gs.map((g) => g.b), 'lognormality', convention, precision, { label: ' (second group)', key: '2' }),
    );
  }
  return { corner: reply.procedure === 'two_sample_t' ? 't test of two groups' : sign ? 'Sign test of two groups' : 'Wilcoxon test of two groups', columns: gs.map((g) => ({ id: g.id, label: compared(g, labels) })), rows };
}

/** What R said about a comparison besides its numbers: why there is no result, what was done with differences equal to 0, and R's warnings. */
export function twoGroupNotes(g: ComparisonResult): string[] {
  return [
    ...(g.unavailable ? [`No test: ${g.unavailable}.`] : []),
    ...(g.zeros && g.zerosHandling ? [`${g.zeros} difference${g.zeros === 1 ? '' : 's'} equal to 0: ${g.zerosHandling}.`] : []),
    ...g.warnings.map((w) => `R: ${w}.`),
    ...normalityNotes(g.a, 'first group'),
    ...normalityNotes(g.b, 'second group'),
    ...normalityNotes({ normality: g.differences?.normality }, 'differences'),
  ];
}

/** How the first group compared with the second, in words (the adjusted p-value decides when there is one). */
const relationWords = (sides: TestSides, significant: boolean, plural: string, singular: string) =>
  sides === 'two'
    ? significant ? `the ${plural} differed` : `the ${plural} did not differ statistically significantly`
    : `the ${singular} of the first group was ${significant ? '' : 'not statistically significantly '}${sides === 'less' ? 'less' : 'greater'} than that of the second`;

const sidesWords = (sides: TestSides) => sidesPhrase(sides, 'the first group', 'the second');

/**
 * The Interpretation of a test of two groups: a heading and a bullet for each comparison, in the style of a report ("A (M = 5.9,
 * SD = 0.8) vs. B (M = 4.9, SD = 0.6), n = 7 and 7: the means differed (…), t(11.07) = 2.45, p = .032, d = 1.31"), with the
 * names of the columns in bold; the methods (the test and its options in bold, Cohen's d or r, the adjustment, the Shapiro-Wilk
 * diagnostic, the software) and the references.
 */
export function twoGroupInterpretation(reply: TwoGroupReply, labels: Labels, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const t = reply.procedure === 'two_sample_t';
  const sign = reply.procedure === 'paired_sign_test';
  const { sides, level, paired, variances, hedges } = reply.options;
  const gs = reply.results;
  const F = (v: number) => fmt(v, precision);
  const fine = (v: number) => fmt(v, fineDigits(precision));
  const [plural, singular] = t ? ['means', 'mean'] : sign ? ['medians', 'median'] : ['locations', 'location'];
  const name = (id: string) => labels[id] ?? id;
  const tested = gs.filter((g) => !g.unavailable && g.p);

  const items: Rich[] = gs.map((g) => {
    const head = r`${b(name(g.a.id))} (M = ${F(g.a.describe.mean.value)}, SD = ${F(g.a.describe.sd.value)}) vs. ${b(name(g.b.id))} (M = ${F(g.b.describe.mean.value)}, SD = ${F(g.b.describe.sd.value)}), ${paired ? `n = ${g.a.n} pairs` : `n = ${g.a.n} and ${g.b.n}`}`;
    if (g.unavailable || !g.p || !g.statistic || !g.estimate) {
      return [...head, `: no test, because ${g.unavailable ?? 'R gave no result'}.`];
    }
    const e = g.estimate;
    const p = g.p;
    const significant = pUsed(g) <= ALPHA;
    const relation = sign
      ? sides === 'two'
        ? `the median of the differences ${significant ? 'differed from 0' : 'did not differ statistically significantly from 0'}`
        : `the median of the differences (first minus second) was ${significant ? '' : 'not statistically significantly '}${sides === 'less' ? 'less' : 'greater'} than 0`
      : relationWords(sides, significant, plural, singular);
    const pWords = pSentence(p, !t && !sign, reply.options.adjust);
    const ci = ciText(level, e.interval, precision);
    const zeros = !t && g.zeros ? `; ${g.zeros} difference${g.zeros === 1 ? '' : 's'} equal to 0, ${g.zerosHandling ?? 'left out'}` : '';
    const dfText = g.statistic.df[0] ? `(${F(g.statistic.df[0].value)})` : '';
    const effectInterval = g.effect?.interval ? ` (${pct(level)} CI [${fine(g.effect.interval[0].value)}, ${fine(g.effect.interval[1].value)}])` : '';
    const effect = g.effect && Number.isFinite(g.effect.value.value) ? `${effectText(g.effect, t ? (hedges ? 'g' : 'd') : 'r', fineDigits(precision))}${effectInterval}` : '';
    const estimateName = t ? 'mean difference' : sign ? 'median of the differences' : paired ? 'pseudo-median of the differences' : 'location shift';
    return [...head, `${zeros}: ${relation} (${estimateName} = ${F(e.value.value)}, ${ci}), ${g.statistic.name}${dfText} = ${F(g.statistic.value.value)}, ${pWords}${effect}.`, ...leveneNote(g, variances, precision), ...normalityParts(g, name, precision)];
  });

  const methods: Rich[] = [];
  const groupsWords = 'the first two columns of the table were compared';
  const tTest = paired ? 'a paired t test' : variances === 'student' ? "Student's t test" : variances === 'pooled' ? "Student's t test with one SD pooled over the categories" : variances === 'levene' ? "Welch's or Student's t test" : "Welch's t test";
  methods.push(
    t
      ? r`The means of two groups were compared by ${b(tTest)}, ${b(sidesWords(sides))}, with ${b(pct(level))} confidence intervals of the ${paired ? 'mean of the differences' : 'difference between the means'} (first group minus second); ${groupsWords}.`
      : sign
        ? r`The two groups were compared by ${b('a sign test of the differences of the pairs')}, ${b(sidesWords(sides))}: an exact binomial test of how many pairs have the first value above the second, which makes no assumption about the shape of the distribution of the differences; pairs with no difference are left out. The median of the differences (first minus second) is given with its ${b(pct(level))} confidence interval from the order statistics; ${groupsWords}.`
      : paired
        ? r`The two groups were compared by ${b('a Wilcoxon signed-rank test of the differences of the pairs')}, ${b(sidesWords(sides))}, with the pseudo-median of the differences (the Hodges-Lehmann estimator) and its ${b(pct(level))} confidence interval; ${groupsWords}.`
        : r`The locations of two groups were compared by ${b('a Wilcoxon rank-sum (Mann-Whitney) test')}, ${b(sidesWords(sides))}, with the location shift (the Hodges-Lehmann estimator: the median of the differences between a value of the first group and a value of the second) and its ${b(pct(level))} confidence interval; ${groupsWords}.`,
  );
  if (t && !paired) {
    const pooled = gs.find((g) => g.pooled)?.pooled;
    if (variances === 'pooled') methods.push([pooled ? `The categories were taken to share one standard deviation, as the error term of a two-way ANOVA: it was pooled over the ${pooled.comparisons} comparisons tested (SD = ${fmt(pooled.sd, precision)}, df = ${fmt(pooled.df, precision)}), and every t, interval and p-value uses it. Cohen's d and Levene's test are those of each category alone.` : "One SD pooled over the categories needs two comparisons or more: Student's t test of each was used."]);
    else methods.push([variances === 'student' ? "The variances of the two groups were assumed equal. Levene's test of equal variances (centred on the medians) is reported for information." : variances === 'levene' ? "For each comparison the test was chosen by Levene's test of equal variances (centred on the medians, the Brown-Forsythe form): Student's t test when p > .05, Welch's t test otherwise." : "The test does not assume equal variances. Levene's test of equal variances (centred on the medians) is reported for information."]);
  }
  if (paired) methods.push(['A pair with a value missing or excluded in either column was left out.']);
  methods.push(
    t
      ? [effectMethods(reply, gs)]
      : sign
        ? ['The p-value is exact (a binomial test of the number of pairs in which the first value is above the second).']
      : paired
        ? ['The p-values are exact below 50 pairs (with ties or differences equal to 0, exact conditional on the ranks) and otherwise use the normal approximation with a continuity correction. The rank-biserial correlation r was calculated as (R+ - R-) / (R+ + R-) from the ranks used.']
        : ['The p-values are exact below 50 values in each group (with ties, exact conditional on the ranks) and otherwise use the normal approximation with a continuity correction. The rank-biserial correlation r was calculated as 2U / (n1 n2) - 1.'],
  );
  methods.push(...adjustmentMethods(reply.options.adjust, tested.length, 'comparison'));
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
  // Levene's choice is worded on its own below; here the pooled SD is that of Student's test (or of every category).
  const usedStudent = variances === 'student' || variances === 'pooled';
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
function leveneNote(g: ComparisonResult, variances: TwoGroupReply['options']['variances'], precision: number): Rich {
  if (!g.levene?.statistic || !g.levene.p) return [];
  const df = g.levene.df.map((x) => fmt(x.value, precision));
  const chosen = variances === 'levene' && g.variances ? ` ${g.variances === 'student' ? "Student's" : "Welch's"} test was used.` : '';
  return [` Levene's test: F(${df.join(', ')}) = ${fmt(g.levene.statistic.value, precision)}, ${pText(g.levene.p.value)}.${chosen}`];
}
