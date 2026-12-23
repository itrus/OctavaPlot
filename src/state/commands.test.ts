import { describe, expect, it } from 'vitest';
import { createExampleProject, INITIAL_ROWS } from '../model/defaults';
import { MAX_ROW_TITLE_CHARS } from '../model/table/rows';
import { assertTableInvariants, permuteRows } from '../testing/tableChecks';
import { groupObjectIds, resetGroupStyle } from '../model/graph/style';
import type { Project } from '../model/types';
import { createEmptyProject } from '../model/defaults';
import type { Command } from './commands';
import { freeLayout, removeFreePanel, setLayoutResult } from './commands';
import { addDataTable, addGroup, addRows, composeCommands, patchStyle, pasteMatrix, removeGroup, setCells, setRowTitles, addAnalysis, setTwoGroupTest, addChart, addLayout, removeChart, removeItems, removeTable, deletionEffects, noEffects, setOneSampleTest, setMultiGroupTest, setCorrelationTest, setContingencyTest, setMatchedTest, setNonlinearTest, setRegressionTest, setLogisticTest, setMultipleTest, setAucTest, setOutliersTest, setLogRankTest, setRepeatedTest, setAssumptionsTest, setTwoWayTest, duplicateAnalysis } from './commands';
import { historyReducer, initialHistory, type HistoryState } from './history';

const setup = () => {
  const p = createExampleProject();
  return { p, t: p.dataTables[0], chartId: p.charts[0].id };
};
const table = (p: Project) => p.dataTables[0];

describe('setRowTitles', () => {
  it('sanitises titles', () => {
    const { p, t } = setup();
    const q = setRowTitles(t.id, [{ row: 1, title: ' a\r\n  b ' }])(p);
    expect(table(q).rows[1].title).toBe('a b');
    expect(table(q).rows[1].id).toBe(t.rows[1].id);
    expect(table(q).rows[0]).toBe(t.rows[0]);
    const long = setRowTitles(t.id, [{ row: 0, title: 'x'.repeat(500) }])(p);
    expect(table(long).rows[0].title).toHaveLength(MAX_ROW_TITLE_CHARS);
  });
  it('returns the same project for no-ops and bad rows', () => {
    const { p, t } = setup();
    expect(setRowTitles(t.id, [{ row: 0, title: '' }])(p)).toBe(p);
    expect(setRowTitles(t.id, [{ row: -1, title: 'a' }, { row: INITIAL_ROWS + 5, title: 'a' }, { row: 0.5, title: 'a' }])(p)).toBe(p);
    expect(setRowTitles('missing', [{ row: 0, title: 'a' }])(p)).toBe(p);
    expect(setRowTitles(t.id, [])(p)).toBe(p);
  });
});

describe('no-op identity', () => {
  it('setCells with unchanged values returns the same project', () => {
    const { p, t } = setup();
    expect(setCells(t.id, [{ row: 0, col: 0, value: t.groups[0].observations[0].value }])(p)).toBe(p);
    expect(setCells(t.id, [{ row: INITIAL_ROWS + 99, col: 0, value: 1 }])(p)).toBe(p);
    expect(setCells(t.id, [{ row: 0, col: 0, value: 42 }])(p)).not.toBe(p);
  });
  it('addRows(0) returns the same project', () => {
    const { p, t } = setup();
    expect(addRows(t.id, 0)(p)).toBe(p);
  });
});

describe('lockstep growth', () => {
  it('addRows adds rows and observations together', () => {
    const { p, t } = setup();
    const q = addRows(t.id, 3)(p);
    expect(table(q).rowCount).toBe(INITIAL_ROWS + 3);
    expect(() => assertTableInvariants(table(q))).not.toThrow();
    expect(table(q).rows.slice(0, INITIAL_ROWS)).toEqual(t.rows);
  });
  it('pasteMatrix grows rows, adds groups and sets titles', () => {
    const { p, t } = setup();
    const q = pasteMatrix(t.id, INITIAL_ROWS - 1, 3, [[1, 2], [3, 4]], ['a', 'b'])(p);
    expect(table(q).rowCount).toBe(INITIAL_ROWS + 1);
    expect(table(q).groups).toHaveLength(5);
    expect(table(q).rows[INITIAL_ROWS - 1].title).toBe('a');
    expect(table(q).rows[INITIAL_ROWS].title).toBe('b');
    expect(() => assertTableInvariants(table(q))).not.toThrow();
  });
  it('a titles-only paste adds no group and may grow rows', () => {
    const { p, t } = setup();
    const q = pasteMatrix(t.id, 2, 10, [], ['x', 'y'])(p);
    expect(table(q).groups).toHaveLength(t.groups.length);
    expect(table(q).rows[2].title).toBe('x');
    const r = pasteMatrix(t.id, INITIAL_ROWS, 0, [], ['z'])(p);
    expect(table(r).rowCount).toBe(INITIAL_ROWS + 1);
    expect(table(r).rows[INITIAL_ROWS].title).toBe('z');
    expect(() => assertTableInvariants(table(r))).not.toThrow();
  });
  it('addDataTable creates aligned rows', () => {
    const { p } = setup();
    const q = addDataTable('table_new')(p);
    expect(() => assertTableInvariants(q.dataTables[1])).not.toThrow();
    expect(q.dataTables[1].rows).toHaveLength(INITIAL_ROWS);
  });
});

describe('composeCommands', () => {
  it('forms one undo step', () => {
    const { p, t } = setup();
    const cmd = composeCommands(setRowTitles(t.id, [{ row: 0, title: 'a' }]), setCells(t.id, [{ row: 0, col: 0, value: 9 }]));
    const h = historyReducer(initialHistory(p), { type: 'commit', label: 'both', command: cmd, now: 0 });
    expect(h.past).toHaveLength(1);
    expect(table(h.present).rows[0].title).toBe('a');
    expect(table(historyReducer(h, { type: 'undo' }).present)).toBe(table(p));
  });
  it('returns the same project when every command is a no-op', () => {
    const { p, t } = setup();
    expect(composeCommands(setRowTitles(t.id, []), addRows(t.id, 0))(p)).toBe(p);
  });
});

describe('removeGroup', () => {
  it('prunes the object overrides of the group and undo restores them', () => {
    const { p, t } = setup();
    const g = t.groups[0];
    const layer = p.charts[0].layers[0];
    const withObjects: Project = {
      ...p,
      charts: [
        {
          ...p.charts[0],
          layers: [
            {
              ...layer,
              objectOverrides: {
                [`${g.id}:bar`]: { barOpacity: 0.5 },
                [g.observations[0].id]: { symbolSizePt: 9 },
                [t.groups[1].observations[0].id]: { symbolSizePt: 8 },
              },
            },
          ],
        },
      ],
    };
    const h1 = historyReducer(initialHistory(withObjects), { type: 'commit', label: 'remove', command: removeGroup(t.id, g.id), now: 0 });
    expect(Object.keys(h1.present.charts[0].layers[0].objectOverrides)).toEqual([t.groups[1].observations[0].id]);
    expect(historyReducer(h1, { type: 'undo' }).present).toBe(withObjects);
  });
});

