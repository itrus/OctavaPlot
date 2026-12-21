import { describe, expect, it } from 'vitest';
import { curveYValues, drawFit, runFit } from '../../chart/xy/fitCurve';
import { createXyTable } from '../defaults';
import { NO_FIT_SETTINGS, resolveFit } from '../options/fitOptions';
import type { Analysis, DataTable } from '../types';
import { POLY_REPLY, POLY_X, POLY_Y } from './__tests__/polynomialReply';
import { GROW, INVERSE_GROW, LINE, LOG_GROW, POLY_ORIGIN } from './__tests__/contract40Replies';
import { studentTQuantileUpper } from '../../stats/special';
import { LM_ORIGIN_REPLY } from './__tests__/rReplies';
import { DEFAULT_REGRESSION_TEST, normalRegressionTest, polynomialDegree, regressionInput, regressionKey, regressionRequest, regressionTestOf, yPower } from './regression';
import { readRegressionReply } from './regressionReply';
import { fitsCurve, regressionInterpretation, regressionNotes, regressionPointsSheets, regressionSheet } from './regressionText';
import { regressionRScript } from './rScript';

/** The sample of the reply: x = 1 to 5, y = 2.1, 3.9, 6.2, 7.8, 10.1 (a line through the origin by hand: slope = sum(xy) / sum(x²) = 110.2 / 55 = 2.0036). */
function table(columns: number[][] = [[1, 2, 3, 4, 5], [2.1, 3.9, 6.2, 7.8, 10.1]]): DataTable {
  const t = createXyTable('T', false, { kind: 'single' });
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}
const input = regressionInput(table());
const labels = Object.fromEntries(input.series.map((s) => [s.id, s.label]));
const read = readRegressionReply(LM_ORIGIN_REPLY);
if (!read.ok) throw new Error(read.error);
const reply = read.reply;

describe('a linear regression through the origin: the request', () => {
  it('sends origin only when it is true, so that the request of a line with an intercept is what it was', () => {
    expect(regressionRequest(0.95, input)?.options).toEqual({ level: 0.95 });
    expect(regressionRequest(0.95, input, DEFAULT_REGRESSION_TEST)?.options).toEqual({ level: 0.95 });
    expect(regressionRequest(0.95, input, { origin: false })?.options).toEqual({ level: 0.95 });
    expect(regressionRequest(0.95, input, { origin: true })?.options).toEqual({ level: 0.95, origin: true });
  });

  it('tells the stored result of one line from the other: the key changes with the setting', () => {
    const t = table();
    expect(regressionKey(t, 0.95)).not.toBe(regressionKey(t, 0.95, { origin: true }));
    expect(regressionKey(t, 0.95, { origin: false })).toBe(regressionKey(t, 0.95));
  });

  it('reads the setting of an analysis: an intercept unless it was turned off', () => {
    const a: Pick<Analysis, 'regression'> = {};
    expect(regressionTestOf(a)).toEqual({ origin: false });
    expect(regressionTestOf({ regression: { origin: true } })).toEqual({ origin: true });
  });
});

