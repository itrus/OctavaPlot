import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setMultipleTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { DATA75, INTER2_75, INTER75, ONE75, ORIGIN75, PLAIN75 } from '../__tests__/multipleReplies';
import { interpretationText } from '../methods';
import { multipleRScript } from '../rScript';
import { multipleRequest, normalMultipleTest, type MultipleInput } from './multiple';
import { readMultipleReply } from './multipleReply';
import { multipleInterpretation, multipleSheet } from './multipleText';

const read = (reply: unknown) => {
  const r = readMultipleReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { y: 'Growth', a: 'Dose', b: 'Weight', c: 'Age' };
const input = { variables: (['y', 'a', 'b', 'c'] as const).map((id) => ({ id, label: labels[id], values: DATA75[id] })), empty: [], averaged: false, refusal: null } as unknown as MultipleInput;
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
const sd = (v: number[]) => Math.sqrt(v.reduce((s, x) => s + (x - mean(v)) ** 2, 0) / (v.length - 1));

describe('the interactions read from R', () => {
  it('match lm of the centred variables run by hand: intercept 18.5320698, a 1.8737149, b 2.8341070, c 0.3306387, a × b 1.4868756 (SE 0.0330148), a × c 0.0054118, b × c −0.0083762', () => {
    const g = read(INTER75).results[0];
    const want: Array<[string, number, number]> = [['Intercept', 18.5320698, 0.0471943], ['a', 1.8737149, 0.0269088], ['b', 2.834107, 0.0564607], ['c', 0.3306387, 0.0280485], ['a \u00d7 b', 1.4868756, 0.0330148], ['a \u00d7 c', 0.0054118, 0.0170157], ['b \u00d7 c', -0.0083762, 0.0199935]];
    expect(g.coefficients.map((c) => c.name)).toEqual(want.map((w) => w[0]));
    g.coefficients.forEach((c, i) => {
      expect(c.estimate.value).toBeCloseTo(want[i][1], 6);
      expect(c.se.value).toBeCloseTo(want[i][2], 6);
    });
    expect(g.df).toBe(17);
    expect(g.rSquared!.value).toBeCloseTo(0.9987224487, 9);
    expect(g.sigma!.value).toBeCloseTo(0.1986633869, 9);
    expect(g.fTest!.statistic.value).toBeCloseTo(2214.951071, 5);
    expect(g.fTest!.df1).toBe(6);
    expect(read(INTER75).options.interactions).toBe(true);
  });
  it('have the standardised coefficient of the product term, worked out here from the data', () => {
    const [a, b] = [DATA75.a, DATA75.b];
    const ca = a.map((v) => v - mean(a)), cb = b.map((v) => v - mean(b));
    const product = ca.map((v, i) => v * cb[i]);
    const ab = read(INTER75).results[0].coefficients.find((c) => c.name === 'a \u00d7 b')!;
    expect(ab.beta!.value).toBeCloseTo(ab.estimate.value * sd(product) / sd(DATA75.y), 8);
  });
  it('with two predictors (R: lm(y ~ a * b) of the centred a and b): a × b 1.343471, SE 0.0820250, R squared 0.9842252', () => {
    const g = read(INTER2_75).results[0];
    expect(g.coefficients).toHaveLength(4);
    expect(g.coefficients[3].estimate.value).toBeCloseTo(1.343471, 6);
    expect(g.coefficients[3].se.value).toBeCloseTo(0.082025, 6);
    expect(g.rSquared!.value).toBeCloseTo(0.9842252125, 9);
  });
  it('leave the fit without them as it was, and are refused with one predictor or through the origin', () => {
    expect(read(PLAIN75).options.interactions).toBeUndefined();
    expect(read(PLAIN75).results[0].coefficients).toHaveLength(4);
    expect(readMultipleReply(ONE75).ok).toBe(false);
    expect(JSON.stringify(ONE75)).toContain('2 or more predictors');
    expect(readMultipleReply(ORIGIN75).ok).toBe(false);
    expect(JSON.stringify(ORIGIN75)).toContain('not fitted through the origin');
  });
  it('are named with the labels of the variables in the sheet and the words', () => {
    const sheet = multipleSheet(read(INTER75), labels, 'none');
    expect(sheet.rows.map((r) => r.label)).toContain('Dose \u00d7 Weight');
    const text = interpretationText(multipleInterpretation(read(INTER75), labels, 'Multiple regression', { averaged: false }));
    expect(text).toContain('Dose \u00d7 Weight: statistically significant');
  });
});

describe('the settings and the script', () => {
  it('are kept for least squares with an intercept only, and sent with 2 or more predictors', () => {
    expect(normalMultipleTest({ dependent: 'y', interactions: true })).toEqual({ dependent: 'y', interactions: true });
    expect(normalMultipleTest({ dependent: 'y', interactions: true, origin: true })).toEqual({ dependent: 'y', origin: true });
    expect(normalMultipleTest({ dependent: 'y', interactions: true, logistic: true })).toEqual({ dependent: 'y', logistic: true });
    expect(multipleRequest({ dependent: 'y', interactions: true }, 0.95, input)!.options).toMatchObject({ interactions: true });
    expect(multipleRequest({ dependent: 'y', predictors: ['a'], interactions: true }, 0.95, input)!.options).not.toHaveProperty('interactions');
  });
  it('survive a save, and are left out with a note when they cannot be read', () => {
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const a = setMultipleTest('m', { dependent: 'y', interactions: true }, 0.95)(addAnalysis('m', 'xy', 'multiple')(xy));
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'm')?.multiple?.interactions).toBe(true);
    const bad = parseProjectWithNotes(stringifyProject(a).replace('"interactions": true', '"interactions": "yes"'));
    expect(bad.notes.join(' ')).toMatch(/interactions could not be read/);
    const odd = parseProjectWithNotes(stringifyProject(a).replace('"interactions": true', '"interactions": true, "origin": true'));
    expect(odd.notes.join(' ')).toMatch(/interactions was left out/);
  });
  it('are written in base R: centre, multiply each pair, then lm', () => {
    const script = multipleRScript(multipleRequest({ dependent: 'y', interactions: true }, 0.95, input)!, labels, 'T');
    expect(script).toContain('d[[j]] <- d[[j]] - mean(d[[j]])');
    expect(script).toContain('combn(base_names, 2');
    expect(script.indexOf('combn')).toBeLessThan(script.indexOf('fit <- lm('));
    expect(multipleRScript(multipleRequest({ dependent: 'y' }, 0.95, input)!, labels, 'T')).not.toContain('combn');
  });
});