describe('groupObjectIds and resetStyle', () => {
  it('lists the bar and every observation', () => {
    const { t } = setup();
    const g = t.groups[0];
    expect(groupObjectIds(g)).toEqual([`${g.id}:bar`, ...g.observations.map((o) => o.id)]);
  });
  it('resetGroupStyle deletes all of them', () => {
    const { p, t } = setup();
    const g = t.groups[0];
    const layer = {
      ...p.charts[0].layers[0],
      groupOverrides: { [g.id]: { barOpacity: 0.5 } },
      objectOverrides: Object.fromEntries(groupObjectIds(g).map((id) => [id, { barOpacity: 0.4 }])),
    };
    const r = resetGroupStyle(layer, g);
    expect(r.groupOverrides).toEqual({});
    expect(r.objectOverrides).toEqual({});
  });
});

describe('history', () => {
  const commit = (h: HistoryState, command: (p: Project) => Project, now: number, key?: string) =>
    historyReducer(h, { type: 'commit', label: 'x', command, now, coalesceKey: key });
  it('a no-op adds no step', () => {
    const { p, t } = setup();
    const h = commit(initialHistory(p), setRowTitles(t.id, [{ row: 0, title: '' }]), 0);
    expect(h.past).toHaveLength(0);
  });
  it('coalesces within a sliding 800 ms window', () => {
    const { p, t } = setup();
    let h = commit(initialHistory(p), setRowTitles(t.id, [{ row: 0, title: 'a' }]), 0, 'k');
    h = commit(h, setRowTitles(t.id, [{ row: 0, title: 'ab' }]), 700, 'k');
    h = commit(h, setRowTitles(t.id, [{ row: 0, title: 'abc' }]), 1400, 'k');
    expect(h.past).toHaveLength(1);
    h = commit(h, setRowTitles(t.id, [{ row: 0, title: 'abcd' }]), 2300, 'k');
    expect(h.past).toHaveLength(2);
  });
  it('undo of a style edit keeps the title edit', () => {
    const { p, t, chartId } = setup();
    let h = commit(initialHistory(p), setRowTitles(t.id, [{ row: 0, title: 'kept' }]), 0);
    h = commit(h, patchStyle(chartId, 'all', { barOpacity: 0.5 }), 5000);
    h = historyReducer(h, { type: 'undo' });
    expect(table(h.present).rows[0].title).toBe('kept');
    expect(h.present.charts[0].layers[0].style.barOpacity).toBeUndefined();
  });
});

describe('invariants after a sequence', () => {
  it('reversed rows give rows[0]=q rows[1]=p', () => {
    const { p, t } = setup();
    let q = setRowTitles(t.id, [{ row: 0, title: 'p' }, { row: 1, title: 'q' }])(p);
    q = addRows(t.id, 2)(q);
    q = addGroup(t.id)(q);
    q = pasteMatrix(t.id, 0, 0, [[1], [2]])(q);
    expect(() => assertTableInvariants(table(q))).not.toThrow();
    const n = table(q).rowCount;
    const order = [1, 0, ...Array.from({ length: n - 2 }, (_, i) => i + 2)];
    const rev = permuteRows(table(q), order);
    expect(() => assertTableInvariants(rev)).not.toThrow();
    expect([rev.rows[0].title, rev.rows[1].title]).toEqual(['q', 'p']);
  });
});

describe('renaming from the navigator', () => {
  it('renames a table and a graph, trims the name, and ignores a blank one', async () => {
    const { renameItem } = await import('./commands');
    const p = createExampleProject();
    expect(renameItem('table', p.dataTables[0].id, '  Dose response ')(p).dataTables[0].name).toBe('Dose response');
    expect(renameItem('chart', p.charts[0].id, 'Figure 1')(p).charts[0].name).toBe('Figure 1');
    expect(renameItem('table', p.dataTables[0].id, '   ')(p)).toBe(p);
  });

  it('gives the graphs of a renamed table its name, unless their name or title was changed', async () => {
    const { renameItem } = await import('./commands');
    const p = createExampleProject();
    const t = p.dataTables[0];
    const c = p.charts.find((x) => x.dataTableId === t.id)!;
    const follow = { ...p, charts: p.charts.map((x) => (x === c ? { ...x, name: t.name, title: t.name } : x)) };
    const a = renameItem('table', t.id, 'Dose response')(follow).charts.find((x) => x.id === c.id)!;
    expect([a.name, a.title]).toEqual(['Dose response', 'Dose response']);
    const own = { ...p, charts: p.charts.map((x) => (x === c ? { ...x, name: 'Fig', title: 'My title' } : x)) };
    const b = renameItem('table', t.id, 'Dose response')(own).charts.find((x) => x.id === c.id)!;
    expect([b.name, b.title]).toEqual(['Fig', 'My title']);
  });

  it('carries a name down: table to graph name and title, graph name to its title, page name to its title, until a title is changed by hand', async () => {
    const { renameItem, addLayout, patchLayout } = await import('./commands');
    const p0 = createExampleProject();
    const t = p0.dataTables[0];
    const c0 = p0.charts.find((x) => x.dataTableId === t.id)!;
    let p = { ...p0, charts: p0.charts.map((x) => (x === c0 ? { ...x, name: t.name, title: t.name } : x)) };
    const chart = () => p.charts.find((x) => x.id === c0.id)!;
    p = renameItem('table', t.id, 'Assay')(p);
    expect([chart().name, chart().title]).toEqual(['Assay', 'Assay']);
    p = renameItem('chart', c0.id, 'Figure 1')(p);
    expect([chart().name, chart().title]).toEqual(['Figure 1', 'Figure 1']);
    // A title changed by hand is no longer inherited, from the graph or from the table.
    p = { ...p, charts: p.charts.map((x) => (x.id === c0.id ? { ...x, title: 'Hand made' } : x)) };
    p = renameItem('chart', c0.id, 'Figure 2')(p);
    expect([chart().name, chart().title]).toEqual(['Figure 2', 'Hand made']);
    p = renameItem('table', t.id, 'Assay 2')(p);
    expect([chart().name, chart().title]).toEqual(['Figure 2', 'Hand made']);
    // A page: its title is its name until it is changed.
    p = addLayout('pg')(p);
    const page = () => p.layouts!.find((l) => l.id === 'pg')!;
    expect(page().title).toBe(page().name);
    p = renameItem('layout', 'pg', 'Page A')(p);
    expect([page().name, page().title]).toEqual(['Page A', 'Page A']);
    p = patchLayout('pg', { title: 'Our title' })(p);
    p = renameItem('layout', 'pg', 'Page B')(p);
    expect([page().name, page().title]).toEqual(['Page B', 'Our title']);
  });
});

