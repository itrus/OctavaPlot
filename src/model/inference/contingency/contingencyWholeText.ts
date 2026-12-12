import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import type { ContingencyInput } from './contingency';
import type { TableReply, TableResult, TrendReply, TrendResult } from './contingencyReply';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, PRECISION_DEFAULT, pText, sheetRows, times100, type ResultNote } from '../report';
import { pairCell, pairExact, pairItems, pairLabel, pairNotes } from '../pvalues/pairwise';

/** The results of a test of the whole table and of the trend of the response, as sheets and as reports to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;

const rowCol = (g: TableResult | TrendResult) => g.id;

/**
 * The sheet of a test of the whole table: a column for each group and one for the table, a row for each outcome with its counts (the
 * column of the table has the total of the row), then the test, the effect size and the expected counts in the column of the table.
 */
export function tableSheet(reply: TableReply, labels: Labels, outcomeTitles: Labels, counts: Record<Id, Record<Id, number>>, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  if (!g) return { corner: 'Test of the table', columns: [], rows: [] };
  const cols = [...g.groups.map((x) => ({ id: x.id, label: labels[x.id] ?? x.id, group: x.id })), { id: rowCol(g), label: 'Table', group: undefined as string | undefined }];
  const { row, gap } = sheetRows(cols);
  const cell = (rowId: string) => (c: (typeof cols)[number]) => (c.group === undefined ? String(g.groups.reduce((sum, x) => sum + (counts[x.id]?.[rowId] ?? 0), 0)) : String(counts[c.group]?.[rowId] ?? ''));
  const only = (f: () => string) => (c: (typeof cols)[number]) => (c.group === undefined ? f() : '');
  const t = g.test.unavailable === undefined ? g.test : undefined;
  const effect = g.effect.unavailable === undefined ? g.effect : undefined;
  const expected = g.expected.unavailable === undefined ? g.expected : undefined;
  const rows: SheetRow[] = [
    ...g.rows.map((id) => row(`row-${id}`, outcomeTitles[id] ?? id, cell(id))),
    row('n', 'Number of subjects', (c) => (c.group === undefined ? String(g.n) : String(g.groups.find((x) => x.id === c.group)?.n ?? ''))),
    gap('g0'),
    row('test', 'Test', only(() => t?.name ?? '')),
    ...(t?.statistic ? [row('stat', t.statistic.name, only(() => n(t.statistic?.value, precision)), only(() => exact(t.statistic?.value))), row('df', 'df', only(() => n(t.statistic?.df[0], precision)))] : []),
    row('p', 'P value', only(() => (t ? pCell(t.p.value) : '')), only(() => (t ? exact(t.p) : ''))),
    ...(convention === 'none' ? [] : [row('stars', 'P value summary', only(() => (t ? stars(t.p.value, convention) : '')))]),
    gap('g1'),
    row('v', "Cramér's V", only(() => n(effect?.value, precision)), only(() => exact(effect?.value))),
    row('minexp', 'Smallest expected count', only(() => n(expected?.min, precision)), only(() => exact(expected?.min))),
    row('below5', 'Cells with an expected count under 5', only(() => (expected ? `${expected.below5} of ${expected.cells}` : ''))),
    ...(g.residuals && g.residuals.unavailable === undefined
      ? [gap('gres'), ...g.rows.map((id, i) => row(`resid-${id}`, `Standardised residual: ${outcomeTitles[id] ?? id}`, (c) => (c.group === undefined ? '' : n(g.residuals && g.residuals.unavailable === undefined ? g.residuals.values[c.group]?.[i] : undefined, precision)), (c) => (c.group === undefined ? '' : exact(g.residuals && g.residuals.unavailable === undefined ? g.residuals.values[c.group]?.[i] : undefined))))]
      : []),
    ...(g.pairwise && g.pairwise.length > 0 ? [gap('g2'), ...g.pairwise.map((p, i) => row(`pair${i}`, pairLabel(p, labels), only(() => pairCell(p)), only(() => pairExact(p))))] : []),
  ];
  return { corner: 'Test of the table', columns: cols.map((c) => ({ id: c.id, label: c.label })), rows };
}

/** What R said besides its numbers, and what the browser left out or assumed, one line each. */
export function tableNotes(g: TableResult | undefined, input: Pick<ContingencyInput, 'notes' | 'empty'>, labels: Labels = {}): ResultNote[] {
  const out: ResultNote[] = input.notes.map((text) => ({ id: 'general', label: 'Table', text }));
  if (input.empty.length > 0) out.push({ id: 'general', label: 'Table', text: `Not tested: ${input.empty.length === 1 ? 'the column' : 'the columns'} ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no subject.` });
  if (!g) return out;
  if (g.test.unavailable) out.push({ id: g.id, label: 'Test', text: `No test: ${g.test.unavailable}.` });
  if (g.effect.unavailable) out.push({ id: g.id, label: 'Effect size', text: `No Cramér's V: ${g.effect.unavailable}.` });
  out.push(...pairNotes(g.id, g.pairwise, labels));
  for (const w of g.warnings) out.push({ id: g.id, label: 'Test', text: `R: ${w.replace(/\s+/g, ' ')}.` });
  return out;
}

