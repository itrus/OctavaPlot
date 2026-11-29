import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import type { ContingencyInput } from './contingency';
import type { ComparisonReply, ComparisonResult } from './contingencyReply';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, PRECISION_DEFAULT, pct, pText, sheetRows, span, spanExact, times100, times100Interval, type ResultNote } from '../report';

/** The results of a 2 × 2 comparison as R sent them, as a sheet and as a report to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;

/** A column of the sheet: the first group, the second group, or the comparison of the two. */
type Col = { id: 'a' | 'b' | 'cmp'; label: string };


/** The results sheet: the counts of each group, then the risk difference, the odds ratio and the test in the column of the comparison. */
export function comparisonSheet(reply: ComparisonReply, labels: Labels, response: string, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  if (!g) return { corner: '2 × 2 comparison', columns: [], rows: [] };
  const name = (id: string) => labels[id] ?? id;
  const cols: Col[] = [{ id: 'a', label: name(g.a.id) }, { id: 'b', label: name(g.b.id) }, { id: 'cmp', label: 'Comparison' }];
  const { row, gap } = sheetRows(cols);
  const side = (c: Col) => (c.id === 'a' ? g.a : c.id === 'b' ? g.b : undefined);
  const level = reply.options.level;
  const rd = g.riskDifference.unavailable === undefined ? g.riskDifference : undefined;
  const or = g.oddsRatio.unavailable === undefined ? g.oddsRatio : undefined;
  const t = g.test.unavailable === undefined ? g.test : undefined;
  const only = (f: () => string) => (c: Col) => (c.id === 'cmp' ? f() : '');
  const rows: SheetRow[] = [
    row('response', 'Outcome counted as the response', only(() => response)),
    gap('g0'),
    row('n', 'Number of subjects', (c) => String(side(c)?.n ?? '')),
    row('events', 'With the outcome', (c) => String(side(c)?.events ?? '')),
    row('others', 'Without it', (c) => { const s = side(c); return s ? String(s.n - s.events) : ''; }),
    row('rate', 'Response rate', (c) => n(side(c)?.proportion, precision), (c) => exact(side(c)?.proportion)),
    row('ratepct', 'Response rate, %', (c) => { const s = side(c); return s ? n(times100(s.proportion), precision) : ''; }, (c) => { const s = side(c); return s ? exact(times100(s.proportion)) : ''; }),
    gap('g1'),
    row('rd', 'Risk difference (first minus second)', only(() => n(rd?.value, precision)), only(() => exact(rd?.value))),
    row('rdci', `${pct(level)} CI of the risk difference`, only(() => span(rd?.interval, precision)), only(() => spanExact(rd?.interval))),
    row('rdpp', 'Risk difference, percentage points', only(() => (rd ? n(times100(rd.value), precision) : '')), only(() => (rd ? exact(times100(rd.value)) : ''))),
    row('rdppci', `${pct(level)} CI, percentage points`, only(() => (rd ? span(times100Interval(rd.interval), precision) : '')), only(() => (rd ? spanExact(times100Interval(rd.interval)) : ''))),
    gap('g2'),
    row('or', 'Odds ratio (first over second)', only(() => n(or?.value, precision)), only(() => exact(or?.value))),
    row('orci', `${pct(level)} CI of the odds ratio`, only(() => span(or?.interval, precision)), only(() => spanExact(or?.interval))),
    gap('g3'),
    row('test', 'Test', only(() => t?.name ?? '')),
    ...(t?.statistic ? [row('stat', t.statistic.name, only(() => n(t.statistic?.value, precision)), only(() => exact(t.statistic?.value))), row('df', 'df', only(() => n(t.statistic?.df[0], precision)))] : []),
    row('p', 'P value', only(() => (t ? pCell(t.p.value) : '')), only(() => (t ? exact(t.p) : ''))),
    ...(convention === 'none' ? [] : [row('stars', 'P value summary', only(() => (t ? stars(t.p.value, convention) : '')))]),
  ];
  return { corner: '2 × 2 comparison', columns: cols.map((c) => ({ id: c.id, label: c.label })), rows };
}