describe('a linear regression through the origin: the reply of R', () => {
  it('is read with the slope alone, n - 1 degrees of freedom, and the origin in the options', () => {
    expect(reply.options).toEqual({ level: 0.95, origin: true });
    const g = reply.results[0];
    expect(g.coefficients.map((c) => c.name)).toEqual(['Slope']);
    expect(g.df).toBe(4);
    // Worked out by hand, apart from R: slope = 110.2 / 55, and its standard error sqrt(RSS / 4 / sum(x²)).
    expect(g.coefficients[0].estimate.value).toBeCloseTo(110.2 / 55, 12);
    expect(g.coefficients[0].se.value).toBeCloseTo(0.0222866375856932, 12);
    expect(g.rSquared?.value).toBeCloseTo(0.999505351829828, 12);
    // The line is drawn from the origin to the last point.
    expect(g.curve?.from).toBe(0);
    expect(g.curve?.to).toBe(5);
  });

  it('has no row for the intercept in the sheet, and says that R squared is about 0', () => {
    const sheet = regressionSheet(reply, labels);
    const names = sheet.rows.map((r) => r.label);
    expect(names).toContain('Slope');
    expect(names).not.toContain('Intercept');
    expect(names).toContain('R squared (about 0)');
    expect(names).toContain('Adjusted R squared (about 0)');
  });

  it('is described in the Interpretation as a line forced through the origin', () => {
    const text = JSON.stringify(regressionInterpretation(reply, labels, 'Linear regression', 'X', false));
    expect(text).toContain('forced through the origin');
    expect(text).toContain('about 0');
    expect(text).not.toContain('intercept =');
    expect(text).toContain('not comparable with it');
  });

  it('is drawn from the origin: the line has no intercept term, and the range drawn takes in 0', () => {
    const fit = { ...NO_FIT_SETTINGS, chosen: true, shape: 'line' as const, reply, key: 'k', band: 'confidence' as const, level: 0.95 };
    const run = runFit(fit, reply.results[0].id);
    expect(run.failure).toBeNull();
    expect(run.xRange).toEqual([0, 5]);
    const drawn = drawFit(run, fit, { xAxis: { scale: 'linear' } as never, yAxis: { scale: 'linear' } as never, xScale: (v) => v, yScale: (v) => -v });
    expect(drawn.failure).toBeNull();
  });
});

describe('a linear regression through the origin: the R script', () => {
  it('fits y ~ 0 + x and draws the grid from the origin', () => {
    const request = regressionRequest(0.95, input, { origin: true });
    if (!request) throw new Error('no request');
    const script = regressionRScript(request, labels, 'T', 'X');
    expect(script).toContain('lm(y ~ 0 + x, data = d)');
    expect(script).toContain('min(d$x, 0)');
    expect(script).toContain('fewer than 2 points');
    const plain = regressionRScript(regressionRequest(0.95, input)!, labels, 'T', 'X');
    expect(plain).toContain('lm(y ~ x, data = d)');
    expect(plain).not.toContain('0 + x');
  });
});

/** Least squares by hand, apart from R: the normal equations X'X b = X'y with the raw powers of x, solved by Gauss-Jordan elimination with the inverse alongside. */
function leastSquares(xs: number[], ys: number[], degree: number, origin = false) {
  const first = origin ? 1 : 0;
  const k = degree + 1 - first;
  const rowsOf = xs.map((x) => Array.from({ length: k }, (_, j) => x ** (j + first)));
  const xtx = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => rowsOf.reduce((s, r) => s + r[i] * r[j], 0)));
  const xty = Array.from({ length: k }, (_, i) => rowsOf.reduce((s, r, m) => s + r[i] * ys[m], 0));
  const a = xtx.map((r, i) => [...r, ...Array.from({ length: k }, (_, j) => (i === j ? 1 : 0)), xty[i]]);
  for (let c = 0; c < k; c++) {
    const p = a.reduce((best, r, i) => (i >= c && Math.abs(r[c]) > Math.abs(a[best][c]) ? i : best), c);
    [a[c], a[p]] = [a[p], a[c]];
    const pivot = a[c][c];
    a[c] = a[c].map((v) => v / pivot);
    a.forEach((r, i) => {
      if (i !== c) a[i] = r.map((v, j) => v - r[c] * a[c][j]);
    });
  }
  const b = a.map((r) => r[2 * k]);
  const inverse = a.map((r) => r.slice(k, 2 * k));
  const fitted = rowsOf.map((r) => r.reduce((s, v, j) => s + v * b[j], 0));
  const rss = ys.reduce((s, y, i) => s + (y - fitted[i]) ** 2, 0);
  const mean = ys.reduce((s, y) => s + y, 0) / ys.length;
  // Without an intercept R measures R squared about 0.
  const tss = ys.reduce((s, y) => s + (y - (origin ? 0 : mean)) ** 2, 0);
  const df = ys.length - k;
  const s2 = rss / df;
  return { b, se: inverse.map((r, j) => Math.sqrt(s2 * r[j])), r2: 1 - rss / tss, sigma: Math.sqrt(s2), df, regressionSS: tss - rss };
}

