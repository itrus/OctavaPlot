import { describe, expect, it } from 'vitest';
import { GLMM_92_BINOMIAL, GLMM_92_DATA, GLMM_92_NOT_BINARY, GLMM_92_NOT_COUNT, GLMM_92_POISSON, GLMM_92_SEPARATION, GLMM_92_TWO } from '../__tests__/glmmReplies';
import { interpretationText } from '../methods';
import { repeatedRScript } from '../rScript';
import { repeatedNotes, repeatedInterpretation, repeatedSheet } from './repeatedText';
import { repeatedRequest, type RepeatedInput } from './repeated';
import { readRepeatedReply } from './repeatedReply';
import { repeatedSummary } from '../summary/modelsSummary';

/**
 * The generalised mixed model of repeated measures (contract 92). The reference numbers are those of an independent R run in base R: the marginal likelihood of the random-intercept model written out
 * with 80-point Gauss-Hermite quadrature (nodes from the eigenvalues of the Jacobi matrix) and maximised with optim (BFGS, reltol 1e-14), the standard errors from its Hessian. The 0/1 outcomes of 30 subjects under
 * 3 conditions (3 values missing): B -0.28052, 0.3038559, 1.481028 (SE 0.4889402, 0.4910256, 0.589307), SD of the subjects 1.248219, log-likelihood -54.13657 against -57.95919 with one common mean (chi-squared 7.64525), B minus
 * A 0.5843758 (SE 0.6167748). The counts: B 0.4862313, 1.007634, 1.241485 (SE 0.179666, 0.1593074, 0.152257), SD 0.6261518, log-likelihood -176.6533 against -188.7558 (chi-squared 24.2049), B minus A 0.5214023 (SE 0.168225).
 */

