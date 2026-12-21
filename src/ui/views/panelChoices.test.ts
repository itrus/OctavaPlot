import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../model/defaults';
import { addAnalysis, addDataTable, addLayout, renameItem, setLayoutResult } from '../../state/commands';
import { panelChoices } from './panelChoices';

describe('what a panel of a page can hold', () => {
  const base = () => {
    let p = createEmptyProject();
    p = addDataTable('t2', 'column', { sample: true })(p);
    p = addAnalysis('a1', 't2', 'twogroup')(p);
    p = addAnalysis('a2', 't2', 'descriptive')(p);
    p = addAnalysis('a3', p.dataTables[0].id, 'descriptive')(p);
    return addLayout('pg')(p);
  };

  it('lists the graphs as they were, and the analyses and estimation plots in groups divided by table, the table name first and the tests under it', () => {
    const p = renameItem('table', 't2', 'Assay')(base());
    const { entries, current } = panelChoices(p, p.layouts![0], null);
    expect(current).toBe('(empty)');
    expect(entries[0]).toEqual({ kind: 'item', value: '', label: '(empty)' });
    expect(entries.filter((e) => e.kind === 'item').length).toBe(1 + p.charts.length);
    const groups = entries.filter((e) => e.kind === 'group');
    expect(groups.map((g) => g.label)).toEqual(['Estimation plots', 'Analysis']);
    const analysis = groups[1];
    if (analysis.kind !== 'group') throw new Error('group');
    // One section for each table that has analyses; the heading is the table's name and the items are the names of the analyses.
    expect(analysis.sections.map((s) => s.heading)).toEqual([p.dataTables[0].name, 'Assay']);
    expect(analysis.sections[1].items.map((i) => i.value)).toEqual(['analysis:a1', 'analysis:a2']);
    const plots = groups[0];
    if (plots.kind !== 'group') throw new Error('group');
    expect(plots.sections.flatMap((s) => s.items.map((i) => i.value))).toEqual(['plot:a1']);
  });

  it('lists the ROC curves and the Bland-Altman plots in groups of their own, only for those analyses', () => {
    let p = addDataTable('xy', 'xy', { sample: true })(createEmptyProject());
    p = addAnalysis('r1', 'xy', 'roc')(addAnalysis('b1', 'xy', 'bland')(addAnalysis('g1', 'xy', 'regression')(p)));
    p = addLayout('pg')(p);
    const groups = panelChoices(p, p.layouts![0], null).entries.filter((e) => e.kind === 'group');
    expect(groups.map((g) => g.label)).toEqual(['Analysis', 'Residual plots', 'ROC curves', 'Bland-Altman plots']);
    const values = (label: string) => groups.filter((g) => g.label === label).flatMap((g) => (g.kind === 'group' ? g.sections.flatMap((s) => s.items.map((i) => i.value)) : []));
    expect(values('ROC curves')).toEqual(['roc:r1']);
    expect(values('Bland-Altman plots')).toEqual(['bland:b1']);
    p = setLayoutResult('pg', 0, 'res', 'r1', 'rocPlots', 'x')(p);
    expect(panelChoices(p, p.layouts![0], 'res').current).toMatch(/\(ROC curve\)$/);
  });

  it('names what the panel holds: a graph by its name, an analysis by its table and name', () => {
    let p = base();
    const chart = p.charts[0];
    const withGraph = { ...p, layouts: [{ ...p.layouts![0], panels: [chart.id, null] }] };
    expect(panelChoices(withGraph, withGraph.layouts[0], chart.id).current).toBe(chart.name);
    p = setLayoutResult('pg', 0, 'res1', 'a1', 'table', 'x')(p);
    const held = p.layouts![0].panels[0]!;
    expect(panelChoices(p, p.layouts![0], held).current).toMatch(/ · /);
  });
});