/** The words of an Interpretation in order, the pieces of each sentence put back together. */
const words = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(words).join('') : v && typeof v === 'object' ? Object.values(v).map(words).join(' ') : '');

const polyTable = table([POLY_X, POLY_Y]);
const polyInput = regressionInput(polyTable);
const polyLabels = Object.fromEntries(polyInput.series.map((s) => [s.id, s.label]));
const polyRead = readRegressionReply(POLY_REPLY);
if (!polyRead.ok) throw new Error(polyRead.error);
const poly = polyRead.reply;
const quadratic = { origin: false, degree: 2 };

describe('a polynomial regression: the setting and the request', () => {
  it('reads the degree only when it is a whole number from 2 to 10, through the origin too; anything else is a straight line', () => {
    expect(polynomialDegree({ origin: false, degree: 2 })).toBe(2);
    expect(polynomialDegree({ origin: false, degree: 10 })).toBe(10);
    expect(polynomialDegree({ origin: false })).toBe(1);
    expect(polynomialDegree({ origin: false, degree: 1 })).toBe(1);
    expect(polynomialDegree({ origin: false, degree: 11 })).toBe(1);
    expect(polynomialDegree({ origin: false, degree: 2.5 })).toBe(1);
    expect(polynomialDegree({ origin: true, degree: 3 })).toBe(3);
  });

  it('sends the degree only above 1, with the origin too, and the stored result of each degree is its own', () => {
    expect(regressionRequest(0.95, polyInput, quadratic)?.options).toEqual({ level: 0.95, degree: 2 });
    expect(regressionRequest(0.95, polyInput, { origin: false, degree: 1 })?.options).toEqual({ level: 0.95 });
    expect(regressionRequest(0.95, polyInput, { origin: true, degree: 3 })?.options).toEqual({ level: 0.95, origin: true, degree: 3 });
    const keys = [regressionKey(polyTable, 0.95), regressionKey(polyTable, 0.95, quadratic), regressionKey(polyTable, 0.95, { origin: false, degree: 3 })];
    expect(new Set(keys).size).toBe(3);
    expect(regressionKey(polyTable, 0.95, { origin: false, degree: 1 })).toBe(keys[0]);
    expect(regressionTestOf({ regression: quadratic })).toEqual(quadratic);
  });
});

describe('a polynomial regression: the reply of R', () => {
  const g = poly.results[0];
  const hand = leastSquares(POLY_X, POLY_Y, 2);

  it('gives the coefficients of the powers of x (not of the centred x R fitted), as least squares by hand does', () => {
    expect(poly.options).toEqual({ level: 0.95, degree: 2 });
    expect(g.coefficients.map((c) => c.name)).toEqual(['Intercept', 'x', 'x^2']);
    g.coefficients.forEach((c, j) => {
      expect(c.estimate.value).toBeCloseTo(hand.b[j], 10);
      expect(c.se.value).toBeCloseTo(hand.se[j], 10);
    });
    expect(g.df).toBe(hand.df);
    expect(g.rSquared?.value).toBeCloseTo(hand.r2, 12);
    expect(g.sigma?.value).toBeCloseTo(hand.sigma, 12);
    expect(g.anova[0].df).toBe(2);
    expect(g.anova[0].sumSq.value).toBeCloseTo(hand.regressionSS, 10);
  });

  it('is laid out in the sheet with a row for each power and the ANOVA of all of them', () => {
    const sheet = regressionSheet(poly, polyLabels);
    expect(sheet.corner).toBe('Polynomial of degree 2 (lm)');
    const names = sheet.rows.map((r) => r.label);
    expect(names).toEqual(expect.arrayContaining(['Intercept', 'x', 'x^2', 'ANOVA: Polynomial (X, X^2)', 'R squared']));
    expect(names).not.toContain('Slope');
    expect(names).not.toContain('ANOVA: Regression (X)');
  });

  it('is described in the Interpretation as a polynomial, with the test of its highest power', () => {
    const text = words(regressionInterpretation(poly, polyLabels, 'Polynomial regression', 'X', false));
    expect(text).toContain('polynomial of degree 2');
    expect(text).toContain('The highest power, x^2, was statistically significant');
    expect(text).toContain('a polynomial of degree 1 would not describe the data as well');
    expect(text).toContain('poly(z, 2, raw = TRUE)');
    expect(text).not.toContain('slope =');
  });

  it('says "No curve" when R could not fit the series', () => {
    const notes = regressionNotes({ ...g, unavailable: 'fewer than 4 points' }, polyLabels, polyInput, true);
    expect(notes[0]?.text).toBe('No curve: fewer than 4 points.');
    expect(regressionNotes({ ...g, unavailable: 'fewer than 3 points' }, polyLabels, polyInput)[0]?.text).toBe('No line: fewer than 3 points.');
  });
});

