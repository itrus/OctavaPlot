import { describe, expect, it } from 'vitest';
import { createColumnTable, createContingencyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { CONTINGENCY_INFO, contingencyInput, contingencyRequest, contingencyTestOf, DEFAULT_CONTINGENCY_TEST, INTERVAL_INFO } from './contingency';
import { contingencyRScript } from '../rScript';

/** A contingency table: columns of counts (null = empty cell) with the titles of the rows; every cell has an ID of its own. */
function table(columns: Array<Array<number | null>>, titles: string[], excluded: Array<[number, number]> = []): DataTable {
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
      observations: Array.from({ length: rows }, (_, ri) => ({ id: `o${gi}-${ri}`, value: cells[ri] ?? null, ...(excluded.some(([g, r]) => g === gi && r === ri) ? { excluded: true } : {}) })),
    })),
  };
}

describe('contingencyInput', () => {
  it('refuses a table that is not a contingency table, with the reason', () => {
    expect(contingencyInput(createColumnTable('C', false), DEFAULT_CONTINGENCY_TEST).refusal).toMatch(/needs a contingency table/);
  });

  it('reads rows as outcomes and columns as groups: n is the whole of the column, events the count of the response row', () => {
    const input = contingencyInput(table([[8, 12], [3, 7, 10]], ['Response', 'No response', 'Not evaluable']), DEFAULT_CONTINGENCY_TEST);
    expect(input.refusal).toBeNull();
    expect(input.outcomes.map((o) => o.title)).toEqual(['Response', 'No response', 'Not evaluable']);
    expect(input.groups.map((g) => [g.id, g.counts, g.n, g.events])).toEqual([['g1', [8, 12, 0], 20, 8], ['g2', [3, 7, 10], 20, 3]]);
    expect(input.response?.title).toBe('Response');
  });

  it('counts the row chosen as the response, and falls back on the first row (with a note) when it is gone', () => {
    const t = table([[8, 12], [3, 7]], ['Response', 'No response']);
    const second = contingencyInput(t, { ...DEFAULT_CONTINGENCY_TEST, response: 'r1' });
    expect(second.groups.map((g) => g.events)).toEqual([12, 7]);
    expect(second.response?.title).toBe('No response');
    const gone = contingencyInput(t, { ...DEFAULT_CONTINGENCY_TEST, response: 'deleted' });
    expect(gone.response?.title).toBe('Response');
    expect(gone.notes[0]).toMatch(/no longer among the rows/);
  });

  it('names a row without a title "Row n", and counts empty cells as 0 (said in the notes)', () => {
    const input = contingencyInput(table([[5, null], [2, 4]], ['A']), DEFAULT_CONTINGENCY_TEST);
    expect(input.outcomes.map((o) => o.title)).toEqual(['A', 'Row 2']);
    expect(input.groups[0].counts).toEqual([5, 0]);
    expect(input.notes).toEqual(['1 empty cell was counted as 0.']);
  });

  it('refuses a count that is not a whole number of 0 or more, or is excluded, naming the cell', () => {
    expect(contingencyInput(table([[2.5, 3], [1, 2]], ['A', 'B']), DEFAULT_CONTINGENCY_TEST).refusal).toBe('the cell of Arm 1 in the row A holds 2.5; a count must be a whole number of 0 or more.');
    expect(contingencyInput(table([[1, 2], [1, -2]], ['A', 'B']), DEFAULT_CONTINGENCY_TEST).refusal).toMatch(/Arm 2 in the row B holds -2/);
    expect(contingencyInput(table([[1, 2], [1, 2]], ['A', 'B'], [[1, 0]]), DEFAULT_CONTINGENCY_TEST).refusal).toMatch(/Arm 2 in the row A is excluded/);
  });

  it('refuses fewer than 2 rows, and a table with no subject; sets aside a column with none', () => {
    expect(contingencyInput(table([[5]], ['A']), DEFAULT_CONTINGENCY_TEST).refusal).toMatch(/at least 2 rows/);
    expect(contingencyInput(table([[0, 0], []], ['A', 'B']), DEFAULT_CONTINGENCY_TEST).refusal).toMatch(/No column has a subject/);
    const input = contingencyInput(table([[1, 2], [0, 0], [3, 4]], ['A', 'B']), DEFAULT_CONTINGENCY_TEST);
    expect(input.groups.map((g) => g.id)).toEqual(['g1', 'g3']);
    expect(input.empty).toEqual(['Arm 2']);
  });

  it('reads the sample table (Cured, Improved, No change; one column of 71)', () => {
    const input = contingencyInput(createContingencyTable('Sample', true), DEFAULT_CONTINGENCY_TEST);
    expect(input.groups.map((g) => [g.label, g.n, g.events])).toEqual([['Cases', 71, 38]]);
  });
});

