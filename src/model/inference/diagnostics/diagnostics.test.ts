import { describe, expect, it } from 'vitest';
import { regIncBeta, studentTUpperTail } from '../../../stats/special';
import { createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { LM_CHECKS_REPLY, LM_CHECKS_X, LM_CHECKS_Y, MULTIPLE_CHECKS_REPLY } from '../__tests__/fitGapsReplies';
import { LM_ORIGIN_REPLY } from '../__tests__/rReplies';
import { runsByCounting } from '../__tests__/runsByCounting';
import { interpretationText } from '../methods';
import { readMultipleReply } from '../multiple/multipleReply';
import { multipleInterpretation, multipleNotes, multiplePointsSheets, multipleSheet } from '../multiple/multipleText';
import { regressionInput } from '../regression';
import { readRegressionReply } from '../regressionReply';
import { regressionInterpretation, regressionNotes, regressionPointsSheets, regressionSheet } from '../regressionText';
import { multipleRScript, regressionRScript } from '../rScript';
import type { FitDiagnostics } from './diagnosticsReply';

/**
 * The checks of a linear fit (contract 36). R's replies are the fixtures; the numbers they are checked against are worked out here by hand from the
 * data (the formulas of the least-squares line, the hat matrix, the runs counted over every order of the signs), not by a second call into R.
 */

const sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);
const fP = (f: number, d1: number, d2: number) => regIncBeta(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);

/** The checks of a straight line with an intercept, by hand. */
function byHand(x: readonly number[], y: readonly number[]) {
  const n = x.length;
  const k = 2;
  const mx = sum(x) / n;
  const my = sum(y) / n;
  const sxx = sum(x.map((v) => (v - mx) ** 2));
  const slope = sum(x.map((v, i) => (v - mx) * (y[i] - my))) / sxx;
  const intercept = my - slope * mx;
  const fitted = x.map((v) => intercept + slope * v);
  const e = y.map((v, i) => v - fitted[i]);
  const rss = sum(e.map((v) => v * v));
  const s = Math.sqrt(rss / (n - k));
  const h = x.map((v) => 1 / n + (v - mx) ** 2 / sxx);
  const r = e.map((v, i) => v / (s * Math.sqrt(1 - h[i])));
  const t = r.map((v) => v * Math.sqrt((n - k - 1) / (n - k - v * v)));
  const cooks = r.map((v, i) => (v * v * h[i]) / (k * (1 - h[i])));
  const dffits = t.map((v, i) => v * Math.sqrt(h[i] / (1 - h[i])));
  // Breusch-Pagan (Koenker): n R squared of e² on x; with one predictor R squared is the squared correlation.
  const u = e.map((v) => v * v);
  const mu = sum(u) / n;
  const cor = sum(x.map((v, i) => (v - mx) * (u[i] - mu))) / Math.sqrt(sxx * sum(u.map((v) => (v - mu) ** 2)));
  const bp = n * cor * cor;
  // The data are in the order of x already.
  const dw = sum(e.slice(1).map((v, i) => (v - e[i]) ** 2)) / rss;
  // Lack of fit: the pure error of the replicates.
  const groups = new Map<number, number[]>();
  x.forEach((v, i) => groups.set(v, [...(groups.get(v) ?? []), y[i]]));
  const pe = sum([...groups.values()].map((g) => sum(g.map((v) => (v - sum(g) / g.length) ** 2))));
  const dfpe = n - groups.size;
  const dflof = groups.size - k;
  const lof = ((rss - pe) / dflof) / (pe / dfpe);
  const big = t.reduce((m, v, i) => (Math.abs(v) > Math.abs(t[m]) ? i : m), 0);
  const p = 2 * studentTUpperTail(Math.abs(t[big]), n - k - 1);
  return { fitted, e, h, r, t, cooks, dffits, bp, dw, lof, lofP: fP(lof, dflof, dfpe), dflof, dfpe, big, bonferroni: Math.min(1, n * p), n, k };
}

const lm = readRegressionReply(LM_CHECKS_REPLY);
if (!lm.ok) throw new Error(lm.error);
const g = lm.reply.results[0];
const d = g.diagnostics as FitDiagnostics;
const hand = byHand(LM_CHECKS_X, LM_CHECKS_Y);

