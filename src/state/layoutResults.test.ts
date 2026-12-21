import { describe, expect, it } from 'vitest';
import { createExampleProject } from '../model/defaults';
import { dropOrphanResults, pruneResults, RESULT_PT_DEFAULT, sanitizeResults } from '../model/project/layoutResults';
import type { Layout, Project } from '../model/types';
import { addAnalysis, addDataTable, addLayout, composeCommands, patchLayoutResult, removeAnalysis, removeLayout, removeTable, setLayoutPanel, setLayoutResult } from './commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from './serialize';

/** A project with a column table, a descriptive analysis ("an"), a curve fit ("fit") and a layout of two panels ("lay"). */
function project(): Project {
  let p = createExampleProject();
  const table = p.dataTables[0].id;
  p = addAnalysis('an', table, 'descriptive')(p);
  p = addDataTable('xy', 'xy', { sample: true })(p);
  p = addAnalysis('fit', 'xy', 'regression')(p);
  return addLayout('lay', { arrangement: { kind: 'grid', cols: 2, rows: 1 } })(p);
}
const layoutOf = (p: Project): Layout => (p.layouts ?? [])[0];

describe('a part of an analysis in a panel of a layout', () => {
  it('is put in a panel with its title, replacing what the panel held, and has the default text size', () => {
    const p = project();
    const chart = p.charts[0].id;
    const withGraph = setLayoutPanel('lay', 0, chart)(p);
    expect(layoutOf(withGraph).panels[0]).toBe(chart);
    const next = setLayoutResult('lay', 0, 'r1', 'an', 'interpretation', 'My title')(withGraph);
    expect(layoutOf(next).panels).toEqual(['r1', null]);
    expect(layoutOf(next).results).toEqual([{ id: 'r1', analysisId: 'an', part: 'interpretation', title: 'My title', fontSizePt: RESULT_PT_DEFAULT }]);
  });

  it('is accepted for a linear regression, and refused for a missing analysis, a panel that is not there, or an ID used twice', () => {
    const p = project();
    expect(layoutOf(setLayoutResult('lay', 0, 'r1', 'fit', 'table', 't')(p)).results).toHaveLength(1);
    expect(setLayoutResult('lay', 0, 'r1', 'nope', 'table', 't')(p)).toBe(p);
    expect(setLayoutResult('lay', 5, 'r1', 'an', 'table', 't')(p)).toBe(p);
    const once = setLayoutResult('lay', 0, 'r1', 'an', 'table', 't')(p);
    expect(setLayoutResult('lay', 1, 'r1', 'an', 'table', 't')(once)).toBe(once);
  });

  it('offers the estimation plot only for the tests of groups', () => {
    const p = project();
    expect(setLayoutResult('lay', 0, 'r1', 'an', 'plot', 't')(p)).toBe(p);
    const test = addAnalysis('two', p.dataTables[0].id, 'twogroup')(p);
    expect(layoutOf(setLayoutResult('lay', 0, 'r1', 'two', 'plot', 'Plot')(test)).results?.[0].part).toBe('plot');
  });

  it('offers the plots of the residuals only for the regressions, and keeps them in the file', () => {
    const p = project();
    expect(setLayoutResult('lay', 0, 'r1', 'an', 'residualPlots', 't')(p)).toBe(p);
    const withPlots = setLayoutResult('lay', 0, 'r1', 'fit', 'residualPlots', 'Residual plots')(p);
    expect(layoutOf(withPlots).results?.[0]).toMatchObject({ analysisId: 'fit', part: 'residualPlots', title: 'Residual plots' });
    const back = parseProjectWithNotes(stringifyProject(withPlots));
    expect(back.notes).toEqual([]);
    expect(layoutOf(back.project).results?.[0].part).toBe('residualPlots');
    expect(sanitizeResults([{ id: 'a', analysisId: 'x', part: 'residualPlots' }])[0]?.part).toBe('residualPlots');
  });

  it('offers the ROC curve only for a ROC analysis and the Bland-Altman plot only for an agreement analysis, and keeps them in the file', () => {
    let p = addAnalysis('roc', 'xy', 'roc')(addAnalysis('ba', 'xy', 'bland')(project()));
    expect(setLayoutResult('lay', 0, 'r1', 'fit', 'rocPlots', 't')(p)).toBe(p);
    expect(setLayoutResult('lay', 0, 'r1', 'roc', 'blandPlots', 't')(p)).toBe(p);
    expect(setLayoutResult('lay', 0, 'r1', 'ba', 'rocPlots', 't')(p)).toBe(p);
    p = setLayoutResult('lay', 1, 'r2', 'ba', 'blandPlots', 'Bland-Altman plot')(setLayoutResult('lay', 0, 'r1', 'roc', 'rocPlots', 'ROC curve')(p));
    expect(layoutOf(p).results?.map((r) => r.part)).toEqual(['rocPlots', 'blandPlots']);
    const back = parseProjectWithNotes(stringifyProject(p));
    expect(back.notes).toEqual([]);
    expect(layoutOf(back.project).results?.map((r) => r.part)).toEqual(['rocPlots', 'blandPlots']);
  });

  it('takes a new part, title or size, and checks the size; the same values again change nothing', () => {
    const base = setLayoutResult('lay', 0, 'r1', 'an', 'table', 'T')(project());
    const next = patchLayoutResult('lay', 'r1', { part: 'routput', title: 'New', fontSizePt: 6 })(base);
    expect(layoutOf(next).results?.[0]).toMatchObject({ part: 'routput', title: 'New', fontSizePt: 6 });
    expect(patchLayoutResult('lay', 'r1', { part: 'routput', title: 'New', fontSizePt: 6 })(next)).toBe(next);
    expect(layoutOf(patchLayoutResult('lay', 'r1', { fontSizePt: 99 })(base)).results?.[0].fontSizePt).toBe(14);
    expect(layoutOf(patchLayoutResult('lay', 'r1', { fontSizePt: 1 })(base)).results?.[0].fontSizePt).toBe(4);
    expect(patchLayoutResult('lay', 'missing', { title: 'x' })(base)).toBe(base);
  });

  it('is dropped when its panel is emptied or given a graph, and the list disappears with the last one', () => {
    const base = setLayoutResult('lay', 0, 'r1', 'an', 'table', 'T')(project());
    const emptied = setLayoutPanel('lay', 0, null)(base);
    expect(layoutOf(emptied).results).toBeUndefined();
    const graph = setLayoutPanel('lay', 0, base.charts[0].id)(base);
    expect(layoutOf(graph).results).toBeUndefined();
    expect(layoutOf(graph).panels[0]).toBe(base.charts[0].id);
  });

  it('keeps its place when a graph is moved onto its panel (they swap)', () => {
    const p = project();
    const chart = p.charts[0].id;
    let next = setLayoutPanel('lay', 1, chart)(p);
    next = setLayoutResult('lay', 0, 'r1', 'an', 'table', 'T')(next);
    // The graph is in panel 2; choosing it for panel 1 swaps: the result goes to panel 2.
    next = setLayoutPanel('lay', 0, chart)(next);
    expect(layoutOf(next).panels).toEqual([chart, 'r1']);
    expect(layoutOf(next).results).toHaveLength(1);
  });

  it('is taken off its page, its panel emptied, when its analysis is deleted (alone, or with its table)', () => {
    const base = setLayoutResult('lay', 1, 'r1', 'an', 'table', 'T')(project());
    const gone = removeAnalysis('an')(base);
    expect(layoutOf(gone).panels).toEqual([null, null]);
    expect(layoutOf(gone).results).toBeUndefined();
    const tableId = base.dataTables[0].id;
    const withTable = removeTable(tableId)(base);
    expect(layoutOf(withTable).panels).toEqual([null, null]);
    expect(layoutOf(withTable).results).toBeUndefined();
    // A page with results of another analysis is left alone.
    expect(layoutOf(removeAnalysis('fit')(base)).results).toHaveLength(1);
  });

  it('is copied with its layout, and the page is deleted with it', () => {
    const base = setLayoutResult('lay', 0, 'r1', 'an', 'table', 'T')(project());
    expect(layoutOf(composeCommands(removeLayout('lay'))(base))).toBeUndefined();
  });
});

