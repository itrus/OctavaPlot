import { describe, expect, it } from 'vitest';
import { createExampleProject } from '../../model/defaults';
import type { Chart, Project } from '../../model/types';
import { addChart, addDataTable } from '../../state/commands';
import { buildXyModel } from './xyModel';

/** Bars of an XY chart with replicates in two series, with the individual values and the SD shown. */
const setup = (): Project => {
  const p = addChart('c', 't', undefined, 'xyBars')(addDataTable('t', 'xy', { sample: true, layout: { kind: 'replicates', n: 3 } })(createExampleProject()));
  const show = (c: Chart): Chart => ({ ...c, layers: c.layers.map((l) => ({ ...l, summary: { ...l.summary, spread: 'sd' as const }, style: { ...l.style, showRawPoints: true } })) });
  return { ...p, charts: p.charts.map((c) => (c.id === 'c' ? show(c) : c)) };
};

describe('bars of several XY series side by side', () => {
  const p = setup();
  const m = buildXyModel(p.charts.find((c) => c.id === 'c')!, p.dataTables.find((t) => t.id === 't')!);

  it('has two series with bars, individual values and error bars', () => {
    expect(m.series.length).toBeGreaterThan(1);
    for (const s of m.series) {
      expect(s.bars?.length).toBeGreaterThan(0);
      expect(s.rawPoints?.length).toBeGreaterThan(0);
      expect(s.errorPath.length).toBeGreaterThan(0);
    }
  });

  it('puts the individual values of a series on the middle of its own bars, not on the X the series share', () => {
    m.series.forEach((s) => {
      const centres = s.bars!.map((b) => b.x + b.width / 2);
      for (const r of s.rawPoints!) expect(centres.some((c) => Math.abs(c - r.px) < 1e-6)).toBe(true);
    });
  });

  it('draws the stem of each error bar on the middle of its own bar', () => {
    m.series.forEach((s) => {
      const stems = [...s.errorPath.matchAll(/M(-?[\d.]+),/g)].map((x) => Number(x[1]));
      const centres = s.bars!.map((b) => b.x + b.width / 2);
      // Every centre of a bar has a stem (the caps start elsewhere, wider or narrower).
      for (const c of centres) expect(stems.some((x) => Math.abs(x - c) < 0.02)).toBe(true);
    });
  });
});
