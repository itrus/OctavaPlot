import { describe, expect, it } from 'vitest';
import { GROWTH_94_BAD, GROWTH_94_BAL, GROWTH_94_BALANCED, GROWTH_94_FEW, GROWTH_94_INTERCEPT, GROWTH_94_ONE, GROWTH_94_SLOPE, GROWTH_94_UNEVEN } from '../__tests__/growthReplies';
import { interpretationText } from '../methods';
import { growthRequest, normalGrowth, type GrowthInput } from './growth';
import { readGrowthReply } from './growthReply';
import { growthRScript } from './growthScript';
import { growthInterpretation, growthNotes, growthSheet, growthTables } from './growthText';

/**
 * Growth curves with random slopes (contract 94). Two references, both independent of lme4, written in base R. The balanced data (2 groups of 7 subjects, every subject seen at times 0 to 5): the average slope of a
 * group is the mean of the subjects' own least-squares slopes and the test of the difference is the two-sample t test of those slopes with the pooled variance (df 12): Control 1.171143, Treated 1.832571, difference 0.661429
 * (SE 0.2037996, t 3.245486, P 0.007014908, 95% CI 0.2173875 to 1.1054697); the intercepts 10.21905 and 10.75238. The uneven data (2 groups of 8 subjects, jittered visits, 12% missed): the restricted likelihood of the
 * model with a 2 x 2 covariance of intercept and slope written out per subject (V = Z G Z' + s^2 I, generalised least squares for the coefficients) and maximised with optim (Nelder-Mead then BFGS, reltol 1e-15): SD of
 * the intercept 1.672668, SD of the slope 0.263899, correlation 0.443964, residual SD 1.112463; the coefficients 8.903503, 0.885122, 1.426053, 1.003070 (so the slope of Treated is 1.888191); their standard errors
 * without the Kenward-Roger adjustment 0.099357 (slope of Control) and 0.099380 (Treated). The server's are the adjusted ones, 0.0994009 and 0.0994140: a little larger, as the adjustment makes them.
 */

