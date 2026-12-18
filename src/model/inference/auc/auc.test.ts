import { describe, expect, it } from 'vitest';
import { createColumnTable, createXyTable } from '../../defaults';
import type { DataTable, ReplicateLayout } from '../../types';
import { interpretationText } from '../methods';
import { aucRScript } from '../rScript';
import { aucInput, aucRequest, aucTestOf, DEFAULT_AUC_TEST } from './auc';
import { readAucReply } from './aucReply';
import { aucInterpretation, aucNotes, aucSheet } from './aucText';

function table(columns: Array<Array<number | null>>, layout: ReplicateLayout = { kind: 'single' }): DataTable {
  const t = createXyTable('Time', false, layout);
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}

describe('aucInput and aucRequest', () => {
  it('refuses what is not an XY table, in its own words, and sends every replicate with the baseline', () => {
    expect(aucInput(createColumnTable('C', true)).refusal).toMatch(/The area under the curve needs an XY table/);
    expect(aucTestOf({})).toEqual(DEFAULT_AUC_TEST);
    const t = table([[0, 1, 2, 4], [0, 3, 2, -1], [1, 4, 3, 0]], { kind: 'replicates', n: 2 });
    const req = aucRequest({ baseline: 1 }, 0.95, aucInput(t));
    expect(req).toMatchObject({ procedure: 'auc', options: { level: 0.95, baseline: 1 }, input: { design: 'xy' } });
    expect(req?.input.series).toHaveLength(1);
    expect(req?.input.series[0].x).toEqual([0, 1, 2, 4, 0, 1, 2, 4]);
    expect(req?.input.series[0].y).toEqual([0, 3, 2, -1, 1, 4, 3, 0]);
  });
});

// The numbers R gave on the test server (contract 32): replicates at every X (with a standard error), single values (none), one X only (no area).
const R1 = { id: 'r', n: 8, points: 4, area: 3, above: 3.79166666666667, below: -0.791666666666667, se: 1.06066017177982, df: 2.84210526315789, interval: [-0.484102476834175, 6.48410247683418], highest: { x: 1, y: 3.5 }, lowest: { x: 4, y: -0.5 }, from: 0, to: 4, warnings: [], output: 'table' };
const NA = (reason: string) => ({ special: 'NA', reason });
const WHY = 'an X has a single value: the standard error of the area needs two or more values at every X';
const R2 = { id: 's', n: 3, points: 3, area: 4, above: 4, below: 0, se: NA(WHY), df: NA(WHY), interval: [NA(WHY), NA(WHY)], highest: { x: 2, y: 5 }, lowest: { x: 0, y: 1 }, from: 0, to: 2, warnings: [], output: '' };
const R3 = { id: 'one', n: 2, points: 1, unavailable: 'an area needs at least 2 different X values', unavailableCode: 'too_few_points' };
const REPLY = { status: 'partial', procedure: 'auc', options: { level: 0.95, baseline: 1 }, results: [R1, R2, R3], adjustment: null, errors: [], provenance: { protocol: 1, contract: 32, r: '4.6.0' } };
const labels = { r: 'Rep', s: 'Single', one: 'One' };

describe('the reply, its sheet and its words', () => {
  it('shows the net area with its error when there is one, the areas above and below, and the highest and lowest points', () => {
    const read = readAucReply(REPLY);
    if (!read.ok) throw new Error(read.error);
    const sheet = aucSheet(read.reply, labels, 4);
    expect(sheet.corner).toBe('Area under the curve (baseline Y = 1)');
    const row = (key: string) => sheet.rows.find((r) => r.key === key);
    expect(row('area')?.cells).toEqual(['3', '4', '']);
    expect(row('se')?.cells).toEqual(['1.061', '', '']);
    expect(row('ci')?.cells).toEqual(['-0.4841 to 6.484', '', '']);
    expect(row('df')?.cells).toEqual(['2.842', '', '']);
    expect(row('above')?.cells).toEqual(['3.792', '4', '']);
    expect(row('below')?.cells).toEqual(['-0.7917', '0', '']);
    expect(row('hx')?.cells).toEqual(['1', '2', '']);
    expect(row('points')?.cells).toEqual(['4', '3', '1']);
  });

  it('leaves the error rows out when no series has one, and says why a series has no area', () => {
    const read = readAucReply({ ...REPLY, results: [R2, R3] });
    if (!read.ok) throw new Error(read.error);
    expect(aucSheet(read.reply, labels).rows.map((r) => r.key)).not.toContain('se');
    expect(aucNotes(read.reply.results[1], labels)[0].text).toBe('No area: an area needs at least 2 different X values.');
    // Single values everywhere: no standard error is expected, so nothing is said; replicates at some X only: the reason is given.
    expect(aucNotes(read.reply.results[0], labels)).toEqual([]);
    expect(aucNotes({ ...read.reply.results[0], n: 4 }, labels)[0].text).toBe(`No standard error: ${WHY}.`);
  });

  it('words the area of each series with its interval and its parts above and below the baseline', () => {
    const read = readAucReply(REPLY);
    if (!read.ok) throw new Error(read.error);
    const text = interpretationText(aucInterpretation(read.reply, labels, 'Area under the curve', { xLabel: 'Time' }));
    expect(text).toContain('Rep: the area between the curve and Y = 1 from Time = 0 to 4 was 3 (SE 1.061, 95% CI [-0.4841, 6.484]): 3.792 above and -0.7917 below it. The highest mean was 3.5 at Time = 1.');
    expect(text).toContain('Single: the area between the curve and Y = 1 from Time = 0 to 2 was 4.');
    expect(text).toContain('One: no area, because an area needs at least 2 different X values.');
    expect(text).toContain('trapezoidal rule');
  });
});

describe('aucRScript', () => {
  it('averages the values at each X, adds the trapezoids from the baseline and gives the standard error with replicates', () => {
    const t = table([[0, 1, 2, 4], [0, 3, 2, -1], [1, 4, 3, 0]], { kind: 'replicates', n: 2 });
    const req = aucRequest({ baseline: 1 }, 0.95, aucInput(t));
    if (!req) throw new Error('no request');
    const script = aucRScript(req, { [req.input.series[0].id]: 'Rep' }, 'T', 'Time');
    expect(script).toContain('baseline <- 1');
    expect(script).toContain('w <- c(dx, 0) / 2 + c(0, dx) / 2');
    expect(script).toContain('"Rep" = data.frame(x = c(0, 1, 2, 4, 0, 1, 2, 4), y = c(0, 3, 2, -1, 1, 4, 3, 0))');
    expect(script).toContain('qt(1 - (1 - level) / 2, df)');
  });
});