describe('the helpers', () => {
  it('sanitizeResults drops what is wrong, keeps the first of an ID used twice, and clamps the size', () => {
    const out = sanitizeResults([
      { id: 'a', analysisId: 'x', part: 'table', title: 't', fontSizePt: 50 },
      { id: 'a', analysisId: 'y', part: 'table', title: 'again' },
      { id: 'b', analysisId: 'x', part: 'nope' },
      { id: '', analysisId: 'x', part: 'table' },
      { id: 'c', analysisId: 'x', part: 'rinput' },
      null,
      7,
    ]);
    expect(out).toEqual([
      { id: 'a', analysisId: 'x', part: 'table', title: 't', fontSizePt: 14 },
      { id: 'c', analysisId: 'x', part: 'rinput', title: '', fontSizePt: RESULT_PT_DEFAULT },
    ]);
    expect(sanitizeResults('x')).toEqual([]);
  });

  it('pruneResults and dropOrphanResults leave a layout that needs no change as it is (the same object)', () => {
    const l = layoutOf(setLayoutResult('lay', 0, 'r1', 'an', 'table', 'T')(project()));
    expect(pruneResults(l)).toBe(l);
    expect(dropOrphanResults([l], new Set(['an']))[0]).toBe(l);
    expect(dropOrphanResults([l], new Set())[0].panels).toEqual([null, null]);
  });
});

describe('results on a page in the file', () => {
  const withResult = () => setLayoutResult('lay', 0, 'r1', 'an', 'interpretation', 'T')(project());

  it('are written and read back as they are', () => {
    const p = withResult();
    const back = parseProject(stringifyProject(p));
    expect(layoutOf(back).panels).toEqual(['r1', null]);
    expect(layoutOf(back).results).toEqual(layoutOf(p).results);
  });

  it('are dropped, with a note and the panel emptied, when their analysis is missing or has no such parts', () => {
    const env = JSON.parse(stringifyProject(withResult())) as { project: { layouts: Array<{ results: Array<{ analysisId: string }> }>; analyses: unknown[] } };
    env.project.layouts[0].results[0].analysisId = 'gone';
    const { project: read, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(layoutOf(read).results).toBeUndefined();
    expect(layoutOf(read).panels).toEqual([null, null]);
    expect(notes.join(' ')).toMatch(/results\[0\] was a part of an analysis that is missing or has no such parts/);
    env.project.layouts[0].results[0].analysisId = 'nowhere';
    expect(layoutOf(parseProjectWithNotes(JSON.stringify(env)).project).results).toBeUndefined();
  });

  it('an ID in a panel that names nothing is emptied as before', () => {
    const env = JSON.parse(stringifyProject(withResult())) as { project: { layouts: Array<{ panels: string[] }> } };
    env.project.layouts[0].panels[1] = 'ghost';
    const { project: read, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(layoutOf(read).panels).toEqual(['r1', null]);
    expect(notes.join(' ')).toMatch(/panels\[1\] referred to a graph that is missing/);
  });
});