describe('a polynomial regression: the curve on a graph', () => {
  const analysis = { id: 'a', name: 'A', kind: 'regression' as const, dataTableId: polyTable.id, level: 0.95, regression: quadratic };
  const chartFit = { analysisId: 'a', band: 'confidence' as const, extend: false, showParameters: false };
  const project = (regression = quadratic) => {
    const key = regressionKey(polyTable, 0.95, quadratic) ?? '';
    return { analyses: [{ ...analysis, regression, result: { key, reply: POLY_REPLY } }], dataTables: [polyTable] };
  };
  const axis = (domain: [number, number]) => ({ scale: 'linear', domain }) as never;
  const mappers = { xAxis: axis([-5, 15]), yAxis: axis([-20, 20]), xScale: (v: number) => v, yScale: (v: number) => -v };
  const drawnPoints = (path: string) => path.match(/[ML]/g)?.length ?? 0;

  it('is a curve drawn from the grid R evaluated it on, and its stored result is kept only for the degree it was fitted with', () => {
    const fit = resolveFit(chartFit, project(), polyTable.id);
    expect(fit).toMatchObject({ chosen: true, shape: 'curve' });
    expect(fit.reply?.results[0].curve?.x).toHaveLength(201);
    expect(resolveFit(chartFit, project({ origin: false, degree: 3 }), polyTable.id).reply).toBeNull();
  });

  it('stays over the data unless it is extended, and only the part over the data sets the Y axis', () => {
    const fit = resolveFit(chartFit, project(), polyTable.id);
    const run = runFit(fit, poly.results[0].id);
    expect(run).toMatchObject({ shape: 'curve', failure: null, xRange: [0, 10] });
    // The grid has 201 points from -5 to 15 by 0.1; 101 of them lie from 0 to 10.
    expect(drawnPoints(drawFit(run, fit, mappers).path)).toBe(101);
    expect(drawnPoints(drawFit(run, { ...fit, extend: true }, mappers).path)).toBe(201);
    const ys = curveYValues(run);
    expect(ys).toHaveLength(101);
    expect(Math.min(...ys)).toBeCloseTo(2.06755244755245, 10);
    // The top of the parabola by hand: x = -b1 / (2 b2), within the data.
    const [b0, b1, b2] = poly.results[0].coefficients.map((c) => c.estimate.value);
    const top = -b1 / (2 * b2);
    expect(Math.max(...ys)).toBeCloseTo(b0 + b1 * top + b2 * top ** 2, 3);
  });
});

describe('a polynomial regression: the R script', () => {
  it('fits the powers of the centred and scaled x and converts them back, and refuses too few points', () => {
    const request = regressionRequest(0.95, polyInput, { origin: false, degree: 3 });
    if (!request) throw new Error('no request');
    const script = regressionRScript(request, polyLabels, 'T', 'X');
    expect(script).toContain('degree <- 3');
    expect(script).toContain('poly(z, degree, raw = TRUE)');
    expect(script).not.toContain('lm(y ~ x, data = d)');
  });
});

/** A reply of R as typed values. */
function replyOf(raw: unknown) {
  const r = readRegressionReply(raw);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
}

