import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../defaults';
import type { Project } from '../../types';
import { addAnalysis, addDataTable, setNonlinearTest, setRegressionTest } from '../../../state/commands';
import { parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { regIncBeta } from '../../../stats/special';
import { BIND, BIND0, EXP41, GROWTH_VS_DECAY, HYPERBOLA_VS_DR4, LINE_VS_QUADRATIC, LINE_VS_QUADRATIC_ORIGIN, QUAD } from '../__tests__/contract41Replies';
import { interpretationText } from '../methods';
import { nonlinearRequest } from '../nonlinear/nonlinear';
import { readNonlinearReply } from '../nonlinear/nonlinearReply';
import { nonlinearInterpretation, nonlinearNotes, nonlinearPointsSheets, nonlinearSheet } from '../nonlinear/nonlinearText';
import { comparedModel, normalRegressionTest, regressionRequest } from '../regression';
import { readRegressionReply } from '../regressionReply';
import { regressionInterpretation, regressionNotes, regressionSheet } from '../regressionText';
import { nonlinearRScript, regressionRScript } from '../rScript';
import { comparisonMade, type ModelComparison } from './modelComparisonReply';
import { ratioText, weightText } from './modelComparisonText';

/**
 * The comparison of two models of the same data (contract 41). R's replies are the fixtures; the numbers are worked out here by hand: the least-squares fits by
 * the normal equations, the log-likelihood of normal errors, AIC, AICc, BIC, the Akaike weights, and the extra sum-of-squares F test with its P from the
 * incomplete beta function.
 */

const sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);
const fP = (f: number, d1: number, d2: number) => regIncBeta(d2 / (d2 + d1 * f), d2 / 2, d1 / 2);

/** The residual sum of squares of y on the columns of X, by the normal equations (Gauss-Jordan elimination with partial pivoting). */
function rss(columns: number[][], y: readonly number[]): number {
  const k = columns.length;
  const A = columns.map((a) => [...columns.map((b) => sum(a.map((v, i) => v * b[i]))), sum(a.map((v, i) => v * y[i]))]);
  for (let c = 0; c < k; c++) {
    const p = A.reduce((best, row, r) => (r >= c && Math.abs(row[c]) > Math.abs(A[best][c]) ? r : best), c);
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < k; r++) if (r !== c) { const f = A[r][c] / A[c][c]; A[r] = A[r].map((v, j) => v - f * A[c][j]); }
  }
  const beta = A.map((row, i) => row[k] / row[i]);
  return sum(y.map((v, i) => (v - sum(columns.map((col, j) => col[i] * beta[j]))) ** 2));
}

/** AIC, AICc and BIC of a least-squares fit of n points with p parameters (K = p + 1, the scatter counted, as logLik). */
function criteria(n: number, p: number, ss: number) {
  const ll = (-n / 2) * (Math.log(2 * Math.PI) + Math.log(ss / n) + 1);
  const K = p + 1;
  const aic = -2 * ll + 2 * K;
  return { ll, aic, aicc: n - K - 1 > 0 ? aic + (2 * K * (K + 1)) / (n - K - 1) : NaN, bic: -2 * ll + K * Math.log(n) };
}

const weights = (a: number, b: number) => {
  const m = Math.min(a, b);
  const ra = Math.exp(-(a - m) / 2), rb = Math.exp(-(b - m) / 2);
  return [ra / (ra + rb), rb / (ra + rb)];
};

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
const made = (c: unknown): ModelComparison => {
  if (!comparisonMade(c as ModelComparison)) throw new Error('no comparison');
  return c as ModelComparison;
};

const x = QUAD.x;
const y = QUAD.y;
const one = x.map(() => 1);
const x2 = x.map((v) => v * v);
const n = x.length;

