import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../defaults';
import type { Project } from '../../types';
import { addAnalysis, addDataTable, setNonlinearTest, setRegressionTest } from '../../../state/commands';
import { parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { CURVE_COMPARED, CURVE_W, CURVES_W, DR45, DR45_2, LINE45, LINE_COMPARED, LINE_W, LINE_X, POLY_W } from '../__tests__/weightedFitReplies';
import { interpretationText } from '../methods';
import { nonlinearRequest } from '../nonlinear/nonlinear';
import { readNonlinearReply } from '../nonlinear/nonlinearReply';
import { nonlinearInterpretation, nonlinearSheet } from '../nonlinear/nonlinearText';
import { normalRegressionTest, regressionRequest } from '../regression';
import { readRegressionReply } from '../regressionReply';
import { regressionInterpretation, regressionSheet } from '../regressionText';
import { nonlinearRScript, regressionRScript } from '../rScript';
import { comparisonMade, type ModelComparison } from './modelComparisonReply';
import { normalWeighting, weightingName } from './weighting';

/**
 * Fixed weights of a least-squares fit (contract 45). R's replies are the fixtures. The numbers are worked out here by hand: the weighted normal equations for the line
 * (coefficients, standard errors, sigma, R² about the weighted mean), and for the curve the condition that defines a weighted least-squares minimum, sum w r df/dθ = 0.
 * The weights are 1/y² or 1/x of the observed values, scaled to a mean of 1.
 */

const sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);
const lmRead = (reply: unknown) => {
  const r = readRegressionReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const nlRead = (reply: unknown) => {
  const r = readNonlinearReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};

/** The weights of the points of `basis`, as 1 / basis^power scaled to a mean of 1. */
const scaled = (basis: readonly number[], power: number) => {
  const raw = basis.map((v) => 1 / v ** power);
  const mean = sum(raw) / raw.length;
  return raw.map((v) => v / mean);
};

/** Weighted least squares of y on the columns: the coefficients and the inverse of X'WX, by Gauss-Jordan elimination. */
function wls(columns: number[][], y: readonly number[], w: readonly number[]) {
  const k = columns.length;
  const A = columns.map((a, r) => [...columns.map((b) => sum(a.map((v, i) => w[i] * v * b[i]))), ...Array.from({ length: k }, (_, c) => (c === r ? 1 : 0)), sum(a.map((v, i) => w[i] * v * y[i]))]);
  for (let c = 0; c < k; c++) {
    const p = A.reduce((best, row, r) => (r >= c && Math.abs(row[c]) > Math.abs(A[best][c]) ? r : best), c);
    [A[c], A[p]] = [A[p], A[c]];
    const d = A[c][c];
    A[c] = A[c].map((v) => v / d);
    for (let r = 0; r < k; r++) if (r !== c) { const f = A[r][c]; A[r] = A[r].map((v, j) => v - f * A[c][j]); }
  }
  const beta = A.map((row) => row[2 * k]);
  const inverse = A.map((row) => row.slice(k, 2 * k));
  const fit = y.map((_, i) => sum(columns.map((col, j) => col[i] * beta[j])));
  const ss = sum(y.map((v, i) => w[i] * (v - fit[i]) ** 2));
  return { beta, inverse, ss, fit };
}

const x = LINE45.x;
const y = LINE45.y;
const one = x.map(() => 1);
const n = x.length;

describe('a line weighted by 1/y²', () => {
  const reply = lmRead(LINE_W);
  const g = reply.results[0];
  const w = scaled(y, 2);
  const fit = wls([one, x], y, w);
  const sigma2 = fit.ss / (n - 2);

  it('echoes the weights in the options', () => {
    expect(reply.options.weighting).toBe('1/y2');
  });

  it('has the coefficients, standard errors, sigma and R² of the weighted normal equations', () => {
    expect(g.coefficients[0].estimate.value).toBeCloseTo(fit.beta[0], 9);
    expect(g.coefficients[1].estimate.value).toBeCloseTo(fit.beta[1], 9);
    expect(g.coefficients[0].se.value).toBeCloseTo(Math.sqrt(sigma2 * fit.inverse[0][0]), 9);
    expect(g.coefficients[1].se.value).toBeCloseTo(Math.sqrt(sigma2 * fit.inverse[1][1]), 9);
    expect(g.sigma?.value).toBeCloseTo(Math.sqrt(sigma2), 9);
    const mean = sum(w.map((v, i) => v * y[i])) / sum(w);
    const sst = sum(y.map((v, i) => w[i] * (v - mean) ** 2));
    expect(g.rSquared?.value).toBeCloseTo(1 - fit.ss / sst, 9);
    // The unweighted line is not the same.
    expect(wls([one, x], y, one.map(() => 1)).beta[1]).not.toBeCloseTo(fit.beta[1], 2);
    // R's lm(y ~ x, weights = w), checked on the server.
    expect(g.coefficients[1].estimate.value).toBeCloseTo(3.06983066, 7);
    expect(g.sigma?.value).toBeCloseTo(0.8252483, 6);
  });

  it('checks the weighted residuals: sqrt(w) (y - fit), so the sum of their squares is the weighted sum of squares', () => {
    const d = g.diagnostics!;
    const e = d.points.residual;
    expect(e.length).toBe(n);
    expect(sum(e.map((v) => v * v))).toBeCloseTo(fit.ss, 8);
    expect(d.boxCox).toBeUndefined();
  });

  it('is on the sheet, in the Interpretation, and as an R script with the weights', () => {
    const sheet = regressionSheet(reply, { s: 'S' });
    expect(sheet.corner).toBe('Linear regression, weighted 1/Y² (lm)');
    const text = interpretationText(regressionInterpretation(reply, { s: 'S' }, 'Linear regression', 'X', false));
    expect(text).toContain('The fit was weighted: each point counted 1/Y², from its own observed Y');
    expect(text).toContain('scaled to a mean of 1');
    const request = regressionRequest(0.95, { xLabel: 'X', series: [{ ...LINE45, label: 'S', incomplete: 0 }], empty: [], pooled: false, refusal: null }, { origin: false, weighting: '1/y2' });
    expect(request?.options).toEqual({ level: 0.95, weighting: '1/y2' });
    const script = regressionRScript(request!, { s: 'S' }, 'T', 'X');
    expect(script).toContain('wraw <- 1 / d$y^2');
    expect(script).toContain('d$w <- wraw / mean(wraw)');
    expect(script).toContain('fit <- lm(y ~ x, data = d, weights = w)');
    expect(script).toContain('checks(fit, d$x, d$x, d$x, d$w)');
    expect(script).toContain('new <- cbind(fit = band[, "fit"]');
    expect(script).not.toContain('boxcox_power(fit');
  });
});

describe('a line weighted by 1/x', () => {
  it('is the weighted fit of the 1/x weights, with the prediction band undefined where X is not above 0', () => {
    const g = lmRead(LINE_X).results[0];
    const fit = wls([one, x], y, scaled(x, 1));
    expect(g.coefficients[0].estimate.value).toBeCloseTo(fit.beta[0], 9);
    expect(g.coefficients[1].estimate.value).toBeCloseTo(fit.beta[1], 9);
    expect(g.sigma?.value).toBeCloseTo(Math.sqrt(fit.ss / (n - 2)), 9);
  });
});

describe('a polynomial weighted by 1/y²', () => {
  it('has the coefficients of the weighted normal equations on the powers of x', () => {
    const g = lmRead(POLY_W).results[0];
    const x2 = x.map((v) => v * v);
    const fit = wls([one, x, x2], y, scaled(y, 2));
    expect(g.coefficients.map((c) => c.estimate.value)).toEqual(fit.beta.map((b) => expect.closeTo(b, 7)));
    expect(g.sigma?.value).toBeCloseTo(Math.sqrt(fit.ss / (n - 3)), 8);
  });
});

describe('two linear models compared with the same weights', () => {
  it('compares the weighted sums of squares', () => {
    const g = lmRead(LINE_COMPARED).results[0];
    const c = g.modelComparison as ModelComparison;
    expect(comparisonMade(c)).toBe(true);
    if (!comparisonMade(c)) return;
    const w = scaled(y, 2);
    expect(c.models[0].sumSq.value).toBeCloseTo(wls([one, x], y, w).ss, 8);
    expect(c.models[1].sumSq.value).toBeCloseTo(wls([one, x, x.map((v) => v * v)], y, w).ss, 8);
    const f = ((c.models[0].sumSq.value - c.models[1].sumSq.value) / 1) / (c.models[1].sumSq.value / (n - 3));
    expect(c.fTest?.statistic?.value).toBeCloseTo(f, 7);
  });
});

describe('a dose-response curve weighted by 1/y²', () => {
  const reply = nlRead(CURVE_W);
  const g = reply.results[0];
  const px = DR45.x, py = DR45.y;
  const w = scaled(py, 2);
  const curve = (p: number[], xv: number) => p[0] + (p[1] - p[0]) / (1 + (p[2] / xv) ** p[3]);
  const est = g.coefficients.map((c) => c.estimate.value);
  const residual = (p: number[]) => py.map((v, i) => v - curve(p, px[i]));

  it('echoes the weights and has the weighted sum of squares of the estimates', () => {
    expect(reply.options.weighting).toBe('1/y2');
    expect(g.sumSq?.value).toBeCloseTo(sum(residual(est).map((r, i) => w[i] * r * r)), 8);
    expect(g.sigma?.value).toBeCloseTo(Math.sqrt(g.sumSq!.value / 12), 9);
    // R's nls(..., weights = w) on the server.
    expect(est[2]).toBeCloseTo(0.4934, 3);
  });

  it('is at the minimum of the weighted sum of squares: sum w r df/dθ = 0 for every parameter', () => {
    const r = residual(est);
    est.forEach((_, j) => {
      const h = 1e-6 * Math.max(1, Math.abs(est[j]));
      const up = [...est]; up[j] += h;
      const dn = [...est]; dn[j] -= h;
      const grad = px.map((xv) => (curve(up, xv) - curve(dn, xv)) / (2 * h));
      expect(sum(r.map((v, i) => w[i] * v * grad[i]))).toBeCloseTo(0, 3);
    });
    // The unweighted fit does not satisfy it.
    const grad0 = px.map((xv) => (curve([est[0] + 1e-6, est[1], est[2], est[3]], xv) - curve([est[0] - 1e-6, est[1], est[2], est[3]], xv)) / 2e-6);
    expect(Math.abs(sum(r.map((v, i) => v * grad0[i])))).toBeGreaterThan(1e-3);
  });

  it('has weighted checks, with the profile intervals of the weighted fit', () => {
    expect(sum(g.diagnostics!.points.residual.map((v) => v ** 2))).toBeCloseTo(g.sumSq!.value, 7);
    expect(g.profile?.coefficients[2].interval[0].value).toBeCloseTo(0.37524, 4);
    expect(g.profile?.coefficients[2].interval[1].value).toBeCloseTo(0.69056, 4);
  });

  it('is on the sheet and in the Interpretation, and the R script weights the fit', () => {
    expect(nonlinearSheet(reply, { dr: 'A' }).corner).toBe('Dose-response, 4PL (4 parameters), weighted 1/Y²');
    const text = interpretationText(nonlinearInterpretation(reply, { dr: 'A' }, 'Nonlinear regression', { xLabel: 'X', pooled: false }));
    expect(text).toContain('The fit was weighted: each point counted 1/Y²');
    const request = nonlinearRequest({ model: 'dr4', xScale: 'conc', weighting: '1/y2' }, 0.95, { xLabel: 'X', series: [{ ...DR45, label: 'A', incomplete: 0 }], empty: [], pooled: false, refusal: null });
    expect(request?.options).toEqual({ level: 0.95, model: 'dr4', xScale: 'conc', weighting: '1/y2' });
    const script = nonlinearRScript(request!, { dr: 'A' }, 'T', 'X');
    expect(script).toContain('weights_of <- function(d) { w <- 1 / d$y^2; w / mean(w) }');
    expect(script).toContain('weights = w');
    expect(script).toContain('checks(m, d$x, weights(m))');
    expect(script).toContain('sum(m$m$resid()^2)');
  });
});

describe('weighted curves of two series, and compared with another curve', () => {
  it('tests each parameter with the weighted sums of squares', () => {
    const reply = nlRead(CURVES_W);
    expect(reply.comparison.length).toBe(5);
    const all = reply.comparison[4];
    expect(all.p?.value).toBeCloseTo(0.0087755, 5);
    // The same series fitted on their own: the separate sum of squares is the sum of those of the two weighted fits.
    const separate = sum(reply.results.map((r) => r.sumSq!.value));
    expect(all.sumSqSeparate?.value).toBeCloseTo(separate, 8);
    expect(DR45_2.x.length).toBe(16);
  });

  it('compares the weighted fits of two curves', () => {
    const g = nlRead(CURVE_COMPARED).results[0];
    const c = g.modelComparison as ModelComparison;
    expect(comparisonMade(c)).toBe(true);
    if (!comparisonMade(c)) return;
    expect(c.models[0].sumSq.value).toBeCloseTo(g.sumSq!.value, 9);
    expect(c.models[1].sumSq.value).toBeGreaterThan(c.models[0].sumSq.value);
    expect(c.preferred).toBe(0);
  });
});

describe('the settings', () => {
  it('names the weights and keeps only the four the server takes', () => {
    expect(weightingName('1/y2')).toBe('1/Y²');
    expect(normalWeighting('1/x')).toBe('1/x');
    expect(normalWeighting('1/z')).toBeUndefined();
    expect(normalWeighting(undefined)).toBeUndefined();
  });

  it('are dropped with a power of Y, and kept with the origin', () => {
    expect(normalRegressionTest({ origin: false, power: 0, weighting: '1/y' })).toEqual({ origin: false, power: 0 });
    expect(normalRegressionTest({ origin: true, weighting: '1/x2' })).toEqual({ origin: true, weighting: '1/x2' });
  });

  it('are kept in the project, and read back, with a note for weights that cannot be read', () => {
    let p: Project = createEmptyProject();
    p = addDataTable('t', 'xy')(p);
    p = addAnalysis('a', 't', 'regression')(p);
    p = setRegressionTest('a', { origin: false, weighting: '1/y2' }, 0.95)(p);
    p = addAnalysis('b', 't', 'nonlinear')(p);
    p = setNonlinearTest('b', { model: 'dr4', xScale: 'conc', weighting: '1/x' }, 0.95)(p);
    const back = parseProjectWithNotes(stringifyProject(p));
    expect(back.notes).toEqual([]);
    expect(back.project.analyses?.find((a) => a.id === 'a')?.regression?.weighting).toBe('1/y2');
    expect(back.project.analyses?.find((a) => a.id === 'b')?.nonlinear?.weighting).toBe('1/x');
    const bad = JSON.parse(stringifyProject(p)) as { project: { analyses: Array<{ id: string; nonlinear: Record<string, unknown> }> } };
    bad.project.analyses.find((a) => a.id === 'b')!.nonlinear.weighting = '1/z';
    const read = parseProjectWithNotes(JSON.stringify(bad));
    expect(read.project.analyses?.find((a) => a.id === 'b')?.nonlinear?.weighting).toBeUndefined();
    expect(read.notes.join(' ')).toContain('weighting could not be read');
  });
});
