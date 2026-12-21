import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../defaults';
import type { Project } from '../../types';
import { addAnalysis, addDataTable, setNonlinearTest } from '../../../state/commands';
import { parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { BOUNDED, BOUNDS_FREE, DR42, FIXED_COMPARED, FIXED_ENDS } from '../__tests__/contract42Replies';
import { nonlinearRScript } from '../rScript';
import { constraintsProblem, nonlinearParameters, nonlinearRequest, normalConstraints } from './nonlinear';
import { readNonlinearReply } from './nonlinearReply';
import { nonlinearInterpretation, nonlinearNotes, nonlinearSheet } from './nonlinearText';
import { interpretationText } from '../methods';

/**
 * Fixed and bounded parameters of a nonlinear fit (contract 42). R's replies are the fixtures; what they claim is checked here against the data: the sum of
 * squares is worked out from the estimates, and the fit is shown to be a minimum (no feasible nearby point has a smaller one) rather than trusted.
 */

const read = (reply: unknown) => {
  const r = readNonlinearReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};

/** The sum of squares of the four-parameter curve y = bottom + (top - bottom) / (1 + (ec50 / x)^hill) over the data of the fixtures. */
const ss = (b: number, t: number, e: number, h: number) => DR42.x.reduce((a, x, i) => a + (DR42.y[i] - (b + (t - b) / (1 + (e / x) ** h))) ** 2, 0);

const estimate = (g: { coefficients: Array<{ key?: string; name: string; estimate: { value: number } }> }, name: string) => g.coefficients.find((c) => c.name === name)!.estimate.value;

describe('the request', () => {
  const input = { xLabel: 'X', series: [{ ...DR42, label: 'S', incomplete: 0 }], empty: [], pooled: false, refusal: null };
  it('carries the constraints of the parameters of the curve, on its scale of X, and nothing for a free curve', () => {
    const t = { model: 'dr4' as const, xScale: 'conc' as const, constraints: { bottom: { fixed: 0 }, top: { lower: 80, upper: 120 }, bmax: { fixed: 3 }, hill: { fixed: Number.NaN }, ec50: {} } };
    expect(nonlinearRequest(t, 0.95, input)?.options.constraints).toEqual({ bottom: { fixed: 0 }, top: { lower: 80, upper: 120 } });
    expect(nonlinearRequest({ model: 'dr4', xScale: 'conc' }, 0.95, input)?.options).not.toHaveProperty('constraints');
    // A fixed value beats bounds of the same parameter; the log scale names the EC50 logec50.
    expect(normalConstraints({ model: 'dr3', xScale: 'log10', constraints: { logec50: { fixed: -1, lower: -3 }, ec50: { fixed: 1 } } })).toEqual({ logec50: { fixed: -1 } });
    expect(nonlinearParameters('dr4', 'log10').map((p) => p.key)).toEqual(['bottom', 'top', 'logec50', 'hill']);
  });

  it('says why constraints cannot be used, as the server does', () => {
    const p = (constraints: Record<string, { fixed?: number; lower?: number; upper?: number }>, model: 'dr4' | 'hyperbola' = 'dr4') => constraintsProblem({ model, xScale: 'conc', constraints });
    expect(p({ top: { lower: 5, upper: 5 } })).toBe('The lower bound of Top must be below its upper bound.');
    expect(p({ ec50: { fixed: 0 } })).toBe('EC50 is a concentration: it must be fixed above 0.');
    expect(p({ ec50: { upper: -1 } })).toBe('The upper bound of EC50 must be above 0.');
    expect(p({ bmax: { fixed: 1 }, kd: { fixed: 2 } }, 'hyperbola')).toBe('At least one parameter must be left free.');
    expect(p({ bottom: { fixed: 0 }, top: { upper: 100 } })).toBeNull();
    expect(p({})).toBeNull();
  });
});

describe('Bottom and Top fixed at 0 and 100', () => {
  const reply = read(FIXED_ENDS);
  const g = reply.results[0];
  it('estimates two parameters from 16 points, with 14 residual df, and the sum of squares of the estimates', () => {
    expect(g.coefficients.map((c) => c.name)).toEqual(['EC50', 'HillSlope']);
    expect(g.df).toBe(14);
    expect(g.sumSq?.value).toBeCloseTo(ss(0, 100, estimate(g, 'EC50'), estimate(g, 'HillSlope')), 9);
    expect(g.fixed.map((f) => [f.name, f.value.value, f.byUser])).toEqual([['Bottom', 0, true], ['Top', 100, true]]);
    expect(g.formula).toBe('y ~ (0) + ((100) - (0)) / (1 + (ec50 / x)^hill)');
    expect(g.warnings).toEqual([]);
  });

  it('is a least-squares minimum: no point near the estimates has a smaller sum of squares', () => {
    const e = estimate(g, 'EC50'), h = estimate(g, 'HillSlope'), s = ss(0, 100, e, h);
    for (const [de, dh] of [[1e-3, 0], [-1e-3, 0], [0, 1e-3], [0, -1e-3], [1e-3, 1e-3], [-1e-3, -1e-3], [1e-3, -1e-3], [-1e-3, 1e-3]]) expect(ss(0, 100, e + de, h + dh)).toBeGreaterThanOrEqual(s);
    // The standard error from the residual variance on 14 df and the Jacobian of the two parameters.
    const sig2 = s / 14;
    const J = DR42.x.map((x) => { const u = (e / x) ** h; const d = 1 + u; return [(100 * h * u) / (e * d * d) * -1, (100 * u * Math.log(e / x)) / (d * d) * -1]; });
    const a = J.reduce((t, r) => t + r[0] * r[0], 0), b = J.reduce((t, r) => t + r[0] * r[1], 0), c = J.reduce((t, r) => t + r[1] * r[1], 0);
    const det = a * c - b * b;
    expect(g.coefficients[0].se?.value).toBeCloseTo(Math.sqrt((sig2 * c) / det), 6);
    expect(g.coefficients[1].se?.value).toBeCloseTo(Math.sqrt((sig2 * a) / det), 6);
  });

  it('writes the fixed parameters into the sheet, the notes, the interpretation and the script', () => {
    const labels = { dr: 'S' };
    const sheet = nonlinearSheet(reply, labels);
    expect(sheet.rows.map((r) => r.label)).not.toContain('Bottom');
    expect(sheet.rows.some((r) => r.label.startsWith('Bottom') && r.cells[0].includes('0'))).toBe(true);
    const notes = nonlinearNotes(g, labels, reply).map((n) => n.text).join('\n');
    expect(notes).toMatch(/Bottom.*fixed|fixed.*Bottom/i);
    expect(interpretationText(nonlinearInterpretation(reply, labels, 'Nonlinear regression', { xLabel: 'X', pooled: false }))).toMatch(/fixed in the Options/);
    const request = nonlinearRequest({ model: 'dr4', xScale: 'conc', constraints: { bottom: { fixed: 0 }, top: { fixed: 100 } } }, 0.95, { xLabel: 'X', series: [{ ...DR42, label: 'S', incomplete: 0 }], empty: [], pooled: false, refusal: null });
    const script = nonlinearRScript(request!, labels, 'T', 'X');
    expect(script).toContain('nls(y ~ (0) + ((100) - (0)) / (1 + (ec50 / x)^hill), data = d, start = list(ec50 = ');
    expect(script).not.toContain('bottom = min(y)');
    expect(script).toContain('# Fixed in the Options: bottom = 0, top = 100');
  });
});

describe('bounds that the fit reaches', () => {
  const reply = read(BOUNDED);
  const g = reply.results[0];
  it('stops Top at 90 and the Hill slope at 1.2, says so, and is the constrained minimum', () => {
    expect(estimate(g, 'Top')).toBeCloseTo(90, 9);
    expect(estimate(g, 'HillSlope')).toBeCloseTo(1.2, 9);
    expect(g.bounds.map((b) => [b.name, b.reached])).toEqual([['Top', 'upper'], ['HillSlope', 'upper']]);
    expect(g.warnings).toHaveLength(2);
    expect(g.warnings[0]).toMatch(/^Top reached its upper bound \(90\)/);
    expect(g.df).toBe(12);
    const b = estimate(g, 'Bottom'), t = estimate(g, 'Top'), e = estimate(g, 'EC50'), h = estimate(g, 'HillSlope');
    const s = ss(b, t, e, h);
    expect(g.sumSq?.value).toBeCloseTo(s, 9);
    // First-order condition at a bound: no feasible step lowers the sum of squares.
    const d = 1e-4;
    for (const [db, dt, de, dh] of [[d, 0, 0, 0], [-d, 0, 0, 0], [0, -d, 0, 0], [0, 0, d, 0], [0, 0, -d, 0], [0, 0, 0, -d], [d, -d, d, -d], [-d, -d, -d, -d]]) expect(ss(b + db, t + dt, e + de, h + dh)).toBeGreaterThanOrEqual(s - 1e-9);
    // The ECx asked for is worked out from the fitted (and the bounded) parameters: EC80 = EC50 * (80 / 20)^(1 / hill).
    expect(g.derived.find((x) => x.name === 'EC80')?.value.value).toBeCloseTo(e * 4 ** (1 / h), 9);
    expect(g.derived.find((x) => x.name.startsWith('Span'))?.value.value).toBeCloseTo(t - b, 9);
  });

  it('shows the bounds and what the fit did with them', () => {
    const sheet = nonlinearSheet(reply, { dr: 'S' });
    expect(sheet.rows.filter((r) => r.label.endsWith('(bounds)')).map((r) => r.label)).toEqual(['Top (bounds)', 'HillSlope (bounds)']);
    const notes = nonlinearNotes(g, { dr: 'S' }, reply).map((n) => n.text).join('\n');
    expect(notes).toContain('reached its upper bound');
  });

  it('writes the port algorithm and the bounds into the script, with a concentration kept above 0', () => {
    const request = nonlinearRequest({ model: 'dr4', xScale: 'conc', ecx: 80, constraints: { top: { upper: 90 }, hill: { lower: 0.5, upper: 1.2 } } }, 0.95, { xLabel: 'X', series: [{ ...DR42, label: 'S', incomplete: 0 }, { ...DR42, id: 'dr2', label: 'S2', incomplete: 0 }], empty: [], pooled: false, refusal: null });
    const script = nonlinearRScript(request!, { dr: 'S', dr2: 'S2' }, 'T', 'X');
    expect(script).toContain('algorithm = "port", lower = c(-Inf, -Inf, 1e-300, 0.5), upper = c(Inf, 90, Inf, 1.2)');
    expect(script).toContain('algorithm = "port", lower = b$lower, upper = b$upper');
    expect(script).toContain('bounds_of <- function(st)');
  });
});

describe('bounds that the fit does not reach', () => {
  const reply = read(BOUNDS_FREE);
  const g = reply.results[0];
  it('leave the fit as it is, with no warning, and the parameters inside their bounds', () => {
    expect(g.warnings).toEqual([]);
    expect(g.bounds.every((b) => b.reached === undefined)).toBe(true);
    expect(g.df).toBe(12);
    const b = estimate(g, 'Bottom'), t = estimate(g, 'Top'), e = estimate(g, 'EC50'), h = estimate(g, 'HillSlope');
    expect(t).toBeLessThan(120);
    expect(h).toBeGreaterThan(0.2);
    expect(h).toBeLessThan(5);
    expect(g.sumSq?.value).toBeCloseTo(ss(b, t, e, h), 9);
    const notes = nonlinearNotes(g, { dr: 'S' }, reply).map((n) => n.text).join('\n');
    expect(notes).toMatch(/bound/);
  });
});

describe('two curves with a parameter fixed', () => {
  const reply = read(FIXED_COMPARED);
  const g = reply.results[0];
  it('are compared by AICc only, never as nested, each fitted with Bottom fixed', () => {
    const c = g.modelComparison;
    if (!c || 'unavailable' in c) throw new Error('no comparison');
    expect(c.fTest).toBeUndefined();
    expect(c.simpler).toBeUndefined();
    expect(c.by).toBe('AICc');
    const four = ss(0, estimate(g, 'Top'), estimate(g, 'EC50'), estimate(g, 'HillSlope'));
    expect(c.models[0].sumSq.value).toBeCloseTo(four, 9);
    const a = (n: number, k: number, s: number) => { const ll = (-n / 2) * (Math.log(2 * Math.PI) + Math.log(s / n) + 1); const aic = -2 * ll + 2 * k; return aic + (2 * k * (k + 1)) / (n - k - 1); };
    expect(c.models[0].aicc.value).toBeCloseTo(a(16, 4, four), 9);
    expect(c.models[1].aicc.value).toBeCloseTo(a(16, 3, c.models[1].sumSq.value), 9);
    expect(c.preferred).toBe(c.models[0].aicc.value <= c.models[1].aicc.value ? 0 : 1);
    const text = interpretationText(nonlinearInterpretation(reply, { dr: 'S' }, 'Nonlinear regression', { xLabel: 'X', pooled: false }));
    expect(text).toContain('are not taken as nested');
  });
});

describe('the settings', () => {
  const base = (): Project => addAnalysis('nl', 'xy', 'nonlinear')(addDataTable('xy', 'xy', { sample: true })(createEmptyProject()));
  const of = (p: Project) => p.analyses?.find((a) => a.id === 'nl');
  const settings = { model: 'dr4' as const, xScale: 'conc' as const, constraints: { bottom: { fixed: 0 }, hill: { lower: 0.5, upper: 2 } } };

  it('are kept in the file and read back; those that do not fit the curve are left out with a note', () => {
    const p = setNonlinearTest('nl', { ...settings, constraints: { ...settings.constraints, bmax: { fixed: 1 } } }, 0.95)(base());
    expect(of(p)?.nonlinear?.constraints).toEqual(settings.constraints);
    const back = parseProjectWithNotes(stringifyProject(p));
    expect(back.notes).toEqual([]);
    expect(of(back.project)?.nonlinear).toEqual(settings);
    const json = JSON.parse(stringifyProject(p)) as { project: { analyses: Array<{ id: string; nonlinear: Record<string, unknown> }> } };
    json.project.analyses.find((a) => a.id === 'nl')!.nonlinear.constraints = { bottom: { fixed: 'zero' }, top: { fixed: 100 }, nothing: { fixed: 1 } };
    const read = parseProjectWithNotes(JSON.stringify(json));
    expect(of(read.project)?.nonlinear?.constraints).toEqual({ top: { fixed: 100 } });
    expect(read.notes.some((n) => n.includes('constraints'))).toBe(true);
  });

  it('make no new undo step when they are the same, and are dropped when there are none', () => {
    const p = setNonlinearTest('nl', settings, 0.95)(base());
    expect(setNonlinearTest('nl', settings, 0.95)(p).analyses).toBe(p.analyses);
    const none = setNonlinearTest('nl', { model: 'dr4', xScale: 'conc' }, 0.95)(p);
    expect(of(none)?.nonlinear).toEqual({ model: 'dr4', xScale: 'conc' });
  });
});