describe('duplicating and deleting items', () => {
  it('duplicates a table with new IDs, and deleting it takes its graphs and results with it', async () => {
    const { duplicateTable, removeTable, addAnalysis } = await import('./commands');
    const p0 = createExampleProject();
    const t = p0.dataTables[0];
    let p = duplicateTable(t.id, 'copy-1')(p0);
    expect(p.dataTables).toHaveLength(2);
    const copy = p.dataTables[1];
    expect(copy.name).toBe(`${t.name} (copy)`);
    expect(copy.groups[0].id).not.toBe(t.groups[0].id);
    expect(copy.groups[0].observations[0].id).not.toBe(t.groups[0].observations[0].id);
    expect(copy.groups[0].observations.map((o) => o.value)).toEqual(t.groups[0].observations.map((o) => o.value));
    expect(new Set(p.dataTables.flatMap((x) => x.groups.flatMap((g) => g.observations.map((o) => o.id)))).size).toBe(p.dataTables.reduce((n, x) => n + x.groups.reduce((m, g) => m + g.observations.length, 0), 0));
    p = addAnalysis('an-1', t.id, 'descriptive')(p);
    const after = removeTable(t.id)(p);
    expect(after.dataTables.map((x) => x.id)).toEqual(['copy-1']);
    expect(after.charts.every((c) => c.dataTableId === 'copy-1')).toBe(true);
    expect(after.analyses).toBeUndefined();
    // The last table is never deleted.
    expect(removeTable('copy-1')(after)).toBe(after);
    // And the deletion is one undoable step.
    const h = historyReducer(initialHistory(p), { type: 'commit', label: 'Delete table', command: removeTable(t.id), now: 0 });
    expect(historyReducer(h, { type: 'undo' }).present).toBe(p);
  });
  it('keeps hidden, ordered, range-switched and own-look layers of a duplicated graph (their ids hold the graph id)', async () => {
    const { addChart, duplicateChart } = await import('./commands');
    const { layersOf } = await import('../model/graph/layers');
    for (const [type, kind] of [['survival', 'survival'], ['paired', 'column'], ['pie', 'contingency'], ['heatmap', 'grouped']] as const) {
      let p = addChart('g', 'tb', undefined, type)(addDataTable('tb', kind, { sample: true })(createExampleProject()));
      const tb = p.dataTables.find((t) => t.id === 'tb')!;
      const own = layersOf(p.charts.find((c) => c.id === 'g')!, tb).filter((l) => l.id.startsWith('g:'));
      expect(own.length, type).toBeGreaterThan(0);
      const ids = own.map((l) => l.id);
      p = { ...p, charts: p.charts.map((c) => (c.id === 'g' ? { ...c, hiddenLayerIds: ids, rangeExcludedLayerIds: ids, layerOrder: ids, layerStyles: Object.fromEntries(ids.map((i) => [i, { opacity: 0.5 }])) } : c)) };
      p = duplicateChart('g', 'h')(p);
      const copy = p.charts.find((c) => c.id === 'h')!;
      const remap = (i: string) => `h${i.slice(1)}`;
      expect(copy.hiddenLayerIds, type).toEqual(ids.map(remap));
      expect(copy.rangeExcludedLayerIds, type).toEqual(ids.map(remap));
      expect(copy.layerOrder, type).toEqual(ids.map(remap));
      expect(Object.keys(copy.layerStyles), type).toEqual(ids.map(remap));
      const view = (c: typeof copy, back: (i: string) => string) => layersOf(c, tb).map((l) => [back(l.id), l.visible, l.rangeContribution]);
      expect(view(copy, (i) => (i.startsWith('h:') ? `g${i.slice(1)}` : i))).toEqual(view(p.charts.find((c) => c.id === 'g')!, (i) => i));
      expect(layersOf(copy, tb).filter((l) => l.id.startsWith('h:')).every((l) => !l.visible), type).toBe(true);
    }
  });
  it('duplicates and deletes graphs and analyses', async () => {
    const { duplicateChart, removeChart, addAnalysis, duplicateAnalysis, removeAnalysis } = await import('./commands');
    let p = createExampleProject();
    p = duplicateChart(p.charts[0].id, 'chart-copy')(p);
    expect(p.charts.map((c) => c.id)).toContain('chart-copy');
    expect(removeChart('chart-copy')(p).charts).toHaveLength(1);
    p = addAnalysis('a1', p.dataTables[0].id, 'descriptive')(p);
    p = duplicateAnalysis('a1', 'a2')(p);
    expect(p.analyses!.map((a) => a.id)).toEqual(['a1', 'a2']);
    expect(removeAnalysis('a1')(p).analyses!.map((a) => a.id)).toEqual(['a2']);
  });
});

describe('deleting a row', () => {
  it('takes with it the style of its point, so the value later pasted at that row does not inherit it', async () => {
    const { patchPointStyle, deleteRows } = await import('./commands');
    const { effectiveTable } = await import('../model/table/chartTable');
    const { resolveStyle, dataLayer } = await import('../model/graph/style');
    let p = createExampleProject();
    const table = p.dataTables[0];
    const last = table.rowCount - 1;
    const point = table.groups[0].observations[last];
    p = patchPointStyle(p.charts[0].id, point.id, { symbolColor: '#ff0000' })(p);
    p = deleteRows(table.id, [last])(p);
    expect(Object.keys(dataLayer(p.charts[0]).objectOverrides)).not.toContain(point.id);
    p = pasteMatrix(table.id, last, 0, [[1]])(p);
    const t = effectiveTable(p, p.charts[0])!;
    const fresh = t.groups[0].observations[last];
    expect(resolveStyle(p.charts[0], dataLayer(p.charts[0]), t.groups[0], fresh.id).symbolColor).not.toBe('#ff0000');
  });
  it('is not pasted past the limit of rows a file can hold', async () => {
    const { appendRows, MAX_TABLE_ROWS } = await import('./commands');
    let p = createExampleProject();
    p = appendRows(p.dataTables[0].id, MAX_TABLE_ROWS)(p);
    const before = p;
    expect(pasteMatrix(p.dataTables[0].id, MAX_TABLE_ROWS - 1, 0, [[1], [2]])(before)).toBe(before);
  });
});

describe('choosing a palette', () => {
  it('colours every data set by its own place, also one that was hidden when the palette was chosen', async () => {
    const { applyPalette, setGroupOnGraph, patchStyle } = await import('./commands');
    const { PALETTES } = await import('../model/graph/palettes');
    const { effectiveTable } = await import('../model/table/chartTable');
    const { resolveStyle, dataLayer } = await import('../model/graph/style');
    let p = createExampleProject();
    const [a, b] = p.dataTables[0].groups;
    p = patchStyle(p.charts[0].id, a.id, { barFill: '#123456' })(p);
    p = applyPalette(p.charts[0].id, PALETTES[1])(p);
    const fills = () => {
      const t = effectiveTable(p, p.charts[0])!;
      return t.groups.map((g) => resolveStyle(p.charts[0], dataLayer(p.charts[0]), g).barFill);
    };
    const shown = fills();
    expect(shown[0]).not.toBe('#123456');
    expect(shown[0]).not.toBe(shown[1]);
    p = setGroupOnGraph(p.charts[0].id, p.dataTables[0].id, b.id, false)(p);
    p = setGroupOnGraph(p.charts[0].id, p.dataTables[0].id, b.id, true)(p);
    expect(fills()).toEqual(shown);
  });
});

