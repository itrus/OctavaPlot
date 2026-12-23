import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setBlandTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { BOTH72, DEMING72, LOW72, NOLINE72, PAIRS72, TWO72 } from '../__tests__/blandReplies';
import { blandRScript } from '../rScript';
import { blandInput, blandRequest, normalBlandTest, sameBlandTest } from './bland';
import { readBlandReply } from './blandReply';
import { blandInterpretation, blandNotes, blandSheet } from './blandText';
import { interpretationText } from '../methods';

const read = (reply: unknown) => {
  const r = readBlandReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { s: 'B', two: 'Two' };
const span = (v: { value: number }[] | undefined) => v!.map((x) => x.value);

function pairsTable(): DataTable {
  const t = createXyTable('A', false, { kind: 'single' });
  const columns = [PAIRS72.x, PAIRS72.y];
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}

describe('the bootstrap intervals of the lines of the comparison', () => {
  it('match R run by hand with the same seed (set.seed(20261222), sample.int, quantile type 7) for the Deming line', () => {
    // R by hand on the ten pairs, 1000 resamples: slope 1.084337178 to 1.130630914, intercept -1.4374920391 to -0.1207538164 (the jackknife gives 1.08312 to 1.13883 for the slope).
    const d = read(BOTH72).results[0].deming!;
    expect(d.bootstrap!.replicates).toBe(1000);
    expect(d.bootstrap!.used).toBe(1000);
    const s = span(d.bootstrap!.slopeInterval), i = span(d.bootstrap!.interceptInterval);
    expect(s[0]).toBeCloseTo(1.084337178, 8);
    expect(s[1]).toBeCloseTo(1.130630914, 8);
    expect(i[0]).toBeCloseTo(-1.4374920391, 8);
    expect(i[1]).toBeCloseTo(-0.1207538164, 8);
    expect(d.slope!.value).toBeGreaterThan(s[0]);
    expect(d.slope!.value).toBeLessThan(s[1]);
  });
  it('match R run by hand for the Passing-Bablok line, and the jackknife of the Deming line is unchanged', () => {
    // R by hand: slope 1.075 to 1.133333333, intercept -1.5 to 0.25.
    const reply = read(BOTH72);
    const p = reply.results[0].passingBablok!;
    expect(span(p.bootstrap!.slopeInterval)[0]).toBeCloseTo(1.075, 8);
    expect(span(p.bootstrap!.slopeInterval)[1]).toBeCloseTo(1.133333333, 8);
    expect(span(p.bootstrap!.interceptInterval)).toEqual([-1.5, 0.25]);
    expect(reply.options.bootstrap).toBe(1000);
    expect(reply.results[0].deming!.slopeSe!.value).toBeCloseTo(0.01208004, 7);
  });
  it('are on the number of resamples asked, for a Deming line alone', () => {
    const reply = read(DEMING72);
    expect(reply.options.bootstrap).toBe(500);
    expect(reply.results[0].deming!.bootstrap!.replicates).toBe(500);
    expect(reply.results[0].passingBablok).toBeUndefined();
  });
  it('are left out for a series that has no line, and are refused without a line or with too few resamples', () => {
    const two = read(TWO72).results[0];
    expect(two.deming!.bootstrap).toBeUndefined();
    expect(readBlandReply(NOLINE72).ok).toBe(false);
    expect(JSON.stringify(NOLINE72)).toContain('options.bootstrap');
    expect(readBlandReply(LOW72).ok).toBe(false);
    expect(JSON.stringify(LOW72)).toContain('200 to 10000');
  });
  it('are rows of the sheet, a sentence of the methods, and no note when they were found', () => {
    const reply = read(BOTH72);
    const sheet = blandSheet(reply, labels);
    const keys = sheet.rows.map((r) => r.key);
    expect(keys).toEqual(expect.arrayContaining(['dem-slope-boot', 'dem-intercept-boot', 'pb-slope-boot', 'pb-intercept-boot']));
    const row = sheet.rows.find((r) => r.key === 'dem-slope-boot')!;
    expect(row.label).toContain('1000 resamples');
    expect(row.cells[0]).toContain('1.084');
    expect(blandNotes(reply.results[0], labels).filter((x) => /bootstrap/i.test(x.text))).toEqual([]);
    const text = interpretationText(blandInterpretation(reply, labels, 'h', { xLabel: 'A' }));
    expect(text).toContain('resample the pairs of points 1000 times');
    expect(blandSheet(read(DEMING72), labels).rows.some((r) => r.key === 'pb-slope-boot')).toBe(false);
  });
});

describe('the settings of the bootstrap', () => {
  it('are kept with a line only, from 200 to 10000, and are part of what makes two settings the same', () => {
    expect(normalBlandTest({ scale: 'difference', bootstrap: 1000 })).toEqual({ scale: 'difference' });
    expect(normalBlandTest({ scale: 'difference', deming: 1, bootstrap: 100 })).toEqual({ scale: 'difference', deming: 1 });
    expect(normalBlandTest({ scale: 'difference', deming: 1, bootstrap: 12.5 })).toEqual({ scale: 'difference', deming: 1 });
    expect(normalBlandTest({ scale: 'difference', passingBablok: true, bootstrap: 10000 })).toEqual({ scale: 'difference', passingBablok: true, bootstrap: 10000 });
    expect(sameBlandTest({ scale: 'difference', deming: 1, bootstrap: 500 }, { scale: 'difference', deming: 1, bootstrap: 1000 })).toBe(false);
    const req = blandRequest({ scale: 'difference', deming: 1, bootstrap: 500 }, 0.95, blandInput(pairsTable()));
    expect(req?.options).toMatchObject({ deming: 1, bootstrap: 500 });
  });
  it('survive a save, and a bad value is left out with a note', () => {
    const xy = addAnalysis('b', 'xy', 'bland')(addDataTable('xy', 'xy', { sample: true })(createExampleProject()));
    const set = setBlandTest('b', { scale: 'difference', deming: 2, bootstrap: 2000 }, 0.9)(xy);
    expect(parseProject(stringifyProject(set)).analyses?.find((a) => a.id === 'b')?.bland).toEqual({ scale: 'difference', deming: 2, bootstrap: 2000 });
    const bad = parseProjectWithNotes(stringifyProject(set).replace('"bootstrap": 2000', '"bootstrap": 50'));
    expect(bad.project.analyses?.find((a) => a.id === 'b')?.bland).toEqual({ scale: 'difference', deming: 2 });
    expect(bad.notes.join(' ')).toMatch(/bootstrap had an invalid value/);
    const lone = parseProjectWithNotes(stringifyProject(set).replace('"deming": 2,', ''));
    expect(lone.notes.join(' ')).toMatch(/bootstrap was left out/);
  });
  it('are in the R script: the resampling with the fixed seed for each line asked for', () => {
    const input = blandInput(pairsTable());
    const req = blandRequest({ scale: 'difference', deming: 1, passingBablok: true, bootstrap: 1000 }, 0.95, input);
    if (!req) throw new Error('no request');
    const script = blandRScript(req, { [req.input.series[0].id]: 'B' }, 'T', 'A');
    expect(script).toContain('B <- 1000');
    expect(script).toContain('set.seed(20261222L)');
    expect(script).toContain('boot_line(a, b, deming_fit)');
    expect(script).toContain('boot_line(a, b, pb_fit)');
    const demingOnly = blandRequest({ scale: 'difference', deming: 1, bootstrap: 300 }, 0.95, input);
    if (!demingOnly) throw new Error('no request');
    const s2 = blandRScript(demingOnly, { [demingOnly.input.series[0].id]: 'B' }, 'T', 'A');
    expect(s2).not.toContain('pb_fit');
    const plain = blandRequest({ scale: 'difference', deming: 1 }, 0.95, input);
    if (!plain) throw new Error('no request');
    expect(blandRScript(plain, { [plain.input.series[0].id]: 'B' }, 'T', 'A')).not.toContain('boot_line');
  });
});
