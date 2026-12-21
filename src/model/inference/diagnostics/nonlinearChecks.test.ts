import { describe, expect, it } from 'vitest';
import { residualPlots } from '../../../chart/export/residualPlots';
import { normalQuantile, regIncBeta, studentTUpperTail } from '../../../stats/special';
import { EXP_SERIES, NLS_INFLUENCE } from '../__tests__/contract40Replies';
import { NL_CHECKS_REPLY, NL_CHECKS_X, NL_CHECKS_Y } from '../__tests__/nonlinearChecksReply';
import { runsByCounting } from '../__tests__/runsByCounting';
import { interpretationText } from '../methods';
import { nonlinearRequest } from '../nonlinear/nonlinear';
import { readNonlinearReply } from '../nonlinear/nonlinearReply';
import { nonlinearInterpretation, nonlinearNotes, nonlinearPlotFits, nonlinearPointsSheets, nonlinearSheet } from '../nonlinear/nonlinearText';
import { nonlinearRScript } from '../rScript';
import type { FitDiagnostics } from './diagnosticsReply';
import { checkLines, checkSheetRows } from './diagnosticsText';

/**
 * The checks of a nonlinear fit (contract 38; the influence of the points, contract 40). R's reply is the fixture; the numbers it is checked against are worked out here by hand from the data
 * and the estimates R sent: the gradient of the hyperbola by its formula (nls takes it by differences, so the leverage agrees to about 1e-8), the hat
 * matrix of that gradient, the pure error of the replicates, and the runs counted over every order of the signs.
 */

const sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);
const fP = (f: number, d1: number, d2: number) => regIncBeta(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);

const read = readNonlinearReply(NL_CHECKS_REPLY);
if (!read.ok) throw new Error(read.error);
const reply = read.reply;
const g = reply.results[0];
const d = g.diagnostics as FitDiagnostics;

function byHand() {
  const bmax = g.coefficients[0].estimate.value;
  const kd = g.coefficients[1].estimate.value;
  const pos = d.points.position;
  const x = pos.map((p) => NL_CHECKS_X[p]);
  const y = pos.map((p) => NL_CHECKS_Y[p]);
  const n = x.length;
  const fitted = x.map((v) => (bmax * v) / (kd + v));
  const e = y.map((v, i) => v - fitted[i]);
  // The gradient of Bmax X / (Kd + X): by Bmax, X / (Kd + X); by Kd, -Bmax X / (Kd + X)^2. The leverage is the diagonal of J (J'J)^-1 J'.
  const J = x.map((v) => [v / (kd + v), (-bmax * v) / (kd + v) ** 2]);
  const a = sum(J.map((j) => j[0] * j[0]));
  const b = sum(J.map((j) => j[0] * j[1]));
  const c = sum(J.map((j) => j[1] * j[1]));
  const det = a * c - b * b;
  const h = J.map(([u, v]) => (c * u * u - 2 * b * u * v + a * v * v) / det);
  const s = Math.sqrt(sum(e.map((v) => v * v)) / (n - 2));
  const r = e.map((v, i) => v / (s * Math.sqrt(1 - h[i])));
  return { x, y, n, fitted, e, h, r };
}