describe('commands that change nothing', () => {
  // The history records no undo step for a command that returns the same project.
  it('return the same project for results and layouts', async () => {
    const { addAnalysis, addLayout, patchAnalysis, removeAnalysis, removeLayout, renameItem, setHighlight } = await import('./commands');
    let p = createExampleProject();
    p = addAnalysis('an', p.dataTables[0].id)(p);
    p = addLayout('lay')(p);
    const [layoutName, analysisName, level] = [p.layouts![0].name, p.analyses![0].name, p.analyses![0].level];
    for (const command of [renameItem('layout', 'lay', layoutName), renameItem('analysis', 'an', analysisName), setHighlight('layout', 'lay', null), setHighlight('analysis', 'an', null), patchAnalysis('an', { level }), patchAnalysis('gone', { level: 0.9 }), removeAnalysis('gone'), removeLayout('gone')]) {
      expect(command(p)).toBe(p);
    }
    expect(removeAnalysis('an')(p).analyses).toBeUndefined();
  });
});

/** Two tables, each with a graph and a result; layout L1 holds the graph of the first table only, L2 holds both graphs, L3 is empty from the start. */
const make = (): Project => {
  let p = createExampleProject();
  const first = p.dataTables[0].id;
  const chart1 = p.charts[0].id;
  p = addDataTable('t2', 'column')(p);
  p = addChart('c2', 't2')(p);
  p = addAnalysis('a1', first, 'descriptive')(p);
  p = addLayout('L1', { arrangement: { kind: 'grid', cols: 2, rows: 1 } }, chart1)(p);
  p = addLayout('L2', { arrangement: { kind: 'grid', cols: 2, rows: 1 } }, chart1)(p);
  p = { ...p, layouts: p.layouts!.map((l) => (l.id === 'L1' ? { ...l, panels: [chart1, null] } : l)) };
  p = addLayout('L3', { arrangement: { kind: 'grid', cols: 2, rows: 1 } })(p);
  return p;
};

describe('what a deletion also deletes', () => {
  it('lists the graphs and results of a table, and the layouts left with no graph', () => {
    const p = make();
    const e = deletionEffects(p, 'tables', [p.dataTables[0].id]);
    expect(e.charts.map((c) => c.id)).toEqual([p.charts[0].id]);
    expect(e.analyses.map((a) => a.id)).toEqual(['a1']);
    // L1 held only that graph; L2 also holds the second, so it stays with an empty panel; L3 was empty before and is not touched.
    expect(e.layouts.map((l) => l.id)).toEqual(['L1']);
    expect(noEffects(e)).toBe(false);
    const after = removeTable(p.dataTables[0].id)(p);
    expect(after.layouts!.map((l) => l.id)).toEqual(['L2', 'L3']);
  });

  it('says nothing for a graph no layout depends on, and names the layouts a graph leaves empty', () => {
    const p = make();
    expect(noEffects(deletionEffects(p, 'graphs', ['c2']))).toBe(true);
    const e = deletionEffects(p, 'graphs', [p.charts[0].id]);
    expect(e.layouts.map((l) => l.id)).toEqual(['L1']);
    expect(removeChart(p.charts[0].id)(p).layouts!.map((l) => l.id)).toEqual(['L2', 'L3']);
  });

  it('does not list what was asked for itself, and counts several items together', () => {
    const p = make();
    expect(deletionEffects(p, 'graphs', [p.charts[0].id, 'c2']).charts).toEqual([]);
    expect(deletionEffects(p, 'graphs', [p.charts[0].id, 'c2']).layouts.map((l) => l.id)).toEqual(['L1', 'L2']);
    expect(noEffects(deletionEffects(p, 'layouts', ['L1']))).toBe(true);
    expect(removeItems('graphs', [p.charts[0].id, 'c2'])(p).layouts!.map((l) => l.id)).toEqual(['L3']);
  });
});

describe('one-sample tests', () => {
  const withTest = () => {
    const p = createExampleProject();
    return addAnalysis('os', p.dataTables[0].id, 'onesample')(p);
  };
  const T = { procedure: 'wilcoxon_signed_rank' as const, mu: 2.5, sides: 'less' as const, adjust: 'holm' as const };

  it('start without settings (the view asks for them before the first run), on a column table only', () => {
    expect(withTest().analyses?.[0]).toMatchObject({ kind: 'onesample', level: 0.95 });
    expect(withTest().analyses?.[0].test).toBeUndefined();
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    expect(addAnalysis('os', 'xy', 'onesample')(xy).analyses).toBeUndefined();
  });

  it('take the settings of their window in one step; the defaults the first time count, the same settings again do not', () => {
    const p = withTest();
    const first = setOneSampleTest('os', { procedure: 'one_sample_t', mu: 0, sides: 'two', adjust: 'none' }, 0.95)(p);
    expect(first).not.toBe(p);
    expect(first.analyses?.[0].test).toEqual({ procedure: 'one_sample_t', mu: 0, sides: 'two', adjust: 'none' });
    expect(setOneSampleTest('os', { procedure: 'one_sample_t', mu: 0, sides: 'two', adjust: 'none' }, 0.95)(first)).toBe(first);
    const q = setOneSampleTest('os', T, 0.9)(first);
    expect(q.analyses?.[0]).toMatchObject({ test: T, level: 0.9 });
    expect(setOneSampleTest('os', { ...T, mu: NaN }, 0.9)(q)).toBe(q);
    expect(setOneSampleTest('os', T, 1)(q)).toBe(q);
  });

  it('are undone in one step, and a copy has the same settings', () => {
    let state = initialHistory(withTest());
    state = historyReducer(state, { type: 'commit', label: 'Test settings', command: setOneSampleTest('os', T, 0.9), now: 0 });
    expect(state.present.analyses?.[0].test).toEqual(T);
    expect(duplicateAnalysis('os', 'os2')(state.present).analyses?.[1]).toMatchObject({ id: 'os2', kind: 'onesample', test: T, level: 0.9 });
    state = historyReducer(state, { type: 'undo' });
    expect(state.present.analyses?.[0].test).toBeUndefined();
  });
});

