import { describe, expect, it } from 'vitest';
import { createColumnTable, createContingencyTable, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { interpretationText } from '../methods';
import { multipleRScript } from '../rScript';
import { defaultMultipleTest, multipleChoice, multipleInput, multipleRequest } from './multiple';
import { readMultipleReply } from './multipleReply';
import { multipleInterpretation, multipleNotes, multipleSheet } from './multipleText';

/** A column table with these columns (null = empty). */
function columns(values: Array<Array<number | null>>): DataTable {
  const t = createColumnTable('C', false);
  return { ...t, groups: t.groups.slice(0, values.length).map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: values[gi]?.[ri] ?? null })) })) };
}
const C = columns([[1, 2, 3, 4, 5], [2, 1, 4, 3, null], [5, 3, 4, 1, 2]]);
const [Y, A, B] = C.groups.map((g) => g.id);

describe('multipleInput, the settings and the request', () => {
  it('takes the columns as variables, the first as the one explained, and refuses other kinds of table', () => {
    const input = multipleInput(C);
    expect(input.refusal).toBeNull();
    expect(input.variables.map((v) => v.id)).toEqual([Y, A, B]);
    expect(defaultMultipleTest(input, C)).toEqual({ dependent: Y });
    expect(multipleInput(createContingencyTable('K', false)).refusal).toMatch(/A multiple regression needs a column table/);
    expect(multipleInput(columns([[1, 2, 3]])).refusal).toMatch(/A multiple regression needs at least 2 columns with values/);
  });

  it('in an XY table explains the first Y series at first', () => {
    const t = createXyTable('XY', false, { kind: 'single' });
    const xy = { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: [[1, 2, 3], [4, 5, 7], [1, 1, 2]][gi]?.[ri] ?? null })) })) };
    const input = multipleInput(xy);
    expect(defaultMultipleTest(input, xy)?.dependent).toBe(input.variables[1].id);
  });

  it('sends the variable explained and the predictors, every other variable when none are chosen, with the empty cells as null', () => {
    const input = multipleInput(C);
    const all = multipleRequest({ dependent: Y }, 0.95, input);
    expect(all?.options).toEqual({ level: 0.95, dependent: Y, predictors: [A, B] });
    expect(all?.input.design).toBe('variables');
    expect(all?.input.variables.map((v) => v.id)).toEqual([Y, A, B]);
    expect(all?.input.variables[1].values.slice(0, 5)).toEqual([2, 1, 4, 3, null]);
    expect(multipleRequest({ dependent: B, predictors: [Y] }, 0.9, input)?.input.variables.map((v) => v.id)).toEqual([B, Y]);
  });

  it('says what to choose again when the variable explained is gone, or no predictor is left', () => {
    const input = multipleInput(C);
    expect(multipleChoice({ dependent: 'gone' }, input)).toEqual({ problem: expect.stringMatching(/not in the table any more/) });
    expect(multipleChoice({ dependent: Y, predictors: ['gone'] }, input)).toEqual({ problem: expect.stringMatching(/No predictor/) });
    expect(multipleRequest({ dependent: Y, predictors: ['gone'] }, 0.95, input)).toBeNull();
  });
});

// The numbers R (lm) gave on the test server (contract 32) for the stack loss data of R (stack.loss on Air.Flow, Water.Temp and Acid.Conc.).
const coef = (name: string, estimate: number, se: number, statistic: number, p: number, interval: [number, number], vif?: number) => ({ name, estimate, se, statistic, p, interval, ...(vif === undefined ? {} : { vif }) });
const RESULT = {
  id: 'loss', n: 21, incomplete: 0, df: 17,
  coefficients: [
    coef('Intercept', -39.919674420124, 11.8959968506443, -3.35572335141985, 0.00375030683226027, [-65.0180338894693, -14.8213149507786]),
    coef('air', 0.715640200485283, 0.134858185355372, 5.30661300683721, 0.0000579902472425288, [0.431114300224186, 1.00016610074638], 2.90648362743051),
    coef('water', 1.29528612438857, 0.368024265272704, 3.51956717698702, 0.00263005439648897, [0.518822796495561, 2.07174945228159], 2.57263238031817),
    coef('acid', -0.152122519148653, 0.156294043248621, -0.973309769116837, 0.344046096696437, [-0.481874126317148, 0.177629088019843], 1.33358746209765),
  ],
  rSquared: 0.913576904460682, adjustedRSquared: 0.898325769953743, sigma: 3.24336391818523,
  fTest: { statistic: 59.9022258996566, df1: 3, df2: 17, p: 3.01632724342126e-9 },
  warnings: [], output: 'lm output',
};
const REPLY = (result: object) => ({ status: 'ok', procedure: 'multiple_lm', options: { level: 0.95, dependent: 'loss', predictors: ['air', 'water', 'acid'] }, results: [result], adjustment: null, errors: [], provenance: { protocol: 1, contract: 32, r: '4.6.0' } });
const labels = { loss: 'Stack loss', air: 'Air flow', water: 'Water temperature', acid: 'Acid concentration' };

