import { describe, expect, it } from 'vitest';
import { BAD76, DATA76, FEW76, PLAIN76, RATIO76, REGLIM76 } from '../__tests__/blandReplies';
import { blandInput, blandRequest, normalBlandTest, sameBlandTest } from './bland';
import { readBlandReply } from './blandReply';
import { blandNotes, blandSheet } from './blandText';
import { blandRScript } from '../rScript';
import { createXyTable } from '../../defaults';
import type { DataTable } from '../../types';

const read = (reply: unknown) => {
  const r = readBlandReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { s: 'B' };

/** Least squares of y on x by the normal equations, written out here. */
function ols(x: number[], y: number[]) {
  const n = x.length, mx = x.reduce((a, b) => a + b) / n, my = y.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0;
  x.forEach((v, i) => { sxy += (v - mx) * (y[i] - my); sxx += (v - mx) ** 2; });
  const slope = sxy / sxx;
  return { intercept: my - slope * mx, slope };
}

/** Hand steps of Bland and Altman (1999): d on m, |residual| on m, limits = bias ± 1.96 sqrt(pi/2) times the spread. */
function limits(m: number[], d: number[], at: number) {
  const f = ols(m, d);
  const s = ols(m, d.map((v, i) => Math.abs(v - f.intercept - f.slope * m[i])));
  const k = 1.959963984540054 * Math.sqrt(Math.PI / 2);
  const bias = f.intercept + f.slope * at, sd = s.intercept + s.slope * at;
  return { f, s, k, bias, lower: bias - k * sd, upper: bias + k * sd };
}

describe('limits of agreement from a regression on the mean', () => {
  it('match the steps worked out here, and R, on the difference scale', () => {
    const g = read(REGLIM76).results[0];
    const rl = g.regressionLimits!;
    const m = DATA76.x.map((v, i) => (v + DATA76.y[i]) / 2), d = DATA76.y.map((v, i) => v - DATA76.x[i]);
    const want = limits(m, d, Math.min(...m));
    expect(rl.biasLine!.intercept.value).toBeCloseTo(want.f.intercept, 9);
    expect(rl.biasLine!.slope.value).toBeCloseTo(want.f.slope, 9);
    expect(rl.spreadLine!.intercept.value).toBeCloseTo(want.s.intercept, 9);
    expect(rl.spreadLine!.slope.value).toBeCloseTo(want.s.slope, 9);
    expect(rl.multiplier!.value).toBeCloseTo(2.4564505705, 9);
    // the same numbers from an independent run of lm() in R
    expect(rl.at![0].mean.value).toBeCloseTo(10.95, 9);
    expect(rl.at![0].lower.value).toBeCloseTo(0.6770492937, 8);
    expect(rl.at![0].upper.value).toBeCloseTo(2.279378688, 8);
    expect(rl.at![1].bias.value).toBeCloseTo(3.7524882778, 8);
    expect(rl.at![1].lower.value).toBeCloseTo(-1.3402486186, 8);
    expect(rl.at![2].mean.value).toBeCloseTo(104.83, 9);
    expect(rl.at![2].upper.value).toBeCloseTo(15.4110716605, 8);
  });
  it('are given back as ratios on the ratio scale', () => {
    const rl = read(RATIO76).results[0].regressionLimits!;
    expect(rl.at![0].mean.value).toBeCloseTo(10.9087121146, 8);
    expect(rl.at![0].lower.value).toBeCloseTo(1.034104361, 8);
    expect(rl.at![1].upper.value).toBeCloseTo(1.1902311426, 8);
    expect(rl.at![2].bias.value).toBeCloseTo(1.0497818861, 8);
    expect(rl.biasLine!.intercept.value).toBeCloseTo(0.2008839024, 8);
  });
  it('are absent unless asked, and not asked for with a wrong value', () => {
    expect(read(PLAIN76).results[0].regressionLimits).toBeUndefined();
    expect(read(PLAIN76).options.regressionLimits).toBeUndefined();
    expect(readBlandReply(BAD76).ok).toBe(false);
  });
  it('say why three pairs have none', () => {
    const g = read(FEW76).results[0];
    expect(g.regressionLimits!.unavailable).toContain('4 or more pairs');
    expect(blandNotes(g, labels).map((x) => x.text).join(' ')).toContain('No limits from a regression on the mean');
  });
  it('are in the sheet', () => {
    const sheet = blandSheet(read(REGLIM76), labels);
    expect(sheet.rows.find((r) => r.key === 'rl-bias')!.cells[0]).toContain('0.9477');
    expect(sheet.rows.find((r) => r.key === 'rl-min')!.cells[0]).toContain('0.677 to 2.279');
    expect(sheet.rows.find((r) => r.key === 'rl-max')!.cells[0]).toContain('15.41');
    expect(blandSheet(read(PLAIN76), labels).rows.some((r) => r.key === 'rl-bias')).toBe(false);
  });
  it('is kept, compared and written to the R script of the app', () => {
    expect(normalBlandTest({ scale: 'difference', regressionLimits: true })).toEqual({ scale: 'difference', regressionLimits: true });
    expect(normalBlandTest({ scale: 'difference' }).regressionLimits).toBeUndefined();
    expect(sameBlandTest({ scale: 'difference', regressionLimits: true }, { scale: 'difference' })).toBe(false);
    const t = createXyTable('A', false, { kind: 'single' });
    const cols = [DATA76.x, DATA76.y];
    const table: DataTable = { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: cols[gi]?.[ri] ?? null })) })) };
    const req = blandRequest({ scale: 'difference', regressionLimits: true }, 0.95, blandInput(table));
    if (!req) throw new Error('no request');
    expect(req.options.regressionLimits).toBe(true);
    const script = blandRScript(req, { [req.input.series[0].id]: 'B' }, 'T', 'A');
    expect(script).toContain('sqrt(pi / 2)');
    expect(script).toContain('abs(resid(fit))');
  });
});
