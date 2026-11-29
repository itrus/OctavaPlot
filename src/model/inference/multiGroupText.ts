import type { Sheet, SheetRow } from '../project/resultSheet';
import type { Id, StarsConvention } from '../types';
import { stars } from './display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from './methods';
import { hasLognormality, normalityNote, normalityNotes, normalityRows } from './normality';
import { ALPHA, exact, fineDigits, fmt, n, pCell, PRECISION_DEFAULT, pct, pText, sheetRows, span, spanExact } from './report';
import type { Described } from './rReply';
import type { MultiGroupColumn } from './multiGroup';
import type { GroupsResult, MultiGroupReply, PostHocRow } from './multiGroupReply';

/** The results of a test of three or more groups as R sent them, as a sheet and as a report to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;
/** What the browser left out of each group (by the ID of its column), for the sheet. */
export type MultiGroupLeft = Record<Id, Pick<MultiGroupColumn, 'missing' | 'excluded'>>;

/** A column of the sheet: all the groups (the overall test), a group (when there is no post-test), or a pair of groups (the post-test). */
type Col =
  | { id: string; label: string; kind: 'all' }
  | { id: string; label: string; kind: 'group'; group: Described }
  | { id: string; label: string; kind: 'pair'; pair: PostHocRow; a?: Described; b?: Described };

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The post-test as a table of pairs, when R gave one. */
const postHocOf = (g: GroupsResult) => (g.postHoc && !g.postHoc.unavailable && g.postHoc.comparisons.length > 0 ? g.postHoc : undefined);

