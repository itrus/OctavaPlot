import { describe, expect, it } from 'vitest';
import { createColumnTable, createXyTable } from '../defaults';
import type { DataTable } from '../types';
import { DEFAULT_TWO_GROUP_TEST, twoGroupComparisons, twoGroupHeading, twoGroupInput, twoGroupRequest, twoGroupTestOf } from './twoGroup';

/** A column table with the given columns of cells (null = empty), each cell with an ID of its own. */
function table(columns: Array<Array<number | null>>, excluded: Array<[number, number]> = []): DataTable {
  const t = createColumnTable('T', false);
  const rows = Math.max(...columns.map((c) => c.length)) + 3;
  return {
    ...t,
    rowCount: rows,
    rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, title: '' })),
    groups: columns.map((cells, gi) => ({
      ...t.groups[0],
      id: `g${gi + 1}`,
      name: `Column ${gi + 1}`,
      observations: Array.from({ length: rows }, (_, ri) => ({ id: `o${gi}-${ri}`, value: cells[ri] ?? null, ...(excluded.some(([g, r]) => g === gi && r === ri) ? { excluded: true } : {}) })),
    })),
  };
}

const UNPAIRED = { paired: false, comparisons: 'pairs' } as const;

describe('twoGroupInput', () => {
  it('refuses a table that is not a column table, with one column, or without values, with the reason', () => {
    expect(twoGroupInput(createXyTable('XY', false)).refusal).toMatch(/needs a column table/);
    expect(twoGroupInput(table([[1, 2, 3]])).refusal).toMatch(/at least 2 columns/);
    expect(twoGroupInput(table([[], []])).refusal).toMatch(/no values/);
    expect(twoGroupInput(table([[1, 2], [3, 4]])).refusal).toBeNull();
  });
});

describe('twoGroupComparisons', () => {
  const input = twoGroupInput(table([[1, null, 3, 4], [5, 6, 7], [8, 9], [10], [11, 12]], [[0, 3]]));

  it('compares the columns two at a time: A vs B, C vs D and so on; a last column without a partner is left out', () => {
    const cs = twoGroupComparisons(input, UNPAIRED);
    expect(cs.map((c) => [c.a.label, c.b.label])).toEqual([['Column 1', 'Column 2'], ['Column 3', 'Column 4']]);
    expect(cs[0].id).toBe('g1~g2');
  });

  it('sends the values of each group, leaving out empty cells and excluded values, and counts both', () => {
    const [first] = twoGroupComparisons(input, UNPAIRED);
    expect(first.a).toEqual({ id: 'g1', label: 'Column 1', values: [1, 3], missing: 1, excluded: 1 });
    expect(first.b.values).toEqual([5, 6, 7]);
    expect(first.pairsLeftOut).toBe(0);
  });

  it('compares every column with every other when asked', () => {
    const cs = twoGroupComparisons(input, { paired: false, comparisons: 'all' });
    expect(cs).toHaveLength(10);
    expect(cs.map((c) => c.id).slice(0, 4)).toEqual(['g1~g2', 'g1~g3', 'g1~g4', 'g1~g5']);
  });

  it('pairs the rows when paired: a row with a value empty or excluded in either column is left out whole, and counted', () => {
    const [first] = twoGroupComparisons(input, { paired: true, comparisons: 'pairs' });
    // Column 1: 1, empty, 3, excluded; column 2: 5, 6, 7. Row 1 (empty / 6) and row 3 (excluded / empty) are left out.
    expect(first.a.values).toEqual([1, 3]);
    expect(first.b.values).toEqual([5, 7]);
    expect(first.pairsLeftOut).toBe(1);
  });
});

describe('twoGroupRequest', () => {
  const input = twoGroupInput(table([[1, 2, 3], [4, 5, 6]]));
  const test = { ...DEFAULT_TWO_GROUP_TEST, sides: 'greater', adjust: 'holm' } as const;

  it('sends the comparisons by ID with the options of protocol 1, and no names', () => {
    const request = twoGroupRequest(test, 0.9, twoGroupComparisons(input, test), true);
    expect(request).toEqual({
      protocol: 1,
      procedure: 'two_sample_t',
      options: { sides: 'greater', level: 0.9, adjust: 'holm', normality: true, paired: false, variances: 'welch', hedges: false },
      input: { design: 'two-group', comparisons: [{ id: 'g1~g2', a: { id: 'g1', values: [1, 2, 3] }, b: { id: 'g2', values: [4, 5, 6] } }] },
    });
    expect(JSON.stringify(request)).not.toContain('Column 1');
  });

  it('has no request when there is no comparison', () => {
    expect(twoGroupRequest(test, 0.95, [], false)).toBeNull();
  });
});

describe('the settings and the name of the test', () => {
  it('start as Welch\'s t test of the columns in pairs, two-sided, not adjusted, and keep what the analysis chose', () => {
    expect(twoGroupTestOf({})).toEqual({ procedure: 'two_sample_t', paired: false, variances: 'welch', hedges: false, sides: 'two', adjust: 'none', comparisons: 'pairs' });
    expect(twoGroupTestOf({ twoGroup: { ...DEFAULT_TWO_GROUP_TEST, paired: true } }).paired).toBe(true);
  });

  it('is named by the test: Welch, Student, paired, and the two Wilcoxon tests', () => {
    const h = (procedure: 'two_sample_t' | 'two_sample_wilcoxon', paired: boolean, variances: 'welch' | 'student' | 'levene' = 'welch') => twoGroupHeading({ procedure, paired, variances });
    expect([h('two_sample_t', false), h('two_sample_t', false, 'student'), h('two_sample_t', true), h('two_sample_t', false, 'levene')]).toEqual(["Welch's t test", "Student's t test", 'Paired t test', "Welch's or Student's t test (chosen by Levene's test)"]);
    expect([h('two_sample_wilcoxon', false), h('two_sample_wilcoxon', true)]).toEqual(['Wilcoxon rank-sum (Mann-Whitney) test', 'Wilcoxon signed-rank test of the differences']);
  });
});
