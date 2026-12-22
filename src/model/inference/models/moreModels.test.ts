import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setNonlinearTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { GAUSSIAN57, GAUSSIAN_BOUND57, GAUSSIAN_UNKNOWNS57, GOMPERTZ57, LOGISTIC57, LOGISTIC_DOWN57, LOGISTIC_VS_GOMPERTZ57, POINTS57, SUBSTRATE57, WEIBULL57 } from '../__tests__/contract57Replies';
import { nonlinearParameters, nonlinearRequest, NONLINEAR_INFO } from '../nonlinear/nonlinear';
import { readNonlinearReply } from '../nonlinear/nonlinearReply';
import { nonlinearRScript } from '../rScript';

const readNl = (reply: unknown) => {
  const r = readNonlinearReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const est = (reply: unknown) => {
  const r = readNl(reply);
  const keys = nonlinearParameters(r.options.model, 'conc').map((p) => p.key).filter((k) => !(r.results[0].fixed ?? []).some((f) => f.name === NONLINEAR_NAMES[k]));
  return Object.fromEntries(r.results[0].coefficients.map((c, i) => [keys[i], c]));
};
const NONLINEAR_NAMES: Record<string, string> = { sdev: 'SD' };
const input = (k: keyof typeof POINTS57) => ({ series: [{ id: 's', label: 's', incomplete: 0, x: POINTS57[k].x, y: POINTS57[k].y }], empty: [] as string[], xLabel: 'X', pooled: false, refusal: null });

describe('the new curves read from R', () => {
  // Each against nls run by hand from the true values as the start (the same minimum).
  it('logistic: 100.27083, 12.03087, 2.50109, and a negative scale for a falling curve', () => {
    const e = est(LOGISTIC57);
    expect(e.asym.estimate.value).toBeCloseTo(100.27083, 4);
    expect(e.xmid.estimate.value).toBeCloseTo(12.03087, 4);
    expect(e.scal.estimate.value).toBeCloseTo(2.50109, 4);
    expect(e.scal.se.value).toBeCloseTo(0.07818, 4);
    const d = est(LOGISTIC_DOWN57);
    expect(d.scal.estimate.value).toBeCloseTo(-2.55243, 4);
    expect(d.asym.estimate.value).toBeCloseTo(100.72178, 4);
  });
  it('Gompertz: 80.209785, 0.349682, 10.039996', () => {
    const e = est(GOMPERTZ57);
    expect(e.asym.estimate.value).toBeCloseTo(80.209785, 4);
    expect(e.k.estimate.value).toBeCloseTo(0.349682, 5);
    expect(e.xi.estimate.value).toBeCloseTo(10.039996, 4);
  });
  it('Gaussian peak: 50.22157, 14.01134, 3.98272, with its FWHM from the delta method', () => {
    const g = readNl(GAUSSIAN57).results[0];
    const e = est(GAUSSIAN57);
    expect(e.amp.estimate.value).toBeCloseTo(50.22157, 4);
    expect(e.mu.estimate.value).toBeCloseTo(14.01134, 4);
    expect(e.sdev.estimate.value).toBeCloseTo(3.98272, 4);
    const fwhm = g.derived.find((d) => d.name.startsWith('FWHM'))!;
    expect(fwhm.value.value).toBeCloseTo(2 * Math.sqrt(2 * Math.log(2)) * 3.98272, 3);
    // SE = 2 sqrt(2 ln 2) SE(SD) = 2.354820 * 0.03797.
    expect(fwhm.interval![1].value - fwhm.value.value).toBeGreaterThan(0);
  });
  it('substrate inhibition: 118.3479, 3.879949, 41.29812, and the optimum X is sqrt(Km Ki)', () => {
    const g = readNl(SUBSTRATE57).results[0];
    const e = est(SUBSTRATE57);
    expect(e.vmax.estimate.value).toBeCloseTo(118.3479, 3);
    expect(e.km.estimate.value).toBeCloseTo(3.879949, 5);
    expect(e.ki.estimate.value).toBeCloseTo(41.29812, 4);
    expect(g.derived.find((d) => d.name.startsWith('Optimum X'))!.value.value).toBeCloseTo(Math.sqrt(3.879949 * 41.29812), 4);
  });
  it('Weibull growth: 99.96463, 89.22176, -3.18065, 1.90916', () => {
    const e = est(WEIBULL57);
    expect(e.asym.estimate.value).toBeCloseTo(99.96463, 4);
    expect(e.drop.estimate.value).toBeCloseTo(89.22176, 4);
    expect(e.lrc.estimate.value).toBeCloseTo(-3.18065, 4);
    expect(e.pwr.estimate.value).toBeCloseTo(1.90916, 4);
  });
  it('refuses unknowns on a curve that is not monotone, compares two curves by AICc, and fixes a parameter', () => {
    expect(readNl(GAUSSIAN_UNKNOWNS57).results[0].unknowns!.unavailable).toMatch(/not monotone/);
    const c = readNl(LOGISTIC_VS_GOMPERTZ57).results[0].modelComparison;
    expect(c).toBeDefined();
    expect(JSON.stringify(LOGISTIC_VS_GOMPERTZ57)).toContain('"by":"AICc"');
    const fixed = readNl(GAUSSIAN_BOUND57).results[0];
    expect(fixed.coefficients.map((k) => k.name)).toEqual(['Amplitude', 'Mean']);
  });
});

describe('the curves in the app', () => {
  it('have a label, an equation and the parameters the server names', () => {
    for (const model of ['logistic', 'gompertz', 'gaussian', 'substrate', 'weibull'] as const) {
      expect(NONLINEAR_INFO[model].equation).toMatch(/^Y = /);
      expect(NONLINEAR_INFO[model].doseResponse).toBe(false);
    }
    expect(nonlinearParameters('weibull', 'conc').map((p) => p.key)).toEqual(['asym', 'drop', 'lrc', 'pwr']);
    expect(nonlinearParameters('gaussian', 'conc').map((p) => p.key)).toEqual(['amp', 'mu', 'sdev']);
  });
  it('are sent without the scale and kept in the project, with a note for a curve that is not known', () => {
    expect(nonlinearRequest({ model: 'gompertz', xScale: 'log10' }, 0.95, input('gompertz'))!.options).toEqual({ level: 0.95, model: 'gompertz', xScale: 'conc' });
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const a = setNonlinearTest('n', { model: 'substrate', xScale: 'conc' }, 0.95)(addAnalysis('n', 'xy', 'nonlinear')(xy));
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'n')?.nonlinear?.model).toBe('substrate');
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; nonlinear: { model: string } }> } };
    raw.project.analyses.find((x) => x.id === 'n')!.nonlinear.model = 'sigmoid';
    expect(parseProjectWithNotes(JSON.stringify(raw)).notes.join(' ')).toMatch(/model/);
  });
  it('are written as an nls script in base R with a start taken from the data', () => {
    const s = (m: 'logistic' | 'gompertz' | 'gaussian' | 'substrate' | 'weibull', k: keyof typeof POINTS57) => nonlinearRScript(nonlinearRequest({ model: m, xScale: 'conc' }, 0.95, input(k))!, { s: 'S' }, 'T', 'X');
    expect(s('logistic', 'logistic')).toContain('asym / (1 + exp((xmid - x) / scal))');
    expect(s('gompertz', 'gompertz')).toContain('asym * exp(-exp(-k * (x - xi)))');
    expect(s('gaussian', 'gaussian')).toContain('amp * exp(-(x - mu)^2 / (2 * sdev^2))');
    expect(s('substrate', 'substrate')).toContain('subset(d, x >= 0)');
    expect(s('weibull', 'weibull')).toContain('asym - drop * exp(-exp(lrc) * x^pwr)');
  });
});
