import { regressionInput } from '../model/inference/regression';
import { readRegressionReply } from '../model/inference/regressionReply';
import { NO_FIT_SETTINGS } from '../model/options/fitOptions';
import type { DataTable, FitSettings } from '../model/types';

/**
 * Fit settings as a test needs them: what R would answer for a straight line through the series of an XY table, made by hand (a least
 * squares line, with a band of fixed width: the numbers are those of the shape of the reply, not R's). Tests of how a chart draws a line
 * and what it says use this; what R calculates is checked against R (e2e/realR.spec.ts).
 */
export function recordedReply(table: DataTable): Record<string, unknown> {
  const input = regressionInput(table);
  const num = (value: number) => value;
  const results = input.series.map((s) => {
    const n = s.x.length;
    const mx = s.x.reduce((a, v) => a + v, 0) / n;
    const my = s.y.reduce((a, v) => a + v, 0) / n;
    const sxx = s.x.reduce((a, v) => a + (v - mx) ** 2, 0);
    const slope = sxx === 0 ? 0 : s.x.reduce((a, v, i) => a + (v - mx) * (s.y[i] - my), 0) / sxx;
    const intercept = my - slope * mx;
    const from = Math.min(...s.x);
    const to = Math.max(...s.x);
    const span = to - from || 1;
    const grid = Array.from({ length: 201 }, (_, i) => from - span / 2 + (span * 2 * i) / 200);
    const line = grid.map((x) => intercept + slope * x);
    const coefficient = (name: string, estimate: number) => ({ name, estimate: num(estimate), se: 0.1, statistic: 1, p: 0.5, interval: [estimate - 0.2, estimate + 0.2] });
    const row = (source: string, df: number) => ({ source, df, sumSq: 1, meanSq: 1, statistic: 1, p: 0.5 });
    return {
      id: s.id, n, df: Math.max(0, n - 2),
      coefficients: [coefficient('Intercept', intercept), coefficient('Slope', slope)],
      anova: [row('x', 1), row('Residuals', Math.max(0, n - 2))],
      rSquared: 0.9, adjustedRSquared: 0.89, sigma: 0.5,
      curve: { x: grid, fit: line, confLower: line.map((v) => v - 1), confUpper: line.map((v) => v + 1), predLower: line.map((v) => v - 2), predUpper: line.map((v) => v + 2), from, to },
      warnings: [], output: '',
    };
  });
  return { status: 'ok', procedure: 'lm', options: { level: 0.95 }, results, adjustment: null, errors: [], provenance: {} };
}

export function recordedFit(table: DataTable, over: Partial<FitSettings> = {}): FitSettings {
  const read = readRegressionReply(recordedReply(table));
  if (!read.ok) throw new Error(read.error);
  return { ...NO_FIT_SETTINGS, chosen: true, shape: 'line', reply: read.reply, key: 'recorded', band: 'confidence', level: 0.95, ...over };
}