describe('the checks of a nonlinear fit from before contract 40 (a hyperbola, X = -1 left out)', () => {
  const hand = byHand();

  it('reads the points by their place in the values sent, with the residuals and the leverage of the tangent plane', () => {
    expect(d.fit).toBe('nls');
    expect(d.points.position).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    d.points.fitted.forEach((v, i) => expect(v).toBeCloseTo(hand.fitted[i], 9));
    d.points.residual.forEach((v, i) => expect(v).toBeCloseTo(hand.e[i], 9));
    d.points.leverage.forEach((v, i) => expect(v).toBeCloseTo(hand.h[i], 6));
    d.points.standardized.forEach((v, i) => expect(v).toBeCloseTo(hand.r[i], 6));
    // The measures of a linear fit are not sent.
    expect(d.points.studentized).toBeUndefined();
    expect(d.points.cooks).toBeUndefined();
    expect(d.points.dfbetas).toEqual([]);
    expect(d.outlier).toBeUndefined();
    // No leverage above 3k/n = 0.5.
    expect(d.influential).toBe(hand.h.filter((v) => v > 0.5).length);
  });

  it('places the normal quantiles as qqnorm does (ppoints of 12: (i - 1/2) / 12)', () => {
    const order = hand.r.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0]);
    const want: number[] = [];
    order.forEach(([, i], rank) => (want[i] = normalQuantile((rank + 1 - 0.5) / hand.n)));
    d.points.normalQuantile?.forEach((v, i) => expect(v).toBeCloseTo(want[i], 8));
  });

  it('tests the residuals in the order of X as worked by hand: Breusch-Pagan on the fitted value, Durbin-Watson, runs and lack of fit', () => {
    const { n, e, x, y, fitted } = hand;
    // Breusch-Pagan (Koenker): n R² of e² on the fitted value, a straight line.
    const e2 = e.map((v) => v * v);
    const mf = sum(fitted) / n;
    const me = sum(e2) / n;
    const sxy = sum(fitted.map((v, i) => (v - mf) * (e2[i] - me)));
    const r2 = (sxy * sxy) / (sum(fitted.map((v) => (v - mf) ** 2)) * sum(e2.map((v) => (v - me) ** 2)));
    expect(d.variance.statistic?.value).toBeCloseTo(n * r2, 8);
    expect(d.variance.df).toBe(1);
    // In the order of X (ties kept in the order sent, as R's order does).
    const ord = x.map((v, i) => [v, i] as const).sort((p, q) => p[0] - q[0]).map(([, i]) => i);
    const eo = ord.map((i) => e[i]);
    expect(d.durbinWatson.statistic?.value).toBeCloseTo(sum(eo.slice(1).map((v, i) => (v - eo[i]) ** 2)) / sum(e2), 10);
    expect(d.durbinWatson.p?.value).toBeGreaterThan(0);
    const runs = runsByCounting(eo);
    expect(d.runs.runs).toBe(runs.runs);
    expect(d.runs.p?.value).toBeCloseTo(runs.p, 10);
    // Lack of fit: X = 0.5, 2 and 8 are replicated; 9 distinct X, so 3 df of pure error and 12 - 2 - 3 = 7 of lack of fit.
    const groups = new Map<number, number[]>();
    x.forEach((v, i) => groups.set(v, [...(groups.get(v) ?? []), y[i]]));
    const pe = sum([...groups.values()].map((ys) => sum(ys.map((v) => (v - sum(ys) / ys.length) ** 2))));
    const dfpe = n - groups.size;
    const dflof = n - 2 - dfpe;
    const f = ((sum(e2) - pe) / dflof) / (pe / dfpe);
    expect([d.lackOfFit.df1, d.lackOfFit.df2]).toEqual([7, 3]);
    expect(d.lackOfFit.statistic?.value).toBeCloseTo(f, 9);
    expect(d.lackOfFit.p?.value).toBeCloseTo(fP(f, dflof, dfpe), 9);
  });

  it('shows the checks of a curve in the sheet, the Residuals tab, the plots and the Interpretation', () => {
    const labels = { s1: 'Binding' };
    const series = [{ id: 's1', label: 'Binding', x: NL_CHECKS_X, y: NL_CHECKS_Y, incomplete: 0 }];
    const sheet = nonlinearSheet(reply, labels);
    const keys = sheet.rows.map((r) => r.key);
    expect(keys).toEqual(expect.arrayContaining(['chk', 'chk-sw', 'chk-bp', 'chk-dw', 'chk-runs', 'chk-lof', 'chk-infl']));
    expect(keys).not.toContain('chk-out');
    expect(sheet.rows.find((r) => r.key === 'chk-infl')?.label).toBe('Points of high leverage');
    expect(sheet.rows.find((r) => r.key === 'chk-bp')?.label).toBe('Constant spread (Breusch-Pagan on the fitted value, df 1)');

    const points = nonlinearPointsSheets(reply, labels, series)?.[0]?.sheet;
    expect(points?.columns.map((c) => c.label)).toEqual(['X', 'Y', 'Fitted', 'Residual', 'Standardised', 'Leverage', 'High leverage']);
    // The first row is the point at X = 0, the second value sent.
    expect(points?.rows[0].label).toBe('2');
    expect(points?.rows[0].cells[0]).toBe('0');

    const plots = nonlinearPlotFits(reply, labels, series);
    expect(plots.notes).toEqual([]);
    expect(plots.fits[0].flag).toBe('leverage');
    expect(plots.fits[0].points.map((p) => p.along)).toEqual(hand.x);
    expect(residualPlots(plots.fits)?.svg).toContain('A point of high leverage');

    const text = interpretationText(nonlinearInterpretation(reply, labels, 'Nonlinear regression', { xLabel: 'X', pooled: false, series }));
    expect(text).toContain('Checks of the fit');
    expect(text).toContain('no point had a high leverage');
    expect(text).toContain('the replicates gave no evidence that the curve misses the shape of the data');
    expect(text).toContain('tangent plane');
    expect(text).toMatch(/lmtest package version/);
    expect(nonlinearNotes(g, labels, reply).some((n) => n.text.startsWith('Checks not made'))).toBe(false);
  });

  it('lines up the rows of the checks by test when one series has none and another is a curve', () => {
    const rows = checkSheetRows([undefined, d], (x) => x);
    const lof = rows.find((r) => r.key === 'chk-lof');
    expect(lof?.cells[0]).toBe('');
    expect(lof?.cells[1]).not.toBe('');
    expect(rows.some((r) => r.key === 'chk-out')).toBe(false);
  });

  it('writes the checks into the R script, on the points the curve takes', () => {
    const request = nonlinearRequest({ model: 'hyperbola', xScale: 'conc' }, 0.95, { xLabel: 'X', series: [{ id: 's1', label: 'S', x: NL_CHECKS_X, y: NL_CHECKS_Y, incomplete: 0 }], empty: [], pooled: false, refusal: null });
    if (!request) throw new Error('no request');
    const script = nonlinearRScript(request, { s1: 'S' }, 'T', 'X');
    expect(script).toContain('fit$m$gradient()');
    expect(script).toContain('d <- series[[name]]; d <- subset(d, x >= 0)');
    expect(script).toContain('checks(m, d$x)');
    expect(script).toContain('library(lmtest)');
  });
});