/** The results sheet: a column for all the groups (the overall test) and one for each pair of the post-test (or for each group when there is none). */
export function multiGroupSheet(reply: MultiGroupReply, labels: Labels, left: MultiGroupLeft = {}, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  const anova = reply.procedure === 'anova';
  const heading = `${anova ? (reply.options.variances === 'welch' ? "Welch's ANOVA" : 'One-way ANOVA') : 'Kruskal-Wallis test'}`;
  if (!g) return { corner: heading, columns: [], rows: [] };
  const ph = postHocOf(g);
  const name = (id: string) => labels[id] ?? id;
  const byId = new Map(g.groups.map((x) => [x.id, x]));
  const total = g.groups.reduce((sum, x) => sum + x.n, 0);
  const cols: Col[] = [
    { id: 'all', label: `All ${g.groups.length} groups`, kind: 'all' },
    ...(ph
      ? ph.comparisons.map((p): Col => ({ id: `${p.a}~${p.b}`, label: `${name(p.a)} vs ${name(p.b)}`, kind: 'pair', pair: p, a: byId.get(p.a), b: byId.get(p.b) }))
      : g.groups.map((x): Col => ({ id: x.id, label: name(x.id), kind: 'group', group: x }))),
  ];
  const { row, gap } = sheetRows(cols);
  const eff = g.effect;
  const useP = (c: Col) => (c.kind === 'all' ? g.p?.raw : c.kind === 'pair' ? c.pair.p.adjusted : undefined);
  const side = (w: 'a' | 'b', f: (d: Described) => string) => (c: Col) => (c.kind === 'pair' ? (c[w] ? f(c[w]) : '') : '');
  const groupOf = (f: (d: Described) => string) => (c: Col) => (c.kind === 'group' ? f(c.group) : '');
  const rows: SheetRow[] = [
    row('k', 'Number of groups', (c) => (c.kind === 'all' ? String(g.groups.length) : '')),
    row('total', 'Number of values, all groups', (c) => (c.kind === 'all' ? String(total) : '')),
    gap('g0'),
    row('stat', g.statistic?.name ?? (anova ? 'F' : 'H'), (c) => (c.kind === 'all' ? n(g.statistic?.value, precision) : ''), (c) => (c.kind === 'all' ? exact(g.statistic?.value) : '')),
    ...(g.statistic && g.statistic.df.length === 2
      ? [
          row('df1', 'df (between groups)', (c) => (c.kind === 'all' ? n(g.statistic?.df[0], precision) : ''), (c) => (c.kind === 'all' ? exact(g.statistic?.df[0]) : '')),
          row('df2', 'df (within groups)', (c) => (c.kind === 'all' ? n(g.statistic?.df[1], precision) : ''), (c) => (c.kind === 'all' ? exact(g.statistic?.df[1]) : '')),
        ]
      : [row('df', 'df', (c) => (c.kind === 'all' ? n(g.statistic?.df[0], precision) : ''), (c) => (c.kind === 'all' ? exact(g.statistic?.df[0]) : ''))]),
    row('p', ph && g.postHoc?.comparisons.some((p) => p.p.raw) ? 'P value (overall test; pairs: unadjusted)' : 'P value (overall test)', (c) => (c.kind === 'all' ? (g.p ? pCell(g.p.raw.value) : '') : c.kind === 'pair' && c.pair.p.raw ? pCell(c.pair.p.raw.value) : ''), (c) => (c.kind === 'all' ? exact(g.p?.raw) : c.kind === 'pair' ? exact(c.pair.p.raw) : '')),
    ...(ph ? [row('padj', `P value, adjusted for the ${ph.comparisons.length} comparisons`, (c) => (c.kind === 'pair' ? pCell(c.pair.p.adjusted.value) : ''), (c) => (c.kind === 'pair' ? exact(c.pair.p.adjusted) : ''))] : []),
    ...(convention === 'none' ? [] : [row('stars', `P value summary${ph ? ' (pairs: adjusted)' : ''}`, (c) => { const p = useP(c); return p ? stars(p.value, convention) : ''; })]),
    ...(eff
      ? [
          row('eff', capital(eff.name), (c) => (c.kind === 'all' ? n(eff.value, fineDigits(precision)) : ''), (c) => (c.kind === 'all' ? exact(eff.value) : '')),
          ...(eff.magnitude ? [row('mag', `Magnitude of ${eff.name}`, (c) => (c.kind === 'all' ? eff.magnitude ?? '' : ''))] : []),
        ]
      : []),
    ...(g.levene
      ? [
          gap('gl'),
          row('levF', "Levene's test, F", (c) => (c.kind === 'all' ? n(g.levene?.statistic, precision) : ''), (c) => (c.kind === 'all' ? exact(g.levene?.statistic) : '')),
          row('levdf', "Levene's test, df", (c) => (c.kind === 'all' && g.levene && g.levene.df.length === 2 ? `${n(g.levene.df[0], precision)}, ${n(g.levene.df[1], precision)}` : '')),
          row('levp', "Levene's test, P value", (c) => (c.kind === 'all' && g.levene?.p ? pCell(g.levene.p.value) : ''), (c) => (c.kind === 'all' ? exact(g.levene?.p) : '')),
        ]
      : []),
    gap('g1'),
    ...(ph
      ? [
          row('first', 'First group', (c) => (c.kind === 'pair' ? name(c.pair.a) : '')),
          row('second', 'Second group', (c) => (c.kind === 'pair' ? name(c.pair.b) : '')),
          row('n1', 'Number of values, first group', (c) => (c.kind === 'pair' ? String(c.pair.n1) : '')),
          row('n2', 'Number of values, second group', (c) => (c.kind === 'pair' ? String(c.pair.n2) : '')),
          row('leftd', 'Left out: empty, excluded (first; second)', (c) => (c.kind === 'pair' ? `${left[c.pair.a]?.missing ?? 0}, ${left[c.pair.a]?.excluded ?? 0}; ${left[c.pair.b]?.missing ?? 0}, ${left[c.pair.b]?.excluded ?? 0}` : '')),
          gap('g2'),
          row('mean1', 'Mean, first group', side('a', (d) => n(d.describe.mean, precision)), side('a', (d) => exact(d.describe.mean))),
          row('mean2', 'Mean, second group', side('b', (d) => n(d.describe.mean, precision)), side('b', (d) => exact(d.describe.mean))),
          row('sd1', 'SD, first group', side('a', (d) => n(d.describe.sd, precision)), side('a', (d) => exact(d.describe.sd))),
          row('sd2', 'SD, second group', side('b', (d) => n(d.describe.sd, precision)), side('b', (d) => exact(d.describe.sd))),
          row('median1', 'Median, first group', side('a', (d) => n(d.describe.median, precision)), side('a', (d) => exact(d.describe.median))),
          row('median2', 'Median, second group', side('b', (d) => n(d.describe.median, precision)), side('b', (d) => exact(d.describe.median))),
          gap('g3'),
          row('est', capital(ph.estimateName), (c) => (c.kind === 'pair' ? n(c.pair.estimate, precision) : ''), (c) => (c.kind === 'pair' ? exact(c.pair.estimate) : '')),
          ...(ph.level !== undefined ? [row('ci', `${pct(ph.level)} CI of the difference`, (c) => (c.kind === 'pair' ? span(c.pair.interval, precision) : ''), (c) => (c.kind === 'pair' ? spanExact(c.pair.interval) : ''))] : []),
          ...(ph.comparisons.some((p) => p.statistic) ? [row('z', ph.comparisons.find((p) => p.statistic)?.statistic?.name ?? 'z', (c) => (c.kind === 'pair' ? n(c.pair.statistic?.value, precision) : ''), (c) => (c.kind === 'pair' ? exact(c.pair.statistic?.value) : ''))] : []),
        ]
      : [
          row('n', 'Number of values', groupOf((d) => String(d.n))),
          row('leftg', 'Left out: empty, excluded', (c) => (c.kind === 'group' ? `${left[c.id]?.missing ?? 0}, ${left[c.id]?.excluded ?? 0}` : '')),
          gap('g2'),
          row('mean', 'Mean', groupOf((d) => n(d.describe.mean, precision)), groupOf((d) => exact(d.describe.mean))),
          row('sd', 'SD', groupOf((d) => n(d.describe.sd, precision)), groupOf((d) => exact(d.describe.sd))),
          row('median', 'Median', groupOf((d) => n(d.describe.median, precision)), groupOf((d) => exact(d.describe.median))),
        ]),
  ];
  const first = cols.map((c) => (c.kind === 'pair' ? c.a ?? {} : {}));
  const second = cols.map((c) => (c.kind === 'pair' ? c.b ?? {} : {}));
  const own = cols.map((c) => (c.kind === 'group' ? c.group : {}));
  if (reply.options.normality) {
    rows.push(gap('g4'), ...(ph ? [...normalityRows(first, 'normality', convention, precision, { label: ' (first group)', key: '1' }), ...normalityRows(second, 'normality', convention, precision, { label: ' (second group)', key: '2' })] : normalityRows(own, 'normality', convention, precision)));
  }
  if (hasLognormality(g.groups)) {
    rows.push(gap('g5'), ...(ph ? [...normalityRows(first, 'lognormality', convention, precision, { label: ' (first group)', key: '1' }), ...normalityRows(second, 'lognormality', convention, precision, { label: ' (second group)', key: '2' })] : normalityRows(own, 'lognormality', convention, precision)));
  }
  return { corner: ph ? `${heading}, ${ph.label}` : heading, columns: cols.map((c) => ({ id: c.id, label: c.label })), rows };
}