describe('a straight line against a quadratic (nested: the F test decides)', () => {
  const reply = lmRead(LINE_VS_QUADRATIC);
  const c = made(reply.results[0].modelComparison);
  const ssLine = rss([one, x], y);
  const ssQuad = rss([one, x, x2], y);

  it('has the sums of squares, the criteria and the weights worked out by hand', () => {
    expect(c.models[0].sumSq.value).toBeCloseTo(ssLine, 9);
    expect(c.models[1].sumSq.value).toBeCloseTo(ssQuad, 9);
    const a = criteria(n, 2, ssLine);
    const b = criteria(n, 3, ssQuad);
    expect(c.models[0].logLik.value).toBeCloseTo(a.ll, 9);
    expect(c.models[0].aic.value).toBeCloseTo(a.aic, 9);
    expect(c.models[0].aicc.value).toBeCloseTo(a.aicc, 9);
    expect(c.models[0].bic.value).toBeCloseTo(a.bic, 9);
    expect(c.models[1].aicc.value).toBeCloseTo(b.aicc, 9);
    // R's AIC(lm(y ~ x)) and AIC(lm(y ~ x + I(x^2))), checked on the server.
    expect(c.models[0].aic.value).toBeCloseTo(33.6843800, 6);
    expect(c.models[1].aic.value).toBeCloseTo(-1.1604313, 6);
    const [w0, w1] = weights(a.aicc, b.aicc);
    expect(c.models[0].weight.value).toBeCloseTo(w0, 12);
    expect(c.models[1].weight.value).toBeCloseTo(w1, 9);
    expect(c.evidenceRatio.value / (w1 / w0)).toBeCloseTo(1, 9);
    expect(c.criterion).toBe('AICc');
    expect(c.better).toBe(1);
  });

  it('tests the line within the quadratic by the extra sum-of-squares F test', () => {
    expect(c.simpler).toBe(0);
    const f = (ssLine - ssQuad) / 1 / (ssQuad / (n - 3));
    expect(c.fTest?.df1).toBe(1);
    expect(c.fTest?.df2).toBe(5);
    expect(c.fTest?.statistic?.value).toBeCloseTo(f, 7);
    expect(c.fTest?.p?.value).toBeCloseTo(fP(f, 1, 5), 12);
    expect(c.fTest?.p?.value).toBeCloseTo(3.404e-6, 9);
    expect(c.preferred).toBe(1);
    expect(c.by).toBe('F test');
  });

  it('shows the comparison on the sheet, in the Interpretation and in the R script', () => {
    const sheet = regressionSheet(reply, { quad: 'Curved' });
    const rows = Object.fromEntries(sheet.rows.map((r) => [r.label, r.cells[0]]));
    expect(rows['Comparison of models']).toBe('');
    expect(rows['A straight line (fitted): sum of squares (df)']).toBe('14.91 (6)');
    expect(rows['A polynomial of degree 2: sum of squares (df)']).toBe('0.149 (5)');
    expect(rows['F test of a straight line within a polynomial of degree 2 (df1, df2)']).toBe('495.2 (1, 5)');
    expect(rows['Probability of a polynomial of degree 2 (Akaike weight)']).toBe('> 99.9%');
    expect(rows['Evidence ratio (better over the other)']).toBe('942000');
    expect(rows['Model the data support']).toBe('A polynomial of degree 2 (F test)');
    const text = interpretationText(regressionInterpretation(reply, { quad: 'Curved' }, 'Linear regression', 'X', false));
    expect(text).toContain('Comparison of models');
    expect(text).toContain('the data support a polynomial of degree 2 over a straight line, which is a special case of it');
    expect(text).toContain('F(1, 5) = 495.2, p < .001');
    expect(text).toContain('by AICc a polynomial of degree 2 is > 99.9% likely to be the better of the two');
    expect(text).toContain('extra sum-of-squares F test');
    expect(regressionNotes(reply.results[0], { quad: 'Curved' }, { xLabel: 'X' }).filter((t) => /comparison|Akaike|F test/.test(t.text))).toEqual([]);
    const request = regressionRequest(0.95, { xLabel: 'X', series: [{ ...QUAD, label: 'Curved', incomplete: 0 }], empty: [], pooled: false, refusal: null }, { origin: false, compareWith: { origin: false, degree: 2 } });
    expect(request?.options).toEqual({ level: 0.95, compareWith: { origin: false, degree: 2 } });
    const script = regressionRScript(request!, { quad: 'Curved' }, 'T', 'X');
    expect(script).toContain('compare_models <- function(m1, m2, simpler = NULL)');
    expect(script).toContain('other <- fit_model(d, FALSE, 2)');
    expect(script).toContain('compare_models(fit, other, simpler = 1)');
  });
});

