import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setMultipleTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { GAMMA63, GAMMA_ALIASED63, GAMMA_ONE63, GAMMA_ORIGIN63, GAMMA_ZERO63, VARIABLES63 } from '../__tests__/multipleFamiliesReplies';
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
const labels = { conc: 'Concentration', dose: 'Dose', temp: 'Temperature' };
const input = { variables: VARIABLES63.map((v) => ({ id: v.id, label: labels[v.id as keyof typeof labels], values: v.values, count: v.values.length, varies: true })), empty: [] as string[], averaged: false, refusal: null };

describe('the Gamma regression read from R', () => {
  // R by hand (set.seed(63), forty Gamma values; glm(y ~ dose + temp, Gamma("log"))): B 1.87784051, 0.30146097, -0.03734823 (SE 0.56406919, 0.05970529, 0.02189067), dispersion 0.1785696,
  // exp(confint) of the dose 1.197437 to 1.52253, drop1(test = "F") dose 20.82296 (P 5.3896e-05) and temp 2.80606 (P 0.10234), model F 12.74833 on 2 and 37 df (P 6.143e-05), deviance explained 0.3852937, AIC 170.6913.
  it('matches glm: coefficients with t tests, ratios of means with profile intervals, F tests, dispersion and deviance explained', () => {
    const reply = read(GAMMA63);
    expect(reply.procedure).toBe('multiple_gamma');
    expect(reply.options.family).toBe('gamma');
    const g = reply.results[0];
    expect(g.family).toBe('gamma');
    expect(g.testKind).toBe('t');
    const [b0, dose, temp] = g.coefficients;
    expect(b0.estimate.value).toBeCloseTo(1.87784051, 6);
    expect(dose.estimate.value).toBeCloseTo(0.30146097, 7);
    expect(dose.se.value).toBeCloseTo(0.05970529, 7);
    expect(dose.statistic.value).toBeCloseTo(5.04915, 5);
    expect(dose.p.value).toBeCloseTo(0.0000121172, 9);
    expect(temp.p.value).toBeCloseTo(0.0963668, 6);
    expect(dose.rateRatio!.value.value).toBeCloseTo(Math.exp(0.30146097), 6);
    expect(dose.rateRatio!.interval[0].value).toBeCloseTo(1.197437, 5);
    expect(dose.rateRatio!.interval[1].value).toBeCloseTo(1.52253, 4);
    expect(dose.lrTest).toMatchObject({ test: 'F', df: 1, dfResidual: 37 });
    expect(dose.lrTest!.statistic.value).toBeCloseTo(20.82296, 4);
    expect(dose.lrTest!.p.value).toBeCloseTo(5.3896e-5, 8);
    expect(temp.lrTest!.statistic.value).toBeCloseTo(2.80606, 4);
    expect(g.likelihoodRatio).toMatchObject({ test: 'F', df: 2, dfResidual: 37 });
    expect(g.likelihoodRatio!.statistic.value).toBeCloseTo(12.74833, 4);
    expect(g.likelihoodRatio!.p.value).toBeCloseTo(6.143e-5, 7);
    expect(g.dispersion!.value).toBeCloseTo(0.1785696, 6);
    expect(g.devianceExplained!.value).toBeCloseTo(0.3852937, 6);
    expect(g.aic!.value).toBeCloseTo(170.6913, 3);
    expect(g.intervalMethod).toBe('profile');
    expect(g.dispersionTest).toBeUndefined();
    expect(g.goodnessOfFit).toBeUndefined();
  });
  it('with one predictor takes the F test of the model as the test of the predictor', () => {
    const g = read(GAMMA_ONE63).results[0];
    expect(g.coefficients[1].lrTest!.statistic.value).toBeCloseTo(g.likelihoodRatio!.statistic.value, 10);
    expect(g.likelihoodRatio!.statistic.value).toBeCloseTo(19.68305, 4);
  });
  it('says why a value of 0, an aliased predictor and an origin have no fit', () => {
    expect(read(GAMMA_ZERO63).results[0].unavailableCode).toBe('nonpositive_y');
    const a = read(GAMMA_ALIASED63).results[0];
    expect(a.unavailableCode).toBe('collinear');
    expect(a.aliased).toEqual(['twice']);
    expect(readMultiplePoissonReply(GAMMA_ORIGIN63).ok).toBe(false);
    expect(JSON.stringify(GAMMA_ORIGIN63)).toContain('options.origin');
  });
});