/** What R said besides its numbers, and what the browser left out: why there is no test or post-test, R's warnings, the empty columns, the Shapiro-Wilk problems of the groups. */
export function multiGroupNotes(g: GroupsResult, labels: Labels, empty: readonly string[] = []): string[] {
  return [
    ...(empty.length > 0 ? [`Not tested: ${empty.length === 1 ? 'the column' : 'the columns'} ${empty.join(', ')} ${empty.length === 1 ? 'has' : 'have'} no values.`] : []),
    ...(g.unavailable ? [`No overall test: ${g.unavailable}.`] : []),
    ...g.warnings.map((w) => `R: ${w}.`),
    ...(g.levene?.unavailable ? [`No Levene's test: ${g.levene.unavailable}.`] : []),
    ...(g.postHoc?.unavailable ? [`No post-test: ${g.postHoc.unavailable}.`] : []),
    ...(g.postHoc?.warnings ?? []).map((w) => `R (${g.postHoc?.label}): ${w.replace(/\s+/g, ' ')}.`),
    ...g.groups.flatMap((x) => normalityNotes(x, labels[x.id] ?? x.id)),
  ];
}

/**
 * The Interpretation of a test of three or more groups: the groups (n, M, SD, median), the overall test (with its effect size and
 * Levene's test), and the post-test of every pair (adjusted p-values), in the style of a report, with the names of the columns
 * in bold; the methods (the tests and their options in bold, the effect size, the adjustment, the Shapiro-Wilk diagnostic, the
 * software) and the references.
 */
