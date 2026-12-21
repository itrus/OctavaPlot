import { describe, expect, it } from 'vitest';
import { rocPlot } from '../../../chart/export/rocPlot';
import { parseProject, stringifyProject } from '../../../state/serialize';
import { addAnalysis, addDataTable, setRocTest } from '../../../state/commands';
import { createExampleProject, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { NO_EVENT46, ROC, ROC_CUT, ROC_LOWER, ROC_PARTIAL, SCORES46 } from '../__tests__/contract46Replies';
import { interpretationText } from '../methods';
import { rocRScript } from '../rScript';
import { DEFAULT_ROC_TEST, normalRocTest, rocInput, rocRequest, rocTestOf } from './roc';
import { readRocReply } from './rocReply';
import { rocInterpretation, rocNotes, rocSheet } from './rocText';

const read = (reply: unknown) => {
  const r = readRocReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
function scoreTable(): DataTable {
  const t = createXyTable('Score', false, { kind: 'single' });
  const columns = [[1, 2, 3, 4], [0, 0, 1, 1]];
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}
const labels = { s: 'Marker', bad: 'Empty' };

/** The AUC and DeLong's standard error from the pairs, the slow way: every event against every non-event (ties half). */
function byPairs(x: number[], y: number[]) {
  const pos = x.filter((_, i) => y[i] === 1), neg = x.filter((_, i) => y[i] === 0);
  const v10 = pos.map((p) => neg.reduce((a, q) => a + (q < p ? 1 : q === p ? 0.5 : 0), 0) / neg.length);
  const v01 = neg.map((q) => pos.reduce((a, p) => a + (p > q ? 1 : p === q ? 0.5 : 0), 0) / pos.length);
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const variance = (v: number[]) => v.reduce((a, b) => a + (b - mean(v)) ** 2, 0) / (v.length - 1);
  return { auc: mean(v10), se: Math.sqrt(variance(v10) / pos.length + variance(v01) / neg.length), u: mean(v10) * pos.length * neg.length };
}

describe('the request', () => {
  it('refuses a table that is not XY, in its own words, and keeps the settings with their defaults', () => {
    expect(rocTestOf({})).toEqual(DEFAULT_ROC_TEST);
    expect(normalRocTest({ direction: 'lower', cutoff: Number.NaN })).toEqual({ direction: 'lower' });
    expect(normalRocTest({ direction: 'higher', cutoff: 3 })).toEqual({ direction: 'higher', cutoff: 3 });
    const input = rocInput(scoreTable());
    const req = rocRequest({ direction: 'lower', cutoff: 2 }, 0.9, input);
    expect(req).toMatchObject({ procedure: 'roc', options: { level: 0.9, direction: 'lower', cutoff: 2 }, input: { design: 'xy' } });
    expect(rocRequest({ direction: 'higher' }, 0.9, input)?.options).toEqual({ level: 0.9, direction: 'higher' });
  });
});

describe('the reply of R (contract 46)', () => {
  it('has the AUC, U and DeLong standard error of the pairs counted by hand', () => {
    const g = read(ROC).results[0];
    const hand = byPairs(SCORES46.x, SCORES46.y);
    expect(g.auc?.value).toBeCloseTo(hand.auc, 12);
    expect(g.u?.value).toBeCloseTo(hand.u, 10);
    expect(g.se?.value).toBeCloseTo(hand.se, 10);
    expect(hand.u).toBe(48.5);
    // The test of AUC = 0.5 and the interval are on that standard error.
    expect(g.z?.value).toBeCloseTo((hand.auc - 0.5) / hand.se, 10);
    expect(g.interval?.[0].value).toBeCloseTo(hand.auc - 1.959963984540054 * hand.se, 8);
    expect(g.interval?.[1].value).toBe(1);
  });

  it('takes the first (stricter) cutoff of equal Youden J, and measures it with exact intervals', () => {
    const y = read(ROC).results[0].youden;
    expect(y).toMatchObject({ tp: 5, fp: 1, tn: 7, fn: 3 });
    expect(y?.cutoff?.value).toBe(10);
    expect(y?.sensitivity.value.value).toBe(0.625);
    expect(y?.specificity.value.value).toBe(0.875);
    expect(y?.youdenJ.value).toBe(0.5);
    expect(y?.positiveLikelihoodRatio.value).toBeCloseTo(5, 12);
    // Clopper-Pearson of 5 out of 8 (R's binom.test).
    expect(y?.sensitivity.interval[0].value).toBeCloseTo(0.244863216, 8);
    expect(y?.sensitivity.interval[1].value).toBeCloseTo(0.914767, 5);
  });

  it('runs the curve from (0, 0) to (1, 1) and measures the chosen cutoff when one is given', () => {
    const g = read(ROC).results[0];
    expect(g.curve?.fpr[0]).toBe(0);
    expect(g.curve?.tpr.at(-1)).toBe(1);
    expect(g.curve?.fpr.at(-1)).toBe(1);
    expect(read(ROC).results[0].atCutoff).toBeUndefined();
    const at = read(ROC_CUT).results[0].atCutoff;
    expect(at).toMatchObject({ tp: 6, fp: 2, tn: 6, fn: 2 });
    expect(at?.cutoff?.value).toBe(8);
  });

  it('turns the score for lower: the AUC is 1 minus the other, with a warning', () => {
    const g = read(ROC_LOWER).results[0];
    expect(g.auc?.value).toBeCloseTo(1 - 0.7578125, 12);
    expect(g.warnings.join(' ')).toMatch(/below 0\.5|less than 0\.5|< 0\.5/i);
    expect(rocNotes(g, labels).length).toBeGreaterThan(0);
  });

  it('says why a series has no curve', () => {
    const r = read(ROC_PARTIAL);
    expect(r.status).toBe('partial');
    const bad = r.results[1];
    expect(bad.unavailable).toBeTruthy();
    expect(rocNotes(bad, labels)[0].text).toMatch(/^No ROC curve: /);
    expect(NO_EVENT46.y.every((v) => v === 0)).toBe(true);
  });
});

describe('the sheet and the words', () => {
  it('lays the AUC and its test, then the measures at the best cutoff and at the chosen one', () => {
    const sheet = rocSheet(read(ROC_CUT), { s: 'Marker' }, 4);
    const row = (k: string) => sheet.rows.find((r) => r.key === k);
    expect(row('auc')?.cells[0]).toBe('0.7578');
    expect(row('pos')?.cells[0]).toBe('8');
    expect(row('u')?.cells[0]).toBe('48.5');
    expect(row('best-cut')?.cells[0]).toBe('10');
    expect(row('best-sens')?.cells[0]).toMatch(/^0\.625 \(0\.2449 to 0\.9148\)$/);
    expect(row('at-cut')?.cells[0]).toBe('8');
    expect(row('at-counts')?.cells[0]).toBe('6, 2, 6, 2');
    expect(rocSheet(read(ROC), { s: 'Marker' }).rows.some((r) => r.key.startsWith('at-'))).toBe(false);
  });

  it('leaves the cells of a series without a curve empty', () => {
    const sheet = rocSheet(read(ROC_PARTIAL), labels, 4);
    expect(sheet.rows.find((r) => r.key === 'auc')?.cells[1]).toBe('');
  });

  it('words the area with its test, the best cutoff and the methods with their references', () => {
    const text = interpretationText(rocInterpretation(read(ROC_CUT), { s: 'Marker' }, 'ROC curve', { xLabel: 'Score' }, 4));
    expect(text).toContain('Marker: Score separated 8 events from 8 non-events with an area under the ROC curve of 0.7578');
    expect(text).toContain('so the score separates the outcomes better than chance');
    expect(text).toContain('The best cutoff by Youden\'s J (0.5) was 10');
    expect(text).toContain('At the cutoff 8: sensitivity 0.75');
    expect(text).toMatch(/DeLong.*\[\d\]/s);
    expect(text).toMatch(/Clopper-Pearson.*\[\d\]/s);
    expect(text).toContain('DeLong ER');
  });
});

describe('rocRScript', () => {
  it('has the data, the pairs, DeLong and the cutoffs in base R', () => {
    const req = rocRequest({ direction: 'lower', cutoff: 8 }, 0.95, rocInput(scoreTable()));
    if (!req) throw new Error('no request');
    const script = rocRScript(req, { [req.input.series[0].id]: 'Marker' }, 'T', 'Score');
    expect(script).toContain('direction <- "lower"');
    expect(script).toContain('cutoff <- 8');
    expect(script).toContain('v10 <- sapply(pos');
    expect(script).toContain('binom.test');
    expect(script).not.toMatch(/library\(/);
  });
});

describe('the ROC plot', () => {
  it('draws the curve, the diagonal and the two marks, each with its values', () => {
    const g = read(ROC_CUT).results[0];
    const pt = (m: NonNullable<typeof g.youden>) => ({ fpr: 1 - m.specificity.value.value, tpr: m.sensitivity.value.value, cutoff: m.cutoff?.value ?? 0 });
    const picture = rocPlot([{ label: 'Marker', ...g.curve!, auc: g.auc!.value, best: g.youden && pt(g.youden), chosen: g.atCutoff && pt(g.atCutoff) }]);
    expect(picture?.svg).toContain('Marker (AUC 0.7578)');
    expect(picture?.svg).toContain('<polyline');
    expect(picture?.svg).toContain('<polygon');
    expect(picture?.svg).toContain("Best cutoff by Youden&apos;s J".replace('&apos;', "'"));
    expect(picture?.svg).toContain('Cutoff 8: sensitivity 0.75, specificity 0.75');
    expect(rocPlot([])).toBeNull();
  });
});

describe('the settings in a project', () => {
  it('are set in one step, refused for a bad cutoff, and survive a save', () => {
    const xy = addAnalysis('r', 'xy', 'roc')(addDataTable('xy', 'xy', { sample: true })(createExampleProject()));
    const set = setRocTest('r', { direction: 'lower', cutoff: 3 }, 0.9)(xy);
    expect(set.analyses?.find((a) => a.id === 'r')).toMatchObject({ kind: 'roc', roc: { direction: 'lower', cutoff: 3 }, level: 0.9 });
    expect(setRocTest('r', { direction: 'lower', cutoff: 3 }, 0.9)(set)).toBe(set);
    expect(setRocTest('r', { direction: 'lower', cutoff: Number.NaN }, 0.9)(set)).toBe(set);
    const back = parseProject(stringifyProject(set));
    expect(back.analyses?.find((a) => a.id === 'r')?.roc).toEqual({ direction: 'lower', cutoff: 3 });
  });
});
