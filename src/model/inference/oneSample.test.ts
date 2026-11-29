import { describe, expect, it } from 'vitest';
import { createColumnTable, createXyTable } from '../defaults';
import type { DataTable } from '../types';
import { DEFAULT_ONE_SAMPLE_TEST, oneSampleInput, oneSampleRequest } from './oneSample';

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

describe('oneSampleInput', () => {
  it('sends the values of each column, leaving out empty cells and excluded values, and counts both', () => {
    const input = oneSampleInput(table([[1, null, 3, 4], [5, 6]], [[0, 3]]));
    expect(input.refusal).toBeNull();
    expect(input.columns).toEqual([
      { id: 'g1', label: 'Column 1', values: [1, 3], missing: 1, excluded: 1 },
      { id: 'g2', label: 'Column 2', values: [5, 6], missing: 0, excluded: 0 },
    ]);
  });

  it('does not count the empty rows under a column as missing', () => {
    expect(oneSampleInput(table([[1, 2], [3, 4, 5, 6]])).columns.map((c) => c.missing)).toEqual([0, 0]);
  });

  it('refuses a table that is not a column table, and one without values, with a reason', () => {
    expect(oneSampleInput(createXyTable('XY', true)).refusal).toMatch(/column table/);
    expect(oneSampleInput(table([[null], [null, null]])).refusal).toMatch(/no values/);
  });
});

describe('oneSampleRequest', () => {
  it('is protocol 1 with the options, and groups by ID only: no names, and no group without values', () => {
    const input = oneSampleInput(table([[1, 2, 3], [], [4, 5]]));
    const request = oneSampleRequest({ ...DEFAULT_ONE_SAMPLE_TEST, mu: 2.5, sides: 'greater', adjust: 'holm' }, 0.9, input, true, true);
    expect(request).toEqual({
      protocol: 1,
      procedure: 'one_sample_t',
      options: { mu: 2.5, sides: 'greater', level: 0.9, adjust: 'holm', normality: true, lognormality: true },
      input: { design: 'one-sample', groups: [{ id: 'g1', values: [1, 2, 3] }, { id: 'g3', values: [4, 5] }] },
    });
    expect(JSON.stringify(request)).not.toContain('Column');
  });
});
