import type { Sheet, SheetRow } from '../project/resultSheet';
import type { Id, StarsConvention } from '../types';
import type { MatchedInput } from './matched';
import type { CochranReply, CochranResult, McNemarReply, McNemarResult } from './matchedReply';
import { stars } from './display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from './methods';
import { ALPHA, exact, fmt, n, pCell, PRECISION_DEFAULT, pct, pText, sheetRows, span, spanExact, times100, type ResultNote } from './report';
import type { RNum } from './rReply';
import { pairCell, pairExact, pairItems, pairLabel, pairNotes } from './pvalues/pairwise';

/** The results of matched binary outcomes as R sent them, as sheets and as reports to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;


interface Cond {
  id: string;
  n: number;
  events: number;
  proportion: RNum;
}

/** The columns of a sheet with a column for each condition and one for the comparison. */
type Col = { id: string; label: string; cond: Cond | undefined };

/** The sheet of McNemar's test: the two conditions with their counts, and the discordant pairs, the test and the odds ratio in the column of the comparison. */
export function mcnemarSheet(reply: McNemarReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  if (!g) return { corner: "McNemar's test", columns: [], rows: [] };
  const cols: Col[] = [{ id: g.a.id, label: labels[g.a.id] ?? g.a.id, cond: g.a }, { id: g.b.id, label: labels[g.b.id] ?? g.b.id, cond: g.b }, { id: g.id, label: 'Comparison', cond: undefined }];
  return { corner: "McNemar's test", columns: cols.map((c) => ({ id: c.id, label: c.label })), rows: commonRows(cols, g.test, g.n, convention, precision, (only, row, gap) => {
    const t = g.table;
    const or = g.oddsRatio.unavailable === undefined ? g.oddsRatio : undefined;
    return [
      gap('g1'),
      row('both', 'Outcome under both conditions', only(() => String(t.both))),
      row('first', 'Outcome under the first only', only(() => String(t.firstOnly))),
      row('second', 'Outcome under the second only', only(() => String(t.secondOnly))),
      row('neither', 'Outcome under neither', only(() => String(t.neither))),
      row('disc', 'Discordant pairs', only(() => String(t.firstOnly + t.secondOnly))),
      gap('g2'),
      row('or', 'Odds ratio of the discordant pairs (first only over second only)', only(() => n(or?.value, precision)), only(() => exact(or?.value))),
      row('orci', `${pct(reply.options.level)} CI of the odds ratio`, only(() => span(or?.interval, precision)), only(() => spanExact(or?.interval))),
    ];
  }) };
}

/** The sheet of Cochran's Q test: a column for each condition with its counts, and the test in the column of the comparison. */
export function cochranSheet(reply: CochranReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  if (!g) return { corner: "Cochran's Q test", columns: [], rows: [] };
  const cols: Col[] = [...g.groups.map((x) => ({ id: x.id, label: labels[x.id] ?? x.id, cond: x })), { id: g.id, label: 'Comparison', cond: undefined }];
  const { row, gap } = sheetRows(cols);
  const only = (f: () => string) => (c: Col) => (c.cond ? '' : f());
  return { corner: "Cochran's Q test", columns: cols.map((c) => ({ id: c.id, label: c.label })), rows: [...commonRows(cols, g.test, g.n, convention, precision, () => []), ...(g.pairwise && g.pairwise.length > 0 ? [gap('g4'), ...g.pairwise.map((p, i) => row(`pair${i}`, pairLabel(p, labels), only(() => pairCell(p)), only(() => pairExact(p))))] : [])] };
}

type RowMaker = ReturnType<typeof sheetRows<Col>>['row'];
type GapMaker = ReturnType<typeof sheetRows<Col>>['gap'];