describe('a polynomial through the origin (contract 40)', () => {
  const lineTable = table([LINE.x, LINE.y]);
  const lineInput = regressionInput(lineTable);
  const lineLabels = Object.fromEntries(lineInput.series.map((v) => [v.id, v.label]));
  const r = replyOf(POLY_ORIGIN);
  const g = r.results[0];
  const hand = leastSquares(LINE.x, LINE.y, 2, true);

  it('gives the coefficients of x and x² with no intercept, and R squared about 0, as least squares by hand does', () => {
    expect(r.options).toEqual({ level: 0.95, origin: true, degree: 2 });
    expect(g.coefficients.map((c) => c.name)).toEqual(['x', 'x^2']);
    g.coefficients.forEach((c, j) => {
      expect(c.estimate.value).toBeCloseTo(hand.b[j], 10);
      expect(c.se.value).toBeCloseTo(hand.se[j], 10);
    });
    expect(g.df).toBe(LINE.x.length - 2);
    expect(g.rSquared?.value).toBeCloseTo(hand.r2, 12);
    // The curve is drawn from the origin; a power of Y and the Box-Cox power are not made through the origin.
    expect(g.curve?.from).toBe(0);
    expect(g.diagnostics?.boxCox).toBeUndefined();
  });

  it('is laid out and worded as a polynomial through the origin', () => {
    const sheet = regressionSheet(r, lineLabels);
    const names = sheet.rows.map((row) => row.label);
    expect(names).toEqual(expect.arrayContaining(['x', 'x^2', 'R squared (about 0)']));
    expect(names).not.toContain('Intercept');
    const text = words(regressionInterpretation(r, lineLabels, 'Polynomial regression', 'X', false));
    expect(text).toContain('the polynomial of degree 2 in X through the origin');
    expect(text).toContain('of the sum of squares of Y about 0');
    expect(text).toContain('The highest power, x^2,');
    expect(text).toMatch(/through the origin.*no intercept/);
  });

  it('writes the R script without an intercept, X scaled but not centred, and no Box-Cox', () => {
    const request = regressionRequest(0.95, lineInput, { origin: true, degree: 2 });
    if (!request) throw new Error('no request');
    const script = regressionRScript(request, lineLabels, 'T', 'X');
    expect(script).toContain('lm(y ~ 0 + poly(z, degree, raw = TRUE), data = d)');
    expect(script).toContain('c0 <- 0; s0 <- sqrt(mean(d$x^2))');
    expect(script).toContain('tm <- tm[-1, -1, drop = FALSE]');
    expect(script).not.toContain('boxcox_power');
  });
});

