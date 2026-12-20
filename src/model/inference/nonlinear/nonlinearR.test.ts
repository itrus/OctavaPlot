import { describe, expect, it } from 'vitest';
import { STATS_PROTOCOL } from '../rReply';
import { readNonlinearReply } from './nonlinearReply';

/**
 * The nonlinear regression against the real R server (scripts/plumber2.R). Not part of the normal run: it needs R, so it runs only when
 * OCTAVA_R_URL names a server that runs the current file (for example OCTAVA_R_URL=http://127.0.0.1:51001 npx vitest run nonlinearR).
 */
const R_URL = process.env.OCTAVA_R_URL;

async function run(request: unknown): Promise<unknown> {
  const res = await fetch(`${R_URL}/v1/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
  expect(res.ok).toBe(true);
  return res.json();
}

describe.skipIf(!R_URL)('nonlinear regression in R', () => {
  it('compares three-parameter curves of opposite trends each with its own Hill slope (1 rising, -1 falling), not that of the first series', async () => {
    // The same bottom (0), top (100) and EC50 (3), rising in A and falling in B, with a little noise: every parameter is the same in both.
    const x = [0.1, 0.3, 1, 3, 10, 30, 100, 0.1, 0.3, 1, 3, 10, 30, 100];
    const noise = [0.8, -0.6, 0.4, -0.9, 0.7, -0.3, 0.5, -0.4, 0.6, -0.7, 0.3, -0.5, 0.9, -0.2];
    const curve = (hill: number) => x.map((v, i) => 100 / (1 + (3 / v) ** hill) + noise[i]);
    const reply = await run({
      protocol: STATS_PROTOCOL,
      procedure: 'nonlinear',
      options: { level: 0.95, model: 'dr3', xScale: 'conc' },
      input: { design: 'xy', series: [{ id: 'a', x, y: curve(1) }, { id: 'b', x, y: curve(-1) }] },
    });
    const read = readNonlinearReply(reply);
    if (!read.ok) throw new Error(read.error);
    expect(read.reply.results.map((g) => g.unavailable)).toEqual([undefined, undefined]);
    const rows = read.reply.comparison;
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const row of rows) {
      expect(row.unavailable, row.parameter).toBeUndefined();
      // Sharing a parameter that is the same in both series costs little: the shared fit is close to the separate fits, and the F test does not reject it.
      expect(row.sumSqShared!.value, row.parameter).toBeLessThan(2 * row.sumSqSeparate!.value + 1);
      expect(row.p!.value, row.parameter).toBeGreaterThan(0.05);
    }
  }, 60000);
});