describe('a straight line against a quadratic through the origin (not nested: AICc decides)', () => {
  const reply = lmRead(LINE_VS_QUADRATIC_ORIGIN);
  const c = made(reply.results[0].modelComparison);

  it('fits the quadratic with no intercept and compares by AICc, with no F test', () => {
    const ss = rss([x, x2], y);
    expect(c.models[1].sumSq.value).toBeCloseTo(ss, 9);
    expect(c.models[1].parameters).toBe(2);
    expect(c.simpler).toBeUndefined();
    expect(c.fTest).toBeUndefined();
    const a = criteria(n, 2, rss([one, x], y)).aicc;
    const b = criteria(n, 2, ss).aicc;
    expect(c.models[1].aicc.value).toBeCloseTo(b, 9);
    expect(c.models[1].weight.value).toBeCloseTo(weights(a, b)[1], 12);
    expect(c.preferred).toBe(1);
    expect(c.by).toBe('AICc');
  });

  it('says that neither model is a special case of the other', () => {
    const text = interpretationText(regressionInterpretation(reply, { quad: 'Curved' }, 'Linear regression', 'X', false));
    expect(text).toContain('neither a straight line nor a polynomial of degree 2 through the origin is a special case of the other, so they were compared by AICc: the data support a polynomial of degree 2 through the origin');
    const sheet = regressionSheet(reply, { quad: 'Curved' });
    expect(sheet.rows.some((r) => r.label.startsWith('F test'))).toBe(false);
    expect(sheet.rows.find((r) => r.label === 'Model the data support')?.cells[0]).toBe('A polynomial of degree 2 through the origin (smaller AICc)');
  });
});

describe('exponential growth against the decay (nested by Plateau = 0)', () => {
  const reply = nlRead(GROWTH_VS_DECAY);
  const g = reply.results[0];
  const c = made(g.modelComparison);

  it('has the criteria of the sums of squares of both fits, and the F test of growth within decay', () => {
    expect(c.models[0].label).toBe('the exponential growth');
    expect(c.models[1].label).toBe('the exponential decay');
    expect(c.models[0].sumSq.value).toBeCloseTo(g.sumSq?.value ?? NaN, 12);
    expect(c.models[1].sumSq.value).toBeLessThanOrEqual(c.models[0].sumSq.value);
    const a = criteria(8, 2, c.models[0].sumSq.value);
    const b = criteria(8, 3, c.models[1].sumSq.value);
    expect(c.models[0].aicc.value).toBeCloseTo(a.aicc, 9);
    expect(c.models[1].aicc.value).toBeCloseTo(b.aicc, 9);
    const f = (c.models[0].sumSq.value - c.models[1].sumSq.value) / (c.models[1].sumSq.value / 5);
    expect(c.fTest?.statistic?.value).toBeCloseTo(f, 9);
    expect(c.fTest?.p?.value).toBeCloseTo(fP(f, 1, 5), 9);
    expect(c.simpler).toBe(0);
    expect(c.preferred).toBe(c.fTest!.p!.value <= 0.05 ? 1 : 0);
  });

  it('shows the comparison in the column of the series, and writes it into the R script', () => {
    const sheet = nonlinearSheet(reply, { ex: 'Growth' });
    expect(sheet.rows.find((r) => r.label === 'Model the data support')?.cells[0]).toMatch(/^The exponential (growth|decay) \(F test\)$/);
    const request = nonlinearRequest({ model: 'expGrowth', xScale: 'conc', compareWith: 'expDecay' }, 0.95, { xLabel: 'X', series: [{ ...EXP41, label: 'Growth', incomplete: 0 }], empty: [], pooled: false, refusal: null });
    expect(request?.options).toEqual({ level: 0.95, model: 'expGrowth', xScale: 'conc', compareWith: { model: 'expDecay' } });
    const script = nonlinearRScript(request!, { ex: 'Growth' }, 'T', 'X');
    expect(script).toContain('start = list(y0 = coef(m)[["y0"]], plateau = 0, k = -coef(m)[["k"]])');
    expect(script).toContain('compare_models(m, other, simpler = 1)');
  });

  // The covariance ratio and the DFBETAS of the tangent plane (contract 41), from the gradient of y0 e^(kx) by its formula.
  it('gives the covariance ratio and DFBETAS of the tangent plane, as the formulas of influence.measures give them by hand', () => {
    const y0 = g.coefficients[0].estimate.value;
    const k = g.coefficients[1].estimate.value;
    const xs = EXP41.x;
    const m = xs.length, p = 2, df = m - p;
    const J = xs.map((v) => [Math.exp(k * v), y0 * v * Math.exp(k * v)]);
    const a = sum(J.map((j) => j[0] * j[0])), b = sum(J.map((j) => j[0] * j[1])), cc = sum(J.map((j) => j[1] * j[1]));
    const det = a * cc - b * b;
    const V = [[cc / det, -b / det], [-b / det, a / det]];
    const h = J.map(([u, v]) => (cc * u * u - 2 * b * u * v + a * v * v) / det);
    const e = xs.map((v, i) => EXP41.y[i] - y0 * Math.exp(k * v));
    const s = Math.sqrt(sum(e.map((v) => v * v)) / df);
    const r = e.map((v, i) => v / (s * Math.sqrt(1 - h[i])));
    const si = r.map((v) => s * Math.sqrt((df - v * v) / (df - 1)));
    const covr = si.map((v, i) => (v / s) ** (2 * p) / (1 - h[i]));
    const dfb = [0, 1].map((j) => J.map((row, i) => ((V[j][0] * row[0] + V[j][1] * row[1]) * e[i]) / (1 - h[i]) / (si[i] * Math.sqrt(V[j][j]))));
    const d = g.diagnostics!;
    d.points.covRatio?.forEach((v, i) => expect(v).toBeCloseTo(covr[i], 6));
    expect(d.points.dfbetas.map((q) => q.name)).toEqual(['Y0', 'K']);
    d.points.dfbetas.forEach((q, j) => q.values.forEach((v, i) => expect(v).toBeCloseTo(dfb[j][i], 5)));
    // Flagged by all five rules of influence.measures.
    const want = xs.map((_, i) => [
      ...(dfb.some((col) => Math.abs(col[i]) > 1) ? ['DFBETAS'] : []),
      ...(Math.abs(r[i] * Math.sqrt((df - 1) / (df - r[i] ** 2)) * Math.sqrt(h[i] / (1 - h[i]))) > 3 * Math.sqrt(p / df) ? ['DFFITS'] : []),
      ...(Math.abs(1 - covr[i]) > (3 * p) / df ? ['covariance ratio'] : []),
    ]);
    d.points.flags.forEach((f, i) => expect(f.filter((t) => t !== "Cook's distance" && t !== 'leverage')).toEqual(want[i]));
    const points = nonlinearPointsSheets(reply, { ex: 'Growth' }, [{ ...EXP41, label: 'Growth', incomplete: 0 }])?.[0]?.sheet;
    expect(points?.columns.map((col) => col.label)).toEqual(['X', 'Y', 'Fitted', 'Residual', 'Standardised', 'Studentised', 'Leverage', "Cook's distance", 'DFFITS', 'Cov. ratio', 'DFBETAS Y0', 'DFBETAS K', 'Influential by']);
    const text = interpretationText(nonlinearInterpretation(reply, { ex: 'Growth' }, 'Nonlinear regression', { xLabel: 'X', pooled: false }));
    expect(text).toContain('the covariance ratio');
    expect(text).toContain('DFBETAS');
  });
});