describe('the checks of a straight line, against the formulas worked by hand', () => {
  it('reads every point in the order sent, with its residuals and influence', () => {
    expect(d.order).toBe('x');
    expect(d.allPoints).toBe(true);
    expect(d.points.position).toEqual(LM_CHECKS_X.map((_, i) => i));
    const close = (got: number[], want: number[]) => {
      expect(got).toHaveLength(want.length);
      got.forEach((v, i) => expect(v).toBeCloseTo(want[i], 10));
    };
    close(d.points.fitted, hand.fitted);
    close(d.points.residual, hand.e);
    close(d.points.leverage, hand.h);
    close(d.points.standardized, hand.r);
    close(d.points.studentized ?? [], hand.t);
    close(d.points.cooks ?? [], hand.cooks);
    close(d.points.dffits ?? [], hand.dffits);
    expect(d.points.dfbetas.map((c) => c.name)).toEqual(['Intercept', 'Slope']);
  });

  it('flags by DFFITS the points past 3√(k/(n − k)), and counts the influential points', () => {
    const limit = 3 * Math.sqrt(hand.k / (hand.n - hand.k));
    const past = hand.dffits.map((v, i) => (Math.abs(v) > limit ? i : -1)).filter((i) => i >= 0);
    expect(past).toEqual([10, 11]);
    for (const i of past) expect(d.points.flags[i]).toContain('DFFITS');
    expect(d.influential).toBe(d.points.flags.filter((f) => f.length > 0).length);
    expect(d.influential).toBe(2);
  });

  it('tests the residuals as worked by hand: Breusch-Pagan, Durbin-Watson, runs, lack of fit and the largest studentised residual', () => {
    expect(d.variance.statistic?.value).toBeCloseTo(hand.bp, 10);
    expect(d.variance.df).toBe(1);
    // χ² on 1 df is the square of a normal: its tail is that of t with very many df, on both sides.
    expect(d.variance.p?.value).toBeCloseTo(2 * studentTUpperTail(Math.sqrt(hand.bp), 1e9), 6);
    expect(d.durbinWatson.statistic?.value).toBeCloseTo(hand.dw, 10);
    const runs = runsByCounting(hand.e);
    expect(d.runs.runs).toBe(runs.runs);
    expect([d.runs.above, d.runs.below]).toEqual([runs.above, runs.below]);
    expect(d.runs.p?.value).toBeCloseTo(runs.p, 12);
    expect(d.lackOfFit.statistic?.value).toBeCloseTo(hand.lof, 10);
    expect([d.lackOfFit.df1, d.lackOfFit.df2, d.lackOfFit.groups]).toEqual([hand.dflof, hand.dfpe, 7]);
    expect(d.lackOfFit.p?.value).toBeCloseTo(hand.lofP, 8);
    expect(d.outlier?.position).toBe(hand.big);
    expect(d.outlier?.studentized?.value).toBeCloseTo(hand.t[hand.big], 10);
    expect(d.outlier?.bonferroni?.value).toBeCloseTo(hand.bonferroni, 8);
    expect(d.normality.unavailable).toBeUndefined();
  });
});

function table(): DataTable {
  const t = createXyTable('T', false, { kind: 'single' });
  const columns = [LM_CHECKS_X, LM_CHECKS_Y];
  const groups = t.groups.map((col, gi) => ({ ...col, observations: Array.from({ length: LM_CHECKS_X.length }, (_, ri) => ({ ...(col.observations[0] ?? {}), id: `${col.id}~${ri}`, value: columns[gi]?.[ri] ?? null })) }));
  return { ...t, groups };
}