/** What R said besides its numbers, and what the browser left out or assumed, one line each. */
export function comparisonNotes(g: ComparisonResult | undefined, input: Pick<ContingencyInput, 'notes'>): ResultNote[] {
  const out = input.notes.map((text) => ({ id: 'general', label: 'Table', text }));
  if (!g) return out;
  const part = (label: string, p: { unavailable?: string }) => {
    if (p.unavailable) out.push({ id: g.id, label, text: `No ${label.toLowerCase()}: ${p.unavailable}.` });
  };
  part('Risk difference', g.riskDifference);
  part('Odds ratio', g.oddsRatio);
  part('Test', g.test);
  for (const w of g.warnings) out.push({ id: g.id, label: 'Comparison', text: `R: ${w.replace(/\s+/g, ' ')}.` });
  return out;
}

/**
 * The Interpretation of a 2 × 2 comparison: the rate of each group, the risk difference and the odds ratio with their intervals,
 * and the test, in the style of a report with the names of the columns in bold; the methods name each calculation.
 */
export function comparisonInterpretation(reply: ComparisonReply, labels: Labels, response: string, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const g = reply.results[0];
  const { level, test } = reply.options;
  const name = (id: string) => labels[id] ?? id;
  const F = (v: number) => fmt(v, precision);
  const rate = (s: ComparisonResult['a']): Rich => r`${b(name(s.id))} (n = ${s.n}): ${s.events} of ${s.n} had the outcome, ${F(s.proportion.value * 100)}%.`;
  const groups: Rich[] = g ? [rate(g.a), rate(g.b)] : [];

  const items: Rich[] = [];
  if (g) {
    const first = b(name(g.a.id));
    const second = b(name(g.b.id));
    if (g.riskDifference.unavailable === undefined) {
      const d = g.riskDifference;
      items.push(r`Risk difference, ${first} minus ${second}: ${F(d.value.value * 100)} percentage points (${pct(level)} CI [${F(d.interval[0].value * 100)}, ${F(d.interval[1].value * 100)}]).`);
    } else items.push([`No risk difference, because ${g.riskDifference.unavailable}.`]);
    if (g.oddsRatio.unavailable === undefined) {
      const o = g.oddsRatio;
      items.push(r`Odds ratio, ${first} over ${second}: ${F(o.value.value)} (${pct(level)} CI [${F(o.interval[0].value)}, ${F(o.interval[1].value)}]).`);
    } else items.push([`No odds ratio, because ${g.oddsRatio.unavailable}.`]);
    if (g.test.unavailable === undefined) {
      const t = g.test;
      const significant = t.p.value <= ALPHA;
      const stat = t.statistic ? `${t.statistic.name}(${t.statistic.df.map((x) => F(x.value)).join(', ')}) = ${F(t.statistic.value.value)}, ` : '';
      items.push([`The two response rates ${significant ? 'differed statistically significantly' : 'did not differ statistically significantly'} (${t.name}: ${stat}${pText(t.p.value)}).`]);
    } else items.push([`No test of the two proportions, because ${g.test.unavailable}.`]);
  }

  const methods: Rich[] = [
    r`The first two columns were compared as a 2 × 2 table: the subjects with the outcome ${b(response)} against those with any other outcome.`,
    r`The ${b('risk difference')} is the response rate of the first group minus that of the second, with the ${pct(level)} interval of ${b('prop.test')} without a continuity correction (a normal approximation).`,
    r`The ${b('odds ratio')} is the conditional maximum-likelihood estimate of ${b('fisher.test')}, with its exact ${pct(level)} interval (not the sample odds ratio; other programs, GraphPad Prism for one, offer other intervals).`,
    test === 'fisher'
      ? r`The two proportions were compared by ${b("Fisher's exact test")} (two-sided).`
      : r`The two proportions were compared by the ${b('chi-squared test')} with Yates' continuity correction, as R does for a 2 × 2 table.`,
  ];
  return buildInterpretation({
    heading,
    items,
    before: [{ heading: 'Groups', items: groups }],
    tested: [],
    methods,
    software: reply.provenance,
    usesRstatix: false,
  });
}
