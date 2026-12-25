import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../defaults';
import type { Project } from '../../types';
import { addAnalysis, addDataTable, setNonlinearTest } from '../../../state/commands';
import { parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { PROFILE_BOUNDED, PROFILE_FREE, PROFILE_LOG, DR42 } from '../__tests__/curveFitReplies';
import { interpretationText } from '../methods';
import { nonlinearRScript } from '../rScript';
import { nonlinearRequest } from './nonlinear';
import { readNonlinearReply } from './nonlinearReply';
import { nonlinearInterpretation, nonlinearNotes, nonlinearSheet } from './nonlinearText';

/**
 * Profile-likelihood intervals of a nonlinear fit (contract 43). R's replies are the fixtures. The limits are checked against the definition: at a limit, the sum of
 * squares with that parameter held there and the others refitted (here by Levenberg-Marquardt, written for the test) is SS_fit (1 + t² / df), that is, the profile
 * t statistic sign(θ - θ̂) sqrt((SS - SS_fit) / s²) equals ±t (df).
 */

const read = (reply: unknown) => {
  const r = readNonlinearReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};

const X = DR42.x, Y = DR42.y;
type P = [number, number, number, number]; // bottom, top, ec50, hill
const curve = ([b, t, e, h]: P, x: number) => b + (t - b) / (1 + (e / x) ** h);
const ss = (p: P) => X.reduce((a, x, i) => a + (Y[i] - curve(p, x)) ** 2, 0);

/** Solves A z = v by Gauss-Jordan elimination with partial pivoting. */
function solve(A: number[][], v: number[]): number[] {
  const k = v.length;
  const M = A.map((row, i) => [...row, v[i]]);
  for (let c = 0; c < k; c++) {
    let p = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < k; r++) if (r !== c) { const f = M[r][c] / M[c][c]; M[r] = M[r].map((e, j) => e - f * M[c][j]); }
  }
  return M.map((row, i) => row[k] / row[i]);
}

/** The least sum of squares with parameter `fix` held at `value`, the others refitted (Levenberg-Marquardt, numeric Jacobian) from `start`. */
function profileSS(fix: number, value: number, start: P): number {
  const free = [0, 1, 2, 3].filter((i) => i !== fix);
  let p = [...start] as P;
  p[fix] = value;
  let lambda = 1e-3;
  let cost = ss(p);
  for (let it = 0; it < 400; it++) {
    const res = X.map((x, i) => Y[i] - curve(p, x));
    const J = X.map((x) => free.map((j) => { const q = [...p] as P; const d = 1e-7 * Math.max(1, Math.abs(p[j])); q[j] += d; return (curve(q, x) - curve(p, x)) / d; }));
    const A = free.map((_, a) => free.map((__, c) => J.reduce((s, row) => s + row[a] * row[c], 0)));
    const g = free.map((_, a) => J.reduce((s, row, i) => s + row[a] * res[i], 0));
    for (;;) {
      const step = solve(A.map((row, a) => row.map((v, c) => (a === c ? v * (1 + lambda) : v))), g);
      const q = [...p] as P;
      free.forEach((j, a) => { q[j] += step[a]; });
      const c2 = ss(q);
      if (Number.isFinite(c2) && c2 < cost) { p = q; cost = c2; lambda = Math.max(lambda / 10, 1e-12); break; }
      lambda *= 10;
      if (lambda > 1e12) return cost;
    }
  }
  return cost;
}

const T975_12 = 2.178812830; // the 0.975 quantile of t with 12 df

/** The parameter rows under the heading of a statistic. */
function under<T extends { label: string; indent?: boolean }>(rows: readonly T[], statistic: string): T[] {
  const after = rows.slice(rows.findIndex((r) => r.label === statistic) + 1);
  const end = after.findIndex((r) => !r.indent);
  return end < 0 ? after : after.slice(0, end);
}

