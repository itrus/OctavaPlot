import { describe, expect, it } from 'vitest';
import { createColumnTable, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { interpretationText } from '../methods';
import { logisticRScript } from '../rScript';
import { DEFAULT_LOGISTIC_TEST, logisticInput, logisticRequest, logisticTestOf, parsePercent } from './logistic';
import { readLogisticReply } from './logisticReply';
import { logisticInterpretation, logisticNotes, logisticSheet } from './logisticText';

function table(columns: Array<Array<number | null>>): DataTable {
  const t = createXyTable('Hours', false, { kind: 'single' });
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}
const HOURS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 4, 4.25, 4.5, 4.75, 5, 5.5];
const PASS = [0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1];
const T = table([HOURS, PASS]);

describe('logisticInput and logisticRequest', () => {
  it('refuses what is not an XY table, in the words of the curve, and sends the pairs and the extra probability', () => {
    expect(logisticInput(createColumnTable('C', true)).refusal).toMatch(/A logistic regression needs an XY table/);
    expect(logisticTestOf({})).toEqual(DEFAULT_LOGISTIC_TEST);
    const req = logisticRequest({ xAt: 90 }, 0.95, logisticInput(T));
    expect(req).toMatchObject({ protocol: 1, procedure: 'logistic', options: { level: 0.95, xAt: 90 }, input: { design: 'xy' } });
    expect(req?.input.series[0].y).toEqual(PASS);
    expect(logisticRequest({}, 0.9, logisticInput(T))?.options).toEqual({ level: 0.9 });
  });
  it('reads a percent as typed, with a comma or empty, and refuses one outside 0 to 100', () => {
    expect(parsePercent(' 97,5 ')).toBe(97.5);
    expect(parsePercent('')).toBeUndefined();
    expect(parsePercent('100')).toBeNull();
    expect(parsePercent('abc')).toBeNull();
  });
});

// The numbers R (glm) gave for this table on the test server, contract 32.
const RESULT = {
  id: 's', n: 20, events: 10, nonEvents: 10, df: 18,
  coefficients: [
    { name: 'Intercept', estimate: -4.07771343090844, se: 1.7609843115271, statistic: -2.31558759735474, p: 0.0205807966778301, interval: [-8.58533150630048, -1.2683780013065] },
    { name: 'Slope', estimate: 1.50464542829804, se: 0.628716480438916, statistic: 2.39320182484738, p: 0.016702050839712, interval: [0.52935569720885, 3.14513771987522] },
  ],
  intervalMethod: 'profile',
  oddsRatio: { value: 4.50255686796998, interval: [1.69783803434997, 23.2228735043043] },
  xAt: [
    { probability: 0.5, value: 2.71008262426378, se: 0.418832255397406, interval: [1.88918648812118, 3.53097876040637] },
    { probability: 0.9, value: 4.17037654867465, se: 0.771473533364902, interval: [2.65831620825358, 5.68243688909572] },
  ],
  likelihoodRatio: { statistic: 11.6661302937085, df: 1, p: 0.000636482618521714 },
  tjur: 0.472649193071905, aic: 20.0597569286893, deviance: 16.0597569286893, nullDeviance: 27.7258872223978,
  warnings: [], output: 'glm output',
};
const SEPARATED = { id: 't', n: 6, events: 3, nonEvents: 3, unavailable: 'an X value separates the 0s from the 1s (perfect separation): the slope runs to infinity and cannot be estimated', unavailableCode: 'separation' };
const REPLY = (results: object[]) => ({ status: 'partial', procedure: 'logistic', options: { level: 0.95, xAt: 90 }, results, adjustment: null, errors: [], provenance: { protocol: 1, contract: 32, r: '4.6.0', packages: { stats: '4.6.0' } } });
const labels = { s: 'Passed', t: 'Separated' };

describe('the reply, its sheet and its words', () => {
  it('reads the fit, and shows the coefficients, the odds ratio, the X at each probability and the tests of the fit', () => {
    const read = readLogisticReply(REPLY([RESULT, SEPARATED]));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const [g, sep] = read.reply.results;
    expect(g.intervalMethod).toBe('profile');
    expect(g.xAt.map((x) => x.probability)).toEqual([0.5, 0.9]);
    expect(sep.unavailableCode).toBe('separation');
    const sheet = logisticSheet(read.reply, labels, 'four', 4);
    const row = (key: string) => sheet.rows.find((r) => r.key === key);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Passed', 'Separated']);
    expect(row('c1')?.label).toBe('B1 (slope)');
    expect(row('c1')?.cells).toEqual(['1.505', '']);
    expect(row('c1z')?.label).toBe('B1 (slope)');
    expect(sheet.rows.find((r) => r.label === 'z (Wald)')?.blank).toBeFalsy();
    // Grouped by statistic: every value, then every SE, then every CI.
    expect(sheet.rows.map((r) => r.key).filter((k) => /^c\d/.test(k)).slice(0, 6)).toEqual(['c0', 'c1', 'c0se', 'c1se', 'c0ci', 'c1ci']);
    expect(row('or')?.cells[0]).toBe('4.503');
    expect(row('orci')?.cells[0]).toBe('1.698 to 23.22');
    expect(row('x0')?.label).toBe('X at 50% probability');
    expect(row('x1')?.label).toBe('X at 90% probability');
    expect(row('x0')?.cells[0]).toBe('2.71');
    expect(row('lr')?.cells[0]).toBe('11.67 (1)');
    expect(row('lrp')?.cells[0]).toBe('0.0006');
    expect(row('events')?.cells).toEqual(['10', '3']);
    expect(row('c1')?.exact?.[0]).toBe('1.50464542829804');
  });

  it('says why a series has no curve, and words the result with the likelihood-ratio test and the odds ratio', () => {
    const read = readLogisticReply(REPLY([RESULT, SEPARATED]));
    if (!read.ok) throw new Error(read.error);
    const [g, sep] = read.reply.results;
    expect(logisticNotes(sep, labels)[0].text).toMatch(/^No curve: an X value separates the 0s from the 1s/);
    expect(logisticNotes(g, labels)).toEqual([]);
    expect(logisticNotes({ ...g, events: 4 }, labels)[0].text).toMatch(/Only 4 events/);
    const text = interpretationText(logisticInterpretation(read.reply, labels, 'Logistic regression', { xLabel: 'Hours', pooled: false }));
    expect(text).toContain('The probability of an event rose statistically significantly as Hours increased (likelihood-ratio chi-squared(1) = 11.67, p < .001');
    expect(text).toContain('multiplied the odds of an event by 4.503 (95% CI [1.698, 23.22])');
    expect(text).toContain('50% at Hours = 2.71 (95% CI [1.889, 3.531])');
    expect(text).toContain('Separated: no curve, because an X value separates');
    expect(text).toContain('profile-likelihood intervals');
  });
});

describe('logisticRScript', () => {
  it('fits glm with the binomial family, the profile intervals, the X at each probability and the likelihood-ratio test', () => {
    const req = logisticRequest({ xAt: 90 }, 0.95, logisticInput(T));
    if (!req) throw new Error('no request');
    const script = logisticRScript(req, { [req.input.series[0].id]: 'Passed' }, 'Exam', 'Hours');
    expect(script).toContain('glm(y ~ x, family = binomial, data = d)');
    expect(script).toContain('confint(fit, level = level)');
    expect(script).toContain('probs <- c(0.5, 0.9)');
    expect(script).toContain('anova(fit, test = "Chisq")');
    expect(script).toContain('"Passed" = data.frame(x = c(0.5, 0.75');
  });
});
