import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../defaults';
import type { Project } from '../../types';
import { addAnalysis, addDataTable, setNonlinearTest, setRegressionTest } from '../../../state/commands';
import { parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { CURVE_POWER, DR68, FLAT68, FLAT_POWER, LINE68, LINE_POWER, POLY_POWER } from '../__tests__/weightedFitReplies';
import { interpretationText } from '../methods';
import { comparedCurve, nonlinearRequest } from '../nonlinear/nonlinear';
import { readNonlinearReply } from '../nonlinear/nonlinearReply';
import { nonlinearInterpretation, nonlinearSheet } from '../nonlinear/nonlinearText';
import { comparedModel, normalRegressionTest, regressionRequest } from '../regression';
import { readRegressionReply } from '../regressionReply';
import { regressionInterpretation, regressionNotes, regressionSheet } from '../regressionText';
import { nonlinearRScript, regressionRScript } from '../rScript';
import { variancePowerNotes } from './variancePower';

/**
 * Weights estimated from the data (contract 68): the variance of a point is σ²|fit|^(2θ) and θ is estimated with the fit. The reference numbers are those of
 * nlme (3.1-169, R 4.6.0, Windows, 22 Dec 2026), run on the same points: gls(y ~ x, weights = varPower(form = ~ fitted(.)), method = "ML") for the line and
 * the polynomial, gnls for the curve (both stop at their own tolerance, about 1e-5, so the estimates are compared to 4 or 5 decimals), and the profile of the likelihood of gls with the power fixed (varPower(form = ~ fitted(.), fixed = θ)) for the interval.
 */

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
const input = (s: { id: string; x: number[]; y: number[] }) => ({ xLabel: 'X', series: [{ ...s, label: 'S', incomplete: 0 }], empty: [], pooled: false, refusal: null });

describe('a line with the variance power estimated', () => {
  const reply = lmRead(LINE_POWER);
  const g = reply.results[0];

  it('has the estimates of nlme::gls (maximum likelihood)', () => {
    expect(reply.options.weighting).toBe('power');
    expect(g.variancePower?.theta.value).toBeCloseTo(1.663588, 5);
    expect(g.coefficients[0].estimate.value).toBeCloseTo(-0.1345444, 4);
    expect(g.coefficients[1].estimate.value).toBeCloseTo(2.9938794, 4);
    expect(g.coefficients[0].se.value).toBeCloseTo(0.1765273, 6);
    expect(g.coefficients[1].se.value).toBeCloseTo(0.1272189, 6);
  });

  it('has the likelihood-ratio test of θ = 0 of anova(gls without, gls with varPower)', () => {
    const v = g.variancePower!;
    expect(v.statistic.value).toBeCloseTo(12.68405, 4);
    expect(v.p.value).toBeCloseTo(0.000368787, 6);
    expect(v.converged).toBe(true);
    expect(v.atBound).toBe(false);
  });

  it('has the profile interval where the profile deviance of gls with θ fixed is the 95% point', () => {
    // gls with the power fixed: 2 (l(θ hat) - l(θ)) = 3.840195 at 0.7347 and 3.841372 at 2.8719; the 95% point of chi-squared on 1 df is 3.841459.
    const [lo, hi] = g.variancePower!.interval;
    expect(lo.value).toBeCloseTo(0.7347, 3);
    expect(hi.value).toBeCloseTo(2.8719, 3);
  });

  it('is on the sheet, in the Interpretation, and in the methods', () => {
    const sheet = regressionSheet(reply, { s: 'S' });
    expect(sheet.corner).toContain('weighted');
    const rows = sheet.rows.filter((r) => r.key.startsWith('vp'));
    expect(rows.map((r) => r.label)).toEqual(['Estimated weights', 'Variance power θ (variance ∝ |fit|^(2θ))', 'Interval of θ (profile)', 'χ² of θ = 0 (1 df)', 'P value']);
    expect(rows[1].cells[0]).toBe('1.664');
    expect(rows[1].exact?.[0]).toBe(String(g.variancePower!.theta.value));
    const text = interpretationText(regressionInterpretation(reply, { s: 'S' }, 'Linear regression', 'X', false));
    expect(text).toContain('Estimated weights');
    expect(text).toContain('θ = 1.664');
    expect(text).toContain('statistically significantly over an unweighted fit');
    expect(text).toContain('weighted by an estimated power of the fitted value');
    expect(text).toContain('the standard errors take θ as known');
  });

  it('has no note when it converged', () => {
    expect(regressionNotes(g, { s: 'S' }, { xLabel: 'X' }).filter((n) => n.text.includes('θ'))).toEqual([]);
  });
});

describe('a polynomial with the variance power estimated', () => {
  it('has the θ and the likelihood-ratio statistic of nlme::gls on poly(z, 2, raw = TRUE)', () => {
    const g = lmRead(POLY_POWER).results[0];
    expect(g.variancePower?.theta.value).toBeCloseTo(1.982913, 5);
    expect(g.variancePower?.statistic.value).toBeCloseTo(17.00684, 4);
    expect(g.coefficients).toHaveLength(3);
  });
});

describe('a dose-response curve with the variance power estimated', () => {
  const reply = nlRead(CURVE_POWER);
  const g = reply.results[0];

  it('has the estimates of nlme::gnls', () => {
    expect(g.variancePower?.theta.value).toBeCloseTo(-0.0318488, 5);
    const by = (key: string) => g.coefficients.find((c) => c.name === key)!;
    expect(by('Bottom').estimate.value).toBeCloseTo(5.1155832, 4);
    expect(by('Top').estimate.value).toBeCloseTo(95.1996435, 4);
    expect(by('EC50').estimate.value).toBeCloseTo(0.5091454, 5);
    expect(by('HillSlope').estimate.value).toBeCloseTo(1.4823463, 5);
    expect(by('Bottom').se.value).toBeCloseTo(0.774970, 5);
    expect(g.variancePower?.p.value).toBeGreaterThan(0.8);
  });

  it('is on the sheet and in the Interpretation: θ near 0 means an even spread', () => {
    const sheet = nonlinearSheet(reply, { dr: 'A' });
    expect(sheet.rows.some((r) => r.key === 'vpTheta')).toBe(true);
    const text = interpretationText(nonlinearInterpretation(reply, { dr: 'A' }, 'Nonlinear regression', { xLabel: 'X', pooled: false }));
    expect(text).toContain('about an even spread');
    expect(text).toContain('not statistically significantly over an unweighted fit');
  });
});

describe('points with an even scatter', () => {
  it('say that θ was not found, when the likelihood is flat', () => {
    const reply = lmRead(FLAT_POWER);
    const g = reply.results[0];
    expect(g.variancePower?.converged).toBe(false);
    expect(g.variancePower?.statistic.value).toBeCloseTo(0, 6);
    const notes = regressionNotes(g, { s: 'S' }, { xLabel: 'X' }).map((n) => n.text);
    expect(notes.some((t) => t.includes('did not converge in 60 rounds'))).toBe(true);
    expect(variancePowerNotes('x', 'x', undefined)).toEqual([]);
    expect(FLAT68.x).toHaveLength(10);
  });
});

describe('the settings and the script', () => {
  it('keep power weights, and leave out the comparison of models with them', () => {
    expect(normalRegressionTest({ origin: false, weighting: 'power' })).toEqual({ origin: false, weighting: 'power' });
    expect(comparedModel({ origin: false, weighting: 'power', compareWith: { origin: true } })).toBeUndefined();
    expect(normalRegressionTest({ origin: false, weighting: 'power', compareWith: { origin: true } })).toEqual({ origin: false, weighting: 'power' });
    expect(comparedCurve({ model: 'dr4', weighting: 'power', compareWith: 'dr3' })).toBeUndefined();
    expect(comparedCurve({ model: 'dr4', weighting: '1/y', compareWith: 'dr3' })).toBe('dr3');
    const request = regressionRequest(0.95, input(LINE68), { origin: false, weighting: 'power' });
    expect(request?.options).toEqual({ level: 0.95, weighting: 'power' });
  });

  it('are written in R with nlme: gls for the line and the polynomial, gnls for the curve', () => {
    const line = regressionRScript(regressionRequest(0.95, input(LINE68), { origin: false, weighting: 'power' })!, { s: 'S' }, 'T', 'X');
    expect(line).toContain('nlme::gls(y ~ x, data = d, weights = nlme::varPower(form = ~ fitted(.)), method = "ML")');
    expect(line).toContain('wraw <- abs(fitted(g0))^(-2 * theta)');
    expect(line).toContain('fit <- lm(y ~ x, data = d, weights = w)');
    expect(line).toContain('wg <- (abs(band[, "fit"])^(-2 * theta)) / mean(wraw)');
    const poly = regressionRScript(regressionRequest(0.95, input(LINE68), { origin: false, degree: 2, weighting: 'power' })!, { s: 'S' }, 'T', 'X');
    expect(poly.indexOf('d$z <- ')).toBeLessThan(poly.indexOf('nlme::gls('));
    expect(poly).toContain('nlme::gls(y ~ poly(z, 2, raw = TRUE), data = d');
    const curve = nonlinearRScript(nonlinearRequest({ model: 'dr4', xScale: 'conc', weighting: 'power' }, 0.95, input(DR68))!, { dr: 'A' }, 'T', 'X');
    expect(curve).toContain('nlme::gnls(y ~');
    expect(curve).toContain('attr(m, "theta") <- attr(w, "theta"); m');
    expect(curve).toContain('Weights estimated from the data (contract 68)');
  });

  it('are kept in the project, and a comparison is not kept with them', () => {
    let p: Project = createEmptyProject();
    p = addDataTable('t', 'xy')(p);
    p = addAnalysis('a', 't', 'regression')(p);
    p = setRegressionTest('a', { origin: false, weighting: 'power', compareWith: { origin: true } }, 0.95)(p);
    p = addAnalysis('b', 't', 'nonlinear')(p);
    p = setNonlinearTest('b', { model: 'dr4', xScale: 'conc', weighting: 'power', compareWith: 'dr3' }, 0.95)(p);
    const back = parseProjectWithNotes(stringifyProject(p));
    expect(back.notes).toEqual([]);
    const a = back.project.analyses?.find((x) => x.id === 'a')?.regression;
    const b = back.project.analyses?.find((x) => x.id === 'b')?.nonlinear;
    expect(a?.weighting).toBe('power');
    expect(a?.compareWith).toBeUndefined();
    expect(b?.weighting).toBe('power');
    expect(b?.compareWith).toBeUndefined();
  });
});

