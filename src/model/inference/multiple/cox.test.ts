import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setMultipleTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { COX91_ALIASED, COX91_BAD_EVENT, COX91_DATA, COX91_GAP, COX91_NO_EVENTS, COX91_ONE, COX91_TWO } from '../__tests__/coxReplies';
import { interpretationText } from '../methods';
import { multipleChoice, multipleRequest, normalMultipleTest } from './multiple';
import { multipleRScript } from '../rScript';
import { readCoxReply } from './coxReply';
import { coxInterpretation, coxNotes, coxSheet, coxTables } from './coxText';

const read = (reply: unknown) => {
  const r = readCoxReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { time: 'Days', age: 'Age', dose: 'Dose', status: 'Died' };
const variables = [['time', COX91_DATA.time], ['age', COX91_DATA.age], ['dose', COX91_DATA.dose], ['status', COX91_DATA.event]] as const;
const input = { variables: variables.map(([id, values]) => ({ id, label: labels[id], values: [...values], count: values.length, varies: true })), empty: [] as string[], averaged: false, refusal: null };
const test = { dependent: 'time', cox: true as const, event: 'status' };

describe('the Cox regression read from R', () => {
  // By hand, in R, without coxph: the Efron partial log-likelihood written out over the tied event times and maximised with optim (BFGS, reltol 1e-14), the standard errors from its Hessian:
  // age 0.1319714 (SE 0.04085477), dose 0.3575131 (SE 0.139057); log-likelihood -100.447 against -108.0181 with no predictors (chi-squared 15.14213); leaving out age 10.81795, dose 6.867926;
  // Wald b' H b = 13.60049. With age alone: B 0.1090544 (SE 0.03832781), Wald 8.095777, likelihood ratio 8.274208.
  it('matches the Efron partial likelihood maximised by hand: B, standard errors, the tests of each predictor and of the model', () => {
    const g = read(COX91_TWO).results[0];
    expect([g.n, g.events, g.censored]).toEqual([40, 39, 1]);
    const [age, dose] = g.coefficients;
    expect(age.estimate.value).toBeCloseTo(0.1319714, 6);
    expect(age.se.value).toBeCloseTo(0.04085477, 6);
    expect(dose.estimate.value).toBeCloseTo(0.3575131, 6);
    expect(dose.se.value).toBeCloseTo(0.139057, 6);
    expect(age.hazardRatio!.value.value).toBeCloseTo(Math.exp(0.1319714), 6);
    expect(age.hazardRatio!.interval[0].value).toBeCloseTo(Math.exp(0.1319714 - 1.959964 * 0.04085477), 5);
    expect(age.hazardRatio!.interval[1].value).toBeCloseTo(Math.exp(0.1319714 + 1.959964 * 0.04085477), 5);
    expect(age.lrTest!.statistic.value).toBeCloseTo(10.81795, 4);
    expect(dose.lrTest!.statistic.value).toBeCloseTo(6.867926, 4);
    expect(g.logLik!.value).toBeCloseTo(-100.447, 3);
    expect(g.nullLogLik!.value).toBeCloseTo(-108.0181, 3);
    const [lr, wald, score] = g.tests;
    expect(lr.statistic.value).toBeCloseTo(15.14213, 4);
    expect(lr.df).toBe(2);
    expect(wald.statistic.value).toBeCloseTo(13.60049, 4);
    expect(score.name).toBe('Score (log-rank) test');
    expect(g.aic!.value).toBeCloseTo(-2 * -100.446987603499 + 4, 6);
    expect(g.ties).toBe('efron');
  });
  it('with one predictor takes the test of the model as the test of the predictor', () => {
    const g = read(COX91_ONE).results[0];
    expect(g.coefficients[0].estimate.value).toBeCloseTo(0.1090544, 6);
    expect(g.coefficients[0].se.value).toBeCloseTo(0.03832781, 6);
    expect(g.tests[1].statistic.value).toBeCloseTo(8.095777, 4);
    expect(g.coefficients[0].lrTest!.statistic.value).toBeCloseTo(8.274208, 4);
    expect(g.coefficients[0].lrTest!.statistic.value).toBeCloseTo(g.tests[0].statistic.value, 8);
  });
  it('tests proportional hazards for each predictor and for all', () => {
    const ph = read(COX91_TWO).results[0].proportionalHazards;
    if (!ph || !('all' in ph)) throw new Error('no test');
    expect(ph.all.df).toBe(2);
    expect(ph.byPredictor.map((t) => [t.name, t.df])).toEqual([['age', 1], ['dose', 1]]);
    expect(ph.all.p.value).toBeGreaterThan(0.05);
  });
  it('says why no events, a bad event, an aliased predictor have no fit, and counts the row left out', () => {
    expect(read(COX91_NO_EVENTS).results[0].unavailableCode).toBe('no_events');
    expect(read(COX91_BAD_EVENT).results[0].unavailableCode).toBe('bad_event');
    const a = read(COX91_ALIASED).results[0];
    expect(a.unavailableCode).toBe('collinear');
    expect(a.aliased).toEqual(['twice']);
    expect(read(COX91_GAP).results[0].incomplete).toBe(1);
    expect(read(COX91_GAP).results[0].n).toBe(39);
  });
});

describe('the sheets, the notes and the words', () => {
  it('has the coefficients with their hazard ratios, the tests of the model and of proportional hazards', () => {
    const sheet = coxSheet(read(COX91_TWO), labels, 'four', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['B (log hazard ratio)', 'Std. error', '95% CI', 'z (Wald)', 'P value (Wald)', 'Summary', 'Hazard ratio', 'HR 95% CI', 'LR chi-squared', 'P value (LR)', 'VIF']);
    const row = (key: string) => sheet.rows.find((r) => r.key === key)!;
    expect(row('events').cells[0]).toBe('39');
    expect(row('t-Likelihood ratio test').cells[0]).toBe('15.14');
    expect(row('zph').label).toBe('Test of proportional hazards (chi-squared, df 2)');
    expect(row('c0').label).toBe('Age');
    expect(row('c0').cells[6]).toBe('1.141');
    expect(coxSheet(read(COX91_NO_EVENTS), labels).rows.map((r) => r.key)).toEqual(['n', 'events', 'censored']);
  });
  it('has a tab for proportional hazards by predictor', () => {
    const tables = coxTables(read(COX91_TWO), labels, 4);
    expect(tables.map((t) => t.label)).toEqual(['Proportional hazards']);
    expect(tables[0].sheet.rows.map((r) => r.label)).toEqual(['Age', 'Dose', 'All predictors together']);
    expect(coxTables(read(COX91_NO_EVENTS), labels)).toEqual([]);
  });
  it('names why a fit is not made, warns of few events for each predictor, and words the model', () => {
    expect(coxNotes(read(COX91_NO_EVENTS).results[0], labels)[0].text).toContain('No fit: no subject had the event');
    expect(coxNotes(read(COX91_ALIASED).results[0], labels)[0].text).toContain('twice: leave it out');
    expect(coxNotes(read(COX91_TWO).results[0], labels).map((x) => x.text).join(' ')).not.toContain('fewer than 10 events');
    expect(coxNotes({ ...read(COX91_TWO).results[0], events: 15 }, labels).map((x) => x.text).join(' ')).toContain('fewer than 10 events for each predictor');
    expect(coxNotes(read(COX91_GAP).results[0], labels).map((x) => x.text).join(' ')).toContain('1 row was left out');
    const text = interpretationText(coxInterpretation(read(COX91_TWO), labels, 'Cox regression', input));
    expect(text).toContain('related to the hazard of the event (likelihood-ratio chi-squared(2) = 15.14');
    expect(text).toContain('Age: statistically significant with the other predictors held fixed (hazard ratio 1.141');
    expect(text).toContain('Each unit multiplies the hazard by 1.141, at every time');
    expect(text).toContain('Test of proportional hazards');
    expect(text).toContain('survival');
  });
});

describe('the settings and the script', () => {
  it('make the request of the Cox procedure with the event, and refuse a Cox regression without one', () => {
    const req = multipleRequest({ ...test, origin: true, power: 0 }, 0.95, input)!;
    expect(req.procedure).toBe('multiple_cox');
    expect(req.options.event).toBe('status');
    expect(req.options.predictors).toEqual(['age', 'dose']);
    expect(req.options).not.toHaveProperty('origin');
    expect(req.options).not.toHaveProperty('power');
    expect(req.input.variables.map((v) => v.id)).toEqual(['time', 'age', 'dose', 'status']);
    expect(multipleRequest({ dependent: 'time', cox: true }, 0.95, input)).toBeNull();
    expect(multipleChoice({ dependent: 'time', cox: true }, input)).toHaveProperty('problem');
    expect(multipleRequest({ dependent: 'time', cox: true, event: 'status', ordinal: true }, 0.95, input)!.procedure).toBe('multiple_ordinal');
    expect(normalMultipleTest({ ...test, origin: true })).toEqual(test);
  });
  it('leave the event out of the predictors, even when the predictors are every other variable', () => {
    const chosen = multipleChoice(test, input);
    if ('problem' in chosen) throw new Error(chosen.problem);
    expect(chosen.predictors.map((v) => v.id)).toEqual(['age', 'dose']);
    expect(chosen.event?.id).toBe('status');
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const table = addDataTable('c', 'column', { sample: true })(createExampleProject());
    const a = setMultipleTest('m', test, 0.95)(addAnalysis('m', 'c', 'multiple')(table));
    expect(a.analyses?.find((x) => x.id === 'm')?.multiple).toEqual(test);
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'm')?.multiple).toEqual(test);
    // The event may not be the time, and may not be a predictor.
    expect(setMultipleTest('m', { ...test, event: 'time' }, 0.95)(addAnalysis('m', 'c', 'multiple')(table)).analyses?.find((x) => x.id === 'm')?.multiple).toBeUndefined();
    expect(setMultipleTest('m', { ...test, predictors: ['status'] }, 0.95)(addAnalysis('m', 'c', 'multiple')(table)).analyses?.find((x) => x.id === 'm')?.multiple).toBeUndefined();
    expect(setMultipleTest('m', { dependent: 'time', event: 'status' }, 0.95)(addAnalysis('m', 'c', 'multiple')(table)).analyses?.find((x) => x.id === 'm')?.multiple).toBeUndefined();
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; multiple: { cox?: unknown; event?: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'm')!.multiple.event = 3;
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/event could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'm')?.multiple).toEqual({ dependent: 'time', cox: true });
    raw.project.analyses.find((x) => x.id === 'm')!.multiple.cox = 'yes';
    expect(parseProjectWithNotes(JSON.stringify(raw)).notes.join(' ')).toMatch(/cox could not be read/);
  });
  it('are written as survival::coxph in R, with the likelihood-ratio tests and the test of proportional hazards', () => {
    const script = multipleRScript(multipleRequest(test, 0.95, input)!, labels, 'T');
    expect(script).toContain('library(survival)');
    expect(script).toContain('coxph(rhs(terms), data = dat, ties = "efron")');
    expect(script).toContain('summary(fit, conf.int = 0.95)');
    expect(script).toContain('cox.zph(fit)');
    expect(script).toContain('"Died"');
    expect(script).toContain('"Days" = c(');
  });
});