/** The rows the two sheets share: the subjects, the counts and rates of each condition, then what `middle` adds, and the test. */
function commonRows(
  cols: Col[],
  test: McNemarResult['test'],
  subjects: number,
  convention: StarsConvention,
  precision: number,
  middle: (only: (f: () => string) => (c: Col) => string, row: RowMaker, gap: GapMaker) => SheetRow[],
): SheetRow[] {
  const { row, gap } = sheetRows(cols);
  const only = (f: () => string) => (c: Col) => (c.cond ? '' : f());
  const by = (f: (x: Cond) => string) => (c: Col) => (c.cond ? f(c.cond) : '');
  const t = test.unavailable === undefined ? test : undefined;
  return [
    row('subjects', 'Number of subjects', only(() => String(subjects))),
    row('events', 'With the outcome', by((x) => String(x.events))),
    row('rate', 'Response rate', by((x) => n(x.proportion, precision)), by((x) => exact(x.proportion))),
    row('ratepct', 'Response rate, %', by((x) => n(times100(x.proportion), precision)), by((x) => exact(times100(x.proportion)))),
    ...middle(only, row, gap),
    gap('g3'),
    row('test', 'Test', only(() => t?.name ?? '')),
    ...(t?.statistic ? [row('stat', t.statistic.name, only(() => n(t.statistic?.value, precision)), only(() => exact(t.statistic?.value))), row('df', 'df', only(() => n(t.statistic?.df[0], precision)))] : []),
    row('p', 'P value', only(() => (t ? pCell(t.p.value) : '')), only(() => (t ? exact(t.p) : ''))),
    ...(convention === 'none' ? [] : [row('stars', 'P value summary', only(() => (t ? stars(t.p.value, convention) : '')))]),
  ];
}

/** What R said besides its numbers, and what the browser left out or assumed, one line each. */
export function matchedNotes(g: McNemarResult | CochranResult | undefined, input: Pick<MatchedInput, 'notes'>, labels: Labels = {}): ResultNote[] {
  const out: ResultNote[] = input.notes.map((text) => ({ id: 'general', label: 'Table', text }));
  if (!g) return out;
  if (g.test.unavailable) out.push({ id: g.id, label: 'Test', text: `No test: ${g.test.unavailable}.` });
  if ('pairwise' in g) out.push(...pairNotes(g.id, g.pairwise, labels));
  if ('oddsRatio' in g && g.oddsRatio.unavailable) out.push({ id: g.id, label: 'Odds ratio', text: `No odds ratio: ${g.oddsRatio.unavailable}.` });
  for (const w of g.warnings) out.push({ id: g.id, label: 'Test', text: `R: ${w.replace(/\s+/g, ' ')}.` });
  return out;
}

const rateItem = (labels: Labels, x: Cond, subjects: number, precision: number): Rich => r`${b(labels[x.id] ?? x.id)}: ${x.events} of ${subjects} subjects had the outcome, ${fmt(x.proportion.value * 100, precision)}%.`;

