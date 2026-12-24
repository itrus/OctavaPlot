import { describe, expect, it } from 'vitest';
import { GALLERY } from '../model/graph/chartGallery';
import { createExampleProject } from '../model/defaults';
import { addChart, addDataTable, resetAllDataSets } from './commands';

describe('curve fit', () => {
  it('is the second graph of the XY tab of the gallery', () => {
    expect(GALLERY.xy[0].items[1].id).toBe('curve.fit');
  });

  it('keeps its regression, band, extension and parameters when the graph is reset', () => {
    let p = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    p = addChart('c', 'xy', undefined, 'xyScatter', { fit: { band: 'prediction' } })(p);
    const made = p.charts.find((c) => c.id === 'c')!;
    expect(made.fit.analysisId).not.toBeNull();
    p = { ...p, charts: p.charts.map((c) => (c.id === 'c' ? { ...c, fit: { ...c.fit, extend: true, showParameters: true } } : c)) };
    const kept = resetAllDataSets('c')(p).charts.find((c) => c.id === 'c')!;
    expect(kept.fit).toEqual(p.charts.find((c) => c.id === 'c')!.fit);
    expect(kept.fit.band).toBe('prediction');
  });

  it('has a fitted line and a fitted curve in the gallery of an XY table, each a graph of its own', () => {
    const ids = GALLERY.xy[0].items.filter((i) => i.variant?.fit).map((i) => [i.id, i.variant?.fit?.kind ?? 'regression']);
    expect(ids).toEqual([['curve.fit', 'regression'], ['curve.nonlinear', 'nonlinear']]);
  });

  it('draws the regression the table already has: a graph with a fitted curve takes the nonlinear regression, a fitted line the linear one', () => {
    let p = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    p = addChart('c1', 'xy', undefined, 'xyScatter', { fit: { band: 'confidence', kind: 'nonlinear' } })(p);
    // The table had no regression: a nonlinear one is made, and the graph points to it (a curve has no extension).
    const nonlinear = p.analyses?.filter((a) => a.kind === 'nonlinear') ?? [];
    expect(nonlinear).toHaveLength(1);
    expect(nonlinear[0].nonlinear).toEqual({ model: 'dr4', xScale: 'conc', irls: true });
    expect(p.charts.find((c) => c.id === 'c1')!.fit).toMatchObject({ analysisId: nonlinear[0].id, extend: false });
    // A second graph with a curve draws that one again, and a fitted line is a linear regression of its own (none was fitted).
    p = addChart('c2', 'xy', undefined, 'xyScatter', { fit: { band: 'confidence', kind: 'nonlinear' } })(p);
    expect(p.analyses?.filter((a) => a.kind === 'nonlinear')).toHaveLength(1);
    expect(p.charts.find((c) => c.id === 'c2')!.fit.analysisId).toBe(nonlinear[0].id);
    p = addChart('c3', 'xy', undefined, 'xyScatter', { fit: { band: 'confidence' } })(p);
    const linear = p.analyses?.filter((a) => a.kind === 'regression') ?? [];
    expect(linear).toHaveLength(1);
    expect(p.charts.find((c) => c.id === 'c3')!.fit.analysisId).toBe(linear[0].id);
    // The next fitted line takes that linear regression too: no second one is made.
    p = addChart('c4', 'xy', undefined, 'xyScatter', { fit: { band: 'confidence' } })(p);
    expect(p.analyses?.filter((a) => a.kind === 'regression')).toHaveLength(1);
    expect(p.charts.find((c) => c.id === 'c4')!.fit.analysisId).toBe(linear[0].id);
  });
});