/** The Interpretation of a test of the whole table: the test, the effect size and what the expected counts say about it, then the methods. */
export function tableInterpretation(reply: TableReply, labels: Labels, heading: string, precision = PRECISION_DEFAULT, outcomeTitles: Labels = {}): Interpretation {
  const g = reply.results[0];
  const F = (v: number) => fmt(v, precision);
  const items: Rich[] = [];
  if (g) {
    if (g.test.unavailable === undefined) {
      const t = g.test;
      const significant = t.p.value <= ALPHA;
      const stat = t.statistic ? `${t.statistic.name}(${t.statistic.df.map((x) => F(x.value)).join(', ')}) = ${F(t.statistic.value.value)}, ` : '';
      items.push([`The outcomes ${significant ? 'were distributed differently' : 'were not distributed statistically significantly differently'} among the ${g.groups.length} groups (${t.name}: ${stat}${pText(t.p.value)}; ${g.n} subjects).`]);
    } else items.push([`No test, because ${g.test.unavailable}.`]);
    if (g.effect.unavailable === undefined) items.push([`Cramér's V = ${F(g.effect.value.value)}.`]);
    if (g.expected.unavailable === undefined) {
      const e = g.expected;
      items.push([e.below5 === 0 ? `Every expected count was 5 or more (the smallest was ${F(e.min.value)}).` : `${e.below5} of the ${e.cells} cells had an expected count under 5 (the smallest was ${F(e.min.value)}); the chi-squared approximation may then be poor.`]);
    }
  }
  const groups: Rich[] = (g?.groups ?? []).map((x) => r`${b(labels[x.id] ?? x.id)} (n = ${x.n}).`);
  const res = g?.residuals && g.residuals.unavailable === undefined ? g.residuals : undefined;
  if (g && res) {
    // The cells whose standardised residual lies beyond 1.96 (about 5% of the cells would, by chance under independence); beyond the Bonferroni value for the number of cells is stronger evidence.
    const flagged = g.groups.flatMap((x) => g.rows.flatMap((id, i) => { const z = res.values[x.id]?.[i]?.value; return z !== undefined && Math.abs(z) >= res.critical.value ? [{ group: x.id, row: id, z }] : []; }));
    if (flagged.length === 0) items.push([`No cell had a standardised residual beyond ±${F(res.critical.value)}: no cell had clearly more or fewer subjects than expected if the outcome and the group were independent.`]);
    else {
      const strong = flagged.filter((c) => Math.abs(c.z) >= res.bonferroni.value).length;
      items.push([`${flagged.length} of the ${res.cells} cells had a standardised residual beyond ±${F(res.critical.value)} (${strong} beyond ±${F(res.bonferroni.value)}, the same cut-off for the ${res.cells} cells together).`]);
      for (const c of flagged.slice(0, 12)) items.push(r`${b(labels[c.group] ?? c.group)}, ${outcomeTitles[c.row] ?? c.row}: ${c.z > 0 ? 'more' : 'fewer'} subjects than expected (standardised residual = ${F(c.z)}).`);
      if (flagged.length > 12) items.push([`… and ${flagged.length - 12} more cells.`]);
    }
  }
  if (g?.pairwise) items.push(...pairItems(g.pairwise, labels));
  const methods: Rich[] = [
    r`The table of counts (outcomes in the rows, groups in the columns; a row or a column with no subject left out) was tested for independence of outcome and group.`,
    reply.options.test === 'fisher'
      ? r`The test was ${b("Fisher's exact test")} (the Freeman-Halton extension for a table larger than 2 × 2).`
      : r`The test was the ${b('chi-squared test')} (Pearson's; R applies Yates' continuity correction only to a 2 × 2 table).`,
    r`${b("Cramér's V")} is sqrt(chi-squared / (n × (min(rows, columns) − 1))), from the chi-squared without continuity correction.`,
    ...(res ? [r`The ${b('standardised residual')} of a cell is (observed − expected) / sqrt(expected × (1 − row share) × (1 − column share)) (the adjusted residual of ${b('chisq.test')}); under independence it is about standard normal, so a value beyond ±1.96 marks a cell with clearly more (positive) or fewer (negative) subjects than expected. Each cell is judged alone: with ${res.cells} cells some will pass ±1.96 by chance, hence the stricter cut-off of ±${F(res.bonferroni.value)} (Bonferroni).`] : []),
    ...(g?.pairwise ? [r`Every pair of groups was then tested on its own two columns, with the same test (${reply.options.test === 'fisher' ? "Fisher's exact test" : 'the chi-squared test'}), and the p-values were adjusted by ${b("Holm's method")} over the pairs.`] : []),
  ];
  return buildInterpretation({ heading, items, before: [{ heading: 'Groups', items: groups }], tested: [], methods, software: reply.provenance, usesRstatix: false });
}

