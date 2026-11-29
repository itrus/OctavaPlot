import { describe, expect, it } from 'vitest';
import { createContingencyTable } from '../../defaults';
import type { ContingencyTest, DataTable } from '../../types';
import { contingencyInput, contingencyRequest, DEFAULT_CONTINGENCY_TEST } from './contingency';
import { readComparisonReply, type ComparisonReply } from './contingencyReply';
import { comparisonInterpretation, comparisonNotes, comparisonSheet } from './contingencyComparisonText';
import { interpretationText } from '../methods';
import { comparisonRScript } from '../rScript';
import { TT_CHISQ_REPLY, TT_FISHER_REPLY, TT_NONE_REPLY, TT_ZERO_REPLY } from '../__tests__/rReplies';

const TWO: ContingencyTest = { ...DEFAULT_CONTINGENCY_TEST, procedure: 'two_by_two' };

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

const read = (reply: unknown): ComparisonReply => {
  const r = readComparisonReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const LABELS = { g1: 'Drug', g2: 'Placebo' };

describe('contingencyInput for two groups', () => {
  it('takes the first two columns, with a note naming the others, and the response against all other rows', () => {
    const input = contingencyInput(table([[12, 8], [5, 15], [1, 2]], ['Response', 'No response']), TWO);
    expect(input.refusal).toBeNull();
    expect(input.groups.map((g) => [g.id, g.events, g.n])).toEqual([['g1', 12, 20], ['g2', 5, 20]]);
    expect(input.notes).toEqual(['Only the first two columns are compared; Arm 3 is not used.']);
  });

  it('refuses fewer than 2 columns, and a first or second column with no subject', () => {
    expect(contingencyInput(table([[5, 5]], ['A', 'B']), TWO).refusal).toMatch(/at least 2 columns/);
    expect(contingencyInput(table([[5, 5], [0, 0], [3, 3]], ['A', 'B']), TWO).refusal).toMatch(/Arm 2 has none/);
  });

  it('sends exactly the two groups with the test, and the response rate request is unchanged', () => {
    const t = table([[12, 8], [5, 15], [1, 2]], ['Response', 'No response']);
    expect(contingencyRequest({ ...TWO, comparison: 'chisq' }, 0.9, contingencyInput(t, TWO))).toEqual({
      protocol: 1,
      procedure: 'two_by_two',
      options: { level: 0.9, test: 'chisq' },
      input: { design: 'counts', groups: [{ id: 'g1', events: 12, n: 20 }, { id: 'g2', events: 5, n: 20 }] },
    });
    expect(contingencyRequest(DEFAULT_CONTINGENCY_TEST, 0.95, contingencyInput(t, DEFAULT_CONTINGENCY_TEST))?.options).toEqual({ level: 0.95, interval: 'clopper_pearson' });
  });
});

describe('the reply of R to a 2 x 2 comparison', () => {
  // R's own values for the table (12, 8 / 5, 15): prop.test(c(12, 5), c(20, 20), correct = FALSE), fisher.test, chisq.test.
  it("agrees with R for Fisher's exact test: risk difference 0.35 [0.06345, 0.63655], odds ratio 4.319 [0.9817, 21.95], p = 0.05355", () => {
    const reply = read(TT_FISHER_REPLY);
    expect(reply.status).toBe('ok');
    expect(reply.options).toEqual({ level: 0.95, test: 'fisher' });
    const g = reply.results[0];
    expect([g.a.events, g.a.n, g.b.events, g.b.n]).toEqual([12, 20, 5, 20]);
    const rd = g.riskDifference;
    const or = g.oddsRatio;
    if (rd.unavailable !== undefined || or.unavailable !== undefined || g.test.unavailable !== undefined) throw new Error('parts expected');
    expect(rd.value.value).toBeCloseTo(0.35, 12);
    expect(rd.interval[0].value).toBeCloseTo(0.0634495117918364, 12);
    expect(rd.interval[1].value).toBeCloseTo(0.636550488208164, 12);
    expect(or.value.value).toBeCloseTo(4.31906351485885, 10);
    expect(or.interval[0].value).toBeCloseTo(0.981708038156307, 10);
    expect(or.interval[1].value).toBeCloseTo(21.9468199905136, 8);
    expect(g.test.name).toBe("Fisher's exact test");
    expect(g.test.p.value).toBeCloseTo(0.0535509925943741, 12);
    expect(g.test.statistic).toBeUndefined();
    expect(g.output).toContain('Fisher');
  });

  it('agrees with R for the chi-squared test with Yates correction: X-squared = 3.683 on 1 df, p = 0.05497', () => {
    const g = read(TT_CHISQ_REPLY).results[0];
    if (g.test.unavailable !== undefined) throw new Error('test expected');
    expect(g.test.name).toBe('Chi-squared test');
    expect(g.test.statistic?.value.value).toBeCloseTo(3.68286445012788, 10);
    expect(g.test.statistic?.df.map((d) => d.value)).toEqual([1]);
    expect(g.test.p.value).toBeCloseTo(0.0549743287216943, 12);
    expect(g.test.method).toMatch(/Yates/);
  });

  it('has an infinite odds ratio with a finite lower limit when a cell is 0 (10 of 10 against 0 of 10: fisher.test gives Inf, 11.14 to Inf)', () => {
    const g = read(TT_ZERO_REPLY).results[0];
    if (g.oddsRatio.unavailable !== undefined || g.test.unavailable !== undefined) throw new Error('parts expected');
    expect(g.oddsRatio.value.value).toBe(Infinity);
    expect(g.oddsRatio.interval[0].value).toBeCloseTo(11.1359131400244, 8);
    expect(g.oddsRatio.interval[1].value).toBe(Infinity);
    expect(g.test.p.value).toBeCloseTo(1.0825088224469e-5, 15);
  });

  it('says why there is no odds ratio and no test when nobody has the outcome, and keeps the risk difference (status partial)', () => {
    const reply = read(TT_NONE_REPLY);
    expect(reply.status).toBe('partial');
    const g = reply.results[0];
    expect(g.riskDifference.unavailable).toBeUndefined();
    expect(g.oddsRatio.unavailable).toMatch(/needs subjects with the outcome and subjects without it/);
    expect(g.test.unavailable).toMatch(/needs subjects/);
    expect(comparisonNotes(g, { notes: [] }).map((n) => n.text)).toEqual([
      expect.stringMatching(/^No odds ratio: needs subjects/),
      expect.stringMatching(/^No test: needs subjects/),
    ]);
  });

  it('says what it cannot read', () => {
    expect(readComparisonReply({ status: 'ok', procedure: 'two_by_two', options: { level: 0.95, test: 'exotic' }, results: [] })).toEqual({ ok: false, error: 'This version cannot read options.test of the reply.' });
    expect(readComparisonReply(TT_FISHER_REPLY).ok).toBe(true);
    expect(readComparisonReply({ status: 'ok', procedure: 'response_rate', options: {}, results: [] }).ok).toBe(false);
  });
});

describe('the sheet and the Interpretation of a 2 x 2 comparison', () => {
  const fisher = read(TT_FISHER_REPLY);

  it('has the counts of each group and the comparison in its own column', () => {
    const sheet = comparisonSheet(fisher, LABELS, 'Response', 'three', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Drug', 'Placebo', 'Comparison']);
    const cells = (key: string) => sheet.rows.find((r) => r.key === key)?.cells;
    expect(cells('n')).toEqual(['20', '20', '']);
    expect(cells('events')).toEqual(['12', '5', '']);
    expect(cells('others')).toEqual(['8', '15', '']);
    expect(cells('ratepct')).toEqual(['60', '25', '']);
    expect(cells('rd')).toEqual(['', '', '0.35']);
    expect(cells('rdci')).toEqual(['', '', '0.06345 to 0.6366']);
    expect(cells('rdppci')).toEqual(['', '', '6.345 to 63.66']);
    expect(cells('or')).toEqual(['', '', '4.319']);
    expect(cells('orci')).toEqual(['', '', '0.9817 to 21.95']);
    expect(cells('test')).toEqual(['', '', "Fisher's exact test"]);
    expect(cells('p')).toEqual(['', '', '0.0536']);
    expect(cells('stars')).toEqual(['', '', 'ns']);
    expect(sheet.rows.find((r) => r.key === 'p')?.exact?.[2]).toBe('0.0535509925943741');
    expect(sheet.rows.find((r) => r.key === 'stat')).toBeUndefined();
  });

  it('has the statistic and its df for the chi-squared test, and no asterisks when the convention is none', () => {
    const sheet = comparisonSheet(read(TT_CHISQ_REPLY), LABELS, 'Response', 'none', 4);
    expect(sheet.rows.find((r) => r.key === 'stat')?.cells[2]).toBe('3.683');
    expect(sheet.rows.find((r) => r.key === 'df')?.cells[2]).toBe('1');
    expect(sheet.rows.find((r) => r.key === 'stars')).toBeUndefined();
  });

  it('shows an infinite odds ratio as the infinity sign, and the empty cells of a part that R could not give', () => {
    const zero = comparisonSheet(read(TT_ZERO_REPLY), LABELS, 'Response', 'three', 4);
    expect(zero.rows.find((r) => r.key === 'or')?.cells[2]).toBe('∞');
    expect(zero.rows.find((r) => r.key === 'orci')?.cells[2]).toBe('11.14 to ∞');
    const none = comparisonSheet(read(TT_NONE_REPLY), LABELS, 'Response', 'three', 4);
    expect(none.rows.find((r) => r.key === 'or')?.cells[2]).toBe('');
    expect(none.rows.find((r) => r.key === 'p')?.cells[2]).toBe('');
  });

  it('reports the groups, the risk difference in percentage points, the odds ratio and the test, and the methods name the calculations (R only)', () => {
    const text = interpretationText(comparisonInterpretation(fisher, LABELS, 'Response', 'Comparison', 4));
    expect(text).toContain('Drug (n = 20): 12 of 20 had the outcome, 60%.');
    expect(text).toContain('Risk difference, Drug minus Placebo: 35 percentage points (95% CI [6.345, 63.66]).');
    expect(text).toContain('Odds ratio, Drug over Placebo: 4.319 (95% CI [0.9817, 21.95]).');
    expect(text).toContain("did not differ statistically significantly (Fisher's exact test: p = .054).");
    expect(text).toContain('prop.test');
    expect(text).toContain('fisher.test');
    expect(text).not.toContain('rstatix');
    const chisq = interpretationText(comparisonInterpretation(read(TT_CHISQ_REPLY), LABELS, 'Response', 'Comparison', 4));
    expect(chisq).toContain('(Chi-squared test: chi-squared(1) = 3.683, p = .055)');
    expect(chisq).toContain("Yates' continuity correction");
    const none = interpretationText(comparisonInterpretation(read(TT_NONE_REPLY), LABELS, 'Response', 'Comparison', 4));
    expect(none).toContain('No odds ratio, because needs subjects with the outcome');
  });
});

describe('comparisonRScript', () => {
  const input = contingencyInput(table([[12, 8], [5, 15]], ['Response', 'No response']), TWO);

  it('has the 2 x 2 table, the three calls, and the chi-squared test only when asked for', () => {
    const fisher = comparisonRScript(contingencyRequest(TWO, 0.95, input)!, LABELS_BY_ID, 'Trial', 'Response');
    expect(fisher).toContain('tab <- matrix(c(12, 8, 5, 15), nrow = 2, byrow = TRUE,');
    expect(fisher).toContain('group = c("Drug", "Placebo")');
    expect(fisher).toContain('print(prop.test(c(12, 5), c(20, 20), conf.level = 0.95, correct = FALSE))');
    expect(fisher).toContain('print(fisher.test(tab, conf.level = 0.95))');
    expect(fisher).not.toContain('chisq.test');
    const chisq = comparisonRScript(contingencyRequest({ ...TWO, comparison: 'chisq' }, 0.9, input)!, LABELS_BY_ID, 'Trial', 'Response');
    expect(chisq).toContain('print(chisq.test(tab))');
    expect(chisq).toContain('conf.level = 0.9');
  });
});

const LABELS_BY_ID = { g1: 'Drug', g2: 'Placebo' };
