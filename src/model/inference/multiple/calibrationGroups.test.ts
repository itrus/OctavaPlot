import { describe, expect, it } from 'vitest';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { addAnalysis, addDataTable, setMultipleTest } from '../../../state/commands';
import { createExampleProject } from '../../defaults';
import { VARIABLES59, BAD3_78, BADFRAC_78, G10_78, G20_78, G4_78, G5_78, CAL60 } from '../__tests__/multipleLogisticReplies';
import { interpretationText } from '../methods';
import { multipleRScript } from '../rScript';
import { keptCalibrationGroups, multipleRequest, normalMultipleTest } from './multiple';
import { readMultipleLogisticReply } from './multipleLogisticReply';
import { calibrationTables, multipleLogisticInterpretation } from './multipleLogisticText';

const read = (reply: unknown) => {
  const r = readMultipleLogisticReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { event: 'Relapse', age: 'Age', dose: 'Dose', marker: 'Marker' };
const variables = VARIABLES59.map((v) => ({ id: v.id, label: v.id, values: v.values, count: 40, varies: true }));
const input = { variables, empty: [] as string[], averaged: false, refusal: null };
const test = { dependent: 'event', predictors: ['age', 'dose', 'marker'], logistic: true as const };

describe('the number of groups of the calibration', () => {
  // R by hand (glm, the fitted probabilities cut at the quantiles, sum (O - E)^2 / (n pbar (1 - pbar))):
  // 5 groups of 8: observed 1 1 4 5 6, HL 1.0280184415 on 3 df, P 0.7944727517; 4 groups of 10: observed 1 3 6 7, HL 0.3875517065 on 2 df, P 0.8238425452.
  it('cuts the rows into the groups asked for and matches glm run by hand', () => {
    const five = read(G5_78).results[0].calibration!;
    expect(read(G5_78).options.calibrationGroups).toBe(5);
    expect(five.groups).toBe(5);
    expect(five.table.map((r) => r.observed)).toEqual([1, 1, 4, 5, 6]);
    expect(five.table.map((r) => r.n)).toEqual([8, 8, 8, 8, 8]);
    expect(five.table[0].expected.value).toBeCloseTo(0.782145, 6);
    expect(five.table[4].expected.value).toBeCloseTo(6.158667, 6);
    expect(five.test!.statistic.value).toBeCloseTo(1.0280184415, 9);
    expect(five.test!.df).toBe(3);
    expect(five.test!.p.value).toBeCloseTo(0.7944727517, 9);
    const four = read(G4_78).results[0].calibration!;
    expect(four.table.map((r) => r.observed)).toEqual([1, 3, 6, 7]);
    expect(four.table[3].expected.value).toBeCloseTo(7.500463, 6);
    expect(four.test!.statistic.value).toBeCloseTo(0.3875517065, 9);
    expect(four.test!.p.value).toBeCloseTo(0.8238425452, 9);
  });
  it('never makes more than one group for each 5 rows, and 10 is the same as none', () => {
    for (const reply of [G20_78, G10_78, CAL60]) {
      const c = read(reply).results[0].calibration!;
      expect(c.groups).toBe(8);
      expect(c.test!.statistic.value).toBeCloseTo(3.229807, 5);
    }
    expect(read(G10_78).options.calibrationGroups).toBeUndefined();
  });
  it('refuses a number below 4 or a fraction', () => {
    expect(readMultipleLogisticReply(BAD3_78).ok).toBe(false);
    expect(readMultipleLogisticReply(BADFRAC_78).ok).toBe(false);
  });
  it('says the number of groups in the notes and the methods', () => {
    expect(calibrationTables(read(G5_78), labels)[0].note).toContain('at most 5 groups');
    expect(calibrationTables(read(CAL60), labels)[0].note).toContain('at most ten groups');
    expect(interpretationText(multipleLogisticInterpretation(read(G5_78), labels, 'H', input))).toContain('(at most 5, one for each 5 rows)');
  });
  it('is kept only when valid and not 10, sent only with the logistic model, and written to the R script', () => {
    expect(keptCalibrationGroups(5)).toBe(5);
    for (const v of [3, 21, 4.5, 10, '5', undefined, Number.NaN]) expect(keptCalibrationGroups(v)).toBeUndefined();
    expect(normalMultipleTest({ ...test, calibrationGroups: 5 })).toEqual({ ...test, calibrationGroups: 5 });
    expect(normalMultipleTest({ ...test, calibrationGroups: 10 })).toEqual(test);
    expect(normalMultipleTest({ dependent: 'event', calibrationGroups: 5 })).toEqual({ dependent: 'event' });
    const req = multipleRequest({ ...test, calibrationGroups: 5 }, 0.95, input)!;
    expect(req.options).toMatchObject({ calibrationGroups: 5 });
    expect(multipleRequest(test, 0.95, input)!.options).not.toHaveProperty('calibrationGroups');
    expect(multipleRequest({ dependent: 'event', predictors: ['age'], calibrationGroups: 5 }, 0.95, input)!.options).not.toHaveProperty('calibrationGroups');
    expect(multipleRScript(req, labels, 'T')).toContain('min(5, nrow(d) %/% 5)');
    expect(multipleRScript(multipleRequest(test, 0.95, input)!, labels, 'T')).toContain('min(10, nrow(d) %/% 5)');
  });
  it('is saved in the project file; one that cannot be read is dropped with a note', () => {
    const xy = addAnalysis('m', 'xy', 'multiple')(addDataTable('xy', 'xy', { sample: true })(createExampleProject()));
    const set = setMultipleTest('m', { ...test, calibrationGroups: 6 }, 0.95)(xy);
    expect(setMultipleTest('m', { ...test, calibrationGroups: 6 }, 0.95)(set)).toBe(set);
    expect(parseProject(stringifyProject(set)).analyses?.find((a) => a.id === 'm')?.multiple).toMatchObject({ logistic: true, calibrationGroups: 6 });
    const bad = JSON.parse(stringifyProject(set));
    bad.project.analyses.find((a: { id: string }) => a.id === 'm').multiple.calibrationGroups = 2;
    const again = parseProjectWithNotes(JSON.stringify(bad));
    expect(again.project.analyses?.find((a) => a.id === 'm')?.multiple).not.toHaveProperty('calibrationGroups');
    expect(again.notes.join(' ')).toContain('calibrationGroups could not be read');
  });
});