describe('the profile-likelihood intervals of the four-parameter curve', () => {
  const reply = read(PROFILE_FREE);
  const g = reply.results[0];
  const est = g.coefficients.map((c) => c.estimate.value) as P;

  it('echoes the request and holds one interval for each parameter, beside the t intervals', () => {
    expect(reply.options.profile).toBe(true);
    expect(g.profile?.coefficients.map((p) => p.key)).toEqual(['bottom', 'top', 'ec50', 'hill']);
    expect(g.coefficients.length).toBe(4);
    expect(g.df).toBe(12);
  });

  it('has, at each limit, the profile t statistic of ±t(12): the sum of squares with the parameter held there is SS (1 + t²/12)', () => {
    const target = g.sumSq!.value * (1 + T975_12 ** 2 / 12);
    g.profile!.coefficients.forEach((p, k) => {
      for (const limit of p.interval) expect(profileSS(k, limit.value, est)).toBeCloseTo(target, 2);
    });
  });

  it('differs from the t interval where the profile is asymmetric, and brackets the estimate', () => {
    g.profile!.coefficients.forEach((p, k) => {
      expect(p.interval[0].value).toBeLessThan(est[k]);
      expect(p.interval[1].value).toBeGreaterThan(est[k]);
      expect(p.cut).toEqual([]);
    });
    const hill = g.profile!.coefficients[3];
    const t = g.coefficients[3].interval;
    expect(Math.abs(hill.interval[0].value - t[0].value) + Math.abs(hill.interval[1].value - t[1].value)).toBeGreaterThan(1e-4);
  });

  it('agrees with stats::confint of the same nls fit in R (run by hand)', () => {
    const r = [[3.4371922, 6.6898437], [93.6704962, 96.8000908], [0.4743768, 0.5459618], [1.3557009, 1.6161788]];
    g.profile!.coefficients.forEach((p, k) => { expect(p.interval[0].value).toBeCloseTo(r[k][0], 4); expect(p.interval[1].value).toBeCloseTo(r[k][1], 4); });
  });

  it('shows the intervals on the sheet, in the Interpretation and in the Methods', () => {
    const sheet = nonlinearSheet(reply, { dr: 'S' });
    // One group for the statistic: its heading, then a row per parameter.
    const rows = under(sheet.rows, '95% CI (profile)');
    const row = rows[0];
    expect(row?.cells[0]).toMatch(/^3\.4\d* to 6\.69/);
    expect(rows).toHaveLength(4);
    const text = interpretationText(nonlinearInterpretation(reply, { dr: 'S' }, 'Nonlinear regression', { xLabel: 'X', pooled: false }));
    expect(text).toContain('the profile-likelihood 95% intervals are Bottom [3.437');
    expect(text).toContain('profile-likelihood intervals');
    expect(text).toContain('profile.nls');
  });
});

describe('profile intervals of a bounded fit', () => {
  const reply = read(PROFILE_BOUNDED);
  const g = reply.results[0];
  it('end at the bound that stopped the profile, and say so', () => {
    const by = (k: string) => g.profile!.coefficients.find((p) => p.key === k)!;
    expect(by('top').cut).toEqual(['upper']);
    expect(by('top').interval[1].value).toBe(90);
    expect(by('hill').cut).toEqual(['upper']);
    expect(by('hill').interval[1].value).toBe(1.2);
    expect(by('bottom').cut).toEqual([]);
    // confint of the same port fit in R: Top 88.3348 to the bound, EC50 0.3191 to 0.5300, Hill 1.0886 to the bound, Bottom -3.9319 to 7.3629.
    expect(by('top').interval[0].value).toBeCloseTo(88.3347969, 4);
    expect(by('ec50').interval.map((v) => v.value)).toEqual([expect.closeTo(0.3190821, 4), expect.closeTo(0.530037, 4)]);
    expect(by('hill').interval[0].value).toBeCloseTo(1.088617, 4);
    expect(by('bottom').interval.map((v) => v.value)).toEqual([expect.closeTo(-3.9319346, 4), expect.closeTo(7.362902, 4)]);
    const sheet = nonlinearSheet(reply, { dr: 'S' });
    expect(under(sheet.rows, '95% CI (profile)').some((x) => x.cells[0].includes('cut at the upper bound'))).toBe(true);
    expect(nonlinearNotes(g, { dr: 'S' }, reply).map((x) => x.text).join('\n')).toContain('The profile of Top, HillSlope met a bound of the Options');
  });
});