describe('contingencyRequest', () => {
  const input = contingencyInput(table([[8, 12], [3, 7]], ['Response', 'No response']), DEFAULT_CONTINGENCY_TEST);

  it('sends events and n of each group by its ID, with the level and the interval', () => {
    expect(contingencyRequest({ ...DEFAULT_CONTINGENCY_TEST, interval: 'wilson' }, 0.9, input)).toEqual({
      protocol: 1,
      procedure: 'response_rate',
      options: { level: 0.9, interval: 'wilson' },
      input: { design: 'counts', groups: [{ id: 'g1', events: 8, n: 20 }, { id: 'g2', events: 3, n: 10 }] },
    });
  });

  it('has no request when the table is refused', () => {
    expect(contingencyRequest(DEFAULT_CONTINGENCY_TEST, 0.95, contingencyInput(table([[5]], ['A']), DEFAULT_CONTINGENCY_TEST))).toBeNull();
  });
});

describe('the settings', () => {
  it('start as the response rate with the exact interval, and an analysis of another kind has the defaults', () => {
    expect(contingencyTestOf({})).toEqual({ procedure: 'response_rate', interval: 'clopper_pearson', comparison: 'fisher' });
    expect(Object.keys(CONTINGENCY_INFO)).toEqual(['response_rate', 'two_by_two', 'table_test', 'proportion_trend']);
    expect(Object.keys(INTERVAL_INFO)).toEqual(['clopper_pearson', 'wilson', 'agresti_coull']);
  });
});

describe('contingencyRScript', () => {
  const input = contingencyInput(table([[8, 12], [3, 7]], ['Response', 'No response']), DEFAULT_CONTINGENCY_TEST);
  const labels = { g1: 'Arm 1', g2: 'Arm 2' };

  it('has the counts, named as in the table, and the call of each interval', () => {
    const exact = contingencyRScript(contingencyRequest(DEFAULT_CONTINGENCY_TEST, 0.95, input)!, labels, 'Trial', 'Response');
    expect(exact).toContain('group = c("Arm 1", "Arm 2")');
    expect(exact).toContain('x = c(8, 3)');
    expect(exact).toContain('n = c(20, 10)');
    expect(exact).toContain('print(binom.test(x, n, conf.level = 0.95))');
    expect(exact).not.toContain('agresti_coull <-');
    const wilson = contingencyRScript(contingencyRequest({ ...DEFAULT_CONTINGENCY_TEST, interval: 'wilson' }, 0.9, input)!, labels, 'Trial', 'Response');
    expect(wilson).toContain('print(prop.test(x, n, conf.level = 0.9, correct = FALSE))');
    const ac = contingencyRScript(contingencyRequest({ ...DEFAULT_CONTINGENCY_TEST, interval: 'agresti_coull' }, 0.95, input)!, labels, 'Trial', 'Response');
    expect(ac).toContain('agresti_coull <- function(x, n, conf.level = 0.95)');
    expect(ac).toContain('print(agresti_coull(x, n, 0.95))');
  });

  it('numbers two columns with the same name', () => {
    const script = contingencyRScript(contingencyRequest(DEFAULT_CONTINGENCY_TEST, 0.95, input)!, { g1: 'Arm', g2: 'Arm' }, 'Trial', 'Response');
    expect(script).toContain('group = c("Arm", "Arm (2)")');
  });
});
