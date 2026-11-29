import { describe, expect, it } from 'vitest';
import { createGroupedTable } from '../defaults';
import type { DataTable } from '../types';
import { CELL_SEP, groupedAsColumns, seriesOfGroupId } from './groupedGroups';
import { multiGroupInput } from './multiGroup';
import { oneSampleInput } from './oneSample';
import { twoGroupInput } from './twoGroup';

/** The sample grouped table (Male, Female; two series) with 3 replicates, the rows named. */
function replicates(): DataTable {
  const t = createGroupedTable('G', true, { kind: 'replicates', n: 3 });
  return t;
}

describe('groupedAsColumns', () => {
  it('makes a column for each category and series, named "Category: Series"', () => {
    const g = groupedAsColumns(replicates());
    expect(g.refusal).toBeNull();
    expect(g.categories.map((c) => c.label)).toEqual(['Male', 'Female']);
    expect(g.table?.kind).toBe('column');
    expect(g.table?.groups.map((x) => x.name)).toEqual(['Male: Group A', 'Male: Group B', 'Female: Group A', 'Female: Group B']);
    expect(g.table?.groups).toHaveLength(g.categories.length * g.series.length);
    expect(g.table?.rowCount).toBe(3);
  });

  it('refuses means and spreads', () => {
    const t = createGroupedTable('G', true, { kind: 'summary', format: 'mean-sd' } as never);
    expect(groupedAsColumns(t).refusal).toMatch(/values themselves/);
  });

  it('tells a series by its ID in every category', () => {
    const a = `r1${CELL_SEP}s1`;
    const b = `r1${CELL_SEP}s2`;
    expect(seriesOfGroupId(a)).toBe('s1');
    expect(seriesOfGroupId(`${a}~${b}`)).toBe('s1~s2');
    expect(seriesOfGroupId(`~0${CELL_SEP}s1~~0${CELL_SEP}s2`)).toBe('s1~s2');
    expect(seriesOfGroupId('all')).toBe('all');
  });
});

describe('the tests of groups on a grouped table', () => {
  it('one sample: a sample for each category and series', () => {
    const input = oneSampleInput(replicates());
    expect(input.refusal).toBeNull();
    expect(input.columns).toHaveLength(4);
  });

  it('two groups: the first two series are compared in each category', () => {
    const input = twoGroupInput(replicates());
    expect(input.refusal).toBeNull();
    expect(input.pairs).toHaveLength(2);
  });

  it('three or more: a family for each category', () => {
    const input = multiGroupInput(replicates());
    expect(input.grouped).toBe(true);
    expect(input.families.map((f) => f.label)).toEqual(['Male', 'Female']);
  });

  it('refuses a grouped table of means', () => {
    const t = createGroupedTable('G', true, { kind: 'summary', format: 'mean-sd' } as never);
    expect(oneSampleInput(t).refusal).toMatch(/values themselves/);
    expect(twoGroupInput(t).refusal).toMatch(/values themselves/);
    expect(multiGroupInput(t).refusal).toMatch(/values themselves/);
  });
});