describe('the EC50 of a log10 scale', () => {
  const reply = read(PROFILE_LOG);
  const g = reply.results[0];
  it('has the interval of LogEC50 raised to the power of 10, as confint gives it in R', () => {
    const l = g.profile!.coefficients.find((p) => p.key === 'logec50')!;
    expect(l.interval[0].value).toBeCloseTo(-0.3238766, 4);
    expect(l.interval[1].value).toBeCloseTo(-0.2628377, 4);
    const ec = g.profile!.ec50!;
    expect(ec.interval[0].value).toBeCloseTo(10 ** l.interval[0].value, 12);
    expect(ec.interval[1].value).toBeCloseTo(10 ** l.interval[1].value, 12);
    expect(ec.interval[0].value).toBeCloseTo(0.4743768, 4);
    expect(ec.interval[1].value).toBeCloseTo(0.5459618, 4);
    const sheet = nonlinearSheet(reply, { lg: 'S' });
    expect(under(sheet.rows, '95% CI (profile)')).toHaveLength(5);
  });
});

describe('the request, the script and the settings', () => {
  const input = { xLabel: 'X', series: [{ ...DR42, label: 'S', incomplete: 0 }], empty: [], pooled: false, refusal: null };
  it('asks for the profile only when it is chosen, and writes confint into the script', () => {
    expect(nonlinearRequest({ model: 'dr4', xScale: 'conc', profile: true }, 0.95, input)?.options).toEqual({ level: 0.95, model: 'dr4', xScale: 'conc', profile: true });
    expect(nonlinearRequest({ model: 'dr4', xScale: 'conc' }, 0.95, input)?.options).not.toHaveProperty('profile');
    const on = nonlinearRScript(nonlinearRequest({ model: 'dr4', xScale: 'conc', profile: true }, 0.95, input)!, { dr: 'S' }, 'T', 'X');
    expect(on).toContain('print(confint(m, level = level))');
    const off = nonlinearRScript(nonlinearRequest({ model: 'dr4', xScale: 'conc' }, 0.95, input)!, { dr: 'S' }, 'T', 'X');
    expect(off).not.toContain('confint');
    const log = nonlinearRScript(nonlinearRequest({ model: 'dr4', xScale: 'log10', profile: true }, 0.95, input)!, { dr: 'S' }, 'T', 'X');
    expect(log).toContain('cat("EC50, profile:", 10^confint(m, "logec50", level = level)');
  });

  const base = (): Project => addAnalysis('nl', 'xy', 'nonlinear')(addDataTable('xy', 'xy', { sample: true })(createEmptyProject()));
  const of = (p: Project) => p.analyses?.find((a) => a.id === 'nl');
  it('is kept in the file and read back; a value that is not true or false is dropped with a note', () => {
    const p = setNonlinearTest('nl', { model: 'dr4', xScale: 'conc', profile: true }, 0.95)(base());
    expect(of(p)?.nonlinear).toEqual({ model: 'dr4', xScale: 'conc', profile: true });
    const back = parseProjectWithNotes(stringifyProject(p));
    expect(back.notes).toEqual([]);
    expect(of(back.project)?.nonlinear?.profile).toBe(true);
    const json = JSON.parse(stringifyProject(p)) as { project: { analyses: Array<{ id: string; nonlinear: Record<string, unknown> }> } };
    json.project.analyses.find((a) => a.id === 'nl')!.nonlinear.profile = 'yes';
    const read2 = parseProjectWithNotes(JSON.stringify(json));
    expect(of(read2.project)?.nonlinear?.profile).toBeUndefined();
    expect(read2.notes.some((n) => n.includes('profile'))).toBe(true);
    expect(setNonlinearTest('nl', { model: 'dr4', xScale: 'conc', profile: true }, 0.95)(p).analyses).toBe(p.analyses);
    expect(of(setNonlinearTest('nl', { model: 'dr4', xScale: 'conc', profile: false }, 0.95)(p))?.nonlinear).toEqual({ model: 'dr4', xScale: 'conc' });
  });
});
