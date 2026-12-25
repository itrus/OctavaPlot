import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../defaults';
import { addAnalysis, addChart, addDataTable, patchLook, setNonlinearTest } from '../../../state/commands';
import { NONLINEAR_INFO, fittedSeries, nonlinearRequest, type NonlinearInput } from './nonlinear';

const input = { refusal: null, series: [{ id: 'a', label: 'A', x: [0, 1, 10, 100], y: [5, 6, 7, 8], incomplete: 0 }] } as unknown as NonlinearInput;

describe('a log-transformed X', () => {
  it('sends a dose-response curve log10 of X, without the rows at 0 or below', () => {
    const request = nonlinearRequest({ model: 'dr4', xScale: 'log10', logX: true }, 0.95, input);
    expect(request?.input.series).toEqual([{ id: 'a', x: [0, 1, 2], y: [6, 7, 8] }]);
    expect(request?.options.xScale).toBe('log10');
  });

  it('leaves the data of the other curves as they are', () => {
    expect(NONLINEAR_INFO.hyperbola.doseResponse).toBe(false);
    expect(fittedSeries({ model: 'hyperbola', logX: true }, input)[0].x).toEqual([0, 1, 10, 100]);
  });
});

describe('the X axis of the graphs of a curve', () => {
  it('turns logarithmic with the option, also on a graph that is given the curve later, and linear again without it', () => {
    const start = addDataTable('xy', 'xy', { sample: true })(createEmptyProject());
    const table = 'xy';
    const test = { model: 'hyperbola' as const, xScale: 'conc' as const };
    const linked = (id: string) => patchLook(id, { fit: { analysisId: 'n', band: 'confidence', extend: false, showParameters: false } });
    const scaleOf = (p: typeof start, id: string) => p.charts.find((c) => c.id === id)?.xAxis.scale;

    let p = setNonlinearTest('n', test, 0.95)(addAnalysis('n', table, 'nonlinear')(start));
    p = linked('one')(addChart('one', table, undefined, 'xyScatter')(p));
    expect(scaleOf(p, 'one')).toBe('linear');
    p = setNonlinearTest('n', { ...test, logX: true }, 0.95)(p);
    expect(scaleOf(p, 'one')).toBe('log10');
    p = linked('two')(addChart('two', table, undefined, 'xyScatter')(p));
    expect(scaleOf(p, 'two')).toBe('log10');
    p = setNonlinearTest('n', test, 0.95)(p);
    expect([scaleOf(p, 'one'), scaleOf(p, 'two')]).toEqual(['linear', 'linear']);
  });
});