const read = (raw: unknown) => {
  const r = readGrowthReply(raw);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { Control: 'Control', Treated: 'Treated' };
const close = (a: number, b: number, digits: number) => expect(Math.abs(a - b)).toBeLessThan(10 ** -digits);
const input: GrowthInput = { xLabel: 'Day', empty: [], refusal: null, groups: GROWTH_94_UNEVEN.map((g) => ({ id: g.id, label: g.id, subjects: g.subjects.map((s, j) => ({ number: j + 1, x: s.x, y: s.y })) })) };

describe('the request', () => {
  it('sends the groups with their subjects and the random effects', () => {
    const q = growthRequest({ origin: false, growth: { random: 'slope' } }, 0.95, input);
    expect(q?.procedure).toBe('growth');
    expect(q?.options).toEqual({ level: 0.95, random: 'slope' });
    expect(q?.input.groups).toHaveLength(2);
    expect(q?.input.groups[0].subjects).toHaveLength(8);
    expect(growthRequest({ origin: false, growth: { random: 'intercept' } }, 0.9, input)?.options).toEqual({ level: 0.9, random: 'intercept' });
  });
  it('is not made without the choice or for a refused table', () => {
    expect(growthRequest({ origin: false }, 0.95, input)).toBeNull();
    expect(growthRequest({ origin: false, growth: { random: 'slope' } }, 0.95, { ...input, refusal: 'no' })).toBeNull();
  });
  it('keeps a random slope unless the intercept alone is chosen', () => {
    expect(normalGrowth(undefined)).toBeUndefined();
    expect(normalGrowth({ random: 'intercept' })).toEqual({ random: 'intercept' });
    expect(normalGrowth({ random: 'x' as 'slope' })).toEqual({ random: 'slope' });
  });
});

describe('the balanced data', () => {
  it('has 7 subjects seen at times 0 to 5 in each of the 2 groups', () => {
    expect(GROWTH_94_BALANCED).toHaveLength(2);
    for (const g of GROWTH_94_BALANCED) {
      expect(g.subjects).toHaveLength(7);
      for (const s of g.subjects) expect(s.x).toEqual([0, 1, 2, 3, 4, 5]);
    }
  });
  const g = read(GROWTH_94_BAL).results[0];
  it('has the mean of the subjects\' slopes, and the two-sample t test of them for the difference', () => {
    close(g.slopes[0].estimate.value, 1.171143, 6);
    close(g.slopes[1].estimate.value, 1.832571, 6);
    const d = g.differences![0];
    close(d.estimate!.value, 0.661429, 6);
    close(d.se!.value, 0.2037996, 6);
    close(d.statistic!.value, 3.245486, 5);
    close(d.df!.value, 12, 6);
    close(d.p!.raw.value, 0.007014908, 8);
    close(d.interval![0].value, 0.2173875, 6);
    close(d.interval![1].value, 1.1054697, 6);
    close(g.test!.p.value, 0.007014908, 8);
    close(g.test!.statistic.value, 3.245486 ** 2, 4);
  });
  it('has the mean of the subjects\' intercepts', () => {
    close(g.intercepts[0].estimate.value, 10.21905, 5);
    close(g.intercepts[1].estimate.value, 10.75238, 5);
  });
});

describe('the uneven data', () => {
  const reply = read(GROWTH_94_SLOPE);
  const g = reply.results[0];
  it('has the variance components and the coefficients of the hand-written restricted likelihood', () => {
    close(g.random!.sdIntercept.value, 1.672668, 4);
    close(g.random!.sdSlope!.value, 0.263899, 4);
    close(g.random!.correlation!.value, 0.443964, 3);
    close(g.random!.sdResidual.value, 1.112463, 4);
    close(g.slopes[0].estimate.value, 0.885122, 5);
    close(g.slopes[1].estimate.value, 1.888191, 5);
    close(g.intercepts[0].estimate.value, 8.903503, 5);
    close(g.intercepts[1].estimate.value, 8.903503 + 1.426053, 5);
    close(g.differences![0].estimate!.value, 1.00307, 5);
  });
  it('has Kenward-Roger standard errors a little above the unadjusted ones', () => {
    for (const [i, se0] of [[0, 0.099357], [1, 0.09938]] as const) {
      const se = g.slopes[i].se.value;
      expect(se).toBeGreaterThanOrEqual(se0);
      expect(se).toBeLessThan(se0 * 1.01);
    }
    expect(g.slopes[0].df.value).toBeGreaterThan(10);
    expect(g.slopes[0].df.value).toBeLessThan(16);
  });
  it('tests the slopes and the random slope', () => {
    expect(g.test!.p.value).toBeLessThan(1e-4);
    expect(g.differences).toHaveLength(1);
    expect(g.random!.slopeTest && 'statistic' in g.random!.slopeTest && g.random!.slopeTest.p.value).toBeLessThan(1e-8);
  });
  it('has the line of each subject, with the slopes of a group around its average', () => {
    expect(g.subjectSlopes).toHaveLength(16);
    const control = g.subjectSlopes.filter((s) => s.group === 'Control').map((s) => s.slope.value);
    close(control.reduce((a, b) => a + b, 0) / control.length, 0.885122, 1);
    expect(Math.max(...control) - Math.min(...control)).toBeGreaterThan(0.2);
  });
  it('gives a sheet, a Subjects tab, notes and an interpretation that cites lme4', () => {
    const sheet = growthSheet(reply, labels, 'four', 4);
    expect(sheet.rows.find((r) => r.key === 's1')?.label).toBe('Treated: slope (change per unit of X)');
    expect(sheet.rows.find((r) => r.key === 'd0')?.label).toBe('Slope of Treated minus Control');
    expect(sheet.rows.find((r) => r.key === 'ftest')?.label).toContain('Slopes equal in every group');
    expect(sheet.rows.find((r) => r.key === 'sd1')?.cells[0]).toBe('0.2639');
    expect(sheet.rows.find((r) => r.key === 'lrt')?.label).toContain('Random slope against a random intercept only');
    const tables = growthTables(reply, labels, 4);
    expect(tables[0].label).toBe('Subjects');
    expect(tables[0].sheet.rows).toHaveLength(16);
    const text = interpretationText(growthInterpretation(reply, labels, 'Growth curves', 4));
    expect(text).toContain('lme4');
    expect(text).toContain('Kenward-Roger');
    expect(text).toContain('Treated against Control');
    expect(growthNotes(g, labels).some((n) => n.text.includes('subjects:'))).toBe(false);
  });
  it('writes a script of the same model', () => {
    const q = growthRequest({ origin: false, growth: { random: 'slope' } }, 0.95, input)!;
    const script = growthRScript(q, labels, 'Tumour growth');
    expect(script).toContain('library(lme4)');
    expect(script).toContain('m <- lmer(y ~ time * group + (time | subject), data = d, REML = TRUE)');
    expect(script).toContain('KRmodcomp(m, lmer(y ~ time + group + (time | subject)');
    expect(script).toContain('vcovAdj(m)');
    const alone = growthRScript(growthRequest({ origin: false, growth: { random: 'intercept' } }, 0.95, { ...input, groups: [input.groups[0]] })!, labels, 'T');
    expect(alone).toContain('m <- lmer(y ~ time + (1 | subject), data = d, REML = TRUE)');
    expect(alone).not.toContain('KRmodcomp');
  });
});

describe('the other fits', () => {
  it('a random intercept alone has no slope variance, no slope test and larger SEs for the slopes than the random slope', () => {
    const g = read(GROWTH_94_INTERCEPT).results[0];
    expect(g.random!.sdSlope).toBeUndefined();
    expect(g.random!.slopeTest).toBeUndefined();
    expect(g.slopes[0].se.value).toBeLessThan(read(GROWTH_94_SLOPE).results[0].slopes[0].se.value);
  });
  it('one group has no comparison and a singular fit is said', () => {
    const reply = read(GROWTH_94_ONE);
    const g = reply.results[0];
    expect(g.differences).toBeUndefined();
    expect(g.test).toBeUndefined();
    expect(g.slopes).toHaveLength(1);
    expect(growthSheet(reply, labels, 'four', 4).rows.find((r) => r.key === 'ftest')).toBeUndefined();
  });
});

describe('refusals', () => {
  it('a group with one subject is too few', () => {
    const g = read(GROWTH_94_FEW).results[0];
    expect(g.unavailableCode).toBe('too_few_subjects');
    expect(growthNotes(g)[0].text).toContain('at least 2 subjects');
  });
  it('another kind of random effect is refused by the request', () => {
    expect(readGrowthReply(GROWTH_94_BAD).ok).toBe(false);
  });
});
