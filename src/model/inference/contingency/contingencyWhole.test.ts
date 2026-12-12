import { describe, expect, it } from 'vitest';
import { createContingencyTable } from '../../defaults';
import type { ContingencyTest, DataTable } from '../../types';
import { contingencyInput, contingencyRequest, countTable, DEFAULT_CONTINGENCY_TEST } from './contingency';
import { readTableReply, readTrendReply, type TableReply, type TrendReply } from './contingencyReply';
import { tableInterpretation, tableNotes, tableSheet, trendInterpretation, trendNotes, trendSheet } from './contingencyWholeText';
import { interpretationText } from '../methods';
import { tableRScript, trendRScript } from '../rScript';
import { RC_CHISQ_REPLY, RC_FISHER_REPLY, RC_SMALL_REPLY, TR_REPLY } from '../__tests__/rReplies';

const TABLE: ContingencyTest = { ...DEFAULT_CONTINGENCY_TEST, procedure: 'table_test' };
const TREND: ContingencyTest = { ...DEFAULT_CONTINGENCY_TEST, procedure: 'proportion_trend' };

/** A contingency table: columns of counts with the titles of the rows; every cell has an ID of its own. */
function table(columns: Array<Array<number | null>>, titles: string[]): DataTable {
  const t = createContingencyTable('Trial', false);
  const rows = Math.max(titles.length, ...columns.map((c) => c.length)) + 2;
  return {
    ...t,
    rowCount: rows,
    rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, title: titles[i] ?? '' })),
    groups: columns.map((cells, gi) => ({
      ...t.groups[0],
      id: `g${gi + 1}`,
      name: `Arm ${gi + 1}`,
      observations: Array.from({ length: rows }, (_, ri) => ({ id: `o${gi}-${ri}`, value: cells[ri] ?? null })),
    })),
  };
}