/** The sheet of the trend: a column for each group, in the order of the trend, with its counts and score, and one for the trend with the test. */
export function trendSheet(reply: TrendReply, labels: Labels, response: string, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  if (!g) return { corner: 'Trend', columns: [], rows: [] };
  const cols = [...g.groups.map((x) => ({ id: x.id, label: labels[x.id] ?? x.id, group: x })), { id: g.id, label: 'Trend', group: undefined as TrendResult['groups'][number] | undefined }];
  const { row, gap } = sheetRows(cols);
  const by = (f: (x: TrendResult['groups'][number]) => string) => (c: (typeof cols)[number]) => (c.group ? f(c.group) : '');
  const only = (f: () => string) => (c: (typeof cols)[number]) => (c.group ? '' : f());
  const t = g.test.unavailable === undefined ? g.test : undefined;
  const slope = g.slope.unavailable === undefined ? g.slope : undefined;
  const rows: SheetRow[] = [
    row('response', 'Outcome counted as the response', only(() => response)),
    gap('g0'),
    row('score', 'Score (position in the trend)', by((x) => String(x.score))),
    row('n', 'Number of subjects', by((x) => String(x.n))),
    row('events', 'With the outcome', by((x) => String(x.events))),
    row('rate', 'Response rate', by((x) => n(x.proportion, precision)), by((x) => exact(x.proportion))),
    row('ratepct', 'Response rate, %', by((x) => n(times100(x.proportion), precision)), by((x) => exact(times100(x.proportion)))),
    gap('g1'),
    row('slope', 'Change of the response rate per step', only(() => n(slope?.value, precision)), only(() => exact(slope?.value))),
    row('slopepp', 'Change per step, percentage points', only(() => (slope ? n(times100(slope.value), precision) : '')), only(() => (slope ? exact(times100(slope.value)) : ''))),
    row('test', 'Test', only(() => t?.name ?? '')),
    ...(t?.statistic ? [row('stat', t.statistic.name, only(() => n(t.statistic?.value, precision)), only(() => exact(t.statistic?.value))), row('df', 'df', only(() => n(t.statistic?.df[0], precision)))] : []),
    row('p', 'P value', only(() => (t ? pCell(t.p.value) : '')), only(() => (t ? exact(t.p) : ''))),
    ...(convention === 'none' ? [] : [row('stars', 'P value summary', only(() => (t ? stars(t.p.value, convention) : '')))]),
  ];
  return { corner: 'Trend of the response', columns: cols.map((c) => ({ id: c.id, label: c.label })), rows };
}

/** What R said besides its numbers, and what the browser left out or assumed, one line each. */
export function trendNotes(g: TrendResult | undefined, input: Pick<ContingencyInput, 'notes' | 'empty'>): ResultNote[] {
  const out: ResultNote[] = input.notes.map((text) => ({ id: 'general', label: 'Table', text }));
  if (input.empty.length > 0) out.push({ id: 'general', label: 'Table', text: `Not tested: ${input.empty.length === 1 ? 'the column' : 'the columns'} ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no subject.` });
  if (!g) return out;
  if (g.test.unavailable) out.push({ id: g.id, label: 'Test', text: `No test: ${g.test.unavailable}.` });
  for (const w of g.warnings) out.push({ id: g.id, label: 'Test', text: `R: ${w.replace(/\s+/g, ' ')}.` });
  return out;
}

/** The Interpretation of the trend: the rate of each group in order, the direction and size of the trend, and the test. */
export function trendInterpretation(reply: TrendReply, labels: Labels, response: string, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const g = reply.results[0];
  const F = (v: number) => fmt(v, precision);
  const groups: Rich[] = (g?.groups ?? []).map((x) => r`${b(labels[x.id] ?? x.id)} (n = ${x.n}): ${x.events} of ${x.n} had the outcome, ${F(x.proportion.value * 100)}%.`);
  const items: Rich[] = [];
  if (g) {
    if (g.test.unavailable === undefined) {
      const t = g.test;
      const significant = t.p.value <= ALPHA;
      const direction = g.slope.unavailable === undefined ? (g.slope.value.value > 0 ? 'rose' : g.slope.value.value < 0 ? 'fell' : 'did not change') : 'changed';
      const stat = t.statistic ? `${t.statistic.name}(${t.statistic.df.map((x) => F(x.value)).join(', ')}) = ${F(t.statistic.value.value)}, ` : '';
      items.push([`The response rate ${significant ? `${direction} statistically significantly` : 'showed no statistically significant trend'} along the ${g.groups.length} groups (${stat}${pText(t.p.value)}).`]);
    } else items.push([`No test, because ${g.test.unavailable}.`]);
    if (g.slope.unavailable === undefined) items.push([`The response rate changed by ${F(g.slope.value.value * 100)} percentage points per step (weighted least squares line).`]);
  }
  const methods: Rich[] = [
    r`The response was the outcome ${b(response)}; the groups were taken in the order of the columns of the table, with the scores ${b('1, 2, 3 …')}.`,
    r`The trend was tested by the ${b('chi-squared test for trend in proportions')} (${b('prop.trend.test')}), which tests the slope of a weighted least squares line of the response rates against the scores; the change per step is that slope.`,
  ];
  return buildInterpretation({ heading, items, before: [{ heading: 'Groups', items: groups }], tested: [], methods, software: reply.provenance, usesRstatix: false });
}