describe('the hyperbola against the four-parameter curve', () => {
  const reply = nlRead(HYPERBOLA_VS_DR4);

  it('weighs by AIC when a model has too few points for AICc, and says so', () => {
    const c = made(reply.results[0].modelComparison);
    expect(c.criterion).toBe('AIC');
    expect(Number.isNaN(c.models[1].aicc.value)).toBe(true);
    const a = criteria(6, 2, c.models[0].sumSq.value).aic;
    const b = criteria(6, 4, c.models[1].sumSq.value).aic;
    expect(c.models[0].weight.value).toBeCloseTo(weights(a, b)[0], 9);
    expect(c.fTest?.df1).toBe(2);
    expect(c.preferred).toBe(0);
    const notes = nonlinearNotes(reply.results[0], { bind: 'Binding', bind0: 'With 0' }, reply);
    expect(notes.map((t) => t.text)).toContain('The Akaike weights are from AIC, not AICc: a model has too few points for AICc (n must be above the parameters + 2).');
    const text = interpretationText(nonlinearInterpretation(reply, { bind: 'Binding', bind0: 'With 0' }, 'Nonlinear regression', { xLabel: 'X', pooled: false }));
    expect(text).toContain('the four-parameter dose-response curve did not fit statistically significantly better than the hyperbola, a special case of it (F(2, 2) = 4.266, p = .190), so the simpler model is preferred');
    expect(BIND.x).toHaveLength(6);
    expect(BIND0.x[0]).toBe(0);
  });

  it('does not compare curves fitted to different points, and says why', () => {
    const g = reply.results[1];
    expect(g.modelComparison).toEqual({ unavailable: expect.stringContaining('fitted to 7 points') });
    const notes = nonlinearNotes(g, { bind0: 'With 0' }, reply);
    expect(notes.some((t) => t.text.startsWith('No comparison of models: the hyperbola is fitted to 7 points'))).toBe(true);
    const sheet = nonlinearSheet(reply, { bind: 'Binding', bind0: 'With 0' });
    expect(sheet.rows.find((r) => r.label === 'Comparison of models')?.cells).toEqual(['', 'not made', '']);
  });
});