describe('the sheet, the notes and the words', () => {
  it('has the ratio of means, the t and F tests, the deviance explained, and no counts or tests of overdispersion', () => {
    const sheet = multiplePoissonSheet(read(GAMMA63), labels, 'four', 4);
    expect(sheet.corner).toBe('Concentration (gamma regression (glm, log link))');
    expect(sheet.columns.map((c) => c.label)).toEqual(['B', 'Std. error', '95% CI', 't', 'P value (t)', 'Summary', 'Ratio of means', 'Ratio 95% CI', 'F', 'P value (F)', 'VIF']);
    const keys = sheet.rows.map((r) => r.key);
    expect(keys).toEqual(expect.arrayContaining(['mean', 'lr', 'disp', 'dexp', 'aic']));
    expect(keys).not.toContain('total');
    expect(keys).not.toContain('dtest');
    expect(sheet.rows.find((r) => r.key === 'c1')!.cells[6]).toBe('1.352');
    expect(sheet.rows.find((r) => r.key === 'lr')!.label).toBe('F test of the model (df 2, 37)');
  });
  it('words the model, each predictor with its ratio of means, and the methods', () => {
    const text = interpretationText(multiplePoissonInterpretation(read(GAMMA63), labels, 'Gamma regression', input));
    expect(text).toContain('related to the Concentration (F(2, 37) = 12.75');
    expect(text).toContain('Dose: statistically significant with the other predictors held fixed (ratio of means 1.352');
    expect(text).toContain('Each unit multiplies the mean of Concentration by 1.352');
    expect(text).toContain('Temperature: not statistically significant');
    expect(text).toContain('A Gamma regression of Concentration');
    expect(text).toContain('ratio of means');
    expect(text).not.toContain('Poisson');
    expect(multiplePoissonNotes(read(GAMMA_ZERO63).results[0], labels)[0].text).toContain('No fit: every value of the variable explained must be above 0');
  });
});

describe('the settings and the script', () => {
  it('make the request of the Gamma procedure, with neither origin nor power', () => {
    const req = multipleRequest({ dependent: 'conc', gamma: true, origin: true, power: 0 }, 0.95, input)!;
    expect(req.procedure).toBe('multiple_gamma');
    expect(req.options).not.toHaveProperty('origin');
    expect(req.options).not.toHaveProperty('power');
    expect(multipleRequest({ dependent: 'conc' }, 0.95, input)!.procedure).toBe('multiple_lm');
    expect(multipleRequest({ dependent: 'conc', poisson: true, gamma: true }, 0.95, input)!.procedure).toBe('multiple_poisson');
    expect(normalMultipleTest({ dependent: 'conc', gamma: true, origin: true })).toEqual({ dependent: 'conc', gamma: true });
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('c', 'column', { sample: true })(createExampleProject());
    const a = setMultipleTest('m', { dependent: 'x', gamma: true }, 0.95)(addAnalysis('m', 'c', 'multiple')(xy));
    expect(a.analyses?.find((x) => x.id === 'm')?.multiple).toEqual({ dependent: 'x', gamma: true });
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'm')?.multiple?.gamma).toBe(true);
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; multiple: { gamma: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'm')!.multiple.gamma = 'yes';
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/gamma could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'm')?.multiple?.gamma).toBeUndefined();
  });
  it('are written as glm with the Gamma family in base R, with profile intervals, ratios, drop1 and the F test', () => {
    const script = multipleRScript(multipleRequest({ dependent: 'conc', gamma: true }, 0.95, input)!, labels, 'T');
    expect(script).toContain('glm(d[[1]] ~ ., family = Gamma(link = "log"), data = d[-1])');
    expect(script).toContain('confint(fit, level = 0.95)');
    expect(script).toContain('drop1(fit, test = "F")');
    expect(script).not.toContain('lmtest');
  });
});