/** The Interpretation of McNemar's test: the two conditions, the discordant pairs, the test and the odds ratio, then the methods. */
export function mcnemarInterpretation(reply: McNemarReply, labels: Labels, heading: string, precision = PRECISION_DEFAULT, fromPairCounts = false): Interpretation {
  const g = reply.results[0];
  const F = (v: number) => fmt(v, precision);
  const { level, test } = reply.options;
  const items: Rich[] = [];
  if (g) {
    const first = b(labels[g.a.id] ?? g.a.id);
    const second = b(labels[g.b.id] ?? g.b.id);
    const t = g.table;
    items.push(r`The outcomes differed for ${t.firstOnly + t.secondOnly} of ${g.n} subjects: ${t.firstOnly} had the outcome under ${first} only and ${t.secondOnly} under ${second} only.`);
    if (g.test.unavailable === undefined) {
      const tt = g.test;
      const significant = tt.p.value <= ALPHA;
      const stat = tt.statistic ? `${tt.statistic.name}(${tt.statistic.df.map((x) => F(x.value)).join(', ')}) = ${F(tt.statistic.value.value)}, ` : '';
      items.push([`The outcome ${significant ? 'differed statistically significantly' : 'did not differ statistically significantly'} between the two conditions (${tt.name}: ${stat}${pText(tt.p.value)}).`]);
    } else items.push([`No test, because ${g.test.unavailable}.`]);
    if (g.oddsRatio.unavailable === undefined) {
      const o = g.oddsRatio;
      items.push(r`Odds ratio of the discordant pairs, ${first} only over ${second} only: ${F(o.value.value)} (${pct(level)} CI [${F(o.interval[0].value)}, ${F(o.interval[1].value)}]).`);
    }
  }
  const methods: Rich[] = [
    fromPairCounts
      ? r`The counts of the four kinds of pair (the outcome under both conditions, under the first only, under the second only, under neither) were read as a 2 × 2 table. The two conditions were compared by ${b("McNemar's test")}, which uses only the pairs whose outcomes differ (the discordant pairs).`
      : r`Each subject had the outcome (1) or not (0) under each of two conditions; subjects with a value missing under either were left out. The two conditions were compared by ${b("McNemar's test")}, which uses only the subjects whose outcomes differ (the discordant pairs).`,
    test === 'exact'
      ? r`The test was the ${b('exact binomial test')} of the number of discordant pairs with the outcome under the first condition only, against 0.5 (two-sided).`
      : r`The test was the ${b('chi-squared test')} of ${b('mcnemar.test')}, with the continuity correction R applies by default.`,
    r`The ${b('odds ratio of the discordant pairs')} is their ratio (first only over second only), with the exact ${pct(level)} interval from the binomial distribution (Clopper-Pearson for the share of the first among the discordant pairs, turned into odds).`,
  ];
  return buildInterpretation({
    heading,
    items,
    before: [{ heading: 'Conditions', items: g ? [rateItem(labels, g.a, g.n, precision), rateItem(labels, g.b, g.n, precision)] : [] }],
    tested: [],
    methods,
    software: reply.provenance,
    usesRstatix: false,
  });
}

/** The Interpretation of Cochran's Q test: the conditions with their rates, and the test, then the methods. */
export function cochranInterpretation(reply: CochranReply, labels: Labels, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const g = reply.results[0];
  const F = (v: number) => fmt(v, precision);
  const items: Rich[] = [];
  if (g) {
    if (g.test.unavailable === undefined) {
      const tt = g.test;
      const significant = tt.p.value <= ALPHA;
      const stat = tt.statistic ? `${tt.statistic.name}(${tt.statistic.df.map((x) => F(x.value)).join(', ')}) = ${F(tt.statistic.value.value)}, ` : '';
      items.push([`The proportion with the outcome ${significant ? 'differed statistically significantly' : 'did not differ statistically significantly'} among the ${g.groups.length} conditions (${tt.name}: ${stat}${pText(tt.p.value)}; ${g.n} subjects).`]);
    } else items.push([`No test, because ${g.test.unavailable}.`]);
    if (g.pairwise) items.push(...pairItems(g.pairwise, labels));
  }
  const methods: Rich[] = [
    r`Each of ${g?.n ?? 0} subjects had the outcome (1) or not (0) under each of ${g?.groups.length ?? 0} conditions; subjects with a value missing under any were left out. The conditions were compared by ${b("Cochran's Q test")} (${b('cochran_qtest')} of rstatix), which tests whether the proportion with the outcome is the same under every condition; Q follows a chi-squared distribution with one degree of freedom fewer than the number of conditions. ${g?.pairwise ? "Every pair of conditions was then compared by McNemar's test (chi-squared with continuity correction, on the subjects whose outcomes differ), with the p-values adjusted by Holm's method over the pairs." : 'The pairs of conditions were not compared.'}`,
  ];
  return buildInterpretation({
    heading,
    items,
    before: [{ heading: 'Conditions', items: g ? g.groups.map((x) => rateItem(labels, x, g.n, precision)) : [] }],
    tested: [],
    methods,
    software: reply.provenance,
    usesRstatix: true,
  });
}
