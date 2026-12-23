import { describe, expect, it } from 'vitest';
import { NLMIXED_93_BAD, NLMIXED_93_BOTH, NLMIXED_93_EC50, NLMIXED_93_SERIES, NLMIXED_93_TOP, NLMIXED_93_TWO } from '../__tests__/nlmixedReplies';
import { interpretationText } from '../methods';
import type { NonlinearInput } from '../nonlinear/nonlinear';
import { defaultRandom, nlMixedRequest, normalRandom } from './nlmixed';
import { readNlMixedReply } from './nlmixedReply';
import { nlMixedInterpretation, nlMixedNotes, nlMixedSheet, nlMixedTables } from './nlmixedText';
import { nlMixedRScript } from './nlmixedScript';

/**
 * The nonlinear mixed-effects model (contract 93). Six subjects (series), a four-parameter dose-response curve (X = log10 of the dose), the Top random. The reference is an independent run in base R: the
 * exact Gaussian marginal likelihood (Top enters the curve linearly, so the integral over the random effect is a normal one), maximised with optim: Bottom 4.500149, Top 95.5453, LogEC50 -6.512538,
 * Hill slope 1.175796, SD of Top 12.62718, residual SD 2.678306, log-likelihood -246.1936, AIC 504.3871; standard errors 0.8047, 5.188, 0.01341, 0.03954. nlme (the server) is a linearisation of that
 * likelihood and agrees with it in three digits of the estimates and 3e-4 of the log-likelihood; its standard errors are up to 4% larger (0.8248, 5.2994, 0.01367, 0.04091). The likelihood-ratio test of
 * the random effect against one curve for all the points is 203.906 on 1 df (nlme's own fits, not hand-checked).
 */