describe('tests of two groups', () => {
  const withTest = () => {
    const p = createExampleProject();
    return addAnalysis('tg', p.dataTables[0].id, 'twogroup')(p);
  };
  const T = { procedure: 'two_sample_wilcoxon' as const, paired: true, variances: 'welch' as const, hedges: false, sides: 'less' as const };

  it('start without settings (the view asks for them before the first run), on a column table only', () => {
    expect(withTest().analyses?.[0]).toMatchObject({ kind: 'twogroup', level: 0.95, name: 'Test of two groups of Data 1' });
    expect(withTest().analyses?.[0].twoGroup).toBeUndefined();
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    expect(addAnalysis('tg', 'xy', 'twogroup')(xy).analyses).toBeUndefined();
  });

  it('take the settings of their window in one step; the defaults the first time count, the same settings again do not', () => {
    const D = { procedure: 'two_sample_t' as const, paired: false, variances: 'welch' as const, hedges: false, sides: 'two' as const };
    const p = withTest();
    const first = setTwoGroupTest('tg', D, 0.95)(p);
    expect(first).not.toBe(p);
    expect(first.analyses?.[0].twoGroup).toEqual(D);
    expect(setTwoGroupTest('tg', D, 0.95)(first)).toBe(first);
    const q = setTwoGroupTest('tg', T, 0.9)(first);
    expect(q.analyses?.[0]).toMatchObject({ twoGroup: T, level: 0.9 });
    expect(setTwoGroupTest('tg', T, 1)(q)).toBe(q);
    // A one-sample test is not changed by it.
    const os = addAnalysis('os', createExampleProject().dataTables[0].id, 'onesample')(createExampleProject());
    expect(setTwoGroupTest('os', T, 0.9)(os)).toBe(os);
  });

  it('are undone in one step, and a copy has the same settings', () => {
    let state = initialHistory(withTest());
    state = historyReducer(state, { type: 'commit', label: 'Test settings', command: setTwoGroupTest('tg', T, 0.9), now: 0 });
    expect(duplicateAnalysis('tg', 'tg2')(state.present).analyses?.[1]).toMatchObject({ id: 'tg2', kind: 'twogroup', twoGroup: T, level: 0.9 });
    state = historyReducer(state, { type: 'undo' });
    expect(state.present.analyses?.[0].twoGroup).toBeUndefined();
  });
});

describe('tests of three or more groups', () => {
  const T = { procedure: 'kruskal' as const, variances: 'classic' as const, postHoc: 'dunn' as const };
  const withTest = () => {
    const p = createExampleProject();
    return addAnalysis('mg', p.dataTables[0].id, 'multigroup')(p);
  };

  it('take the settings of their window in one step; the same settings again do not make a step, and other analyses are untouched', () => {
    const p = withTest();
    const first = setMultiGroupTest('mg', T, 0.9)(p);
    expect(first.analyses?.[0]).toMatchObject({ kind: 'multigroup', multiGroup: T, level: 0.9 });
    expect(setMultiGroupTest('mg', T, 0.9)(first)).toBe(first);
    expect(setMultiGroupTest('mg', T, 1)(first)).toBe(first);
    const os = addAnalysis('os', createExampleProject().dataTables[0].id, 'onesample')(createExampleProject());
    expect(setMultiGroupTest('os', T, 0.9)(os)).toBe(os);
  });

  it('are undone in one step, and a copy has the same settings', () => {
    let state = initialHistory(withTest());
    state = historyReducer(state, { type: 'commit', label: 'Test settings', command: setMultiGroupTest('mg', T, 0.9), now: 0 });
    expect(duplicateAnalysis('mg', 'mg2')(state.present).analyses?.[1]).toMatchObject({ id: 'mg2', kind: 'multigroup', multiGroup: T, level: 0.9 });
    state = historyReducer(state, { type: 'undo' });
    expect(state.present.analyses?.[0].multiGroup).toBeUndefined();
  });
});

describe('correlations', () => {
  const T = { method: 'spearman' as const, sides: 'greater' as const, adjust: 'holm' as const, pairs: 'all' as const };
  const withTest = () => {
    const p = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    return addAnalysis('co', 'xy', 'correlation')(p);
  };

  it('start without settings (the view asks for them before the first run), on an XY, column or grouped table, not on a survival table', () => {
    expect(withTest().analyses?.[0]).toMatchObject({ kind: 'correlation', level: 0.95, name: expect.stringMatching(/^Correlation of /) });
    expect(withTest().analyses?.[0].correlation).toBeUndefined();
    const p = createExampleProject();
    expect(addAnalysis('co', p.dataTables[0].id, 'correlation')(p).analyses).toHaveLength(1);
    const grouped = addDataTable('gr', 'grouped', { sample: true })(p);
    expect(addAnalysis('co', 'gr', 'correlation')(grouped).analyses).toHaveLength(1);
    const survival = addDataTable('sv', 'survival', { sample: true })(p);
    expect(addAnalysis('co', 'sv', 'correlation')(survival).analyses).toBeUndefined();
  });

  it('take the settings of their window in one step; the same settings again do not make a step, and other analyses are untouched', () => {
    const p = withTest();
    const first = setCorrelationTest('co', T, 0.9)(p);
    expect(first.analyses?.[0]).toMatchObject({ kind: 'correlation', correlation: T, level: 0.9 });
    expect(setCorrelationTest('co', T, 0.9)(first)).toBe(first);
    expect(setCorrelationTest('co', T, 1)(first)).toBe(first);
    const os = addAnalysis('os', createExampleProject().dataTables[0].id, 'onesample')(createExampleProject());
    expect(setCorrelationTest('os', T, 0.9)(os)).toBe(os);
  });

  it('are undone in one step, and a copy has the same settings', () => {
    let state = initialHistory(withTest());
    state = historyReducer(state, { type: 'commit', label: 'Test settings', command: setCorrelationTest('co', T, 0.9), now: 0 });
    expect(duplicateAnalysis('co', 'co2')(state.present).analyses?.[1]).toMatchObject({ id: 'co2', kind: 'correlation', correlation: T, level: 0.9 });
    state = historyReducer(state, { type: 'undo' });
    expect(state.present.analyses?.[0].correlation).toBeUndefined();
  });
});

