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
});
