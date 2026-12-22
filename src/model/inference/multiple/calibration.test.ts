import { describe, expect, it } from 'vitest';
import { calibrationPlot } from '../../../chart/export/calibrationPlot';
import { VARIABLES59 } from '../__tests__/contract59Replies';
import { CAL60, CAL_FEW60, CAL_TIES60 } from '../__tests__/contract60Replies';
import { interpretationText } from '../methods';
import { multipleRequest } from './multiple';
import { multipleRScript } from '../rScript';
import { readMultipleLogisticReply } from './multipleLogisticReply';
import { calibrationPlotFits, calibrationTables, multipleLogisticInterpretation, multipleLogisticNotes, multipleLogisticSheet } from './multipleLogisticText';

const read = (reply: unknown) => {
  const r = readMultipleLogisticReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { event: 'Relapse', age: 'Age', dose: 'Dose', marker: 'Marker', flag: 'Flag' };
const input = { variables: VARIABLES59.map((v) => ({ id: v.id, label: v.id, values: v.values, count: 40, varies: true })), empty: [] as string[], averaged: false, refusal: null };

describe('the calibration read from R', () => {
  // R by hand: glm(event ~ age + dose + marker), fitted probabilities cut at the 8 quantiles (40 rows, one group for each 5): observed 0 1 1 2 2 4 4 3, expected 0.3781 0.6895 1.3700 1.8227 2.3216 2.9175 3.5102 3.9903,
  // sum (O - E)^2 / (n pbar (1 - pbar)) = 3.229807 on 6 df, P 0.7795.
  it('matches the groups and the Hosmer-Lemeshow statistic of glm run by hand', () => {
    const c = read(CAL60).results[0].calibration!;
    expect(c.groups).toBe(8);
    expect(c.table.map((r) => r.observed)).toEqual([0, 1, 1, 2, 2, 4, 4, 3]);
    expect(c.table.map((r) => r.n)).toEqual([5, 5, 5, 5, 5, 5, 5, 5]);
    expect(c.table[0].expected.value).toBeCloseTo(0.3781, 4);
    expect(c.table[7].expected.value).toBeCloseTo(3.9903, 4);
    expect(c.test!.statistic.value).toBeCloseTo(3.229807, 5);
    expect(c.test!.df).toBe(6);
    expect(c.test!.p.value).toBeCloseTo(0.7795, 4);
    expect(c.lowExpected).toBe(8);
    expect(c.table[5].interval[0].value).toBeLessThan(0.8);
    expect(c.table[5].interval[1].value).toBeGreaterThan(0.8);
  });
  it('says why fifteen rows, or a predictor with two values, have none', () => {
    expect(read(CAL_FEW60).results[0].calibration!.unavailable).toBe('the Hosmer-Lemeshow test needs at least 20 rows (there are 15)');
    expect(read(CAL_TIES60).results[0].calibration!.unavailable).toMatch(/too few different values/);
  });
});

describe('the table, the plot and the words', () => {
  it('has a column for each group and the test in the sheet and the note, with the warning of low expected counts', () => {
    const t = calibrationTables(read(CAL60), labels, 4);
    expect(t).toHaveLength(1);
    expect(t[0].sheet.columns).toHaveLength(8);
    expect(t[0].sheet.rows.find((r) => r.key === 'o')!.cells).toEqual(['0', '1', '1', '2', '2', '4', '4', '3']);
    expect(t[0].note).toContain('Hosmer-Lemeshow chi-squared = 3.23 on 6 df');
    expect(t[0].note).toContain('8 of 8 groups have fewer than 5 expected');
    const sheet = multipleLogisticSheet(read(CAL60), labels, 'four', 4);
    expect(sheet.rows.find((r) => r.key === 'hl')!.label).toBe('Hosmer-Lemeshow test (chi-squared, df 6)');
    expect(calibrationTables(read(CAL_FEW60), labels)).toEqual([]);
    expect(multipleLogisticNotes(read(CAL_FEW60).results[0], labels).map((n) => n.text)).toContain('No calibration: the Hosmer-Lemeshow test needs at least 20 rows (there are 15).');
    expect(multipleLogisticSheet(read(CAL_FEW60), labels).rows.some((r) => r.key === 'hl')).toBe(false);
  });
  it('draws the groups with their intervals against the diagonal, with a tooltip each', () => {
    const fits = calibrationPlotFits(read(CAL60), labels);
    expect(fits).toHaveLength(1);
    const pic = calibrationPlot(fits[0])!;
    expect(pic.svg.match(/<circle/g)).toHaveLength(8);
    expect(pic.svg).toContain('stroke-dasharray');
    expect(pic.svg).toContain('Perfect calibration');
    expect(pic.svg).toContain('Predicted ');
    expect(calibrationPlot({ label: 'x', level: 0.95, groups: [] })).toBeNull();
    expect(calibrationPlotFits(read(CAL_FEW60), labels)).toEqual([]);
  });
  it('words the test and explains it in the methods', () => {
    const text = interpretationText(multipleLogisticInterpretation(read(CAL60), labels, 'M', input));
    expect(text).toContain('no evidence that the fitted probabilities did not match the observed rates (Hosmer-Lemeshow chi-squared(6) = 3.23');
    expect(text).toContain('Hosmer-Lemeshow test orders the rows');
    expect(interpretationText(multipleLogisticInterpretation(read(CAL_FEW60), labels, 'M', input))).not.toContain('Hosmer-Lemeshow');
  });
  it('is in the R script', () => {
    const script = multipleRScript(multipleRequest({ dependent: 'event', logistic: true }, 0.95, input)!, labels, 'T');
    expect(script).toContain('Hosmer-Lemeshow: chi-squared');
    expect(script).toContain('if (nrow(d) >= 20)');
  });
});