const read = (raw: unknown) => {
  const r = readRepeatedReply(raw);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { A: 'Week 1', B: 'Week 2', C: 'Week 3' };
const input = (values: Array<Array<number | null>>, ids = ['A', 'B', 'C']): RepeatedInput => ({ conditions: ids.map((id, j) => ({ id, label: labels[id as keyof typeof labels], values: values[j] })), subjects: 30, notes: [], refusal: null });

describe('the request', () => {
  it('asks for a family only of the mixed model, and not together with AR(1)', () => {
    const i = input(GLMM_92_DATA.bin);
    expect(repeatedRequest({ procedure: 'rm_mixed', postHoc: 'pairwise', family: 'binomial' }, 0.95, i)?.options).toEqual({ level: 0.95, postHoc: 'pairwise', family: 'binomial' });
    expect(repeatedRequest({ procedure: 'rm_mixed', postHoc: 'pairwise', family: 'poisson', correlation: 'ar1' }, 0.95, i)?.options).toEqual({ level: 0.95, postHoc: 'pairwise', family: 'poisson' });
    expect(repeatedRequest({ procedure: 'rm_anova', postHoc: 'none', family: 'binomial' }, 0.95, i)?.options).toEqual({ level: 0.95, postHoc: 'none' });
    expect(repeatedRequest({ procedure: 'rm_mixed', postHoc: 'none' }, 0.95, i)?.options).toEqual({ level: 0.95, postHoc: 'none' });
  });
});

describe('the logistic reply', () => {
  const reply = read(GLMM_92_BINOMIAL);
  const g = reply.results[0];
  it('has the means, the SD of the subjects and the likelihood of the hand-written quadrature', () => {
    expect(reply.options.family).toBe('binomial');
    expect(g.model).toBeUndefined();
    const m = g.glmm!;
    expect(m.link).toBe('logit');
    expect(m.nAGQ).toBe(20);
    expect(m.means.map((x) => x.estimate.value)).toEqual([expect.closeTo(-0.28052, 4), expect.closeTo(0.3038559, 4), expect.closeTo(1.481028, 4)]);
    expect(m.means.map((x) => x.se.value)).toEqual([expect.closeTo(0.4889402, 4), expect.closeTo(0.4910256, 4), expect.closeTo(0.589307, 4)]);
    expect(m.sdSubjects.value).toBeCloseTo(1.248219, 4);
    expect(m.logLik.value).toBeCloseTo(-54.13657, 4);
    expect(m.aic.value).toBeCloseTo(-2 * -54.13657 + 2 * 4, 3);
    expect(m.singular).toBe(false);
  });
  it('has the probability of each condition, the median odds ratio and the latent ICC', () => {
    const m = g.glmm!;
    expect(m.means[0].response.value.value).toBeCloseTo(1 / (1 + Math.exp(0.28052)), 5);
    expect(m.means[2].response.interval[1].value).toBeCloseTo(1 / (1 + Math.exp(-(1.481028 + 1.959964 * 0.589307))), 4);
    expect(m.medianRatio.value.toFixed(4)).toBe(Math.exp(Math.sqrt(2 * 1.248219 ** 2) * 0.6744898).toFixed(4));
    expect(m.icc!.value).toBeCloseTo(1.248219 ** 2 / (1.248219 ** 2 + Math.PI ** 2 / 3), 4);
  });
  it('tests the conditions by the likelihood ratio (chi-squared 7.64525 on 2 df, by hand)', () => {
    expect(g.test.unavailable).toBeUndefined();
    if (g.test.unavailable !== undefined) return;
    expect(g.test.statistic?.name).toBe('chi-squared');
    expect(g.test.statistic?.value.value).toBeCloseTo(7.64525, 4);
    expect(g.test.statistic?.df[0].value).toBe(2);
    expect(g.test.p.value).toBeCloseTo(0.02187, 4);
  });
  it('has Wald z pairs, Holm-adjusted, on the link scale (B minus A 0.5843758, SE 0.6167748, by hand)', () => {
    const p = g.pairwise!;
    expect(p).toHaveLength(3);
    expect(p[0].estimate!.value).toBeCloseTo(0.5843758, 4);
    expect(p[0].se!.value).toBeCloseTo(0.6167748, 4);
    expect(p[0].statistic!.value).toBeCloseTo(0.5843758 / 0.6167748, 4);
    expect(p[0].df).toBeUndefined();
    for (const x of p) expect(x.p!.adjusted!.value).toBeGreaterThanOrEqual(x.p!.raw.value);
  });
  it('has no pairs for two conditions', () => {
    expect(read(GLMM_92_TWO).results[0].pairwise).toBeUndefined();
  });
  it('says why counts cannot be a yes/no outcome, and a condition with every outcome alike has no finite estimate', () => {
    const bad = read(GLMM_92_NOT_BINARY).results[0];
    expect(bad.test.unavailable).toContain('every value must be 0 or 1');
    expect(read(GLMM_92_NOT_COUNT).results[0].test.unavailable).toContain('every value must be a count');
    expect(repeatedNotes(read(GLMM_92_SEPARATION).results[0], { notes: [] }, labels).map((x) => x.text).join(' ')).toContain('every outcome is alike');
  });
});

describe('the Poisson reply', () => {
  const g = read(GLMM_92_POISSON).results[0];
  it('has the means, the SD of the subjects and the test of the hand-written quadrature', () => {
    const m = g.glmm!;
    expect(m.link).toBe('log');
    expect(m.icc).toBeUndefined();
    expect(m.means.map((x) => x.estimate.value)).toEqual([expect.closeTo(0.4862313, 3), expect.closeTo(1.007634, 3), expect.closeTo(1.241485, 3)]);
    expect(m.means.map((x) => x.se.value)).toEqual([expect.closeTo(0.179666, 3), expect.closeTo(0.1593074, 3), expect.closeTo(0.152257, 3)]);
    expect(m.sdSubjects.value).toBeCloseTo(0.6261518, 3);
    expect(m.means[0].response.value.value).toBeCloseTo(Math.exp(0.4862313), 3);
    if (g.test.unavailable !== undefined) throw new Error('no test');
    expect(g.test.statistic?.value.value).toBeCloseTo(24.2049, 2);
    expect(g.pairwise![0].estimate!.value).toBeCloseTo(0.5214023, 3);
    expect(g.pairwise![0].se!.value).toBeCloseTo(0.168225, 3);
  });
});

describe('the sheet, the words and the script', () => {
  it('has the subjects, the condition estimates on the response scale and a ratio for each pair in words', () => {
    const reply = read(GLMM_92_BINOMIAL);
    const sheet = repeatedSheet(reply, labels, 'four', 4);
    const row = (key: string) => sheet.rows.find((r) => r.key === key);
    expect(row('sds')?.label).toBe('SD between subjects (logit scale)');
    expect(row('sds')?.cells[3]).toBe('1.248');
    expect(row('mor')?.label).toBe('Median odds ratio between two subjects');
    expect(row('resp0')?.label).toBe('Week 1: probability (95% CI)');
    expect(row('resp0')?.cells[3]).toMatch(/^0\.4303 \(0\.2246 to 0\.6632\)$/);
    expect(row('mm')).toBeUndefined();
    const text = interpretationText(repeatedInterpretation(reply, labels, 'Mixed-effects model', 4));
    expect(text).toContain('mixed-effects logistic model');
    expect(text).toContain('median odds ratio between two randomly chosen subjects');
    expect(text).toContain('Week 3 against Week 1: odds ratio');
    expect(text).toContain('likelihood-ratio test');
    expect(text).toContain('lme4');
    expect(text).not.toContain('pbkrtest');
    expect(text).not.toContain('Kenward-Roger');
    expect(repeatedSummary(reply, labels, 4).analysed).toContain('a mixed-effects logistic model');
    const pois = interpretationText(repeatedInterpretation(read(GLMM_92_POISSON), labels, 'Mixed-effects model', 4));
    expect(pois).toContain('rate ratio');
    expect(pois).toContain('mixed-effects Poisson model');
  });
  it('fits lme4::glmer by quadrature in R, with the likelihood-ratio test and Wald contrasts, as the server', () => {
    const request = repeatedRequest({ procedure: 'rm_mixed', postHoc: 'pairwise', family: 'binomial' }, 0.95, input(GLMM_92_DATA.bin))!;
    const script = repeatedRScript(request, labels, 'Visits');
    expect(script).toContain('library(lme4)');
    expect(script).not.toContain('library(pbkrtest)');
    expect(script).toContain('fam <- binomial()');
    expect(script).toContain('nAGQ = 20');
    expect(script).toContain('out$p.holm <- p.adjust(out$p, "holm")');
    expect(script).toContain('Intraclass correlation (latent scale)');
    const pois = repeatedRScript(repeatedRequest({ procedure: 'rm_mixed', postHoc: 'none', family: 'poisson' }, 0.95, input(GLMM_92_DATA.cnt))!, labels, 'Visits');
    expect(pois).toContain('fam <- poisson()');
    expect(pois).not.toContain('p.holm');
  });
});
