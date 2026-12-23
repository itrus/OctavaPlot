import { describe, expect, it } from 'vitest';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { addAnalysis, addDataTable, setRocTest } from '../../../state/commands';
import { createExampleProject, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { BAD77, DATA77, FULL77, LOWER77, MID77, PART77, PLAIN77 } from '../__tests__/rocReplies';
import { rocRScript } from '../rScript';
import { interpretationText } from '../methods';
import { normalRocTest, rocInput, rocRequest, sameRocTest, validPartialRange } from './roc';
import { readRocReply } from './rocReply';
import { rocInterpretation, rocSheet } from './rocText';

const read = (reply: unknown) => {
  const r = readRocReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { s: 'Marker' };

/** The partial area written out here: the curve as points (a tie moves both rates at once), each stretch between two different false positive rates from where the last point of the first leaves to where the first point of the next arrives. */
function partial(x: number[], y: number[], a: number, b: number) {
  const m = y.filter((v) => v === 1).length, n0 = y.length - m;
  const cuts = [...new Set(x)].sort((p, q) => q - p);
  const pts = [{ f: 0, t: 0 }, ...cuts.map((k) => ({ f: x.filter((v, i) => v >= k && y[i] === 0).length / n0, t: x.filter((v, i) => v >= k && y[i] === 1).length / m }))];
  const us = [...new Set(pts.map((p) => p.f))].sort((p, q) => p - q);
  const dep = us.map((u) => Math.max(...pts.filter((p) => p.f === u).map((p) => p.t)));
  const arr = us.map((u) => Math.min(...pts.filter((p) => p.f === u).map((p) => p.t)));
  let area = 0;
  for (let i = 0; i < us.length - 1; i++) {
    const lo = Math.max(us[i], a), hi = Math.min(us[i + 1], b);
    if (lo >= hi) continue;
    const at = (v: number) => dep[i] + ((arr[i + 1] - dep[i]) * (v - us[i])) / (us[i + 1] - us[i]);
    area += ((hi - lo) * (at(lo) + at(hi))) / 2;
  }
  const mn = ((b - a) * (a + b)) / 2;
  return { area, standardised: 0.5 * (1 + (area - mn) / (b - a - mn)) };
}

describe('the partial area under the ROC curve', () => {
  it('matches the steps worked out here, and R, on thirty points with ties', () => {
    for (const [reply, a, b, area, std] of [[PART77, 0, 0.2, 0.097777777778, 0.716049382716], [MID77, 0.1, 0.4, 0.211111111111, 0.802469135802]] as const) {
      const pa = read(reply).results[0].partialAuc!;
      const want = partial(DATA77.x, DATA77.y, a, b);
      expect(pa.area.value).toBeCloseTo(want.area, 10);
      expect(pa.standardised.value).toBeCloseTo(want.standardised, 10);
      expect(pa.area.value).toBeCloseTo(area, 10); // the same from an independent run in R (integrate over the pieces)
      expect(pa.standardised.value).toBeCloseTo(std, 10);
      expect([pa.from, pa.to]).toEqual([a, b]);
    }
  });
  it('over the whole range is the AUC, and does not depend on the direction of the score', () => {
    const full = read(FULL77).results[0];
    expect(full.partialAuc!.area.value).toBeCloseTo(full.auc!.value, 12);
    expect(full.partialAuc!.standardised.value).toBeCloseTo(full.auc!.value, 12);
    expect(read(LOWER77).results[0].partialAuc!.area.value).toBeCloseTo(read(PART77).results[0].partialAuc!.area.value, 12);
  });
  it('has the percentile bootstrap interval of R run with the same seed, and is not asked for unless wanted', () => {
    const pa = read(PART77).results[0].partialAuc!;
    expect(pa.areaInterval[0].value).toBeCloseTo(0.044444444444, 10);
    expect(pa.areaInterval[1].value).toBeCloseTo(0.164444444444, 10);
    expect(pa.replicates).toBe(2000);
    expect(pa.standardisedInterval[0].value).toBeLessThan(pa.standardised.value);
    expect(read(PLAIN77).results[0].partialAuc).toBeUndefined();
    expect(readBadOk()).toBe(false);
  });
  function readBadOk() { return readRocReply(BAD77).ok; }
  it('is in the sheet and the Interpretation, with the formula marked as not verified', () => {
    const reply = read(PART77);
    const sheet = rocSheet(reply, labels);
    expect(sheet.rows.find((r) => r.key === 'pauc')!.cells[0]).toBe('0.09778');
    expect(sheet.rows.find((r) => r.key === 'pauc-std')!.cells[0]).toBe('0.716');
    expect(sheet.rows.find((r) => r.key === 'pauc-ci')!.cells[0]).toContain('0.04444');
    expect(rocSheet(read(PLAIN77), labels).rows.some((r) => r.key === 'pauc')).toBe(false);
    const text = interpretationText(rocInterpretation(reply, labels, 'ROC', { xLabel: 'Score' }));
    expect(text).toContain('partial AUC over false positive rates');
    expect(text).toContain('not verified here');
  });
  it('is kept, checked, compared and written to the R script', () => {
    expect(validPartialRange({ from: 0, to: 0.2 })).toBe(true);
    for (const bad of [{ from: 0.5, to: 0.5 }, { from: -0.1, to: 0.5 }, { from: 0.1, to: 1.1 }, { from: Number.NaN, to: 1 }, { from: 'a', to: 1 }]) expect(validPartialRange(bad)).toBe(false);
    expect(normalRocTest({ direction: 'higher', partialAuc: { from: 0, to: 0.2 } })).toEqual({ direction: 'higher', partialAuc: { from: 0, to: 0.2 } });
    expect(normalRocTest({ direction: 'higher', partialAuc: { from: 0.3, to: 0.2 } })).toEqual({ direction: 'higher' });
    expect(sameRocTest({ direction: 'higher' }, { direction: 'higher', partialAuc: { from: 0, to: 1 } })).toBe(false);
    const t = createXyTable('A', false, { kind: 'single' });
    const cols = [DATA77.x, DATA77.y];
    const table: DataTable = { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: cols[gi]?.[ri] ?? null })) })) };
    const req = rocRequest({ direction: 'higher', partialAuc: { from: 0, to: 0.2 } }, 0.95, rocInput(table));
    if (!req) throw new Error('no request');
    expect(req.options).toEqual({ level: 0.95, direction: 'higher', partialAuc: { from: 0, to: 0.2 } });
    const script = rocRScript(req, { [req.input.series[0].id]: 'B' }, 'T', 'Score');
    expect(script).toContain('partial <- c(0, 0.2)');
    expect(script).toContain('McClish');
    expect(rocRScript({ ...req, options: { level: 0.95, direction: 'higher' } }, { [req.input.series[0].id]: 'B' }, 'T', 'Score')).not.toContain('partial_auc');
  });
  it('is saved in the project file, and an invalid range is dropped with a note', () => {
    const xy = addAnalysis('r', 'xy', 'roc')(addDataTable('xy', 'xy', { sample: true })(createExampleProject()));
    const set = setRocTest('r', { direction: 'higher', partialAuc: { from: 0.1, to: 0.3 } }, 0.95)(xy);
    expect(parseProject(stringifyProject(set)).analyses?.find((a) => a.id === 'r')?.roc).toEqual({ direction: 'higher', partialAuc: { from: 0.1, to: 0.3 } });
    const bad = JSON.parse(stringifyProject(set));
    bad.project.analyses.find((a: { id: string }) => a.id === 'r').roc.partialAuc = { from: 0.9, to: 0.1 };
    const again = parseProjectWithNotes(JSON.stringify(bad));
    expect(again.project.analyses?.find((a) => a.id === 'r')?.roc).toEqual({ direction: 'higher' });
    expect(again.notes.join(' ')).toContain('partialAuc had an invalid value');
  });
});
