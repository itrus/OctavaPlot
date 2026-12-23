import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setMultipleTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { MULTI64, MULTI_ALIASED64, MULTI_BAD_REF64, MULTI_MANY64, MULTI_ONE64, MULTI_ORIGIN64, MULTI_REF64, MULTI_TWO64, VARIABLES64 } from '../__tests__/multipleFamiliesReplies';
import { interpretationText } from '../methods';
import { multipleRScript } from '../rScript';
import { multipleRequest, normalMultipleTest } from './multiple';
import { readMultinomialReply } from './multinomialReply';
import { multinomialInterpretation, multinomialNotes, multinomialSheet, multinomialTables } from './multinomialText';

const read = (reply: unknown) => {
  const r = readMultinomialReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { type: 'Type', dose: 'Dose', age: 'Age' };
const input = { variables: VARIABLES64.map((v) => ({ id: v.id, label: labels[v.id as keyof typeof labels], values: v.values, count: v.values.length, varies: true })), empty: [] as string[], averaged: false, refusal: null };

describe('the multinomial regression read from R', () => {
  // R by hand (set.seed(64), ninety cases; nnet::multinom(y ~ dose + age, maxit = 1000)): coefficients of type 2 against 1: -0.7945121, 0.7891989, -0.001535449 (SE 1.224669, 0.2342051, 0.01957123);
  // of type 3: -5.1174081, 0.7031053, 0.039943767 (SE 2.429717, 0.3974829, 0.03561031); model chi-squared 15.10704 on 4 df, AIC 150.8014, McFadden 0.09815605; leaving out dose 13.45665, age 1.67916 (2 df);
  // classification of the 90 rows 10 17 0 / 8 48 0 / 0 7 0, 64.44% right.
  it('matches multinom: coefficients, Wald tests, relative risk ratios, likelihood-ratio tests, AIC and the classification', () => {
    const g = read(MULTI64).results[0];
    expect(g.categories.map((c) => c.n)).toEqual([27, 56, 7]);
    expect(g.reference).toBe(1);
    expect(g.models.map((m) => m.value)).toEqual([2, 3]);
    const [b0, dose, age] = g.models[0].coefficients;
    expect(b0.estimate.value).toBeCloseTo(-0.7945121, 4);
    expect(dose.estimate.value).toBeCloseTo(0.7891989, 4);
    expect(dose.se.value).toBeCloseTo(0.2342051, 4);
    expect(age.estimate.value).toBeCloseTo(-0.001535449, 5);
    expect(dose.relativeRisk!.value.value).toBeCloseTo(Math.exp(0.7891989), 4);
    expect(dose.relativeRisk!.interval[0].value).toBeCloseTo(Math.exp(0.7891989 - 1.959964 * 0.2342051), 3);
    expect(b0.relativeRisk).toBeUndefined();
    const c3 = g.models[1].coefficients;
    expect(c3[1].estimate.value).toBeCloseTo(0.7031053, 4);
    expect(c3[2].estimate.value).toBeCloseTo(0.039943767, 5);
    expect(c3[2].se.value).toBeCloseTo(0.03561031, 5);
    expect(g.likelihoodRatio!.statistic.value).toBeCloseTo(15.10704, 3);
    expect(g.likelihoodRatio!.df).toBe(4);
    expect(g.mcFadden!.value).toBeCloseTo(0.09815605, 5);
    expect(g.aic!.value).toBeCloseTo(150.8014, 3);
    expect(g.predictors.map((p) => p.lrTest.statistic.value)).toEqual([expect.closeTo(13.45665, 3), expect.closeTo(1.67916, 3)]);
    expect(g.predictors[0].lrTest.df).toBe(2);
    expect(g.classification!.counts).toEqual([[10, 17, 0], [8, 48, 0], [0, 7, 0]]);
    expect(g.classification!.accuracy.value).toBeCloseTo(58 / 90, 8);
    expect(g.classification!.commonest.value).toBeCloseTo(56 / 90, 8);
  });
  // R by hand: relevel to type 2: type 1 against 2: 0.7912756, -0.78814809, 0.001557314; type 3: -4.3257136, -0.08556736, 0.041503617.
  it('takes another category as the reference', () => {
    const g = read(MULTI_REF64).results[0];
    expect(g.reference).toBe(2);
    expect(g.models.map((m) => m.value)).toEqual([1, 3]);
    expect(g.models[0].coefficients[1].estimate.value).toBeCloseTo(-0.78814809, 3);
    expect(g.models[1].coefficients[0].estimate.value).toBeCloseTo(-4.3257136, 3);
    expect(g.models[1].coefficients[2].estimate.value).toBeCloseTo(0.041503617, 4);
    expect(read(MULTI_REF64).options.reference).toBe(2);
  });
  it('with one predictor takes the test of the model as the test of the predictor', () => {
    const g = read(MULTI_ONE64).results[0];
    expect(g.predictors[0].lrTest.statistic.value).toBeCloseTo(g.likelihoodRatio!.statistic.value, 8);
  });
  it('says why two categories, too many, a missing reference, an aliased predictor and an origin have no fit', () => {
    expect(read(MULTI_TWO64).results[0].unavailableCode).toBe('too_few_categories');
    expect(read(MULTI_MANY64).results[0].unavailableCode).toBe('too_many_categories');
    expect(read(MULTI_BAD_REF64).results[0].unavailableCode).toBe('bad_reference');
    const a = read(MULTI_ALIASED64).results[0];
    expect(a.unavailableCode).toBe('collinear');
    expect(a.aliased).toEqual(['twice']);
    expect(readMultinomialReply(MULTI_ORIGIN64).ok).toBe(false);
    expect(JSON.stringify(MULTI_ORIGIN64)).toContain('options.origin');
  });
});

describe('the sheets, the notes and the words', () => {
  it('has the coefficients of each category against the reference with their relative risk ratios', () => {
    const sheet = multinomialSheet(read(MULTI64), labels, 'four', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['B', 'Std. error', '95% CI', 'z (Wald)', 'P value (Wald)', 'Summary', 'Relative risk ratio', 'RRR 95% CI']);
    const row = (key: string) => sheet.rows.find((r) => r.key === key)!;
    expect(row('k1').label).toBe('Category 1 (reference): rows');
    expect(row('k3').cells[0]).toBe('7');
    expect(row('lr').cells[0]).toBe('15.11');
    expect(row('acc').cells[0]).toBe('64.4%');
    expect(row('m0c1').label).toBe('2 against 1: Dose');
    expect(row('m0c1').cells[6]).toBe('2.202');
    expect(row('m1c0').cells.slice(6, 8)).toEqual(['', '']);
  });
  it('has a tab of the tests of the predictors and one of the classification', () => {
    const tables = multinomialTables(read(MULTI64), labels, 4);
    expect(tables.map((t) => t.label)).toEqual(['Predictors', 'Classification']);
    expect(tables[0].sheet.rows.map((r) => r.label)).toEqual(['Dose', 'Age']);
    expect(tables[0].sheet.rows[0].cells.slice(0, 2)).toEqual(['13.46', '2']);
    expect(tables[1].sheet.columns.map((c) => c.label)).toEqual(['Predicted 1', 'Predicted 2', 'Predicted 3', 'Rows']);
    expect(tables[1].sheet.rows[1].cells).toEqual(['8', '48', '0', '56']);
    expect(tables[1].note).toContain('optimistic');
    expect(multinomialTables(read(MULTI_TWO64), labels)).toEqual([]);
  });
  it('warns of a small category, names why a fit is not made, and words the model and each predictor', () => {
    const notes = multinomialNotes(read(MULTI64).results[0], labels).map((x) => x.text).join(' ');
    expect(notes).toContain('The smallest category has 7 rows');
    expect(multinomialNotes(read(MULTI_TWO64).results[0], labels)[0].text).toContain('No fit: the variable explained has 2 different values');
    expect(multinomialNotes(read(MULTI_ALIASED64).results[0], labels)[0].text).toContain('(twice: leave it out in Options)');
    const text = interpretationText(multinomialInterpretation(read(MULTI64), labels, 'Multinomial regression', input));
    expect(text).toContain('related to the category of Type (likelihood-ratio chi-squared(4) = 15.11');
    expect(text).toContain('Dose: statistically significant across the categories');
    expect(text).toContain('Age: not statistically significant');
    expect(text).toContain('category 2 against 1: 2.202');
    expect(text).toContain('baseline-category logit');
    expect(interpretationText(multinomialInterpretation(read(MULTI_TWO64), labels, 'M', input))).toContain('no fit, because the variable explained has 2 different values');
  });
});

describe('the settings and the script', () => {
  it('make the request of the multinomial procedure, with the reference and neither origin nor power', () => {
    const req = multipleRequest({ dependent: 'type', multinomial: true, reference: 2, origin: true, power: 0 }, 0.95, input)!;
    expect(req.procedure).toBe('multiple_multinomial');
    expect(req.options).not.toHaveProperty('origin');
    expect(req.options).not.toHaveProperty('power');
    expect(req.options.reference).toBe(2);
    expect(multipleRequest({ dependent: 'type', multinomial: true }, 0.95, input)!.options).not.toHaveProperty('reference');
    expect(multipleRequest({ dependent: 'type', multinomial: true, gamma: true }, 0.95, input)!.procedure).toBe('multiple_gamma');
    expect(normalMultipleTest({ dependent: 'type', multinomial: true, reference: 3, origin: true })).toEqual({ dependent: 'type', multinomial: true, reference: 3 });
    expect(normalMultipleTest({ dependent: 'type', reference: 3 })).toEqual({ dependent: 'type' });
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('c', 'column', { sample: true })(createExampleProject());
    const a = setMultipleTest('m', { dependent: 'x', multinomial: true, reference: 2 }, 0.95)(addAnalysis('m', 'c', 'multiple')(xy));
    expect(a.analyses?.find((x) => x.id === 'm')?.multiple).toEqual({ dependent: 'x', multinomial: true, reference: 2 });
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'm')?.multiple).toEqual({ dependent: 'x', multinomial: true, reference: 2 });
    expect(setMultipleTest('m', { dependent: 'x', reference: 2 }, 0.95)(a)).toBe(a);
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; multiple: { reference: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'm')!.multiple.reference = 'two';
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/reference could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'm')?.multiple).toEqual({ dependent: 'x', multinomial: true });
  });
  it('are written as nnet::multinom in R, with the likelihood-ratio tests and the classification', () => {
    const script = multipleRScript(multipleRequest({ dependent: 'type', multinomial: true, reference: 2 }, 0.95, input)!, labels, 'T');
    expect(script).toContain('library(nnet)');
    expect(script).toContain('ref <- 2; lv <- c(ref, cats[cats != ref])');
    expect(script).toContain('multinom(y ~ ., data = X, trace = FALSE, maxit = 1000, Hess = TRUE)');
    expect(script).toContain('predict(fit)');
    expect(multipleRScript(multipleRequest({ dependent: 'type', multinomial: true }, 0.95, input)!, labels, 'T')).toContain('ref <- cats[1]');
  });
});