describe('the text of weights and ratios', () => {
  it('rounds the extremes rather than printing powers of ten', () => {
    expect(weightText(0.9999)).toBe('> 99.9%');
    expect(weightText(0.0004)).toBe('< 0.1%');
    expect(weightText(0.8765)).toBe('87.6%');
    expect(ratioText(3.4e6)).toBe('> 1,000,000');
    expect(ratioText(18.126)).toBe('18.13');
  });
});

describe('the settings of the comparison', () => {
  const base = (): Project => addAnalysis('nl', 'xy', 'nonlinear')(addAnalysis('reg', 'xy', 'regression')(addDataTable('xy', 'xy', { sample: true })(createEmptyProject())));
  const of = (p: Project, id: string) => p.analyses?.find((a) => a.id === id);

  it('keeps a linear model to compare with only when it is another model, and none through the origin with a power of Y', () => {
    expect(comparedModel({ origin: false, compareWith: { origin: false, degree: 2 } })).toEqual({ origin: false, degree: 2 });
    expect(comparedModel({ origin: false, degree: 2, compareWith: { origin: false, degree: 2 } })).toBeUndefined();
    expect(comparedModel({ origin: false, power: 0, compareWith: { origin: true } })).toBeUndefined();
    expect(normalRegressionTest({ origin: false, compareWith: { origin: true } })).toEqual({ origin: false, compareWith: { origin: true } });
    expect(normalRegressionTest({ origin: false, compareWith: { origin: false, degree: 1 } })).toEqual({ origin: false });
  });

  it('writes the comparison into the file and reads it back; one that cannot be read is left out with a note', () => {
    const p = setNonlinearTest('nl', { model: 'dr4', xScale: 'log10', compareWith: 'dr3' }, 0.95)(setRegressionTest('reg', { origin: false, compareWith: { origin: false, degree: 3 } }, 0.95)(base()));
    expect(of(p, 'reg')?.regression).toEqual({ origin: false, compareWith: { origin: false, degree: 3 } });
    expect(of(p, 'nl')?.nonlinear).toEqual({ model: 'dr4', xScale: 'log10', compareWith: 'dr3' });
    const back = parseProjectWithNotes(stringifyProject(p));
    expect(back.notes).toEqual([]);
    expect(of(back.project, 'reg')?.regression).toEqual({ origin: false, compareWith: { origin: false, degree: 3 } });
    expect(of(back.project, 'nl')?.nonlinear).toEqual({ model: 'dr4', xScale: 'log10', compareWith: 'dr3' });
    // The same curve to compare with is no comparison.
    expect(of(setNonlinearTest('nl', { model: 'dr4', xScale: 'conc', compareWith: 'dr4' }, 0.95)(base()), 'nl')?.nonlinear).toEqual({ model: 'dr4', xScale: 'conc' });
    const json = JSON.parse(stringifyProject(p)) as { project: { analyses: Array<Record<string, unknown>> } };
    const reg = json.project.analyses.find((a) => a.id === 'reg')!;
    const nl = json.project.analyses.find((a) => a.id === 'nl')!;
    reg.regression = { origin: false, compareWith: { degree: 'two' } };
    nl.nonlinear = { model: 'dr4', xScale: 'conc', compareWith: 'dr4' };
    const read = parseProjectWithNotes(JSON.stringify(json));
    expect(of(read.project, 'reg')).not.toHaveProperty('regression');
    expect(of(read.project, 'nl')?.nonlinear).toEqual({ model: 'dr4', xScale: 'conc' });
    expect(read.notes.join(' ')).toMatch(/compareWith could not be read.*compareWith could not be read/s);
  });

  it('asks for the scale of X when the curve compared with is a dose-response curve', () => {
    const input = { xLabel: 'X', series: [{ id: 's', label: 'S', x: [1, 2, 3, 4, 5], y: [1, 2, 3, 4, 5], incomplete: 0 }], empty: [], pooled: false, refusal: null };
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'log10', compareWith: 'dr4' }, 0.95, input)?.options).toEqual({ level: 0.95, model: 'hyperbola', xScale: 'log10', compareWith: { model: 'dr4' } });
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'log10', compareWith: 'expDecay' }, 0.95, input)?.options).toEqual({ level: 0.95, model: 'hyperbola', xScale: 'conc', compareWith: { model: 'expDecay' } });
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'conc' }, 0.95, input)?.options).toEqual({ level: 0.95, model: 'hyperbola', xScale: 'conc' });
  });
});
