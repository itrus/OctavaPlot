import { describe, expect, it } from 'vitest';
import { blandPlot } from '../../../chart/export/blandPlot';
import { addAnalysis, addDataTable, setBlandTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { BLAND, BLAND_FLAT, BLAND_PARTIAL, BLAND_RATIO, FLAT47, PAIRS47, SHORT47 } from '../__tests__/contract47Replies';
import { interpretationText } from '../methods';
import { blandRScript } from '../rScript';
import { blandInput, blandRequest, blandTestOf, DEFAULT_BLAND_TEST, normalBlandTest } from './bland';
import { readBlandReply } from './blandReply';
import { blandInterpretation, blandNotes, blandSheet } from './blandText';

const read = (reply: unknown) => {
  const r = readBlandReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { s: 'B', short: 'Short', flat: 'Flat' };

function pairsTable(): DataTable {
  const t = createXyTable('A', false, { kind: 'single' });
  const columns = [PAIRS47.x, PAIRS47.y];
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}

/** Everything by hand: t(0.975, 9) = 2.262157162854, z = 1.959963984540054. */
const T9 = 2.262157162854;
const Z = 1.959963984540054;
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
function byHand(a: number[], b: number[]) {
  const n = a.length;
  const d = a.map((x, i) => b[i] - x), m = a.map((x, i) => (x + b[i]) / 2);
  const bias = mean(d);
  const sd = Math.sqrt(d.reduce((s, v) => s + (v - bias) ** 2, 0) / (n - 1));
  const mm = mean(m);
  const slope = m.reduce((s, v, i) => s + (v - mm) * (d[i] - bias), 0) / m.reduce((s, v) => s + (v - mm) ** 2, 0);
  const seLimit = sd * Math.sqrt(1 / n + Z ** 2 / (2 * (n - 1)));
  return { d, m, bias, sd, se: sd / Math.sqrt(n), lower: bias - Z * sd, upper: bias + Z * sd, seLimit, slope };
}

describe('the request', () => {
  it('refuses what is not an XY table, in its own words, and sends the pairs with the scale', () => {
    expect(blandTestOf({})).toEqual(DEFAULT_BLAND_TEST);
    expect(normalBlandTest({ scale: 'ratio' })).toEqual({ scale: 'ratio' });
    expect(normalBlandTest({ scale: 'other' as 'ratio' })).toEqual({ scale: 'difference' });
    const input = blandInput(pairsTable());
    expect(blandRequest({ scale: 'ratio' }, 0.9, input)).toMatchObject({ procedure: 'bland', options: { level: 0.9, scale: 'ratio' }, input: { design: 'xy' } });
    expect(blandRequest({ scale: 'ratio' }, 0.9, input)?.input.series[0].x).toEqual(PAIRS47.x);
  });
});

describe('the reply of R (contract 47) against the formulas worked by hand', () => {
  it('has the bias, SD, limits, their intervals and the slope of the pairs', () => {
    const g = read(BLAND).results[0];
    const h = byHand(PAIRS47.x, PAIRS47.y);
    expect(h.bias).toBeCloseTo(2.04, 12);
    expect(g.bias?.value).toBeCloseTo(h.bias, 10);
    expect(g.sd?.value).toBeCloseTo(h.sd, 10);
    expect(g.biasSe?.value).toBeCloseTo(h.se, 10);
    expect(g.biasInterval?.[0].value).toBeCloseTo(h.bias - T9 * h.se, 8);
    expect(g.biasInterval?.[1].value).toBeCloseTo(h.bias + T9 * h.se, 8);
    expect(g.t?.value).toBeCloseTo(h.bias / h.se, 8);
    expect(g.lower?.value).toBeCloseTo(h.lower, 10);
    expect(g.upper?.value).toBeCloseTo(h.upper, 10);
    expect(g.limitSe?.value).toBeCloseTo(h.seLimit, 10);
    expect(g.lowerInterval?.[0].value).toBeCloseTo(h.lower - T9 * h.seLimit, 8);
    expect(g.upperInterval?.[1].value).toBeCloseTo(h.upper + T9 * h.seLimit, 8);
    expect(g.slope?.value).toBeCloseTo(h.slope, 10);
    expect(g.points?.mean).toEqual(h.m);
    expect(g.warnings.join(' ')).toMatch(/proportional bias/);
  });

  it('analyses the logarithms on the ratio scale and gives the bias and limits back as ratios', () => {
    const g = read(BLAND_RATIO).results[0];
    const h = byHand(PAIRS47.x.map(Math.log), PAIRS47.y.map(Math.log));
    expect(g.scale).toBe('ratio');
    expect(g.bias?.value).toBeCloseTo(Math.exp(h.bias), 10);
    expect(g.lower?.value).toBeCloseTo(Math.exp(h.lower), 10);
    expect(g.upper?.value).toBeCloseTo(Math.exp(h.upper), 10);
    expect(g.sd?.value).toBeCloseTo(h.sd, 10);
    expect(g.points?.difference[0]).toBeCloseTo(Math.log(11) - Math.log(10), 12);
  });

  it('says why a series has no analysis, and has no test or slope when every difference is the same', () => {
    const r = read(BLAND_PARTIAL);
    expect(r.status).toBe('partial');
    expect(r.results[1].unavailable).toMatch(/3 or more pairs/);
    expect(blandNotes(r.results[1], labels)[0].text).toMatch(/^No agreement analysis: /);
    expect(SHORT47.x).toHaveLength(2);
    const flat = read(BLAND_FLAT).results[0];
    expect(flat.bias?.value).toBeCloseTo(2, 12);
    expect(Number.isNaN(flat.p?.value)).toBe(true);
    expect(Number.isNaN(flat.slope?.value)).toBe(true);
    expect(FLAT47.y.every((v, i) => v - FLAT47.x[i] === 2)).toBe(true);
    expect(blandNotes(flat, labels).map((n) => n.text).join(' ')).toMatch(/No test of normality/);
  });
});

describe('the sheet and the words', () => {
  it('lays the bias, the limits with their intervals, the slope and the normality', () => {
    const sheet = blandSheet(read(BLAND), labels, 4);
    const row = (k: string) => sheet.rows.find((r) => r.key === k);
    expect(row('n')?.cells[0]).toBe('10');
    expect(row('bias')?.cells[0]).toBe('2.04');
    expect(row('bias-ci')?.cells[0]).toBe('1.06 to 3.02');
    expect(row('bias-df')?.cells[0]).toBe('9');
    expect(row('lower')?.cells[0]).toBe('-0.6445');
    expect(row('upper')?.cells[0]).toBe('4.725');
    expect(row('slope-p')?.cells[0]).not.toBe('');
    expect(sheet.corner).toMatch(/difference B − A/);
    expect(blandSheet(read(BLAND_RATIO), labels).rows.find((r) => r.key === 'bias')?.label).toMatch(/ratio/);
    expect(blandSheet(read(BLAND_PARTIAL), labels).rows.find((r) => r.key === 'bias')?.cells[1]).toBe('');
  });

  it('words the bias with its test, the limits and the proportional bias, with the references', () => {
    const text = interpretationText(blandInterpretation(read(BLAND), labels, 'Bland-Altman agreement', { xLabel: 'Method A' }, 4));
    expect(text).toContain('B against Method A: the mean difference (the bias) was 2.04');
    expect(text).toContain('so the methods differ on average');
    expect(text).toContain('Ninety-five percent of the differences are expected between -0.6445');
    expect(text).toContain('there is a proportional bias');
    expect(text).toMatch(/Bland-Altman.*\[\d\]/s);
    expect(text).toContain('Bland JM, Altman DG. Statistical methods');
    expect(text).toContain('Measuring agreement in method comparison studies');
    const ratio = interpretationText(blandInterpretation(read(BLAND_RATIO), labels, 'x', { xLabel: 'Method A' }, 4));
    expect(ratio).toContain('on average it read 1.076 times Method A');
  });
});

describe('blandRScript', () => {
  it('has the data, the limits and their standard errors in base R', () => {
    const req = blandRequest({ scale: 'ratio' }, 0.95, blandInput(pairsTable()));
    if (!req) throw new Error('no request');
    const script = blandRScript(req, { [req.input.series[0].id]: 'B' }, 'T', 'A');
    expect(script).toContain('ratio <- TRUE');
    expect(script).toContain('sel <- s * sqrt(1 / n + k^2 / (2 * (n - 1)))');
    expect(script).toContain('lm(d ~ m)');
    expect(script).not.toMatch(/library\(/);
  });
});

describe('the Bland-Altman plot', () => {
  it('draws the points, the bias, the limits and the bands, each with its values', () => {
    const g = read(BLAND).results[0];
    const pair = (v: typeof g.biasInterval): [number, number] => [v![0].value, v![1].value];
    const picture = blandPlot({ label: 'B', mean: g.points!.mean, difference: g.points!.difference, bias: g.bias!.value, biasInterval: pair(g.biasInterval), lower: g.lower!.value, lowerInterval: pair(g.lowerInterval), upper: g.upper!.value, upperInterval: pair(g.upperInterval), trend: { intercept: 0, slope: 0.1 }, ratio: false });
    expect(picture?.svg).toContain('Bias 2.04');
    expect(picture?.svg).toContain('Lower limit of agreement');
    expect((picture?.svg.match(/<circle/g) ?? []).length).toBe(10);
    expect(picture?.svg).toContain('Proportional bias');
    expect(picture?.svg).toContain('Difference B − A');
    expect(blandPlot({ label: 'x', mean: [], difference: [], bias: 0, biasInterval: [0, 0], lower: 0, lowerInterval: [0, 0], upper: 0, upperInterval: [0, 0], ratio: false })).toBeNull();
  });
});

describe('the settings in a project', () => {
  it('are set in one step, survive a save, and a bad scale is read as the difference with a note', () => {
    const xy = addAnalysis('b', 'xy', 'bland')(addDataTable('xy', 'xy', { sample: true })(createExampleProject()));
    const set = setBlandTest('b', { scale: 'ratio' }, 0.9)(xy);
    expect(set.analyses?.find((a) => a.id === 'b')).toMatchObject({ kind: 'bland', bland: { scale: 'ratio' }, level: 0.9 });
    expect(setBlandTest('b', { scale: 'ratio' }, 0.9)(set)).toBe(set);
    expect(setBlandTest('b', { scale: 'ratio' }, 1)(set)).toBe(set);
    expect(parseProject(stringifyProject(set)).analyses?.find((a) => a.id === 'b')?.bland).toEqual({ scale: 'ratio' });
    const bad = stringifyProject(set).replace('"scale": "ratio"', '"scale": "log"');
    const parsed = parseProjectWithNotes(bad);
    expect(parsed.project.analyses?.find((a) => a.id === 'b')?.bland).toEqual({ scale: 'difference' });
    expect(parsed.notes.join(' ')).toMatch(/scale/);
  });
});
