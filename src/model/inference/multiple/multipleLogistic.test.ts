import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setMultipleTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { LOGIT59, LOGIT_ALIASED59, LOGIT_NOTBINARY59, LOGIT_ONE59, LOGIT_ORIGIN59, LOGIT_SEPARATED59, VARIABLES59 } from '../__tests__/multipleLogisticReplies';
import { interpretationText } from '../methods';
import { multipleRScript } from '../rScript';
import { multipleRequest, normalMultipleTest } from './multiple';
import { readMultipleLogisticReply } from './multipleLogisticReply';
import { multipleLogisticInterpretation, multipleLogisticNotes, multipleLogisticSheet } from './multipleLogisticText';

const read = (reply: unknown) => {
  const r = readMultipleLogisticReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { event: 'Relapse', age: 'Age', dose: 'Dose', marker: 'Marker' };
const input = { variables: VARIABLES59.map((v) => ({ id: v.id, label: labels[v.id as keyof typeof labels], values: v.values, count: v.values.length, varies: true })), empty: [] as string[], averaged: false, refusal: null };

describe('the multiple logistic regression read from R', () => {
  // R by hand: glm(event ~ age + dose + marker, binomial) on the forty rows (17 events): confint (profile) and drop1(test = "Chisq").
  it('matches glm run by hand: B, SE, odds ratios with profile intervals, likelihood-ratio tests of each predictor and of the model', () => {
    const g = read(LOGIT59).results[0];
    expect(g.events).toBe(17);
    expect(g.nonEvents).toBe(23);
    const [b0, age, dose, marker] = g.coefficients;
    expect(b0.estimate.value).toBeCloseTo(-5.11690527, 6);
    expect(age.estimate.value).toBeCloseTo(0.06119309, 7);
    expect(dose.estimate.value).toBeCloseTo(0.40126531, 7);
    expect(dose.se.value).toBeCloseTo(0.16354215, 7);
    expect(dose.p.value).toBeCloseTo(0.01414383, 7);
    expect(marker.estimate.value).toBeCloseTo(-0.39725577, 7);
    expect(dose.oddsRatio!.value.value).toBeCloseTo(Math.exp(0.40126531), 6);
    expect(dose.oddsRatio!.interval[0].value).toBeCloseTo(1.11147, 4);
    expect(dose.oddsRatio!.interval[1].value).toBeCloseTo(2.13699, 4);
    expect(age.oddsRatio!.interval[1].value).toBeCloseTo(1.2034, 4);
    expect(dose.lrTest!.statistic.value).toBeCloseTo(7.39806, 5);
    expect(dose.lrTest!.p.value).toBeCloseTo(0.0065294, 6);
    expect(age.lrTest!.statistic.value).toBeCloseTo(1.16043, 5);
    expect(g.likelihoodRatio!.statistic.value).toBeCloseTo(10.79834, 5);
    expect(g.likelihoodRatio!.df).toBe(3);
    expect(g.tjur!.value).toBeCloseTo(0.2456651, 6);
    expect(g.mcFadden!.value).toBeCloseTo(0.197959, 6);
    expect(g.aic!.value).toBeCloseTo(51.75003, 4);
    expect(g.eventsPerPredictor!.value).toBeCloseTo(17 / 3, 8);
    expect(g.intervalMethod).toBe('profile');
    expect(b0.oddsRatio).toBeUndefined();
  });
  it('with one predictor takes the test of the model as the test of the predictor', () => {
    const g = read(LOGIT_ONE59).results[0];
    expect(g.coefficients[1].lrTest!.statistic.value).toBeCloseTo(g.likelihoodRatio!.statistic.value, 10);
  });
  it('says why a separated fit, a value that is not 0 or 1, and an aliased predictor have none, and refuses an origin', () => {
    expect(read(LOGIT_SEPARATED59).results[0].unavailableCode).toBe('separation');
    expect(read(LOGIT_NOTBINARY59).results[0].unavailableCode).toBe('not_binary');
    const a = read(LOGIT_ALIASED59).results[0];
    expect(a.unavailableCode).toBe('collinear');
    expect(a.aliased).toEqual(['marker']);
    expect(readMultipleLogisticReply(LOGIT_ORIGIN59).ok).toBe(false);
    expect(JSON.stringify(LOGIT_ORIGIN59)).toContain('options.origin');
  });
});

describe('the sheet, the notes and the words', () => {
  it('has a row for each term with its odds ratio and tests, after the fit as a whole', () => {
    const sheet = multipleLogisticSheet(read(LOGIT59), labels, 'four', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['B', 'Std. error', '95% CI', 'z (Wald)', 'P value (Wald)', 'Summary', 'Odds ratio', 'OR 95% CI', 'LR chi-squared', 'P value (LR)', 'VIF']);
    const row = (key: string) => sheet.rows.find((r) => r.key === key)!;
    expect(row('events').cells[0]).toBe('17');
    expect(row('lr').label).toBe('Likelihood-ratio test of the model (chi-squared, df 3)');
    expect(row('lr').cells[0]).toBe('10.8');
    expect(row('c2').label).toBe('Dose');
    expect(row('c2').cells.slice(6, 10)).toEqual(['1.494', '1.111 to 2.137', '7.398', '0.0065']);
    expect(row('c0').cells.slice(6, 10)).toEqual(['', '', '', '']);
    expect(multipleLogisticSheet(read(LOGIT59), labels, 'none').columns.map((c) => c.id)).not.toContain('stars');
  });
  it('warns of few events for each predictor, and names why a fit is not made', () => {
    expect(multipleLogisticNotes(read(LOGIT59).results[0], labels).map((n) => n.text).join(' ')).toContain('for each predictor (fewer than 10)');
    expect(multipleLogisticNotes(read(LOGIT_SEPARATED59).results[0], labels)[0].text).toContain('No fit: the predictors separate');
    expect(multipleLogisticNotes(read(LOGIT_ALIASED59).results[0], labels)[0].text).toContain('(Marker: leave it out in Options)');
  });
  it('words the model, each predictor with its adjusted odds ratio, and the methods', () => {
    const text = interpretationText(multipleLogisticInterpretation(read(LOGIT59), labels, 'Multiple logistic regression', input));
    expect(text).toContain('The predictors together were statistically significantly related to the probability that Relapse is 1');
    expect(text).toContain('Dose: statistically significant with the other predictors held fixed (adjusted odds ratio 1.494');
    expect(text).toContain('Age: not statistically significant');
    expect(text).toContain('profile-likelihood intervals');
    expect(interpretationText(multipleLogisticInterpretation(read(LOGIT_SEPARATED59), labels, 'M', input))).toContain('no fit, because the predictors separate');
  });
});

describe('the settings and the script', () => {
  it('make the request of the logistic procedure, with neither origin nor power', () => {
    const req = multipleRequest({ dependent: 'event', logistic: true, origin: true, power: 0 }, 0.95, input)!;
    expect(req.procedure).toBe('multiple_logistic');
    expect(req.options).not.toHaveProperty('origin');
    expect(req.options).not.toHaveProperty('power');
    expect(multipleRequest({ dependent: 'event' }, 0.95, input)!.procedure).toBe('multiple_lm');
    expect(normalMultipleTest({ dependent: 'event', logistic: true, origin: true })).toEqual({ dependent: 'event', logistic: true });
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('c', 'column', { sample: true })(createExampleProject());
    const a = setMultipleTest('m', { dependent: 'x', logistic: true }, 0.95)(addAnalysis('m', 'c', 'multiple')(xy));
    expect(a.analyses?.find((x) => x.id === 'm')?.multiple).toEqual({ dependent: 'x', logistic: true });
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'm')?.multiple?.logistic).toBe(true);
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; multiple: { logistic: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'm')!.multiple.logistic = 'yes';
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/logistic could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'm')?.multiple?.logistic).toBeUndefined();
  });
  it('are written as glm in base R with the profile intervals, the odds ratios and drop1', () => {
    const req = multipleRequest({ dependent: 'event', logistic: true }, 0.95, input)!;
    const script = multipleRScript(req, labels, 'T');
    expect(script).toContain('glm(d[[1]] ~ ., family = binomial, data = d[-1])');
    expect(script).toContain('confint(fit, level = 0.95)');
    expect(script).toContain('drop1(fit, test = "Chisq")');
    expect(script).not.toContain('lmtest');
  });
});