const readTable = (reply: unknown): TableReply => {
  const r = readTableReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const readTrend = (reply: unknown): TrendReply => {
  const r = readTrendReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const LABELS = { g1: 'Low', g2: 'Mid', g3: 'High', g4: 'Top' };
const ROWS = { r1: 'Cured', r2: 'Improved', r3: 'No change' };
const COUNTS = { g1: { r1: 20, r2: 10, r3: 5 }, g2: { r1: 12, r2: 15, r3: 8 }, g3: { r1: 6, r2: 14, r3: 15 } };

describe('contingencyInput for the whole table', () => {
  it('takes every column with subjects and every row with subjects, and leaves out (and says) a column or a row that has none', () => {
    const input = contingencyInput(table([[20, 10, 5, 0], [12, 15, 8, 0], [0, 0, 0, 0], [6, 14, 15, 0]], ['A', 'B', 'C', 'D']), TABLE);
    expect(input.refusal).toBeNull();
    expect(input.groups.map((g) => g.id)).toEqual(['g1', 'g2', 'g4']);
    expect(input.empty).toEqual(['Arm 3']);
    expect(input.notes).toEqual(['D has no subject in any group and is left out of the test.']);
  });

  it('refuses fewer than 2 columns with subjects, and fewer than 2 rows with subjects', () => {
    expect(contingencyInput(table([[5, 5], [0, 0]], ['A', 'B']), TABLE).refusal).toMatch(/at least 2 columns with subjects/);
    expect(contingencyInput(table([[5, 0], [3, 0]], ['A', 'B']), TABLE).refusal).toMatch(/at least 2 rows with subjects/);
  });

  it('sends the rows and the counts of each group in them, by ID, with the test and no response', () => {
    const t = table([[20, 10, 5, 0], [12, 15, 8, 0], [6, 14, 15, 0]], ['A', 'B', 'C', 'D']);
    expect(contingencyRequest({ ...TABLE, comparison: 'chisq' }, 0.95, contingencyInput(t, TABLE))).toEqual({
      protocol: 1,
      procedure: 'table_test',
      options: { level: 0.95, test: 'chisq' },
      input: { design: 'table', rows: ['r0', 'r1', 'r2'], groups: [{ id: 'g1', counts: [20, 10, 5] }, { id: 'g2', counts: [12, 15, 8] }, { id: 'g3', counts: [6, 14, 15] }] },
    });
  });

  it('gives the counts by group and row for the sheet', () => {
    const input = contingencyInput(table([[1, 2], [3, 4]], ['A', 'B']), TABLE);
    expect(countTable(input)).toEqual({ g1: { r0: 1, r1: 2 }, g2: { r0: 3, r1: 4 } });
  });
});

describe('contingencyInput for the trend', () => {
  it('takes the columns with subjects in the order of the table (at least 2), the response against all the others', () => {
    const t = table([[4, 26], [9, 21], [0, 0], [14, 16]], ['Response', 'No response']);
    const input = contingencyInput(t, TREND);
    expect(input.groups.map((g) => [g.id, g.events, g.n])).toEqual([['g1', 4, 30], ['g2', 9, 30], ['g4', 14, 30]]);
    expect(input.empty).toEqual(['Arm 3']);
    expect(contingencyRequest(TREND, 0.95, input)).toEqual({
      protocol: 1,
      procedure: 'proportion_trend',
      options: { level: 0.95 },
      input: { design: 'counts', groups: [{ id: 'g1', events: 4, n: 30 }, { id: 'g2', events: 9, n: 30 }, { id: 'g4', events: 14, n: 30 }] },
    });
    expect(contingencyInput(table([[4, 26], [0, 0]], ['A', 'B']), TREND).refusal).toMatch(/at least 2 columns with subjects/);
  });
});

describe('the reply of R to a test of the whole table', () => {
  // R's own values for the table (20, 10, 5 / 12, 15, 8 / 6, 14, 15 by group): chisq.test, fisher.test, and Cramer's V by hand from X-squared.
  it("agrees with R for the chi-squared test: X-squared = 14.509 on 4 df, p = 0.005835, Cramér's V = 0.2629, smallest expected count 9.333", () => {
    const reply = readTable(RC_CHISQ_REPLY);
    expect(reply.status).toBe('ok');
    expect(reply.options).toEqual({ level: 0.95, test: 'chisq' });
    const g = reply.results[0];
    expect(g.n).toBe(105);
    expect(g.rows).toEqual(['r1', 'r2', 'r3']);
    expect(g.groups.map((x) => [x.id, x.n])).toEqual([['g1', 35], ['g2', 35], ['g3', 35]]);
    if (g.test.unavailable !== undefined || g.effect.unavailable !== undefined || g.expected.unavailable !== undefined) throw new Error('parts expected');
    expect(g.test.statistic?.value.value).toBeCloseTo(14.5092539039907, 10);
    expect(g.test.statistic?.df.map((d) => d.value)).toEqual([4]);
    expect(g.test.p.value).toBeCloseTo(0.00583516307330069, 13);
    expect(g.effect.value.value).toBeCloseTo(0.262852972699756, 12);
    expect(g.expected.min.value).toBeCloseTo(9.33333333333333, 10);
    expect([g.expected.below5, g.expected.cells]).toEqual([0, 9]);
  });

  it('agrees with R for the Fisher-Freeman-Halton test of the same table: p = 0.006503, with no statistic', () => {
    const g = readTable(RC_FISHER_REPLY).results[0];
    if (g.test.unavailable !== undefined) throw new Error('test expected');
    expect(g.test.name).toBe("Fisher's exact test");
    expect(g.test.p.value).toBeCloseTo(0.00650274659347986, 13);
    expect(g.test.statistic).toBeUndefined();
    expect(g.test.calculation).toMatch(/Freeman-Halton/);
  });

  it('passes on R\'s warning for a small table where every expected count is under 5 (X-squared = 7.1175, p = 0.1298, V = 0.5232)', () => {
    const g = readTable(RC_SMALL_REPLY).results[0];
    if (g.test.unavailable !== undefined || g.expected.unavailable !== undefined || g.effect.unavailable !== undefined) throw new Error('parts expected');
    expect(g.test.statistic?.value.value).toBeCloseTo(7.1175, 10);
    expect(g.test.p.value).toBeCloseTo(0.129807650358752, 12);
    expect(g.effect.value.value).toBeCloseTo(0.523211238411409, 12);
    expect([g.expected.below5, g.expected.cells]).toEqual([9, 9]);
    expect(g.warnings).toEqual(['Chi-squared approximation may be incorrect']);
    expect(tableNotes(g, { notes: [], empty: [] }).map((x) => x.text)).toEqual(['R: Chi-squared approximation may be incorrect.']);
  });

  it('says what it cannot read', () => {
    expect(readTableReply({ status: 'ok', procedure: 'table_test', options: { level: 0.95, test: 'exotic' }, results: [] })).toEqual({ ok: false, error: 'This version cannot read options.test of the reply.' });
    expect(readTableReply({ status: 'ok', procedure: 'table_test', options: { level: 0.95, test: 'fisher' }, results: [{ id: 'table', n: 1, rows: [], groups: [], test: {} }] }).ok).toBe(false);
  });
});

describe('the sheet and the Interpretation of a test of the whole table', () => {
  const chisq = readTable(RC_CHISQ_REPLY);

  it('has a row of counts for each outcome (with the total in the column of the table), then the test, the effect size and the expected counts', () => {
    const sheet = tableSheet(chisq, LABELS, ROWS, COUNTS, 'three', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Low', 'Mid', 'High', 'Table']);
    const cells = (key: string) => sheet.rows.find((r) => r.key === key)?.cells;
    expect(cells('row-r1')).toEqual(['20', '12', '6', '38']);
    expect(cells('row-r2')).toEqual(['10', '15', '14', '39']);
    expect(cells('row-r3')).toEqual(['5', '8', '15', '28']);
    expect(sheet.rows.find((r) => r.key === 'row-r1')?.label).toBe('Cured');
    expect(cells('n')).toEqual(['35', '35', '35', '105']);
    expect(cells('test')).toEqual(['', '', '', "Chi-squared test"]);
    expect(cells('stat')).toEqual(['', '', '', '14.51']);
    expect(cells('df')).toEqual(['', '', '', '4']);
    expect(cells('p')).toEqual(['', '', '', '0.0058']);
    expect(cells('stars')).toEqual(['', '', '', '**']);
    expect(cells('v')).toEqual(['', '', '', '0.2629']);
    expect(cells('minexp')).toEqual(['', '', '', '9.333']);
    expect(cells('below5')).toEqual(['', '', '', '0 of 9']);
  });

  it('has no statistic row for Fisher\'s test', () => {
    const sheet = tableSheet(readTable(RC_FISHER_REPLY), LABELS, ROWS, COUNTS, 'none', 4);
    expect(sheet.rows.find((r) => r.key === 'stat')).toBeUndefined();
    expect(sheet.rows.find((r) => r.key === 'stars')).toBeUndefined();
    expect(sheet.rows.find((r) => r.key === 'p')?.exact?.[3]).toBe('0.00650274659347986');
  });

  it('reports the test with its effect size, and what the expected counts say about the approximation', () => {
    const text = interpretationText(tableInterpretation(chisq, LABELS, 'Test of the table', 4));
    expect(text).toContain('The outcomes were distributed differently among the 3 groups (Chi-squared test: chi-squared(4) = 14.51, p = .006; 105 subjects).');
    expect(text).toContain("Cramér's V = 0.2629.");
    expect(text).toContain('Every expected count was 5 or more (the smallest was 9.333).');
    expect(text).toContain('Low (n = 35).');
    expect(text).not.toContain('rstatix');
    const small = interpretationText(tableInterpretation(readTable(RC_SMALL_REPLY), LABELS, 'Test of the table', 4));
    expect(small).toContain('were not distributed statistically significantly differently');
    expect(small).toContain('9 of the 9 cells had an expected count under 5 (the smallest was 1.231); the chi-squared approximation may then be poor.');
    expect(interpretationText(tableInterpretation(readTable(RC_FISHER_REPLY), LABELS, 'Test of the table', 4))).toContain('Freeman-Halton');
  });
});

describe('the reply of R to a trend', () => {
  // R's own values: prop.trend.test(c(4, 9, 14, 19), rep(30, 4)) and the weighted least squares slope.
  it('agrees with R: X-squared = 17.626 on 1 df, p = 2.688e-05, 0.1667 more response per step', () => {
    const reply = readTrend(TR_REPLY);
    expect(reply.status).toBe('ok');
    const g = reply.results[0];
    expect(g.groups.map((x) => [x.id, x.events, x.n, x.score])).toEqual([['g1', 4, 30, 1], ['g2', 9, 30, 2], ['g3', 14, 30, 3], ['g4', 19, 30, 4]]);
    if (g.test.unavailable !== undefined || g.slope.unavailable !== undefined) throw new Error('parts expected');
    expect(g.test.statistic?.value.value).toBeCloseTo(17.6263219741481, 10);
    expect(g.test.statistic?.df.map((d) => d.value)).toEqual([1]);
    expect(g.test.p.value).toBeCloseTo(2.68841516157941e-5, 15);
    expect(g.slope.value.value).toBeCloseTo(1 / 6, 12);
    expect(g.groups[3].proportion.value).toBeCloseTo(19 / 30, 14);
  });

  it('has the groups with their score, and the trend in its own column', () => {
    const sheet = trendSheet(readTrend(TR_REPLY), LABELS, 'Response', 'three', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Low', 'Mid', 'High', 'Top', 'Trend']);
    const cells = (key: string) => sheet.rows.find((r) => r.key === key)?.cells;
    expect(cells('score')).toEqual(['1', '2', '3', '4', '']);
    expect(cells('events')).toEqual(['4', '9', '14', '19', '']);
    expect(cells('ratepct')).toEqual(['13.33', '30', '46.67', '63.33', '']);
    expect(cells('slopepp')).toEqual(['', '', '', '', '16.67']);
    expect(cells('stat')).toEqual(['', '', '', '', '17.63']);
    expect(cells('p')).toEqual(['', '', '', '', '< 0.0001']);
    expect(cells('stars')).toEqual(['', '', '', '', '***']);
  });

  it('reports the direction, the size and the test, and the methods name prop.trend.test', () => {
    const text = interpretationText(trendInterpretation(readTrend(TR_REPLY), LABELS, 'Response', 'Trend of the response', 4));
    expect(text).toContain('Low (n = 30): 4 of 30 had the outcome, 13.33%.');
    expect(text).toContain('The response rate rose statistically significantly along the 4 groups (chi-squared(1) = 17.63, p < .001).');
    expect(text).toContain('changed by 16.67 percentage points per step');
    expect(text).toContain('prop.trend.test');
    expect(trendNotes(readTrend(TR_REPLY).results[0], { notes: ['x'], empty: ['Arm 3'] }).map((n) => n.text)).toEqual(['x', 'Not tested: the column Arm 3 has no subject.', 'R: ANOVA F-tests on an essentially perfect fit are unreliable.']);
  });

  it('says what it cannot read', () => {
    expect(readTrendReply({ status: 'ok', procedure: 'proportion_trend', options: {}, results: [] })).toEqual({ ok: false, error: 'This version cannot read options.level of the reply.' });
  });
});

describe('the R scripts of the whole table and the trend', () => {
  const t = table([[20, 10, 5], [12, 15, 8], [6, 14, 15]], ['Cured', 'Improved', 'No change']);
  const labels = { g1: 'Low', g2: 'Mid', g3: 'High' };
  const rowLabels = { r0: 'Cured', r1: 'Improved', r2: 'No change' };

  it('has the counts as a matrix with its dimension names, the expected counts, Cramér\'s V and the test chosen', () => {
    const input = contingencyInput(t, TABLE);
    const chisq = tableRScript(contingencyRequest({ ...TABLE, comparison: 'chisq' }, 0.95, input)!, labels, rowLabels, 'Trial');
    expect(chisq).toContain('tab <- matrix(c(20, 10, 5, 12, 15, 8, 6, 14, 15), nrow = 3,');
    expect(chisq).toContain('dimnames = list(outcome = c("Cured", "Improved", "No change"), group = c("Low", "Mid", "High")))');
    expect(chisq).toContain('print(chisq.test(tab, correct = FALSE)$expected)');
    expect(chisq).toContain('print(chisq.test(tab))');
    expect(chisq).not.toContain('fisher.test');
    const fisher = tableRScript(contingencyRequest(TABLE, 0.95, input)!, labels, rowLabels, 'Trial');
    expect(fisher).toContain('print(fisher.test(tab, workspace = 2e7))');
    expect(fisher).not.toContain('print(chisq.test(tab))');
  });

  it('has the counts of the groups in order, and prop.trend.test with the scores 1, 2, 3', () => {
    const input = contingencyInput(table([[4, 26], [9, 21], [14, 16]], ['Response', 'No response']), TREND);
    const script = trendRScript(contingencyRequest(TREND, 0.95, input)!, labels, 'Trial', 'Response');
    expect(script).toContain('x = c(4, 9, 14)');
    expect(script).toContain('n = c(30, 30, 30)');
    expect(script).toContain('print(prop.trend.test(counts$x, counts$n, score = seq_len(nrow(counts))))');
  });
});

describe('the standardised residuals of the whole table', () => {
  const STDRES = { Low: [3.159171, -1.28534, -2.02861], Mid: [-0.287197, 0.856893, -0.624188], High: [-2.871974, 0.428447, 2.652798] };
  const withResiduals = () => {
    const base = RC_CHISQ_REPLY as { results: Array<Record<string, unknown>> };
    const ids = (base.results[0].groups as Array<{ id: string }>).map((x) => x.id);
    const values = Object.fromEntries(ids.map((id, k) => [id, Object.values(STDRES)[k]]));
    return { ...base, results: [{ ...base.results[0], residuals: { values, critical: 1.959964, bonferroni: 2.772921, cells: 9 } }] };
  };

  it('are read cell by cell, and the sheet has a row for each outcome with them in the columns of the groups', () => {
    const reply = readTable(withResiduals());
    const res = reply.results[0].residuals;
    expect(res && res.unavailable === undefined && res.cells).toBe(9);
    const sheet = tableSheet(reply, LABELS, ROWS, COUNTS, 'three', 4);
    const cells = (key: string) => sheet.rows.find((r) => r.key === key)?.cells;
    expect(cells('resid-r1')).toEqual(['3.159', '-0.2872', '-2.872', '']);
    expect(cells('resid-r3')).toEqual(['-2.029', '-0.6242', '2.653', '']);
    expect(sheet.rows.find((r) => r.key === 'resid-r1')?.label).toBe('Standardised residual: Cured');
  });

  it('are in the words: the cells beyond ±1.96 with the direction, the stricter cut-off for all the cells, and the method', () => {
    const words = interpretationText(tableInterpretation(readTable(withResiduals()), LABELS, 'Test of the table', 4, ROWS));
    expect(words).toMatch(/4 of the 9 cells had a standardised residual beyond ±1\.96 \(2 beyond ±2\.773, the same cut-off for the 9 cells together\)/);
    expect(words).toMatch(/Low, Cured: more subjects than expected \(standardised residual = 3\.159\)/);
    expect(words).toMatch(/High, Cured: fewer subjects than expected \(standardised residual = -2\.872\)/);
    expect(words).toMatch(/The standardised residual of a cell is \(observed − expected\)/);
  });

  it('say when no cell passes the cut-off, and are absent from an older reply', () => {
    const quiet = withResiduals();
    const flat = { ...quiet, results: [{ ...quiet.results[0], residuals: { ...(quiet.results[0].residuals as object), values: Object.fromEntries(Object.keys(STDRES).map((k) => [k, [0.5, -0.4, 0.1]])) } }] };
    expect(interpretationText(tableInterpretation(readTable(flat), LABELS, 'Test of the table', 4, ROWS))).toMatch(/No cell had a standardised residual beyond ±1\.96/);
    const old = readTable(RC_CHISQ_REPLY);
    expect(old.results[0].residuals).toBeUndefined();
    expect(tableSheet(old, LABELS, ROWS, COUNTS, 'three', 4).rows.some((r) => r.key.startsWith('resid-'))).toBe(false);
    expect(tableRScript(contingencyRequest(TABLE, 0.95, contingencyInput(table([[20, 10, 5], [12, 15, 8]], ['Cured', 'Improved', 'No change']), TABLE)) as never, {}, {}, 'T')).toContain('stdres');
  });
});