describe('contingency analyses', () => {
  const T = { procedure: 'response_rate' as const, interval: 'wilson' as const, comparison: 'fisher' as const, response: 'r1' };
  const withTest = () => addAnalysis('ct', 'ct-table', 'contingency')(addDataTable('ct-table', 'contingency', { sample: true })(createExampleProject()));

  it('start without settings (the view asks for them before the first run), on a contingency table only', () => {
    expect(withTest().analyses?.[0]).toMatchObject({ kind: 'contingency', level: 0.95, name: expect.stringMatching(/^Contingency table analysis of /) });
    expect(withTest().analyses?.[0].contingency).toBeUndefined();
    const p = createExampleProject();
    expect(addAnalysis('ct', p.dataTables[0].id, 'contingency')(p).analyses).toBeUndefined();
    const xy = addDataTable('xy', 'xy', { sample: true })(p);
    expect(addAnalysis('ct', 'xy', 'contingency')(xy).analyses).toBeUndefined();
  });

  it('take the settings of their window in one step; the same settings again do not make a step, and other analyses are untouched', () => {
    const first = setContingencyTest('ct', T, 0.9)(withTest());
    expect(first.analyses?.[0]).toMatchObject({ kind: 'contingency', contingency: T, level: 0.9 });
    expect(setContingencyTest('ct', T, 0.9)(first)).toBe(first);
    expect(setContingencyTest('ct', T, 1)(first)).toBe(first);
    expect(setContingencyTest('ct', { ...T, interval: 'agresti_coull' }, 0.9)(first)).not.toBe(first);
    const os = addAnalysis('os', createExampleProject().dataTables[0].id, 'onesample')(createExampleProject());
    expect(setContingencyTest('os', T, 0.9)(os)).toBe(os);
  });

  it('are undone in one step, and a copy has the same settings', () => {
    let state = initialHistory(withTest());
    state = historyReducer(state, { type: 'commit', label: 'Analysis options', command: setContingencyTest('ct', T, 0.9), now: 0 });
    expect(duplicateAnalysis('ct', 'ct2')(state.present).analyses?.[1]).toMatchObject({ id: 'ct2', kind: 'contingency', contingency: T, level: 0.9 });
    state = historyReducer(state, { type: 'undo' });
    expect(state.present.analyses?.[0].contingency).toBeUndefined();
  });
});

