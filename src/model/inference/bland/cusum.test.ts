import { describe, expect, it } from 'vitest';
import { CURVE73, CURVE_DATA73, EXACT73, LINE73, PAIRS73 } from '../__tests__/blandReplies';
import { blandInput, blandRequest } from './bland';
import { readBlandReply } from './blandReply';
import { blandNotes, blandSheet } from './blandText';
import { blandRScript } from '../rScript';
import { createXyTable } from '../../defaults';
import type { DataTable } from '../../types';

const read = (reply: unknown) => {
  const r = readBlandReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { s: 'B', curve: 'Curve', exact: 'Exact' };

/** The Cusum statistic by the published steps, written out here without the code of the server (scores as in the mcr package). */
function cusum(x: number[], y: number[], a: number, b: number) {
  const res = y.map((v, i) => v - a - b * x[i]);
  const up = res.filter((r) => r > 0).length, dn = res.filter((r) => r < 0).length;
  const dist = x.map((v, i) => (y[i] + v / b - a) / Math.sqrt(1 + 1 / (b * b)));
  const order = x.map((_, i) => i).sort((i, j) => dist[i] - dist[j]);
  let c = 0, mx = 0;
  for (const i of order) {
    c += res[i] > 0 ? Math.sqrt(dn / up) : res[i] < 0 ? -Math.sqrt(up / dn) : 0;
    mx = Math.max(mx, Math.abs(c));
  }
  return { up, dn, max: mx, h: mx / Math.sqrt(up + dn) };
}

describe('the Cusum statistic of linearity of the Passing-Bablok regression', () => {
  it('matches the steps worked out here on the ten pairs and on a curve', () => {
    for (const [reply, data] of [[LINE73, PAIRS73], [CURVE73, CURVE_DATA73]] as const) {
      const g = read(reply).results[0];
      const pb = g.passingBablok!;
      const want = cusum(data.x, data.y, pb.intercept!.value, pb.slope!.value);
      expect(pb.cusum!.above).toBe(want.up);
      expect(pb.cusum!.below).toBe(want.dn);
      expect(pb.cusum!.max!.value).toBeCloseTo(want.max, 9);
      expect(pb.cusum!.h!.value).toBeCloseTo(want.h, 9);
    }
  });
  it('is larger for the curve than for the straight points', () => {
    expect(read(CURVE73).results[0].passingBablok!.cusum!.h!.value).toBeGreaterThan(read(LINE73).results[0].passingBablok!.cusum!.h!.value);
  });
  it('says why points exactly on the line have none', () => {
    const c = read(EXACT73).results[0].passingBablok!.cusum!;
    expect(c.max).toBeUndefined();
    expect(c.unavailable).toContain('all on the line or all on one side');
    expect(blandNotes(read(EXACT73).results[0], labels).map((x) => x.text).join(' ')).toContain('No Cusum statistic of linearity');
  });
  it('is in the sheet with its note that there is no P value', () => {
    const reply = read(LINE73);
    const sheet = blandSheet(reply, labels);
    expect(sheet.rows.find((r) => r.key === 'pb-cusum-n')!.cells[0]).toBe('5 / 5');
    expect(sheet.rows.find((r) => r.key === 'pb-cusum-h')!.cells[0]).toContain('0.6325');
    expect(blandNotes(reply.results[0], labels).map((x) => x.text).join(' ')).toContain('without a P value');
  });
  it('is in the R script of the app', () => {
    const t = createXyTable('A', false, { kind: 'single' });
    const cols = [PAIRS73.x, PAIRS73.y];
    const table: DataTable = { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: cols[gi]?.[ri] ?? null })) })) };
    const req = blandRequest({ scale: 'difference', passingBablok: true }, 0.95, blandInput(table));
    if (!req) throw new Error('no request');
    const script = blandRScript(req, { [req.input.series[0].id]: 'B' }, 'T', 'A');
    expect(script).toContain('Cusum: above');
    expect(script).toContain('sqrt(dn / up)');
  });
});