export function multiGroupInterpretation(reply: MultiGroupReply, labels: Labels, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const anova = reply.procedure === 'anova';
  const { level, variances } = reply.options;
  const g = reply.results[0];
  const F = (v: number) => fmt(v, precision);
  const fine = (v: number) => fmt(v, fineDigits(precision));
  const name = (id: string) => labels[id] ?? id;
  const plural = anova ? 'means' : 'locations';
  const groups = g?.groups ?? [];

  const groupItems: Rich[] = groups.map((x) => [...r`${b(name(x.id))} (n = ${x.n}, M = ${F(x.describe.mean.value)}, SD = ${F(x.describe.sd.value)}, median = ${F(x.describe.median.value)})`, '.', ...normalityNote(x, precision)]);

  let overall: Rich;
  if (!g || g.unavailable || !g.p || !g.statistic) {
    overall = [`No overall test, because ${g?.unavailable ?? 'R gave no result'}.`];
  } else {
    const significant = g.p.raw.value <= ALPHA;
    const df = g.statistic.df.map((x) => F(x.value));
    const effect = g.effect && Number.isFinite(g.effect.value.value) ? `, ${anova ? 'η²' : 'η²(H)'} = ${fine(g.effect.value.value)}${g.effect.magnitude ? ` (${g.effect.magnitude})` : ''}` : '';
    const levene = g.levene?.statistic && g.levene.p ? ` Levene's test: F(${g.levene.df.map((x) => F(x.value)).join(', ')}) = ${F(g.levene.statistic.value)}, ${pText(g.levene.p.value)}.` : '';
    const gate = !significant && g.postHoc && !g.postHoc.unavailable ? ` The overall test was not significant at the ${ALPHA} level; the post-test is reported all the same.` : '';
    overall = [`The ${plural} of the ${groups.length} groups ${significant ? 'differed statistically significantly' : 'did not differ statistically significantly'}: ${g.statistic.name}(${df.join(', ')}) = ${F(g.statistic.value.value)}, ${pText(g.p.raw.value)}${effect}.${levene}${gate}`];
  }

  const ph = g?.postHoc;
  const pairItems: Rich[] = !ph || ph.unavailable ? [] : ph.comparisons.map((p) => {
    const significant = p.p.adjusted.value <= ALPHA;
    const diffName = ph.method === 'dunn' ? 'mean rank difference' : 'mean difference';
    const parts = [
      `${diffName} = ${F(p.estimate?.value ?? NaN)}`,
      ...(p.interval ? [`${pct(ph.level ?? level)} CI [${F(p.interval[0].value)}, ${F(p.interval[1].value)}]`] : []),
      ...(p.statistic ? [`${p.statistic.name} = ${F(p.statistic.value.value)}`] : []),
      ...(p.p.raw ? [pText(p.p.raw.value)] : []),
      `adjusted ${pText(p.p.adjusted.value)}`,
    ];
    return [...r`${b(name(p.a))} vs. ${b(name(p.b))}: the ${plural} ${significant ? 'differed' : 'did not differ statistically significantly'} (${parts.join(', ')}).`];
  });

  const methods: Rich[] = [];
  const k = groups.length;
  methods.push(
    anova
      ? variances === 'welch'
        ? r`The means of ${k} groups were compared by ${b("Welch's one-way ANOVA")}, which does not assume equal variances; eta squared (the sum of squares between groups over the total, from the classic one-way ANOVA) is given as the effect size.`
        : r`The means of ${k} groups were compared by ${b('a one-way ANOVA')} (the F test, which assumes equal variances), with eta squared (the sum of squares between groups over the total) as the effect size.`
      : r`The locations of ${k} groups were compared by ${b('the Kruskal-Wallis rank-sum test')}, with eta squared based on H, (H - k + 1) / (n - k), as the effect size and the magnitude words of rstatix.`,
  );
  if (anova) methods.push(["Levene's test of equal variances (centred on the medians) is reported for information; it did not choose the test."]);
  if (ph && !ph.unavailable) {
    const how: Record<string, string> = {
      tukey: `the differences of the means (second group minus first) with ${pct(ph.level ?? level)} confidence intervals and p-values adjusted for the ${ph.comparisons.length} comparisons through the studentized range distribution`,
      games_howell: `the differences of the means (second group minus first) with ${pct(ph.level ?? level)} confidence intervals and p-values adjusted for the ${ph.comparisons.length} comparisons (studentized range distribution with Welch's degrees of freedom, which does not assume equal variances)`,
      pairwise_t: `pairwise t tests that use the pooled standard deviation of all the groups, with Holm-adjusted p-values (the differences are of the means, second group minus first)`,
      dunn: `Dunn's rank-sum comparisons (z; the differences are of the mean ranks, second group minus first) with Holm-adjusted p-values`,
    };
    const test: Record<string, string> = { tukey: "Tukey's honest significant difference test", games_howell: 'the Games-Howell test', pairwise_t: 'pairwise t tests', dunn: "Dunn's test" };
    methods.push(r`Every pair of groups was then compared by ${b(test[ph.method] ?? ph.label)}: ${how[ph.method] ?? ''}. The post-test was run whether or not the overall test was significant.`);
  }
  return buildInterpretation({
    heading,
    items: [overall],
    before: [{ heading: 'Groups', items: groupItems }],
    after: pairItems.length > 0 && ph ? [{ heading: `Post-test: ${ph.label}`, items: pairItems }] : [],
    tested: groups,
    methods,
    software: reply.provenance,
    usesRstatix: true,
  });
}
