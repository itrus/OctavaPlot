import { describe, expect, it } from 'vitest';
import { createExampleProject } from '../model/defaults';
import { addDataTable, addLayout, deleteRows, pasteMatrix, removeChart, removeGroup, replaceTableData, setGroupOnGraph } from './commands';

/** The example project with a second table, and its first series added to the graph of the first. */
function borrowing() {
  const p = addDataTable('other')(createExampleProject());
  const table = p.dataTables[1];
  const filled = pasteMatrix(table.id, 0, 0, [[1, 2], [3, 4]])(p);
  const group = filled.dataTables[1].groups[0];
  return { p: setGroupOnGraph(filled.charts[0].id, table.id, group.id, true)(filled), table: filled.dataTables[1], group };
}

describe('table commands', () => {
  it('refuse a paste that passes the cells a table may hold', () => {
    const p = createExampleProject();
    expect(pasteMatrix(p.dataTables[0].id, 99_999, 0, [Array.from({ length: 201 }, () => 1)])(p)).toBe(p);
  });

  it('take a removed or replaced column off the graphs that borrowed it', () => {
    const { p, table, group } = borrowing();
    expect(p.charts[0].extraGroups).toHaveLength(1);
    expect(removeGroup(table.id, group.id)(p).charts[0].extraGroups).toEqual([]);
    const narrower = replaceTableData(table.id, { names: [], titles: null, values: [] })(p);
    expect(narrower.charts[0].extraGroups).toEqual([]);
  });

  it('drop the point style of a deleted row on a graph that borrows the data set', () => {
    const { p, table, group } = borrowing();
    const id = group.observations[1].id;
    const chart = p.charts[0];
    const styled = { ...p, charts: [{ ...chart, layers: chart.layers.map((l) => ({ ...l, objectOverrides: { [id]: {} } })) }, ...p.charts.slice(1)] };
    expect(deleteRows(table.id, [1])(styled).charts[0].layers[0].objectOverrides).toEqual({});
  });

  it('keep a layout page that still holds text when its only graph is deleted', () => {
    const p = createExampleProject();
    const chartId = p.charts[0].id;
    const withPage = addLayout('page')(p);
    const page = withPage.layouts![0];
    const held = { ...withPage, layouts: [{ ...page, panels: [chartId], annotations: [{ id: 'note' } as never] }] };
    expect(removeChart(chartId)(held).layouts).toHaveLength(1);
  });
});