const read = (raw: unknown) => {
  const r = readNlMixedReply(raw);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = Object.fromEntries(NLMIXED_93_SERIES.map((s) => [s.id, `Subject ${s.id}`]));
const input: NonlinearInput = { series: NLMIXED_93_SERIES.map((s) => ({ ...s, label: labels[s.id] })), xLabel: 'Log dose', empty: [], notes: [], refusal: null } as unknown as NonlinearInput;
const close = (a: number, b: number, digits: number) => expect(Math.abs(a - b)).toBeLessThan(10 ** -digits);

describe('the request', () => {
  const test = { model: 'dr4' as const, xScale: 'log10' as const, mixed: { random: ['top'] } };
  it('sends the curve, the scale and the random parameters, each series a subject', () => {
    const q = nlMixedRequest(test, 0.95, input);
    expect(q?.procedure).toBe('nonlinear_mixed');
    expect(q?.options).toEqual({ level: 0.95, model: 'dr4', xScale: 'log10', random: ['top'] });
    expect(q?.input.series).toHaveLength(6);
  });
  it('is not made without the mixed setting or for a refused table', () => {
    expect(nlMixedRequest({ model: 'dr4', xScale: 'log10' }, 0.95, input)).toBeNull();
    expect(nlMixedRequest(test, 0.95, { ...input, refusal: 'no' })).toBeNull();
  });
  it('keeps the parameters of the curve on its scale, in its order, and falls back to the location parameter', () => {
    expect(normalRandom(['top', 'bottom', 'top', 'nope'], 'dr4', 'log10')).toEqual(['bottom', 'top']);
    expect(normalRandom(['ec50'], 'dr4', 'log10')).toEqual(['logec50']);
    expect(normalRandom(undefined, 'dr4', 'conc')).toEqual(['ec50']);
    expect(defaultRandom('dr4', 'log10')).toBe('logec50');
    expect(defaultRandom('expDecay', 'conc')).toBe('k');
    expect(defaultRandom('hyperbola', 'log10')).toBe('kd');
  });
});

describe('the reply with a random Top', () => {
  const reply = read(NLMIXED_93_TOP);
  const g = reply.results[0];
  const fixed = (k: string) => g.fixed.find((f) => f.key === k)!;
  it('agrees with the exact likelihood in about three significant digits, its log-likelihood in 3e-4', () => {
    expect(g.n).toBe(96);
    expect(g.subjects).toBe(6);
    close(fixed('bottom').estimate.value, 4.500149, 2);
    close(fixed('top').estimate.value, 95.5453, 1);
    close(fixed('logec50').estimate.value, -6.512538, 3);
    close(fixed('hill').estimate.value, 1.175796, 3);
    close(g.random[0].sd.value, 12.62718, 1);
    close(g.sigma!.value, 2.678306, 3);
    close(g.logLik!.value, -246.1936, 3);
    close(g.aic!.value, 504.3871, 2);
  });
  it('has the standard errors of nlme, up to 4% above the exact ones', () => {
    for (const [k, exact] of [['bottom', 0.8047], ['top', 5.188], ['logec50', 0.01341], ['hill', 0.03954]] as const) {
      const se = fixed(k).se.value;
      expect(se).toBeGreaterThanOrEqual(exact);
      expect(se).toBeLessThan(exact * 1.05);
    }
  });
  it('tests the random effect against one curve for all the points', () => {
    close(g.pooled!.test.statistic.value, 203.906, 1);
    expect(g.pooled!.test.df).toBe(1);
    expect(g.pooled!.test.p.value).toBeLessThan(1e-10);
  });
  it('has the parameters of each subject', () => {
    expect(g.subjectEstimates).toHaveLength(6);
    const tops = g.subjectEstimates.map((s) => s.estimates.top.value);
    expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(1);
    const bottoms = g.subjectEstimates.map((s) => s.estimates.bottom.value);
    expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThan(1e-6);
  });
  it('gives a sheet, a Subjects tab and the interpretation that cites nlme', () => {
    const sheet = nlMixedSheet(reply, 'four', 4);
    expect(sheet.rows.find((r) => r.key === 'f1')?.label).toBe('Top (average)');
    expect(sheet.rows.find((r) => r.key === 'r0')?.label).toBe('SD of Top between subjects');
    expect(sheet.rows.find((r) => r.key === 'lrt')?.label).toContain('Likelihood-ratio test of the random effects');
    const tables = nlMixedTables(reply, labels, 4);
    expect(tables[0].label).toBe('Subjects');
    expect(tables[0].sheet.rows).toHaveLength(6);
    const text = interpretationText(nlMixedInterpretation(reply, labels, 'Nonlinear mixed-effects model', 4));
    expect(text).toContain('nlme');
    expect(nlMixedNotes(g).filter((n) => n.text.includes('not needed'))).toHaveLength(0);
  });
  it('writes a script that fits the same model', () => {
    const q = nlMixedRequest({ model: 'dr4', xScale: 'log10', mixed: { random: ['top'] } }, 0.95, input)!;
    const script = nlMixedRScript(q, labels, 'Dose response');
    expect(script).toContain('library(nlme)');
    expect(script).toContain('fit0 <- nls(y ~ bottom + (top - bottom) / (1 + 10^((logec50 - x) * hill))');
    expect(script).toContain('random = pdDiag(top ~ 1), groups = ~ subject');
    expect(script).toContain('method = "ML"');
    expect(script).toContain('pchisq(chi, 1, lower.tail = FALSE)');
  });
});

describe('other random effects', () => {
  it('a random LogEC50 gives a position SD', () => {
    const g = read(NLMIXED_93_EC50).results[0];
    expect(g.random.map((x) => x.key)).toEqual(['logec50']);
    expect(g.random[0].sd.value).toBeGreaterThan(0.05);
  });
  it('two random parameters give two SDs, and a boundary SD is noted', () => {
    const g = read(NLMIXED_93_BOTH).results[0];
    expect(g.random.map((x) => x.key)).toEqual(['bottom', 'top']);
    expect(nlMixedNotes(g).some((n) => n.text.includes('about 0'))).toBe(true);
  });
});

describe('refusals', () => {
  it('two series are too few subjects', () => {
    const g = read(NLMIXED_93_TWO).results[0];
    expect(g.unavailableCode).toBe('too_few_subjects');
    expect(nlMixedNotes(g)[0].text).toContain('at least 3 series');
  });
  it('a random parameter that is not on the curve is refused by the request', () => {
    expect(readNlMixedReply(NLMIXED_93_BAD).ok).toBe(false);
  });
});