describe('matched binary outcomes', () => {
  const T = { procedure: 'cochran_q' as const, test: 'exact' as const };
  const withTest = () => {
    const p = createExampleProject();
    return addAnalysis('ma', p.dataTables[0].id, 'matched')(p);
  };

  it('start without settings (the view asks for them before the first run), on a column table only', () => {
    expect(withTest().analyses?.[0]).toMatchObject({ kind: 'matched', level: 0.95, name: expect.stringMatching(/^Matched binary outcomes of /) });
    expect(withTest().analyses?.[0].matched).toBeUndefined();
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    expect(addAnalysis('ma', 'xy', 'matched')(xy).analyses).toBeUndefined();
    const contingency = addDataTable('ct', 'contingency', { sample: true })(createExampleProject());
    expect(addAnalysis('ma', 'ct', 'matched')(contingency).analyses).toHaveLength(1);
    const survival = addDataTable('sv', 'survival', { sample: true })(createExampleProject());
    expect(addAnalysis('ma', 'sv', 'matched')(survival).analyses).toBeUndefined();
    expect(addAnalysis('lr', 'sv', 'logrank')(survival).analyses).toHaveLength(1);
    expect(addAnalysis('lr', 'xy', 'logrank')(xy).analyses).toBeUndefined();
  });

  it('take the settings of a two-way ANOVA in one step; the same settings again do not make a step; only a grouped table has one', () => {
    const base = addAnalysis('tw', 'gr', 'twoway')(addDataTable('gr', 'grouped', { sample: true })(createExampleProject()));
    const first = setTwoWayTest('tw', { ssType: 'II', postHoc: 'tukey', repeated: false }, 0.9)(base);
    expect(first.analyses?.[0]).toMatchObject({ kind: 'twoway', twoWay: { ssType: 'II', postHoc: 'tukey', repeated: false }, level: 0.9 });
    expect(setTwoWayTest('tw', { ssType: 'II', postHoc: 'tukey', repeated: false }, 0.9)(first)).toBe(first);
    expect(setTwoWayTest('tw', { ssType: 'III', postHoc: 'tukey', repeated: false }, 0.9)(first)).not.toBe(first);
    expect(setTwoWayTest('tw', { ssType: 'II', postHoc: 'tukey', repeated: true }, 0.9)(first)).not.toBe(first);
    expect(addAnalysis('tw', 'cl', 'twoway')(addDataTable('cl', 'column', { sample: true })(createExampleProject())).analyses).toBeUndefined();
  });

  it('take the settings of the assumption checks in one step; the same settings again do not make a step', () => {
    const base = addAnalysis('as', 'cl', 'assumptions')(addDataTable('cl', 'column', { sample: true })(createExampleProject()));
    const first = setAssumptionsTest('as', { center: 'mean' }, 0.9)(base);
    expect(first.analyses?.[0]).toMatchObject({ kind: 'assumptions', assumptions: { center: 'mean' }, level: 0.9 });
    expect(setAssumptionsTest('as', { center: 'mean' }, 0.9)(first)).toBe(first);
    expect(setAssumptionsTest('as', { center: 'median' }, 0.9)(first)).not.toBe(first);
    expect(addAnalysis('as', 'sv', 'assumptions')(addDataTable('sv', 'survival', { sample: true })(createExampleProject())).analyses).toBeUndefined();
  });

  it('take the nested-replicates setting of a two-way ANOVA in one step', () => {
    const base = addAnalysis('tw', 'gr', 'twoway')(addDataTable('gr', 'grouped', { sample: true })(createExampleProject()));
    const plain = setTwoWayTest('tw', { ssType: 'III', postHoc: 'none', repeated: false }, 0.95)(base);
    const nested = setTwoWayTest('tw', { ssType: 'III', postHoc: 'none', repeated: false, nested: true }, 0.95)(plain);
    expect(nested).not.toBe(plain);
    expect(nested.analyses?.[0].twoWay?.nested).toBe(true);
    expect(setTwoWayTest('tw', { ssType: 'III', postHoc: 'none', repeated: false, nested: true }, 0.95)(nested)).toBe(nested);
  });

  it('take the settings of a repeated-measures analysis in one step; the same settings again do not make a step', () => {
    const base = addAnalysis('rp', 'cl', 'repeated')(addDataTable('cl', 'column', { sample: true })(createExampleProject()));
    const first = setRepeatedTest('rp', { procedure: 'friedman', postHoc: 'none' }, 0.9)(base);
    expect(first.analyses?.[0]).toMatchObject({ kind: 'repeated', repeated: { procedure: 'friedman', postHoc: 'none' }, level: 0.9 });
    expect(setRepeatedTest('rp', { procedure: 'friedman', postHoc: 'none' }, 0.9)(first)).toBe(first);
    expect(setRepeatedTest('rp', { procedure: 'friedman', postHoc: 'pairwise' }, 0.9)(first)).not.toBe(first);
    const mixed = setRepeatedTest('rp', { procedure: 'rm_mixed', postHoc: 'none' }, 0.9)(base);
    const ar1 = setRepeatedTest('rp', { procedure: 'rm_mixed', postHoc: 'none', correlation: 'ar1' }, 0.9)(mixed);
    expect(ar1).not.toBe(mixed);
    expect(ar1.analyses?.[0].repeated?.correlation).toBe('ar1');
    expect(setRepeatedTest('rp', { procedure: 'rm_mixed', postHoc: 'none', correlation: 'ar1' }, 0.9)(ar1)).toBe(ar1);
    const glmm = setRepeatedTest('rp', { procedure: 'rm_mixed', postHoc: 'none', family: 'poisson' }, 0.9)(ar1);
    expect(glmm).not.toBe(ar1);
    expect(glmm.analyses?.[0].repeated).toEqual({ procedure: 'rm_mixed', postHoc: 'none', family: 'poisson' });
    expect(setRepeatedTest('rp', { procedure: 'rm_mixed', postHoc: 'none', family: 'poisson' }, 0.9)(glmm)).toBe(glmm);
    expect(addAnalysis('rp', 'xy', 'repeated')(addDataTable('xy', 'xy', { sample: true })(createExampleProject())).analyses).toBeUndefined();
  });

  it('take the settings of a nonlinear regression in one step; the same settings again do not make a step', () => {
    const xy = addAnalysis('nl', 'xy', 'nonlinear')(addDataTable('xy', 'xy', { sample: true })(createExampleProject()));
    const first = setNonlinearTest('nl', { model: 'dr4', xScale: 'log10', ecx: 80 }, 0.9)(xy);
    expect(first.analyses?.[0]).toMatchObject({ kind: 'nonlinear', nonlinear: { model: 'dr4', xScale: 'log10', ecx: 80 }, level: 0.9 });
    expect(setNonlinearTest('nl', { model: 'dr4', xScale: 'log10', ecx: 80 }, 0.9)(first)).toBe(first);
    expect(setNonlinearTest('nl', { model: 'dr4', xScale: 'log10' }, 0.9)(first)).not.toBe(first);
    expect(setNonlinearTest('nl', { model: 'dr4', xScale: 'log10', ecx: 80 }, 1)(first)).toBe(first);
    expect(addAnalysis('nl', 'sv', 'nonlinear')(addDataTable('sv', 'survival', { sample: true })(createExampleProject())).analyses).toBeUndefined();
  });

  it('take the growth curves of a linear regression: only the random effects are kept; the same settings again do not make a step', () => {
    const xy = addAnalysis('rg', 'xy', 'regression')(addDataTable('xy', 'xy', { sample: true })(createExampleProject()));
    const classic = setRegressionTest('rg', { origin: true, degree: 2, weighting: '1/y' }, 0.9)(xy);
    const growth = setRegressionTest('rg', { origin: true, degree: 2, growth: { random: 'intercept' } }, 0.9)(classic);
    expect(growth.analyses?.[0].regression).toEqual({ origin: false, growth: { random: 'intercept' } });
    expect(setRegressionTest('rg', { origin: false, growth: { random: 'intercept' } }, 0.9)(growth)).toBe(growth);
    expect(setRegressionTest('rg', { origin: false, growth: { random: 'x' as 'slope' } }, 0.9)(growth).analyses?.[0].regression).toEqual({ origin: false, growth: { random: 'slope' } });
    expect(setRegressionTest('rg', { origin: false }, 0.9)(growth).analyses?.[0].regression).toBeUndefined();
  });

  it('take the mixed-effects model of a nonlinear regression: only the curve and the random parameters are kept; the same settings again do not make a step', () => {
    const xy = addAnalysis('nl', 'xy', 'nonlinear')(addDataTable('xy', 'xy', { sample: true })(createExampleProject()));
    const classic = setNonlinearTest('nl', { model: 'dr4', xScale: 'log10', ecx: 80, profile: true, weighting: '1/y' }, 0.9)(xy);
    const mixed = setNonlinearTest('nl', { model: 'dr4', xScale: 'log10', ecx: 80, mixed: { random: ['top', 'nope', 'top'] } }, 0.9)(classic);
    expect(mixed.analyses?.[0].nonlinear).toEqual({ model: 'dr4', xScale: 'log10', mixed: { random: ['top'] } });
    expect(setNonlinearTest('nl', { model: 'dr4', xScale: 'log10', mixed: { random: ['top'] } }, 0.9)(mixed)).toBe(mixed);
    expect(setNonlinearTest('nl', { model: 'dr4', xScale: 'log10', mixed: { random: ['nope'] } }, 0.9)(mixed).analyses?.[0].nonlinear?.mixed).toEqual({ random: ['logec50'] });
    const back = setNonlinearTest('nl', { model: 'dr4', xScale: 'log10', ecx: 80 }, 0.9)(mixed);
    expect(back.analyses?.[0].nonlinear).toEqual({ model: 'dr4', xScale: 'log10', ecx: 80 });
  });

  it('take the settings of a logistic regression, a multiple regression and an area under the curve in one step; the same settings again do not make a step', () => {
    const xy = addAnalysis('au', 'xy', 'auc')(addAnalysis('lg', 'xy', 'logistic')(addDataTable('xy', 'xy', { sample: true })(createExampleProject())));
    const lg = setLogisticTest('lg', { xAt: 90 }, 0.9)(xy);
    expect(lg.analyses?.find((a) => a.id === 'lg')).toMatchObject({ logistic: { xAt: 90 }, level: 0.9 });
    expect(setLogisticTest('lg', { xAt: 90 }, 0.9)(lg)).toBe(lg);
    expect(setLogisticTest('lg', {}, 0.9)(lg).analyses?.find((a) => a.id === 'lg')?.logistic).toEqual({});
    expect(setLogisticTest('lg', { xAt: 0 }, 0.9)(lg)).toBe(lg);
    const au = setAucTest('au', { baseline: 2 }, 0.95)(xy);
    expect(au.analyses?.find((a) => a.id === 'au')?.auc).toEqual({ baseline: 2 });
    expect(setAucTest('au', { baseline: 2 }, 0.95)(au)).toBe(au);
    expect(setAucTest('au', { baseline: Number.NaN }, 0.95)(au)).toBe(au);
    expect(setAucTest('lg', { baseline: 2 }, 0.95)(xy)).toBe(xy);
    const col = addAnalysis('m', 'c', 'multiple')(addDataTable('c', 'column', { sample: true })(createExampleProject()));
    const m = setMultipleTest('m', { dependent: 'g1', predictors: ['g2'] }, 0.95)(col);
    expect(m.analyses?.[0].multiple).toEqual({ dependent: 'g1', predictors: ['g2'] });
    expect(setMultipleTest('m', { dependent: 'g1', predictors: ['g2'] }, 0.95)(m)).toBe(m);
    expect(setMultipleTest('m', { dependent: 'g1' }, 0.95)(m).analyses?.[0].multiple).toEqual({ dependent: 'g1' });
    expect(setMultipleTest('m', { dependent: 'g1', predictors: ['g1'] }, 0.95)(m)).toBe(m);
    const origin = setMultipleTest('m', { dependent: 'g1', origin: true, power: 0 }, 0.95)(m);
    expect(origin.analyses?.[0].multiple).toEqual({ dependent: 'g1', origin: true });
    expect(setMultipleTest('m', { dependent: 'g1', origin: true }, 0.95)(origin)).toBe(origin);
    expect(setMultipleTest('m', { dependent: 'g1', power: 0.5 }, 0.95)(origin).analyses?.[0].multiple).toEqual({ dependent: 'g1', power: 0.5 });
    expect(setMultipleTest('m', { dependent: 'g1', power: 1 }, 0.95)(origin).analyses?.[0].multiple).toEqual({ dependent: 'g1' });
    expect(addAnalysis('m2', 'xy', 'multiple')(xy).analyses).toHaveLength(3);
    expect(addAnalysis('m3', 'sv', 'multiple')(addDataTable('sv', 'survival', { sample: true })(createExampleProject())).analyses).toBeUndefined();
  });

  it('take the settings of a log-rank analysis in one step; the same settings again do not make a step', () => {
    const survival = addAnalysis('lr', 'sv', 'logrank')(addDataTable('sv', 'survival', { sample: true })(createExampleProject()));
    const first = setLogRankTest('lr', { weights: 'peto' }, 0.9)(survival);
    expect(first.analyses?.[0]).toMatchObject({ kind: 'logrank', logRank: { weights: 'peto' }, level: 0.9 });
    expect(setLogRankTest('lr', { weights: 'peto' }, 0.9)(first)).toBe(first);
    expect(setLogRankTest('lr', { weights: 'logrank' }, 0.9)(first)).not.toBe(first);
    expect(setLogRankTest('lr', { weights: 'peto' }, 1)(first)).toBe(first);
    const weibull = setLogRankTest('lr', { weights: 'peto', parametric: 'weibull' }, 0.9)(first);
    expect(weibull).not.toBe(first);
    expect(weibull.analyses?.[0]).toMatchObject({ logRank: { parametric: 'weibull' } });
    expect(setLogRankTest('lr', { weights: 'peto', parametric: 'weibull' }, 0.9)(weibull)).toBe(weibull);
    expect(setLogRankTest('lr', { weights: 'peto', parametric: 'lognormal' }, 0.9)(weibull)).not.toBe(weibull);
    const chosen = setLogRankTest('lr', { weights: 'gehan', reference: 'col-b', rmstTau: 5 }, 0.9)(first);
    expect(chosen.analyses?.[0]).toMatchObject({ logRank: { weights: 'gehan', reference: 'col-b', rmstTau: 5 } });
    expect(setLogRankTest('lr', { weights: 'gehan', reference: 'col-b', rmstTau: 5 }, 0.9)(chosen)).toBe(chosen);
    expect(setLogRankTest('lr', { weights: 'gehan', reference: 'col-c', rmstTau: 5 }, 0.9)(chosen)).not.toBe(chosen);
  });

  it('take the settings of their window in one step; the same settings again do not make a step, and other analyses are untouched', () => {
    const first = setMatchedTest('ma', T, 0.9)(withTest());
    expect(first.analyses?.[0]).toMatchObject({ kind: 'matched', matched: T, level: 0.9 });
    expect(setMatchedTest('ma', T, 0.9)(first)).toBe(first);
    expect(setMatchedTest('ma', T, 1)(first)).toBe(first);
    expect(setMatchedTest('ma', { ...T, procedure: 'mcnemar' }, 0.9)(first)).not.toBe(first);
    const os = addAnalysis('os', createExampleProject().dataTables[0].id, 'onesample')(createExampleProject());
    expect(setMatchedTest('os', T, 0.9)(os)).toBe(os);
  });

  it('are undone in one step, and a copy has the same settings', () => {
    let state = initialHistory(withTest());
    state = historyReducer(state, { type: 'commit', label: 'Analysis options', command: setMatchedTest('ma', T, 0.9), now: 0 });
    expect(duplicateAnalysis('ma', 'ma2')(state.present).analyses?.[1]).toMatchObject({ id: 'ma2', kind: 'matched', matched: T, level: 0.9 });
    state = historyReducer(state, { type: 'undo' });
    expect(state.present.analyses?.[0].matched).toBeUndefined();
  });

  it('take the settings of the outliers in one step; the same settings again, or a bad alpha or Q, do not make a step', () => {
    const col = addAnalysis('o', 'c', 'outliers')(addDataTable('c', 'column', { sample: true })(createExampleProject()));
    const test = { method: 'grubbs', alpha: 0.01, iterate: false, q: 1 } as const;
    const o = setOutliersTest('o', test, 0.95)(col);
    expect(o.analyses?.[0].outliers).toEqual(test);
    expect(setOutliersTest('o', test, 0.95)(o)).toBe(o);
    expect(setOutliersTest('o', { ...test, alpha: 0 }, 0.95)(o)).toBe(o);
    expect(setOutliersTest('o', { ...test, q: 60 }, 0.95)(o)).toBe(o);
    expect(setOutliersTest('o', { ...test, method: 'rout' }, 0.95)(o).analyses?.[0].outliers?.method).toBe('rout');
    expect(addAnalysis('o', 'x', 'outliers')(addDataTable('x', 'xy', { sample: true })(createExampleProject())).analyses).toBeUndefined();
  });
});

