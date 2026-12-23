import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setMultipleTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { OVER_BAD_FAMILY62, OVER_NEGBIN62, OVER_NEGBIN_ONE62, OVER_NEGBIN_TAME62, OVER_POISSON62, OVER_QUASI62, OVER_QUASI_ONE62, VARIABLES62 } from '../__tests__/multipleFamiliesReplies';
import { interpretationText } from '../methods';
import { multipleRScript } from '../rScript';
import { multipleRequest, normalMultipleTest } from './multiple';
import { readMultiplePoissonReply } from './multiplePoissonReply';
import { multiplePoissonInterpretation, multiplePoissonNotes, multiplePoissonSheet } from './multiplePoissonText';

const read = (reply: unknown) => {
  const r = readMultiplePoissonReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { count: 'Visits', dose: 'Dose', temp: 'Temperature', time: 'Days' };
const input = { variables: VARIABLES62.map((v) => ({ id: v.id, label: labels[v.id as keyof typeof labels], values: v.values, count: v.values.length, varies: true })), empty: [] as string[], averaged: false, refusal: null };

describe('overdispersed counts read from R', () => {
  // R by hand (set.seed(62), forty negative binomial counts; glm offset(log(days))): the Poisson fit has dispersion 6.562861, and the regression test of Cameron and Trivedi
  // (lm(((y - mu)^2 - y) / mu ~ 0 + mu)) gives alpha 0.6977622, SE 0.3372346, t 2.069071 on 39 df, one-sided P 0.0226063 (half of the two-sided 0.04521257).
  it('tests the overdispersion of the Poisson fit as lm does', () => {
    const g = read(OVER_POISSON62).results[0];
    expect(g.family).toBe('poisson');
    expect(g.dispersion!.value).toBeCloseTo(6.562861, 5);
    expect(g.dispersionTest!.alpha.value).toBeCloseTo(0.6977622, 6);
    expect(g.dispersionTest!.se.value).toBeCloseTo(0.3372346, 6);
    expect(g.dispersionTest!.statistic.value).toBeCloseTo(2.069071, 5);
    expect(g.dispersionTest!.df).toBe(39);
    expect(g.dispersionTest!.p.value).toBeCloseTo(0.04521257 / 2, 7);
    expect(g.coefficients[1].lrTest!.test).toBe('chisq');
  });
  // R by hand: glm(quasipoisson): same B, SE times sqrt(6.562877); t tests; drop1(test = "F"): dose F 5.68809 (P 0.022317), temp 0.42358 (P 0.519177); F of the model 2.446402 on 2 and 37 (P 0.1004969);
  // exp(confint) of the dose 1.030442 to 1.82959.
  it('quasi-Poisson matches glm: the same coefficients, t tests, F tests, profile intervals, and no likelihood', () => {
    const g = read(OVER_QUASI62).results[0];
    expect(g.family).toBe('quasipoisson');
    expect(g.testKind).toBe('t');
    const [b0, dose, temp] = g.coefficients;
    expect(b0.estimate.value).toBeCloseTo(0.90249452, 7);
    expect(dose.estimate.value).toBeCloseTo(0.31269467, 7);
    expect(dose.se.value).toBeCloseTo(0.1458454, 6);
    expect(dose.p.value).toBeCloseTo(0.03866981, 7);
    expect(temp.p.value).toBeCloseTo(0.55609901, 7);
    expect(dose.rateRatio!.interval[0].value).toBeCloseTo(1.030442, 5);
    expect(dose.rateRatio!.interval[1].value).toBeCloseTo(1.82959, 4);
    expect(dose.lrTest).toMatchObject({ test: 'F', df: 1, dfResidual: 37 });
    expect(dose.lrTest!.statistic.value).toBeCloseTo(5.68809, 4);
    expect(dose.lrTest!.p.value).toBeCloseTo(0.022317, 5);
    expect(temp.lrTest!.p.value).toBeCloseTo(0.519177, 5);
    expect(g.likelihoodRatio!.test).toBe('F');
    expect(g.likelihoodRatio!.statistic.value).toBeCloseTo(2.446402, 4);
    expect(g.likelihoodRatio!.p.value).toBeCloseTo(0.1004969, 5);
    expect(g.dispersion!.value).toBeCloseTo(6.56287, 4);
    expect(g.aic).toBeUndefined();
    expect(g.mcFadden).toBeUndefined();
    expect(g.goodnessOfFit).toBeUndefined();
    expect(read(OVER_QUASI_ONE62).results[0].likelihoodRatio!.dfResidual).toBe(38);
  });
  // R by hand: MASS::glm.nb: theta 1.584785 (SE 0.4500476), B 0.233453 / 0.3128258 / -0.00523968 (SE 1.2853734, 0.1251757, 0.0502858), drop1 chi-squared 7.32988 (P 0.0067818) and 0.01105,
  // 2 (logLik difference) 6.81912 on 2 df, McFadden 0.02912672, AIC 235.3, deviance 43.43271 on 37 df, Poisson against negative binomial 100.816.
  it('the negative binomial matches glm.nb: theta, coefficients, likelihood-ratio tests, AIC and the comparison with Poisson', () => {
    const g = read(OVER_NEGBIN62).results[0];
    expect(g.family).toBe('negbin');
    expect(g.testKind).toBe('z');
    expect(g.theta!.value).toBeCloseTo(1.584785, 5);
    expect(g.thetaSe!.value).toBeCloseTo(0.4500476, 5);
    expect(g.coefficients[1].estimate.value).toBeCloseTo(0.31282582, 6);
    expect(g.coefficients[1].se.value).toBeCloseTo(0.1251757, 6);
    expect(g.coefficients[1].rateRatio!.interval[0].value).toBeCloseTo(1.090145, 5);
    expect(g.coefficients[1].rateRatio!.interval[1].value).toBeCloseTo(1.72159, 4);
    expect(g.coefficients[1].lrTest!.statistic.value).toBeCloseTo(7.32988, 4);
    expect(g.coefficients[1].lrTest!.p.value).toBeCloseTo(0.0067818, 6);
    expect(g.likelihoodRatio!.statistic.value).toBeCloseTo(6.81912, 4);
    expect(g.likelihoodRatio!.p.value).toBeCloseTo(0.0330557, 6);
    expect(g.mcFadden!.value).toBeCloseTo(0.02912672, 6);
    expect(g.aic!.value).toBeCloseTo(235.3, 1);
    expect(g.deviance!.value).toBeCloseTo(43.43271, 4);
    expect(g.poissonVsNegbin!.statistic.value).toBeCloseTo(100.816, 2);
    expect(g.poissonVsNegbin!.p.value).toBeLessThan(1e-20);
    expect(read(OVER_NEGBIN_ONE62).results[0].coefficients[1].lrTest!.statistic.value).toBeCloseTo(2.916703, 5);
  });
  it('finds no gain over Poisson for counts that are hardly overdispersed, and refuses a family it does not know', () => {
    const g = read(OVER_NEGBIN_TAME62).results[0];
    expect(g.poissonVsNegbin!.p.value).toBeGreaterThan(0.05);
    expect(multiplePoissonNotes(g, labels).map((x) => x.text).join(' ')).toContain('no evidence of overdispersion');
    expect(readMultiplePoissonReply(OVER_BAD_FAMILY62).ok).toBe(false);
    expect(JSON.stringify(OVER_BAD_FAMILY62)).toContain('options.family');
  });
});

describe('the sheet, notes and words of the families', () => {
  it('names the tests of each family and leaves out what it has not', () => {
    const q = multiplePoissonSheet(read(OVER_QUASI62), labels, 'four', 4);
    expect(q.columns.map((c) => c.label)).toEqual(['B', 'Std. error', '95% CI', 't', 'P value (t)', 'Summary', 'Rate ratio', 'RR 95% CI', 'F', 'P value (F)', 'VIF']);
    expect(q.rows.map((r) => r.key)).not.toContain('aic');
    expect(q.rows.find((r) => r.key === 'lr')!.label).toBe('F test of the model (df 2, 37)');
    expect(q.rows.find((r) => r.key === 'dtest')!.cells[0]).toBe('2.069');
    const nb = multiplePoissonSheet(read(OVER_NEGBIN62), labels, 'four', 4);
    expect(nb.corner).toContain('negative binomial regression (glm.nb)');
    expect(nb.rows.find((r) => r.key === 'theta')!.cells[0]).toBe('1.585');
    expect(nb.rows.map((r) => r.key)).toEqual(expect.arrayContaining(['pvn', 'aic', 'mcf']));
    expect(multiplePoissonSheet(read(OVER_POISSON62), labels, 'four', 4).rows.map((r) => r.key)).not.toContain('theta');
  });
  it('advises another family for overdispersed Poisson counts, and words each family', () => {
    expect(multiplePoissonNotes(read(OVER_POISSON62).results[0], labels).map((x) => x.text).join(' ')).toContain('Choose quasi-Poisson or the negative binomial');
    expect(multiplePoissonNotes(read(OVER_NEGBIN62).results[0], labels).map((x) => x.text).join(' ')).not.toContain('overdispersion');
    const poisson = interpretationText(multiplePoissonInterpretation(read(OVER_POISSON62), labels, 'M', input));
    expect(poisson).toContain('test of overdispersion t(39) = 2.069');
    const quasi = interpretationText(multiplePoissonInterpretation(read(OVER_QUASI62), labels, 'M', input));
    expect(quasi).toContain('F(2, 37) = 2.446');
    expect(quasi).toContain('quasi-Poisson regression');
    expect(quasi).toContain('multiplied by its square root');
    const nb = interpretationText(multiplePoissonInterpretation(read(OVER_NEGBIN62), labels, 'M', input));
    expect(nb).toContain('Theta of the negative binomial is 1.585');
    expect(nb).toContain('statistically significantly better than Poisson');
    expect(nb).toContain('glm.nb');
  });
});

describe('the settings and the script of the families', () => {
  it('make the request with the family, and keep it only with Poisson', () => {
    expect(multipleRequest({ dependent: 'count', poisson: true, family: 'negbin' }, 0.95, input)!.options.family).toBe('negbin');
    expect(multipleRequest({ dependent: 'count', poisson: true }, 0.95, input)!.options).not.toHaveProperty('family');
    expect(multipleRequest({ dependent: 'count', family: 'negbin' }, 0.95, input)!.options).not.toHaveProperty('family');
    expect(normalMultipleTest({ dependent: 'count', poisson: true, family: 'quasipoisson' })).toEqual({ dependent: 'count', poisson: true, family: 'quasipoisson' });
    expect(normalMultipleTest({ dependent: 'count', family: 'quasipoisson' })).toEqual({ dependent: 'count' });
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('c', 'column', { sample: true })(createExampleProject());
    const a = setMultipleTest('m', { dependent: 'x', poisson: true, family: 'negbin' }, 0.95)(addAnalysis('m', 'c', 'multiple')(xy));
    expect(a.analyses?.find((x) => x.id === 'm')?.multiple).toEqual({ dependent: 'x', poisson: true, family: 'negbin' });
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'm')?.multiple?.family).toBe('negbin');
    expect(setMultipleTest('m', { dependent: 'x', family: 'negbin' }, 0.95)(a)).toBe(a);
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; multiple: { family: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'm')!.multiple.family = 'gamma';
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/family could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'm')?.multiple?.family).toBeUndefined();
  });
  it('are written as quasipoisson or MASS::glm.nb in R, with the test of overdispersion', () => {
    const q = multipleRScript(multipleRequest({ dependent: 'count', poisson: true, offset: 'time', family: 'quasipoisson' }, 0.95, input)!, labels, 'T');
    expect(q).toContain('family = quasipoisson, data = d[-1], offset = log(expo))');
    expect(q).toContain('drop1(fit, test = "F")');
    expect(q).toContain('lm(I(((d[[1]] - mu)^2 - d[[1]]) / mu) ~ 0 + mu)');
    const nb = multipleRScript(multipleRequest({ dependent: 'count', poisson: true, offset: 'time', family: 'negbin' }, 0.95, input)!, labels, 'T');
    expect(nb).toContain('MASS::glm.nb(d[[1]] ~ . + offset(log(expo)), data = d[-1])');
    expect(nb).toContain('library(MASS)');
  });
});
