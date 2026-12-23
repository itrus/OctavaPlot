import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setMultipleTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { POISSON61, POISSON_ALIASED61, POISSON_BAD_OFFSET61, POISSON_NOT_COUNT61, POISSON_OFFSET61, POISSON_ZEROS61, VARIABLES61 } from '../__tests__/multipleFamiliesReplies';
import { interpretationText } from '../methods';
import { multipleChoice, multipleRequest, normalMultipleTest } from './multiple';
import { multipleRScript } from '../rScript';
import { readMultiplePoissonReply } from './multiplePoissonReply';
import { multiplePoissonInterpretation, multiplePoissonNotes, multiplePoissonSheet } from './multiplePoissonText';

const read = (reply: unknown) => {
  const r = readMultiplePoissonReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { count: 'Visits', dose: 'Dose', temp: 'Temperature', time: 'Days' };
const input = { variables: VARIABLES61.map((v) => ({ id: v.id, label: labels[v.id as keyof typeof labels], values: v.values, count: v.values.length, varies: true })), empty: [] as string[], averaged: false, refusal: null };

describe('the multiple Poisson regression read from R', () => {
  // R by hand: glm(count ~ dose + temp, poisson, offset = log(time)) on the 36 rows: confint (profile), drop1(test = "Chisq"), deviance 42.93846 on 33 df, Pearson dispersion 1.287935.
  it('matches glm run by hand with an offset: B, rate ratios with profile intervals, likelihood-ratio tests, deviance and dispersion', () => {
    const g = read(POISSON_OFFSET61).results[0];
    expect(g.total).toBe(310);
    const [b0, dose, temp] = g.coefficients;
    expect(b0.estimate.value).toBeCloseTo(0.81518851, 6);
    expect(dose.estimate.value).toBeCloseTo(0.37828048, 7);
    expect(dose.se.value).toBeCloseTo(0.04790612, 7);
    expect(temp.estimate.value).toBeCloseTo(-0.02479881, 7);
    expect(dose.rateRatio!.value.value).toBeCloseTo(Math.exp(0.37828048), 6);
    expect(dose.rateRatio!.interval[0].value).toBeCloseTo(1.329816, 4);
    expect(dose.rateRatio!.interval[1].value).toBeCloseTo(1.60474, 4);
    expect(temp.rateRatio!.interval[0].value).toBeCloseTo(0.936778, 4);
    expect(dose.lrTest!.statistic.value).toBeCloseTo(64.8897, 4);
    expect(dose.lrTest!.p.value).toBeCloseTo(7.921e-16, 18);
    expect(temp.lrTest!.statistic.value).toBeCloseTo(1.4713, 4);
    expect(temp.lrTest!.p.value).toBeCloseTo(0.22515, 5);
    expect(g.likelihoodRatio!.statistic.value).toBeCloseTo(65.5577, 4);
    expect(g.likelihoodRatio!.df).toBe(2);
    expect(g.mcFadden!.value).toBeCloseTo(0.6042398, 6);
    expect(g.aic!.value).toBeCloseTo(184.1467, 4);
    expect(g.deviance!.value).toBeCloseTo(42.93846, 5);
    expect(g.goodnessOfFit!.df).toBe(33);
    expect(g.goodnessOfFit!.p.value).toBeCloseTo(0.1153181, 6);
    expect(g.dispersion!.value).toBeCloseTo(1.287935, 5);
    expect(g.intervalMethod).toBe('profile');
    expect(b0.rateRatio).toBeUndefined();
    expect(read(POISSON_OFFSET61).options.offset).toBe('time');
  });
  it('without an exposure models the counts', () => {
    const g = read(POISSON61).results[0];
    expect(g.coefficients[0].estimate.value).toBeCloseTo(1.372193, 5);
    expect(g.coefficients[1].estimate.value).toBeCloseTo(0.4103511, 5);
    expect(g.coefficients[2].estimate.value).toBeCloseTo(-0.00448219, 6);
    expect(g.likelihoodRatio!.statistic.value).toBeCloseTo(73.48657, 4);
    expect(g.aic!.value).toBeCloseTo(209.9305, 3);
    expect(g.dispersion!.value).toBeCloseTo(2.134246, 5);
  });
  it('says why a variable that is not a count, an exposure with a zero, an aliased predictor and all zeros have no fit', () => {
    expect(read(POISSON_NOT_COUNT61).results[0].unavailableCode).toBe('not_count');
    expect(read(POISSON_BAD_OFFSET61).results[0].unavailableCode).toBe('bad_offset');
    expect(read(POISSON_ALIASED61).results[0].unavailableCode).toBe('collinear');
    expect(read(POISSON_ZEROS61).results[0].unavailableCode).toBe('constant_y');
  });
});

describe('the sheet, the notes and the words', () => {
  it('has a row for each term with its rate ratio and tests, after the fit as a whole', () => {
    const sheet = multiplePoissonSheet(read(POISSON_OFFSET61), labels, 'four', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['B', 'Std. error', '95% CI', 'z (Wald)', 'P value (Wald)', 'Summary', 'Rate ratio', 'RR 95% CI', 'LR chi-squared', 'P value (LR)', 'VIF']);
    const row = (key: string) => sheet.rows.find((r) => r.key === key)!;
    expect(row('total').cells[0]).toBe('310');
    expect(row('lr').cells[0]).toBe('65.56');
    expect(row('c1').label).toBe('Dose');
    expect(row('c1').cells[6]).toBe('1.46');
    expect(row('c1').cells[7]).toBe('1.33 to 1.605');
    expect(row('c0').cells.slice(6, 10)).toEqual(['', '', '', '']);
    expect(sheet.corner).toContain('rate per Days');
    expect(multiplePoissonSheet(read(POISSON_OFFSET61), labels, 'none').columns.map((c) => c.id)).not.toContain('stars');
  });
  it('warns of overdispersion, and names why a fit is not made', () => {
    expect(multiplePoissonNotes(read(POISSON61).results[0], labels).map((n) => n.text).join(' ')).toContain('overdispersion');
    expect(multiplePoissonNotes(read(POISSON_OFFSET61).results[0], labels).map((n) => n.text).join(' ')).not.toContain('overdispersion');
    expect(multiplePoissonNotes(read(POISSON_NOT_COUNT61).results[0], labels)[0].text).toContain('No fit: every value of the variable explained must be a count');
    expect(multiplePoissonNotes(read(POISSON_ALIASED61).results[0], labels)[0].text).toContain('leave it out in Options');
  });
  it('words the model, each predictor with its adjusted rate ratio, and the methods', () => {
    const text = interpretationText(multiplePoissonInterpretation(read(POISSON_OFFSET61), labels, 'Multiple Poisson regression', input));
    expect(text).toContain('rate of Visits per Days');
    expect(text).toContain('Dose: statistically significant with the other predictors held fixed (rate ratio 1.46,');
    expect(text).toContain('Temperature: not statistically significant');
    expect(text).toContain('offset');
    expect(interpretationText(multiplePoissonInterpretation(read(POISSON_ZEROS61), labels, 'M', input))).toContain('no fit, because every count is 0');
  });
});

describe('the settings and the script', () => {
  it('make the request of the Poisson procedure, with the exposure in the input and neither origin nor power', () => {
    const test = { dependent: 'count', poisson: true as const, offset: 'time', origin: true as const, power: 0 };
    const req = multipleRequest(test, 0.95, input)!;
    expect(req.procedure).toBe('multiple_poisson');
    expect(req.options).not.toHaveProperty('origin');
    expect(req.options).not.toHaveProperty('power');
    expect(req.options.offset).toBe('time');
    expect(req.options.predictors).toEqual(['dose', 'temp']);
    expect(req.input.variables.map((v) => v.id)).toEqual(['count', 'dose', 'temp', 'time']);
    expect(multipleRequest({ dependent: 'count' }, 0.95, input)!.procedure).toBe('multiple_lm');
    expect(normalMultipleTest(test)).toEqual({ dependent: 'count', poisson: true, offset: 'time' });
    expect(normalMultipleTest({ dependent: 'count', offset: 'time' })).toEqual({ dependent: 'count' });
  });
  it('leave the exposure out of the predictors', () => {
    const chosen = multipleChoice({ dependent: 'count', poisson: true, offset: 'time' }, input);
    expect('problem' in chosen).toBe(false);
    if (!('problem' in chosen)) expect(chosen.predictors.map((v) => v.id)).toEqual(['dose', 'temp']);
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('c', 'column', { sample: true })(createExampleProject());
    const a = setMultipleTest('m', { dependent: 'x', poisson: true }, 0.95)(addAnalysis('m', 'c', 'multiple')(xy));
    expect(a.analyses?.find((x) => x.id === 'm')?.multiple).toEqual({ dependent: 'x', poisson: true });
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'm')?.multiple?.poisson).toBe(true);
    // An exposure that is the variable explained is refused.
    const same = setMultipleTest('m', { dependent: 'x', poisson: true, offset: 'x' }, 0.95)(a);
    expect(same.analyses?.find((x) => x.id === 'm')?.multiple).toEqual({ dependent: 'x', poisson: true });
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; multiple: { poisson: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'm')!.multiple.poisson = 'yes';
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/poisson could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'm')?.multiple?.poisson).toBeUndefined();
  });
  it('are written as glm in base R with the offset, the profile intervals, the rate ratios and drop1', () => {
    const script = multipleRScript(multipleRequest({ dependent: 'count', poisson: true, offset: 'time' }, 0.95, input)!, labels, 'T');
    expect(script).toContain('glm(d[[1]] ~ ., family = poisson, data = d[-1], offset = log(expo))');
    expect(script).toContain('confint(fit, level = 0.95)');
    expect(script).toContain('drop1(fit, test = "Chisq")');
    expect(script).not.toContain('lmtest');
    expect(multipleRScript(multipleRequest({ dependent: 'count', poisson: true }, 0.95, input)!, labels, 'T')).not.toContain('offset =');
  });
});