describe('a line fitted to a power of Y (contract 40)', () => {
  const growTable = table([GROW.x, GROW.y]);
  const growInput = regressionInput(growTable);
  const growLabels = Object.fromEntries(growInput.series.map((v) => [v.id, v.label]));
  const log = replyOf(LOG_GROW);
  const inverse = replyOf(INVERSE_GROW);

  it('keeps a power only when it is one offered and the line is not through the origin, and sends it', () => {
    expect(yPower({ origin: false, power: 0 })).toBe(0);
    expect(yPower({ origin: true, power: 0 })).toBe(1);
    expect(yPower({ origin: false, power: 3 })).toBe(1);
    expect(normalRegressionTest({ origin: false, degree: 1, power: 1 })).toEqual({ origin: false });
    expect(normalRegressionTest({ origin: true, degree: 2, power: 0.5 })).toEqual({ origin: true, degree: 2 });
    expect(regressionRequest(0.95, growInput, { origin: false, power: 0 })?.options).toEqual({ level: 0.95, power: 0 });
    expect(regressionRequest(0.95, growInput, { origin: true, power: 0 })?.options).toEqual({ level: 0.95, origin: true });
    const keys = [regressionKey(growTable, 0.95), regressionKey(growTable, 0.95, { origin: false, power: 0 }), regressionKey(growTable, 0.95, { origin: false, power: -1 })];
    expect(new Set(keys).size).toBe(3);
    expect(regressionKey(growTable, 0.95, { origin: false, power: 1 })).toBe(keys[0]);
  });

  it('fits log Y as least squares by hand does, and takes the curve back by exp', () => {
    expect(log.options).toEqual({ level: 0.95, power: 0 });
    const g = log.results[0];
    const hand = leastSquares(GROW.x, GROW.y.map(Math.log), 1);
    g.coefficients.forEach((c, j) => expect(c.estimate.value).toBeCloseTo(hand.b[j], 10));
    expect(g.rSquared?.value).toBeCloseTo(hand.r2, 12);
    const curve = g.curve;
    if (!curve) throw new Error('no curve');
    curve.x.forEach((x, i) => expect(curve.fit[i]).toBeCloseTo(Math.exp(hand.b[0] + hand.b[1] * x), 9));
    expect(g.diagnostics?.boxCox).toBeUndefined();
    expect(g.output).toMatch(/^Fitted to log\(y\) in place of y/);
  });

  it('takes the bands of 1/Y back with their ends changing places, as worked by hand', () => {
    const g = inverse.results[0];
    const curve = g.curve;
    if (!curve) throw new Error('no curve');
    const z = GROW.y.map((v) => 1 / v);
    const hand = leastSquares(GROW.x, z, 1);
    const n = GROW.x.length;
    const mx = GROW.x.reduce((a, b) => a + b, 0) / n;
    const sxx = GROW.x.reduce((a, x) => a + (x - mx) ** 2, 0);
    const t = studentTQuantileUpper(0.025, n - 2);
    let checked = 0;
    curve.x.forEach((x, i) => {
      const fit = hand.b[0] + hand.b[1] * x;
      const half = t * hand.sigma * Math.sqrt(1 / n + (x - mx) ** 2 / sxx);
      // On the scale of 1/Y the band is fit ± half; taken back, the upper end comes from the lower one.
      if (fit - half > 0) {
        expect(curve.fit[i]).toBeCloseTo(1 / fit, 8);
        expect(curve.confUpper[i]).toBeCloseTo(1 / (fit - half), 6);
        expect(curve.confLower[i]).toBeCloseTo(1 / (fit + half), 8);
        checked++;
      } else expect(Number.isFinite(curve.confUpper[i])).toBe(false);
    });
    expect(checked).toBeGreaterThan(50);
  });

  it('is a curve on a graph, and is named by its power in the sheet, the Residuals tab and the Interpretation', () => {
    expect(fitsCurve(log)).toBe(true);
    expect(fitsCurve(reply)).toBe(false);
    const analysis = { id: 'a', name: 'A', kind: 'regression' as const, dataTableId: growTable.id, level: 0.95, regression: { origin: false, power: 0 } };
    const key = regressionKey(growTable, 0.95, { origin: false, power: 0 }) ?? '';
    const fit = resolveFit({ analysisId: 'a', band: 'confidence', extend: false, showParameters: false }, { analyses: [{ ...analysis, result: { key, reply: LOG_GROW } }], dataTables: [growTable] }, growTable.id);
    expect(fit).toMatchObject({ chosen: true, shape: 'curve' });
    expect(regressionSheet(log, growLabels).corner).toMatch(/log Y/);
    const points = regressionPointsSheets(log, growLabels, [{ ...GROW, label: 'Growth', incomplete: 0 }])?.[0]?.sheet;
    expect(points?.columns[1].label).toBe('log Y');
    expect(Number(points?.rows[0].exact?.[1])).toBeCloseTo(Math.log(GROW.y[0]), 12);
    const text = words(regressionInterpretation(log, growLabels, 'Linear regression', 'X', false));
    expect(text).toContain('log Y depended statistically significantly on X');
    expect(text).toContain('Each Y was replaced by log Y before the fit');
  });

  it('writes the R script with the power and the curve taken back, and without Box-Cox', () => {
    const request = regressionRequest(0.95, growInput, { origin: false, power: -1 });
    if (!request) throw new Error('no request');
    const script = regressionRScript(request, growLabels, 'T', 'X');
    expect(script).toContain('power <- -1');
    expect(script).toContain('d$y <- to_power(d$y)');
    expect(script).toContain('band <- back(predict(fit, grid, interval = "confidence"');
    expect(script).toContain('if (power < 0) o[c("lwr", "upr")] <- o[c("upr", "lwr")]');
    expect(script).not.toContain('boxcox_power');
  });
});
