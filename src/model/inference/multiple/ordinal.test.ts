import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setMultipleTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { ORD65, ORD_ALIASED65, ORD_MANY65, ORD_NONPROP65, ORD_ONE65, ORD_ORIGIN65, ORD_TWO65, VARIABLES65 } from '../__tests__/multipleFamiliesReplies';
import { interpretationText } from '../methods';
import { multipleRScript } from '../rScript';
import { multipleRequest, normalMultipleTest } from './multiple';
import { readOrdinalReply } from './ordinalReply';
import { ordinalInterpretation, ordinalNotes, ordinalSheet, ordinalTables } from './ordinalText';

const read = (reply: unknown) => {
  const r = readOrdinalReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { grade: 'Grade', dose: 'Dose', age: 'Age' };
const input = { variables: VARIABLES65.map((v) => ({ id: v.id, label: labels[v.id as keyof typeof labels], values: v.values, count: v.values.length, varies: true })), empty: [] as string[], averaged: false, refusal: null };

describe('the ordinal regression read from R', () => {
  // R by hand (set.seed(65), 120 cases, grades 1 to 4 with 19 27 35 39 rows; MASS::polr(y ~ dose + age, Hess = TRUE)): dose 0.93940959 (SE 0.16112139), age -0.02454045 (SE 0.01232396), thresholds
  // 1|2 -1.59719846, 2|3 -0.09204190, 3|4 1.44653677 (SE 0.74118716, 0.72000791, 0.73260471); exp(confint) dose 1.88138 to 3.54452, age 0.95205 to 0.99932; model chi-squared 39.59414 on 2 df, AIC 294.9078, McFadden 0.1220151;
  // leaving out dose 38.84217, age 4.065439.
  it('matches polr: coefficients, thresholds, odds ratios with profile intervals, likelihood-ratio tests, AIC and the classification', () => {
    const g = read(ORD65).results[0];
    expect(g.categories.map((c) => c.n)).toEqual([19, 27, 35, 39]);
    const [dose, age] = g.coefficients;
    expect(dose.estimate.value).toBeCloseTo(0.93940959, 5);
    expect(dose.se.value).toBeCloseTo(0.16112139, 5);
    expect(dose.statistic.value).toBeCloseTo(5.8304463, 4);
    expect(age.estimate.value).toBeCloseTo(-0.02454045, 6);
    expect(dose.oddsRatio!.value.value).toBeCloseTo(Math.exp(0.93940959), 6);
    expect(dose.oddsRatio!.interval[0].value).toBeCloseTo(1.88138, 4);
    expect(dose.oddsRatio!.interval[1].value).toBeCloseTo(3.54452, 4);
    expect(age.oddsRatio!.interval[1].value).toBeCloseTo(0.99932, 4);
    expect(dose.lrTest!.statistic.value).toBeCloseTo(38.84217, 3);
    expect(age.lrTest!.statistic.value).toBeCloseTo(4.065439, 4);
    expect(g.thresholds.map((t) => t.name)).toEqual(['1|2', '2|3', '3|4']);
    expect(g.thresholds[0].estimate.value).toBeCloseTo(-1.59719846, 4);
    expect(g.thresholds[2].se.value).toBeCloseTo(0.73260471, 4);
    expect(g.likelihoodRatio!.statistic.value).toBeCloseTo(39.59414, 4);
    expect(g.likelihoodRatio!.df).toBe(2);
    expect(g.mcFadden!.value).toBeCloseTo(0.1220151, 6);
    expect(g.aic!.value).toBeCloseTo(294.9078, 3);
    expect(g.intervalMethod).toBe('profile');
    expect(g.classification!.counts).toEqual([[9, 7, 0, 3], [4, 9, 6, 8], [1, 10, 8, 16], [1, 3, 9, 26]]);
    expect(g.classification!.accuracy.value).toBeCloseTo(52 / 120, 8);
  });
  // Brant's test is written from the formula (Brant 1990), and no package for it is installed: the figures are those of the server, checked against a second route in R (the empirical-score sandwich for the
  // covariance, 1.247 on 4 df, P 0.87, close to the model-based 1.462, P 0.83) and by its behaviour: it does not reject for proportional data and rejects for data that are not proportional.
  it('tests proportional odds: quiet when the odds are proportional, loud when they are not', () => {
    const po = read(ORD65).results[0].proportionalOdds;
    if (!po || !('all' in po)) throw new Error('no test');
    expect(po.all.df).toBe(4);
    expect(po.all.statistic.value).toBeCloseTo(1.46196, 3);
    expect(po.all.p.value).toBeGreaterThan(0.5);
    expect(po.byPredictor.map((t) => [t.name, t.df])).toEqual([['dose', 2], ['age', 2]]);
    const np = read(ORD_NONPROP65).results[0].proportionalOdds;
    if (!np || !('all' in np)) throw new Error('no test');
    expect(np.all.p.value).toBeLessThan(0.01);
    expect(np.byPredictor[0].p.value).toBeLessThan(0.01);
  });
  it('with one predictor takes the test of the model as the test of the predictor', () => {
    const g = read(ORD_ONE65).results[0];
    expect(g.coefficients[0].lrTest!.statistic.value).toBeCloseTo(g.likelihoodRatio!.statistic.value, 8);
  });
  it('says why two categories, too many, an aliased predictor and an origin have no fit', () => {
    expect(read(ORD_TWO65).results[0].unavailableCode).toBe('too_few_categories');
    expect(read(ORD_MANY65).results[0].unavailableCode).toBe('too_many_categories');
    const a = read(ORD_ALIASED65).results[0];
    expect(a.unavailableCode).toBe('collinear');
    expect(a.aliased).toEqual(['twice']);
    expect(readOrdinalReply(ORD_ORIGIN65).ok).toBe(false);
    expect(JSON.stringify(ORD_ORIGIN65)).toContain('options.origin');
  });
});

describe('the sheets, the notes and the words', () => {
  it('has the coefficients with their odds ratios, the tests of the model and of proportional odds, and the thresholds', () => {
    const sheet = ordinalSheet(read(ORD65), labels, 'four', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['B', 'Std. error', '95% CI', 'z (Wald)', 'P value (Wald)', 'Summary', 'Odds ratio', 'OR 95% CI', 'LR chi-squared', 'P value (LR)', 'VIF']);
    const row = (key: string) => sheet.rows.find((r) => r.key === key)!;
    expect(row('k4').cells[0]).toBe('39');
    expect(row('lr').cells[0]).toBe('39.59');
    expect(row('brant').label).toBe('Brant test of proportional odds (chi-squared, df 4)');
    expect(row('acc').cells[0]).toBe('43.3%');
    expect(row('c0').label).toBe('Dose');
    expect(row('c0').cells[6]).toBe('2.558');
    expect(row('t0').label).toBe('Threshold 1|2');
    expect(row('t0').cells[0]).toBe('-1.597');
  });
  it('has a tab for proportional odds by predictor and one for the classification', () => {
    const tables = ordinalTables(read(ORD65), labels, 4);
    expect(tables.map((t) => t.label)).toEqual(['Proportional odds', 'Classification']);
    expect(tables[0].sheet.rows.map((r) => r.label)).toEqual(['Dose', 'Age', 'All predictors together']);
    expect(tables[1].sheet.rows[3].cells).toEqual(['1', '3', '9', '26', '39']);
    expect(ordinalTables(read(ORD_TWO65), labels)).toEqual([]);
  });
  it('warns when the odds are not proportional, names why a fit is not made, and words the model', () => {
    expect(ordinalNotes(read(ORD_NONPROP65).results[0], labels).map((x) => x.text).join(' ')).toContain('The test of proportional odds is statistically significant');
    expect(ordinalNotes(read(ORD65).results[0], labels).map((x) => x.text).join(' ')).not.toContain('proportional odds is statistically');
    expect(ordinalNotes(read(ORD_TWO65).results[0], labels)[0].text).toContain('No fit: the variable explained has 2 different values');
    const text = interpretationText(ordinalInterpretation(read(ORD65), labels, 'Ordinal regression', input));
    expect(text).toContain('related to the order of the categories of Grade (likelihood-ratio chi-squared(2) = 39.59');
    expect(text).toContain('Dose: statistically significant with the other predictors held fixed (odds ratio 2.558');
    expect(text).toContain('Each unit multiplies the odds of being in a higher category rather than a lower one by 2.558, at every cut');
    expect(text).toContain('no evidence against one odds ratio for every cut');
    expect(text).toContain('Brant test');
    expect(interpretationText(ordinalInterpretation(read(ORD_NONPROP65), labels, 'M', input))).toContain('doubtful');
  });
});

describe('the settings and the script', () => {
  it('make the request of the ordinal procedure, with neither origin nor power', () => {
    const req = multipleRequest({ dependent: 'grade', ordinal: true, origin: true, power: 0 }, 0.95, input)!;
    expect(req.procedure).toBe('multiple_ordinal');
    expect(req.options).not.toHaveProperty('origin');
    expect(req.options).not.toHaveProperty('power');
    expect(multipleRequest({ dependent: 'grade', ordinal: true, multinomial: true }, 0.95, input)!.procedure).toBe('multiple_multinomial');
    expect(normalMultipleTest({ dependent: 'grade', ordinal: true, origin: true })).toEqual({ dependent: 'grade', ordinal: true });
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('c', 'column', { sample: true })(createExampleProject());
    const a = setMultipleTest('m', { dependent: 'x', ordinal: true }, 0.95)(addAnalysis('m', 'c', 'multiple')(xy));
    expect(a.analyses?.find((x) => x.id === 'm')?.multiple).toEqual({ dependent: 'x', ordinal: true });
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'm')?.multiple?.ordinal).toBe(true);
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; multiple: { ordinal: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'm')!.multiple.ordinal = 'yes';
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/ordinal could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'm')?.multiple?.ordinal).toBeUndefined();
  });
  it('are written as MASS::polr in R, with the likelihood-ratio tests, the Brant test and the classification', () => {
    const script = multipleRScript(multipleRequest({ dependent: 'grade', ordinal: true }, 0.95, input)!, labels, 'T');
    expect(script).toContain('library(MASS)');
    expect(script).toContain('polr(y ~ ., data = X, Hess = TRUE, method = "logistic")');
    expect(script).toContain('confint(fit, level = 0.95)');
    expect(script).toContain('brant <- function(preds)');
    expect(script).toContain('predict(fit)');
  });
});