describe('the settings of the tests of groups, turned off and on again', () => {
  it('the estimation plot, which the window leaves out when it is on, comes back on after it was off (and Undo and Redo follow)', () => {
    const base = createEmptyProject();
    const tableId = base.dataTables[0].id;
    const cases = [
      ['onesample', setOneSampleTest, { procedure: 'one_sample_t', mu: 0, sides: 'two', adjust: 'none' }, 'test'],
      ['twogroup', setTwoGroupTest, { procedure: 'two_sample_t', paired: false, variances: 'welch', hedges: false, sides: 'two', adjust: 'none' }, 'twoGroup'],
      ['multigroup', setMultiGroupTest, { procedure: 'one_way_anova', variances: 'classic', postHoc: 'tukey' }, 'multiGroup'],
    ] as const;
    for (const [kind, set, preset, field] of cases) {
      const made = addAnalysis('a', tableId, kind)(base);
      const off = (set as (id: string, t: object, l: number) => Command)('a', { ...preset, estimation: false }, 0.95)(made);
      const on = (set as (id: string, t: object, l: number) => Command)('a', { ...preset }, 0.95)(off);
      const settings = (p: typeof base) => (p.analyses?.[0] as unknown as Record<string, { estimation?: boolean }>)[field];
      expect(settings(off).estimation).toBe(false);
      expect(settings(on).estimation).not.toBe(false);
      // The same settings again are still no edit.
      expect((set as (id: string, t: object, l: number) => Command)('a', { ...preset }, 0.95)(on)).toBe(on);
    }
  });
});

describe('removing a free panel that holds a result', () => {
  it('takes the result out of the layout with it', () => {
    const base = createEmptyProject();
    const withAnalysis = addAnalysis('a', base.dataTables[0].id, 'descriptive')(base);
    const placed = setLayoutResult('l', 1, 'r', 'a', 'table', 'Summary')(addLayout('l', { arrangement: { kind: 'grid', cols: 2, rows: 1 } })(withAnalysis));
    const free = freeLayout('l')(placed);
    expect(free.layouts?.[0].results).toHaveLength(1);
    const removed = removeFreePanel('l', 1)(free).layouts![0];
    expect(removed.panels).toHaveLength(1);
    expect(removed.results ?? []).toHaveLength(0);
  });
});