describe('the reply, its sheet and its words', () => {
  it('shows a row for each term with its estimate, interval, t, P value and VIF, after the fit as a whole', () => {
    const read = readMultipleReply(REPLY(RESULT));
    if (!read.ok) throw new Error(read.error);
    const sheet = multipleSheet(read.reply, labels, 'four', 4);
    expect(sheet.corner).toBe('Stack loss (multiple regression, lm)');
    expect(sheet.columns.map((c) => c.label)).toEqual(['Value', 'Std. error', '95% CI', 't', 'P value', 'Summary', 'VIF']);
    const row = (key: string) => sheet.rows.find((r) => r.key === key);
    expect(row('r2')?.cells[0]).toBe('0.9136');
    expect(row('f')?.label).toBe('F test of the model (df 3, 17)');
    expect(row('f')?.cells).toEqual(['59.9', '', '', '', '< 0.0001', '****', '']);
    expect(row('c1')?.label).toBe('Air flow');
    expect(row('c1')?.cells).toEqual(['0.7156', '0.1349', '0.4311 to 1', '5.307', '< 0.0001', '****', '2.906']);
    expect(row('c0')?.cells[6]).toBe('');
    expect(multipleSheet(read.reply, labels, 'none').columns.map((c) => c.id)).not.toContain('stars');
  });

  it('words the F test and each predictor, and names a predictor that is a combination of the others', () => {
    const read = readMultipleReply(REPLY(RESULT));
    if (!read.ok) throw new Error(read.error);
    const text = interpretationText(multipleInterpretation(read.reply, labels, 'Multiple regression', { averaged: false }));
    expect(text).toContain('The predictors together explained a statistically significant part of Stack loss (F(3, 17) = 59.9, p < .001)');
    expect(text).toContain('Acid concentration: not statistically significant with the other predictors held fixed (B = -0.1521');
    expect(text).toContain('A multiple linear regression of Stack loss on Air flow, Water temperature, Acid concentration was fitted');
    const failed = readMultipleReply(REPLY({ id: 'loss', n: 21, incomplete: 2, unavailable: 'a predictor is constant on the complete rows, or a combination of the other predictors, so it has no coefficient of its own', unavailableCode: 'collinear', aliased: ['acid'] }));
    if (!failed.ok) throw new Error(failed.error);
    const notes = multipleNotes(failed.reply.results[0], labels).map((n) => n.text);
    expect(notes[0]).toMatch(/\(Acid concentration: leave it out in Options\)\.$/);
    expect(notes[1]).toBe('2 rows were left out because a variable used had no value there.');
    expect(multipleNotes({ ...read.reply.results[0], coefficients: read.reply.results[0].coefficients.map((c, i) => (i === 1 ? { ...c, vif: { value: 12 } } : c)) }, labels).map((n) => n.text).join(' ')).toMatch(/Air flow has a variance inflation factor of 10 or more/);
  });
});

describe('multipleRScript', () => {
  it('fits lm on the complete rows with the variables named as in the table, and the variance inflation factors', () => {
    const input = multipleInput(C);
    const req = multipleRequest({ dependent: Y }, 0.95, input);
    if (!req) throw new Error('no request');
    const script = multipleRScript(req, Object.fromEntries(input.variables.map((v) => [v.id, v.label])), 'C');
    expect(script).toContain('d <- data[complete.cases(data), , drop = FALSE]');
    expect(script).toContain('fit <- lm(d[[1]] ~ ., data = d[-1])');
    expect(script).toContain(`= c(2, 1, 4, 3, NA`);
    expect(script).toContain('vif <- sapply(');
  });
});
