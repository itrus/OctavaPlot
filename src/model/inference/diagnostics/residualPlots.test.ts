import { describe, expect, it } from 'vitest';
import { residualPlots } from '../../../chart/export/residualPlots';
import { normalQuantile } from '../../../stats/special';
import { LM_CHECKS_REPLY, LM_CHECKS_X, LM_CHECKS_Y, MULTIPLE_CHECKS_REPLY } from '../__tests__/fitGapsReplies';
import { readMultipleReply } from '../multiple/multipleReply';
import { multiplePlotFits } from '../multiple/multipleText';
import { readRegressionReply } from '../regressionReply';
import { regressionPlotFits } from '../regressionText';
import type { FitDiagnostics } from './diagnosticsReply';
import { rowPointName } from './diagnosticsText';
import { residualPlotFits } from './residualPlotData';

/** The plots of the residuals (contract 37): the data taken from R's reply, and the drawing. */

const labels = { a: 'Signal' };
const series = [{ id: 'a', label: 'Signal', x: LM_CHECKS_X, y: LM_CHECKS_Y, incomplete: 0 }];
const read = readRegressionReply(LM_CHECKS_REPLY);
if (!read.ok) throw new Error(read.error);
const reply = read.reply;
const d = reply.results[0].diagnostics as FitDiagnostics;

describe('the data of the plots', () => {
  it('has each point along X with its standardised residual and R\'s normal quantile, the influential ones marked', () => {
    const { fits, notes } = regressionPlotFits(reply, labels, series);
    expect(notes).toEqual([]);
    expect(fits).toHaveLength(1);
    const fit = fits[0];
    expect(fit.along).toBe('x');
    expect(fit.points.map((p) => p.along)).toEqual(LM_CHECKS_X);
    expect(fit.points.map((p) => p.residual)).toEqual(d.points.standardized);
    expect(fit.points.filter((p) => p.influential).map((p) => p.name)).toEqual(['the point at X = 6, Y = 12.9', 'the point at X = 7, Y = 13.1']);
  });

  it('places the normal quantiles as qqnorm does: the k-th smallest residual at the quantile of (k − 1/2) / n (n above 10), worked here', () => {
    const fit = regressionPlotFits(reply, labels, series).fits[0];
    const n = fit.points.length;
    const sorted = [...fit.points].sort((a, b) => a.residual - b.residual);
    sorted.forEach((p, k) => expect(p.quantile).toBeCloseTo(normalQuantile((k + 1 - 0.5) / n), 8));
  });

  it('says that a result from before the plots needs Recalculate, and leaves out a fit through every point', () => {
    const old = structuredClone(d);
    delete old.points.normalQuantile;
    expect(residualPlotFits([{ id: 'a', label: 'Signal', d: old, name: rowPointName, x: LM_CHECKS_X }]).notes.map((x) => x.text)).toEqual(['No plots of the residuals: this result was calculated before the plots of the residuals existed: Recalculate adds them.']);
    expect(residualPlotFits([{ id: 'a', label: 'Signal', d: { ...d, scatter: false }, name: rowPointName }])).toEqual({ fits: [], notes: [] });
    expect(residualPlotFits([{ id: 'a', label: 'Signal', d: undefined, name: rowPointName }])).toEqual({ fits: [], notes: [] });
  });

  it('above 1000 points takes every point from `plot` and marks those listed as influential, and above 5000 says why there is none', () => {
    // Only point 2 is in `points` (influential); `plot` has all four.
    const big: FitDiagnostics = {
      ...d,
      allPoints: false,
      points: { ...d.points, position: [2], fitted: [3], residual: [1], standardized: [2.5], studentized: [3], leverage: [0.4], cooks: [1.2], dffits: [2], covRatio: [0.5], dfbetas: [], flags: [['DFFITS']], normalQuantile: [1.2] },
      plot: { fitted: [1, 2, 3, 4], standardized: [-0.5, 0.1, 2.5, -1], normalQuantile: [-0.3, 0.3, 1.2, -1.2] },
    };
    const fit = residualPlotFits([{ id: 'a', label: 'A', d: big, name: rowPointName }]).fits[0];
    expect(fit.along).toBe('fitted');
    expect(fit.points.map((p) => [p.along, p.influential])).toEqual([[1, false], [2, false], [3, true], [4, false]]);
    expect(residualPlotFits([{ id: 'a', label: 'A', d: { ...big, plot: undefined }, name: rowPointName }]).notes[0].text).toBe('No plots of the residuals: the fit has more than 5000 points, too many to plot.');
  });

  it('plots a multiple regression against the fitted values, by row', () => {
    const m = readMultipleReply(MULTIPLE_CHECKS_REPLY);
    if (!m.ok) throw new Error(m.error);
    const fit = multiplePlotFits(m.reply, { 'stack.loss': 'Loss' }).fits[0];
    expect(fit.label).toBe('Loss');
    expect(fit.along).toBe('fitted');
    expect(fit.points).toHaveLength(20);
    expect(fit.points[2].name).toBe('row 4');
  });
});

describe('the drawing', () => {
  const fits = regressionPlotFits(reply, labels, series).fits;
  const plot = residualPlots(fits);
  if (!plot) throw new Error('no plot');

  it('draws each point in both panels, the influential ones as diamonds, with a tooltip each, and the legend', () => {
    // 10 circles and 2 diamonds in each panel, and one of each in the legend.
    expect(plot.svg.match(/<circle /g)).toHaveLength(21);
    expect(plot.svg.match(/<polygon /g)).toHaveLength(5);
    expect(plot.svg).toContain('<title>the point at X = 7, Y = 13.1: X 7, standardised residual -2.024 (influential)</title>');
    expect(plot.svg).toContain('Normal quantile');
    expect(plot.svg).toContain('Standardised residual ±2');
    expect(plot.svg).toContain('>Signal</text>');
  });

  it('is one row a fit, and nothing without a fit', () => {
    const two = residualPlots([fits[0], { ...fits[0], label: 'Copy' }]);
    expect(two?.height).toBeGreaterThan(plot.height + 300);
    expect(residualPlots([])).toBeNull();
  });
});