describe('the checks in the sheet, the Residuals tab, the notes and the Interpretation', () => {
  const labels = { a: 'Signal' };
  const input = regressionInput(table());
  const series = [{ id: 'a', label: 'Signal', x: LM_CHECKS_X, y: LM_CHECKS_Y, incomplete: 0 }];

  it('adds the tests under the analysis of variance, each with its P value', () => {
    const sheet = regressionSheet(lm.reply, labels);
    const keys = sheet.rows.map((r) => r.key);
    expect(keys).toContain('chk');
    const row = (key: string) => sheet.rows.find((r) => r.key === key);
    expect(row('chk-lof')?.label).toBe('Lack of fit (F, df 5, 5)');
    expect(row('chk-lof')?.cells[0]).toBe('1.72');
    expect(row('chk-out-p')?.label).toBe('P value (Bonferroni)');
    expect(row('chk-infl')?.cells[0]).toBe('2');
    expect(row('chk-dw')?.label).toBe('Independence (Durbin-Watson, in the order of X)');
  });

  it('lists each point by its X and Y in the Residuals tab', () => {
    const sheet = regressionPointsSheets(lm.reply, labels, series)?.[0]?.sheet;
    expect(sheet?.columns.map((c) => c.label).slice(0, 4)).toEqual(['X', 'Y', 'Fitted', 'Residual']);
    expect(sheet?.rows).toHaveLength(12);
    expect(sheet?.rows[11].cells.slice(0, 2)).toEqual(['7', '13.1']);
    expect(sheet?.rows[11].cells.at(-1)).toContain('DFFITS');
  });

  it('gives each series a table of its own (a Residuals tab each), with no heading rows', () => {
    const two = { ...lm.reply, results: [lm.reply.results[0], { ...lm.reply.results[0], id: 'b' }] };
    const tables = regressionPointsSheets(two, { a: 'Signal', b: 'Noise' }, [...series, { ...series[0], id: 'b', label: 'Noise' }]);
    expect(tables?.map((t) => t.label)).toEqual(['Signal', 'Noise']);
    for (const t of tables ?? []) {
      expect(t.sheet.rows).toHaveLength(12);
      expect(t.sheet.rows.every((r) => r.key.startsWith('p') && !r.indent)).toBe(true);
    }
  });

  it('words each check, names the influential points by X and Y, and cites lmtest', () => {
    const text = interpretationText(regressionInterpretation(lm.reply, labels, 'Linear regression', 'Dose', false, 4, series));
    expect(text).toContain('Checks of the fit');
    expect(text).toContain('the spread of the residuals changed with the fitted value (Breusch-Pagan χ²(1) = 6.827, p = .009)');
    expect(text).toContain('the replicates gave no evidence that a straight line misses the shape of the data (lack of fit F(5, 5) = 1.72, p = .283)');
    expect(text).toContain('2 points were influential (the point at X = 6, Y = 12.9; the point at X = 7, Y = 13.1)');
    expect(text).toMatch(/the lmtest package version [\d.-]+ \[\d+\]/);
    // The methods cite what they name (the Shapiro-Wilk, Breusch-Pagan and Durbin-Watson tests, Cook's distance, ...) before the software.
    expect(text).toMatch(/Shapiro-Wilk test \[1\]/);
    expect(text).toMatch(/Durbin-Watson test \[\d+\]/);
    expect(text).toContain('Zeileis A, Hothorn T. Diagnostic checking in regression relationships. R News. 2002;2(3):7-10.');
    expect(regressionNotes(g, labels, input)).toEqual([]);
  });

  it('says that a result kept from before the checks has none, and how to get them', () => {
    const old = readRegressionReply(LM_ORIGIN_REPLY);
    if (!old.ok) throw new Error(old.error);
    expect(old.reply.results[0].diagnostics).toBeUndefined();
    expect(regressionSheet(old.reply, labels).rows.some((r) => r.key === 'chk')).toBe(false);
    expect(regressionPointsSheets(old.reply, labels, series)?.[0]?.sheet).toBeUndefined();
    expect(regressionNotes(old.reply.results[0], labels, input).map((n) => n.text)).toContain('This result was calculated before the checks of the fit existed: Recalculate adds them (residuals, influence and the tests of the residuals).');
    expect(interpretationText(regressionInterpretation(old.reply, labels, 'Linear regression', 'Dose', false)).includes('Checks of the fit')).toBe(false);
  });

  it('writes the checks into the R script, with lmtest', () => {
    const script = regressionRScript({ protocol: 1, procedure: 'lm', options: { level: 0.95 }, input: { design: 'xy', series: [{ id: 'a', x: LM_CHECKS_X, y: LM_CHECKS_Y }] } }, labels, 'T', 'Dose');
    expect(script).toContain('library(lmtest)');
    expect(script).toContain('checks(fit, d$x, d$x, d$x)');
  });
});