describe('the influence of the points of a nonlinear fit (contract 40, exponential growth)', () => {
  const r = readNonlinearReply(NLS_INFLUENCE);
  if (!r.ok) throw new Error(r.error);
  const fit = r.reply.results[0];
  const dd = fit.diagnostics as FitDiagnostics;
  const labels = { ex: 'Growth' };
  const series = [{ id: 'ex', label: 'Growth', x: EXP_SERIES.x, y: EXP_SERIES.y, incomplete: 0 }];

  // The leverage of the tangent plane by hand, from the gradient of y0 e^(kx): by y0, e^(kx); by k, y0 x e^(kx).
  const y0 = fit.coefficients[0].estimate.value;
  const k = fit.coefficients[1].estimate.value;
  const x = EXP_SERIES.x;
  const n = x.length;
  const p = 2;
  const df = n - p;
  const J = x.map((v) => [Math.exp(k * v), y0 * v * Math.exp(k * v)]);
  const a = sum(J.map((j) => j[0] * j[0]));
  const b = sum(J.map((j) => j[0] * j[1]));
  const c = sum(J.map((j) => j[1] * j[1]));
  const h = J.map(([u, v]) => (c * u * u - 2 * b * u * v + a * v * v) / (a * c - b * b));
  const e = x.map((v, i) => EXP_SERIES.y[i] - y0 * Math.exp(k * v));
  const sigma = Math.sqrt(sum(e.map((v) => v * v)) / df);
  const rs = e.map((v, i) => v / (sigma * Math.sqrt(1 - h[i])));
  const ts = rs.map((v) => v * Math.sqrt((df - 1) / (df - v * v)));
  const cooks = rs.map((v, i) => (v * v * h[i]) / (p * (1 - h[i])));
  const dffits = ts.map((v, i) => v * Math.sqrt(h[i] / (1 - h[i])));
  /** The median of F(d1, d2), by bisection on its distribution function. */
  const fMedian = (d1: number, d2: number) => {
    let [lo, hi] = [0, 100];
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2;
      if (1 - fP(mid, d1, d2) < 0.5) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };

  it('gives the studentised residual, Cook\'s distance and DFFITS of the tangent plane, as the formulas of a linear fit give them by hand', () => {
    dd.points.leverage.forEach((v, i) => expect(v).toBeCloseTo(h[i], 6));
    dd.points.studentized?.forEach((v, i) => expect(v).toBeCloseTo(ts[i], 6));
    dd.points.cooks?.forEach((v, i) => expect(v).toBeCloseTo(cooks[i], 6));
    dd.points.dffits?.forEach((v, i) => expect(v).toBeCloseTo(dffits[i], 6));
    expect(dd.points.covRatio).toBeUndefined();
    expect(dd.points.dfbetas).toEqual([]);
  });

  it('flags a point by the rules of influence.measures for these three, and tests the largest studentised residual with Bonferroni', () => {
    const cutCooks = fMedian(p, df);
    const want = x.map((_, i) => [
      ...(Math.abs(dffits[i]) > 3 * Math.sqrt(p / df) ? ['DFFITS'] : []),
      ...(cooks[i] > cutCooks ? ["Cook's distance"] : []),
      ...(h[i] > (3 * p) / n ? ['leverage'] : []),
    ]);
    expect(dd.points.flags).toEqual(want);
    expect(want[7]).toEqual(['DFFITS', "Cook's distance"]);
    expect(dd.influential).toBe(want.filter((w) => w.length > 0).length);
    const i = ts.reduce((best, v, j) => (Math.abs(v) > Math.abs(ts[best]) ? j : best), 0);
    const pt = 2 * studentTUpperTail(Math.abs(ts[i]), df - 1);
    expect(dd.outlier?.position).toBe(i);
    expect(dd.outlier?.df).toBe(df - 1);
    expect(dd.outlier?.studentized?.value).toBeCloseTo(ts[i], 6);
    expect(dd.outlier?.p?.value).toBeCloseTo(pt, 6);
    expect(dd.outlier?.bonferroni?.value).toBeCloseTo(Math.min(1, n * pt), 6);
  });

  it('shows the influence in the sheet, the Residuals tab, the plots and the Interpretation', () => {
    const lines = checkLines(dd);
    expect(lines.find((l) => l.key === 'out')?.label).toBe('Largest studentised residual (tangent plane, t, df 5)');
    expect(lines.find((l) => l.key === 'infl')?.label).toBe('Influential points');
    const points = nonlinearPointsSheets(r.reply, labels, series)?.[0]?.sheet;
    expect(points?.columns.map((col) => col.label)).toEqual(['X', 'Y', 'Fitted', 'Residual', 'Standardised', 'Studentised', 'Leverage', "Cook's distance", 'DFFITS', 'Influential by']);
    expect(points?.rows[7].cells.at(-1)).toBe("DFFITS, Cook's distance");
    const plots = nonlinearPlotFits(r.reply, labels, series);
    expect(plots.fits[0].flag).toBe('influential');
    expect(plots.fits[0].points.filter((q) => q.influential)).toHaveLength(1);
    expect(residualPlots(plots.fits)?.svg).toContain('An influential point');
    const text = interpretationText(nonlinearInterpretation(r.reply, labels, 'Nonlinear regression', { xLabel: 'X', pooled: false, series }));
    expect(text).toContain('1 point was influential (the point at X = 8, Y = 21.42)');
    expect(text).toContain('the largest studentised residual, of the point at X = 7');
    expect(text).toContain('measured on the tangent plane');
    expect(text).not.toContain('A point had a high leverage when');
  });

  it('writes the influence and the convergence control into the R script', () => {
    const request = nonlinearRequest({ model: 'expGrowth', xScale: 'conc' }, 0.95, { xLabel: 'X', series, empty: [], pooled: false, refusal: null });
    if (!request) throw new Error('no request');
    const script = nonlinearRScript(request, labels, 'T', 'X');
    expect(script).toContain('cooks <- rs^2 * h / (k * (1 - h)); dffits <- ts * sqrt(h / (1 - h))');
    expect(script).toContain('Bonferroni p =');
    expect(script).toContain('scaleOffset = 1e-6 * max(abs(y))');
  });
});
