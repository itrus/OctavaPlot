import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setNonlinearTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { DATA74, SINGLE74, TWOPHASE74, TWOSITE74, TWOSITE_WEIGHTED74 } from '../__tests__/curveFitReplies';
import { nonlinearParameters, nonlinearRequest, NONLINEAR_INFO } from '../nonlinear/nonlinear';
import { readNonlinearReply } from '../nonlinear/nonlinearReply';
import { nonlinearRScript } from '../rScript';

const readNl = (reply: unknown) => {
  const r = readNonlinearReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const input = (x: number[], y: number[]) => ({ series: [{ id: 's', label: 's', incomplete: 0, x, y }], empty: [] as string[], xLabel: 'X', pooled: false, refusal: null });
const derived = (reply: unknown, start: string) => readNl(reply).results[0].derived.find((d) => d.name.startsWith(start))!;

describe('the two-phase decay and the two-site binding curve read from R', () => {
  // Each against nls run by hand (the same data, the start near the true values): the same minimum, the delta method by hand with the covariance matrix of the fit.
  it('two-phase decay: the five parameters, with the residual SE 0.04948628 on 17 df', () => {
    const g = readNl(TWOPHASE74).results[0];
    const want = [2.0016708, 5.9967733, 4.0215167, 0.15071465, 1.5152054];
    const ses = [0.04526041, 0.09296641, 0.07118308, 0.0068528, 0.04110382];
    g.coefficients.forEach((c, i) => {
      expect(c.estimate.value).toBeCloseTo(want[i], 5);
      expect(c.se.value).toBeCloseTo(ses[i], 6);
    });
    expect(g.coefficients.map((c) => c.name)).toEqual(['Plateau', 'Span fast', 'Span slow', 'K slow', 'K fast - K slow']);
    expect(g.df).toBe(17);
    expect(g.sigma!.value).toBeCloseTo(0.04948628, 7);
    expect(g.sumSq!.value).toBeCloseTo(0.04163117, 7);
    expect(g.coefficients[4].estimate.value).toBeGreaterThan(0);
  });
  it('two-phase decay: the fast rate, the half-lives and the percent fast', () => {
    expect(derived(TWOPHASE74, 'K fast').value.value).toBeCloseTo(1.66592, 5);
    expect(derived(TWOPHASE74, 'Half-life fast').value.value).toBeCloseTo(0.4160747, 5);
    expect(derived(TWOPHASE74, 'Half-life slow').value.value).toBeCloseTo(4.5990698, 5);
    expect(derived(TWOPHASE74, 'Percent fast').value.value).toBeCloseTo(59.858252, 4);
    // The SE of K fast = K slow + dK by the covariance matrix: sqrt(g' V g) with g = (0, 0, 0, 1, 1) is 0.045251922.
    const k = derived(TWOPHASE74, 'K fast');
    const half = (k.interval![1].value - k.interval![0].value) / 2;
    expect(half / 2.109815578).toBeCloseTo(0.045251922, 5);
  });
  it('two-site binding: the four parameters, Kd2 and the total Bmax', () => {
    const g = readNl(TWOSITE74).results[0];
    const want = [39.603357, 0.48734197, 60.335563, 19.631605];
    const ses = [1.3085977, 0.03484586, 1.1646959, 1.2402793];
    g.coefficients.forEach((c, i) => {
      expect(c.estimate.value).toBeCloseTo(want[i], 4);
      expect(c.se.value).toBeCloseTo(ses[i], 4);
    });
    expect(g.df).toBe(9);
    expect(g.sumSq!.value).toBeCloseTo(2.75779025, 5);
    expect(derived(TWOSITE74, 'Kd2').value.value).toBeCloseTo(20.118947, 4);
    expect(derived(TWOSITE74, 'Total Bmax').value.value).toBeCloseTo(99.93892, 4);
  });
  it('two-site binding weighted by 1/Y^2 still fits and keeps the sites in order', () => {
    const g = readNl(TWOSITE_WEIGHTED74).results[0];
    expect(g.coefficients).toHaveLength(4);
    expect(g.coefficients[3].estimate.value).toBeGreaterThan(0);
  });
  it('says so when one phase is enough: no fit, with the reason from nls', () => {
    const g = readNl(SINGLE74).results[0];
    expect(g.coefficients).toHaveLength(0);
    expect(g.unavailable).toMatch(/did not converge/);
  });
});

describe('the curves in the app', () => {
  it('have a label, an equation and the parameters the server names', () => {
    for (const model of ['twoPhase', 'twoSite'] as const) {
      expect(NONLINEAR_INFO[model].equation).toMatch(/^Y = /);
      expect(NONLINEAR_INFO[model].doseResponse).toBe(false);
    }
    expect(nonlinearParameters('twoPhase', 'conc').map((p) => p.key)).toEqual(['plateau', 'afast', 'aslow', 'kslow', 'dk']);
    expect(nonlinearParameters('twoSite', 'conc').map((p) => p.key)).toEqual(['bmax1', 'kd1', 'bmax2', 'dkd']);
  });
  it('are sent, kept in the project, and read back', () => {
    expect(nonlinearRequest({ model: 'twoSite', xScale: 'log10' }, 0.95, input(DATA74.ts, DATA74.ty))!.options).toEqual({ level: 0.95, model: 'twoSite', xScale: 'conc' });
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const a = setNonlinearTest('n', { model: 'twoPhase', xScale: 'conc' }, 0.95)(addAnalysis('n', 'xy', 'nonlinear')(xy));
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'n')?.nonlinear?.model).toBe('twoPhase');
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; nonlinear: { model: string } }> } };
    raw.project.analyses.find((x) => x.id === 'n')!.nonlinear.model = 'threePhase';
    expect(parseProjectWithNotes(JSON.stringify(raw)).notes.join(' ')).toMatch(/model/);
  });
  it('are written as an nls script in base R with the same start and the derived values', () => {
    const tp = nonlinearRScript(nonlinearRequest({ model: 'twoPhase', xScale: 'conc' }, 0.95, input(DATA74.xs, DATA74.tp))!, { s: 'S' }, 'T', 'X');
    expect(tp).toContain('plateau + afast * exp(-(kslow + dk) * x) + aslow * exp(-kslow * x)');
    expect(tp).toContain('dk = 9 / diff(range(x))');
    expect(tp).toContain('percent fast');
    const ts = nonlinearRScript(nonlinearRequest({ model: 'twoSite', xScale: 'conc' }, 0.95, input(DATA74.ts, DATA74.ty))!, { s: 'S' }, 'T', 'X');
    expect(ts).toContain('bmax1 * x / (kd1 + x) + bmax2 * x / (kd1 + dkd + x)');
    expect(ts).toContain('subset(d, x >= 0)');
    expect(ts).toContain('Kd2:');
  });
});