/** Solves A b = c by Gauss-Jordan elimination (small systems only). */
function solve(A: number[][], c: number[]): number[] {
  const m = A.map((row, i) => [...row, c[i]]);
  const n = m.length;
  for (let col = 0; col < n; col++) {
    const pivot = m.reduce((best, row, i) => (i >= col && Math.abs(row[col]) > Math.abs(m[best][col]) ? i : best), col);
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let i = 0; i < n; i++) {
      if (i === col) continue;
      const f = m[i][col] / m[col][col];
      for (let j = col; j <= n; j++) m[i][j] -= f * m[col][j];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

describe('the checks of a multiple regression (stackloss, row 3 missing)', () => {
  const read = readMultipleReply(MULTIPLE_CHECKS_REPLY);
  if (!read.ok) throw new Error(read.error);
  const mg = read.reply.results[0];
  const md = mg.diagnostics as FitDiagnostics;
  // R's stackloss data (Brownlee 1965): air flow, water temperature, acid concentration, stack loss.
  const air = [80, 80, 75, 62, 62, 62, 62, 62, 58, 58, 58, 58, 58, 58, 50, 50, 50, 50, 50, 56, 70];
  const water = [27, 27, 25, 24, 22, 23, 24, 24, 23, 18, 18, 17, 18, 19, 18, 18, 19, 19, 20, 20, 20];
  const acid = [89, 88, 90, 87, 87, 87, 93, 93, 87, 80, 89, 88, 82, 93, 89, 86, 72, 79, 80, 82, 91];
  const loss = [42, 37, 37, 28, 18, 18, 19, 20, 15, 14, 14, 13, 11, 12, 8, 7, 8, 8, 9, 15, 15];
  const rows = air.map((_, i) => i).filter((i) => i !== 2);
  const X = rows.map((i) => [1, air[i], water[i], acid[i]]);
  const y = rows.map((i) => loss[i]);

  it('takes the complete rows in the order of the table, by their row', () => {
    expect(md.order).toBe('rows');
    expect(md.points.position).toEqual(rows);
  });

  it('has the residuals, leverages and studentised residuals of the hat matrix worked by hand', () => {
    const XtX = [0, 1, 2, 3].map((a) => [0, 1, 2, 3].map((b) => sum(X.map((row) => row[a] * row[b]))));
    const beta = solve(XtX, [0, 1, 2, 3].map((a) => sum(X.map((row, i) => row[a] * y[i]))));
    const e = y.map((v, i) => v - sum(X[i].map((x, j) => x * beta[j])));
    const h = X.map((row) => sum(row.map((x, j) => x * solve(XtX, row)[j])));
    const n = y.length;
    const s = Math.sqrt(sum(e.map((v) => v * v)) / (n - 4));
    const r = e.map((v, i) => v / (s * Math.sqrt(1 - h[i])));
    const t = r.map((v) => v * Math.sqrt((n - 5) / (n - 4 - v * v)));
    md.points.residual.forEach((v, i) => expect(v).toBeCloseTo(e[i], 9));
    md.points.leverage.forEach((v, i) => expect(v).toBeCloseTo(h[i], 9));
    expect(md.points.studentized).toHaveLength(n);
    (md.points.studentized ?? []).forEach((v, i) => expect(v).toBeCloseTo(t[i], 8));
    expect(md.durbinWatson.statistic?.value).toBeCloseTo(sum(e.slice(1).map((v, i) => (v - e[i]) ** 2)) / sum(e.map((v) => v * v)), 10);
    // The largest studentised residual is that of row 21, the last.
    expect(md.outlier?.position).toBe(20);
    expect(md.outlier?.bonferroni?.value).toBeCloseTo(Math.min(1, n * 2 * studentTUpperTail(Math.abs(t[19]), n - 5)), 8);
  });

  it('shows the checks with the P value in its column, the rows in the Residuals tab, and the checks in words', () => {
    const labels = { 'stack.loss': 'Loss', 'Air.Flow': 'Air', 'Water.Temp': 'Water', 'Acid.Conc.': 'Acid' };
    const sheet = multipleSheet(read.reply, labels);
    const bp = sheet.rows.find((row) => row.key === 'chk-bp');
    expect(bp?.cells[4]).not.toBe('');
    expect(sheet.rows.find((row) => row.key === 'chk-dw')?.label).toBe('Independence (Durbin-Watson, in the order of the rows); P value (two-sided)');
    const points = multiplePointsSheets(read.reply)?.[0]?.sheet;
    expect(points?.rows[2].label).toBe('Row 4');
    expect(points?.columns.some((c) => c.label === 'X')).toBe(false);
    const text = interpretationText(multipleInterpretation(read.reply, labels, 'Multiple regression', { averaged: false }));
    expect(text).toContain('in the order of the rows');
    expect(text).toMatch(/row 21/);
    expect(multipleNotes(mg, labels).some((n) => n.text.startsWith('Checks not made'))).toBe(false);
  });

  it('writes the checks into the R script, in the order of the rows', () => {
    const variables = [{ id: 'stack.loss', values: loss }, { id: 'Air.Flow', values: air }, { id: 'Water.Temp', values: water.map((v, i) => (i === 2 ? null : v)) }, { id: 'Acid.Conc.', values: acid }];
    const script = multipleRScript({ protocol: 1, procedure: 'multiple_lm', options: { level: 0.95, dependent: 'stack.loss', predictors: ['Air.Flow', 'Water.Temp', 'Acid.Conc.'] }, input: { design: 'variables', variables } }, {}, 'S');
    expect(script).toContain('checks(fit, NULL, do.call(paste, X), as.matrix(X))');
  });
});
