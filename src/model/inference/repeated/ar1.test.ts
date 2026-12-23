import { describe, expect, it } from 'vitest';
import { AR1_88, AR1_88_INPUT } from '../__tests__/repeatedReplies';
import { interpretationText } from '../methods';
import { repeatedRScript } from '../rScript';
import { repeatedRequest, type RepeatedInput } from './repeated';
import { readRepeatedReply } from './repeatedReply';
import { repeatedInterpretation, repeatedSheet } from './repeatedText';
import { repeatedSummary } from '../summary/modelsSummary';

/** The mixed model of repeated measures with AR(1) errors (contract 88). The reference numbers are those of an independent R run: the restricted and the ordinary likelihood of the AR(1) model written out by hand per subject and maximised over phi with optimize(). */

const read = (raw: unknown) => {
  const r = readRepeatedReply(raw);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { t1: 'Visit 1', t2: 'Visit 2', t3: 'Visit 3', t4: 'Visit 4' };
const input: RepeatedInput = { conditions: AR1_88_INPUT.map((c) => ({ id: c.id, label: labels[c.id as keyof typeof labels], values: c.values })), subjects: 8, notes: [], refusal: null };

describe('the request', () => {
  it('asks for AR(1) only of the mixed model, and says nothing of it otherwise', () => {
    expect(repeatedRequest({ procedure: 'rm_mixed', postHoc: 'pairwise', correlation: 'ar1' }, 0.95, input)?.options).toEqual({ level: 0.95, postHoc: 'pairwise', correlation: 'ar1' });
    expect(repeatedRequest({ procedure: 'rm_mixed', postHoc: 'pairwise' }, 0.95, input)?.options).toEqual({ level: 0.95, postHoc: 'pairwise' });
    expect(repeatedRequest({ procedure: 'rm_anova', postHoc: 'none', correlation: 'ar1' }, 0.95, input)?.options).toEqual({ level: 0.95, postHoc: 'none' });
  });
});

describe('the reply', () => {
  const reply = read(AR1_88);
  const g = reply.results[0];
  it('has the correlation, the likelihood and the means of the hand-written AR(1) model (phi 0.9675, REML log-likelihood -27.00526)', () => {
    expect(reply.options.correlation).toBe('ar1');
    expect(g.model).toBeUndefined();
    const a = g.ar1!;
    expect(a.phi.value).toBeCloseTo(0.96749, 4);
    expect(a.sigma.value).toBeCloseTo(1.5945, 3);
    expect(a.models[0].logLik.value).toBeCloseTo(-27.00526, 5);
    expect(a.reml.value).toBeCloseTo(54.01052, 5);
    expect(a.phiInterval[0].value).toBeLessThan(a.phi.value);
    expect(a.phiInterval[1].value).toBeGreaterThan(a.phi.value);
    const means = g.groups.map((x) => x.modelMean!);
    [10.7, 11.6156, 12.1808, 13.6505].forEach((m, i) => expect(means[i].value.value).toBeCloseTo(m, 3));
    [0.56376, 0.56509, 0.5651, 0.56635].forEach((s, i) => expect(means[i].se.value).toBeCloseTo(s, 3));
    expect(means[0].df.value).toBe(25);   // N - k = 29 - 4
  });
  it('tests the means by the likelihood-ratio test by ML (chi-squared 48.75816 on 3 df, by hand)', () => {
    const t = g.test;
    if (t.unavailable !== undefined) throw new Error('no test');
    expect(t.statistic?.value.value).toBeCloseTo(48.75816, 4);
    expect(t.statistic?.df[0].value).toBe(3);
    expect(t.p.value).toBeLessThan(1e-9);
  });
  it('compares AR(1), compound symmetry and independent errors by AIC, and tests phi = 0 (independent: log-likelihood -51.164829, chi-squared 48.31914, by hand)', () => {
    const a = g.ar1!;
    expect(a.models.map((m) => m.name)).toEqual(['AR(1) errors', 'Compound symmetry', 'Independent errors']);
    expect(a.models[0].aic.value).toBeCloseTo(66.01052, 4);
    expect(a.models[2].logLik.value).toBeCloseTo(-51.164829, 5);
    expect(a.models[2].aic.value).toBeCloseTo(112.32966, 4);
    expect(Math.min(...a.models.map((m) => m.deltaAic.value))).toBe(0);
    expect(a.phiTest?.chiSquare.value).toBeCloseTo(48.31914, 4);
    expect(a.phiTest?.df).toBe(1);
  });
  it('has Wald pairs, Holm-adjusted, on N - k df', () => {
    expect(g.pairwise).toHaveLength(6);
    expect(g.pairwise?.[0].df?.value).toBe(25);
    for (const p of g.pairwise ?? []) expect(p.p!.adjusted!.value).toBeGreaterThanOrEqual(p.p!.raw.value);
  });
  it('is a part of the sheet, a few sentences of the interpretation and a line of the summary', () => {
    const sheet = repeatedSheet(reply, labels, 'four', 4);
    expect(sheet.rows.find((r) => r.key === 'phi')?.cells[4]).toBe('0.9675');
    expect(sheet.rows.find((r) => r.key === 'aic2')?.label).toBe('AIC, independent errors (REML)');
    expect(sheet.rows.some((r) => r.key === 'sds')).toBe(false);
    const text = interpretationText(repeatedInterpretation(reply, labels, 'Mixed-effects model', 4));
    expect(text).toContain('phi = 0.9675');
    expect(text).toContain('A likelihood-ratio test of phi = 0');
    expect(text).toContain('the best correlation structure is "Compound symmetry"');
    expect(text).toContain('linear model with AR(1) errors');
    expect(text).toContain('likelihood-ratio test');
    expect(text).not.toContain('Kenward-Roger');
    expect(repeatedSummary(reply, labels, 4).analysed).toContain('a mixed-effects model with AR(1) errors');
  });
});

describe('the R script', () => {
  it('fits nlme::gls with corAR1 on the visit, the ML test and Wald contrasts, as the server', () => {
    const script = repeatedRScript(repeatedRequest({ procedure: 'rm_mixed', postHoc: 'pairwise', correlation: 'ar1' }, 0.95, input)!, labels, 'Visits');
    expect(script).toContain('library(nlme)');
    expect(script).toContain('ar <- function() corAR1(form = ~ visit | subject)');
    expect(script).toContain('method = "ML"');
    expect(script).toContain('df <- nrow(d) - k');
    expect(script).toContain('out$p.holm <- p.adjust(out$p, "holm")');
    expect(script).not.toContain('lmer');
    expect(repeatedRScript(repeatedRequest({ procedure: 'rm_mixed', postHoc: 'none' }, 0.95, input)!, labels, 'Visits')).toContain('lmer');
  });
});
