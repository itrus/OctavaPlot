import { describe, expect, it } from 'vitest';
import { createColumnTable, createXyTable } from '../defaults';
import type { DataTable, MatchedTest } from '../types';
import { DEFAULT_MATCHED_TEST, MATCHED_INFO, matchedInput, matchedRequest, matchedTestOf } from './matched';
import { readCochranReply, readMcNemarReply, type CochranReply, type McNemarReply } from './matchedReply';
import { cochranInterpretation, cochranSheet, matchedNotes, mcnemarInterpretation, mcnemarSheet } from './matchedText';
import { interpretationText } from './methods';
import { matchedRScript } from './rScript';
import { CQ_REPLY, MC_CHISQ_REPLY, MC_EXACT_REPLY, MC_SAME_REPLY } from './__tests__/rReplies';

const MCNEMAR = DEFAULT_MATCHED_TEST;
const COCHRAN: MatchedTest = { procedure: 'cochran_q', test: 'chisq' };

/** A column table of 0 and 1 (null = empty cell); every cell has an ID of its own. */
function table(columns: Array<Array<number | null>>, excluded: Array<[number, number]> = []): DataTable {
  const t = createColumnTable('Matched', false);
  const rows = Math.max(...columns.map((c) => c.length)) + 2;
  return {
    ...t,
    rowCount: rows,
    rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, title: '' })),
    groups: columns.map((cells, gi) => ({
      ...t.groups[0],
      id: `c${gi + 1}`,
      name: `Visit ${gi + 1}`,
      observations: Array.from({ length: rows }, (_, ri) => ({ id: `o${gi}-${ri}`, value: cells[ri] ?? null, ...(excluded.some(([g, r]) => g === gi && r === ri) ? { excluded: true } : {}) })),
    })),
  };
}

describe('matchedInput', () => {
  it('refuses a table that is not a column table, with the reason', () => {
    expect(matchedInput(createXyTable('C', false), MCNEMAR).refusal).toMatch(/needs a column table of 0 and 1/);
  });

  it("McNemar: takes the first two columns, with a note naming the others", () => {
    const input = matchedInput(table([[1, 0, 1], [0, 0, 1], [1, 1, 1]]), MCNEMAR);
    expect(input.refusal).toBeNull();
    expect(input.conditions.map((c) => [c.id, c.values])).toEqual([['c1', [1, 0, 1]], ['c2', [0, 0, 1]]]);
    expect(input.subjects).toBe(3);
    expect(input.notes).toEqual(['Only the first two columns are compared; Visit 3 is not used.']);
  });

  it('refuses fewer than 2 columns, and an empty first or second column', () => {
    expect(matchedInput(table([[1, 0]]), MCNEMAR).refusal).toMatch(/needs 2 columns/);
    expect(matchedInput(table([[1, 0], []]), MCNEMAR).refusal).toMatch(/Visit 2 has none/);
  });

  it('leaves out (and counts) a subject with an empty or excluded value under a condition used', () => {
    const input = matchedInput(table([[1, 0, null, 1, 1], [0, 0, 1, null, 1]], [[0, 4]]), MCNEMAR);
    expect(input.conditions.map((c) => c.values)).toEqual([[1, 0], [0, 0]]);
    expect(input.subjects).toBe(2);
    expect(input.notes).toEqual(['3 subjects with an empty or excluded value under some condition were left out.']);
  });

  it('refuses a value that is not 0 or 1, naming the cell and the row', () => {
    expect(matchedInput(table([[1, 2, 0], [0, 1, 1]]), MCNEMAR).refusal).toBe('The cell of Visit 1 in row 2 holds 2; a matched outcome must be 0 (no outcome) or 1 (the outcome).');
    expect(matchedInput(table([[1, 0], [0.5, 1]]), COCHRAN).refusal).toMatch(/Visit 2 in row 1 holds 0.5/);
  });

  it('refuses when no subject has a value under every condition', () => {
    expect(matchedInput(table([[1, null], [null, 0]]), MCNEMAR).refusal).toBe('No subject has a value under every condition.');
  });

  it("Cochran's Q: takes every column with values (at least 2), and says which were not used", () => {
    const input = matchedInput(table([[1, 0, 1], [], [0, 0, 1], [1, 1, 1]]), COCHRAN);
    expect(input.conditions.map((c) => c.id)).toEqual(['c1', 'c3', 'c4']);
    expect(input.notes).toEqual(['Not used: the column Visit 2 has no values.']);
    expect(matchedInput(table([[1, 0], []]), COCHRAN).refusal).toMatch(/at least 2 columns with values/);
  });
});

describe('matchedRequest', () => {
  const t = table([[1, 0, 1], [0, 0, 1], [1, 1, 1]]);

  it('sends the values of each condition by ID; the test only for McNemar', () => {
    expect(matchedRequest({ ...MCNEMAR, test: 'exact' }, 0.9, matchedInput(t, MCNEMAR))).toEqual({
      protocol: 1,
      procedure: 'mcnemar',
      options: { level: 0.9, test: 'exact' },
      input: { design: 'matched', conditions: [{ id: 'c1', values: [1, 0, 1] }, { id: 'c2', values: [0, 0, 1] }] },
    });
    expect(matchedRequest(COCHRAN, 0.95, matchedInput(t, COCHRAN))).toEqual({
      protocol: 1,
      procedure: 'cochran_q',
      options: { level: 0.95 },
      input: { design: 'matched', conditions: [{ id: 'c1', values: [1, 0, 1] }, { id: 'c2', values: [0, 0, 1] }, { id: 'c3', values: [1, 1, 1] }] },
    });
  });

  it('has no request when the table is refused', () => {
    expect(matchedRequest(MCNEMAR, 0.95, matchedInput(table([[1, 0]]), MCNEMAR))).toBeNull();
  });
});

describe('the settings', () => {
  it('start as McNemar with the chi-squared test, and an analysis of another kind has the defaults', () => {
    expect(matchedTestOf({})).toEqual({ procedure: 'mcnemar', test: 'chisq' });
    expect(Object.keys(MATCHED_INFO)).toEqual(['mcnemar', 'cochran_q']);
  });
});

const readMc = (reply: unknown): McNemarReply => {
  const r = readMcNemarReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const readCq = (reply: unknown): CochranReply => {
  const r = readCochranReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const LABELS = { c1: 'Before', c2: 'After', c3: 'Later' };

describe("the reply of R to McNemar's test", () => {
  // R's own values for 40 subjects: 20 with the outcome under both conditions, 12 under the first only, 4 under the second only, 4 under neither.
  it('agrees with R for the chi-squared test: X-squared = 3.0625 on 1 df, p = 0.08012; odds ratio 3 with the exact interval 0.9092 to 12.76', () => {
    const reply = readMc(MC_CHISQ_REPLY);
    expect(reply.status).toBe('ok');
    expect(reply.options).toEqual({ level: 0.95, test: 'chisq' });
    const g = reply.results[0];
    expect(g.table).toEqual({ both: 20, firstOnly: 12, secondOnly: 4, neither: 4 });
    expect([g.n, g.a.events, g.b.events]).toEqual([40, 32, 24]);
    if (g.test.unavailable !== undefined || g.oddsRatio.unavailable !== undefined) throw new Error('parts expected');
    expect(g.test.name).toBe("McNemar's test");
    expect(g.test.statistic?.value.value).toBeCloseTo(3.0625, 12);
    expect(g.test.statistic?.df.map((d) => d.value)).toEqual([1]);
    expect(g.test.p.value).toBeCloseTo(0.0801183137276343, 13);
    expect(g.oddsRatio.value.value).toBe(3);
    expect(g.oddsRatio.interval[0].value).toBeCloseTo(0.909231980884916, 12);
    expect(g.oddsRatio.interval[1].value).toBeCloseTo(12.7623444654793, 10);
  });

  it('agrees with R for the exact binomial test of 12 of 16 discordant pairs: p = 0.07681, with no statistic', () => {
    const g = readMc(MC_EXACT_REPLY).results[0];
    if (g.test.unavailable !== undefined) throw new Error('test expected');
    expect(g.test.name).toBe("McNemar's exact test");
    expect(g.test.p.value).toBeCloseTo(0.076812744140625, 15);
    expect(g.test.statistic).toBeUndefined();
  });

  it('says why there is no test and no odds ratio when the conditions agree for every subject (status failed)', () => {
    const reply = readMc(MC_SAME_REPLY);
    expect(reply.status).toBe('failed');
    const g = reply.results[0];
    expect(g.test.unavailable).toMatch(/no discordant pairs/);
    expect(g.oddsRatio.unavailable).toMatch(/no discordant pairs/);
    expect(matchedNotes(g, { notes: [] }).map((n) => n.text)).toEqual([expect.stringMatching(/^No test: no discordant pairs/), expect.stringMatching(/^No odds ratio: no discordant pairs/)]);
  });

  it('says what it cannot read', () => {
    expect(readMcNemarReply({ status: 'ok', procedure: 'mcnemar', options: { level: 0.95, test: 'exotic' }, results: [] })).toEqual({ ok: false, error: 'This version cannot read options.test of the reply.' });
    expect(readMcNemarReply(CQ_REPLY).ok).toBe(false);
  });
});

describe("the sheet and the Interpretation of McNemar's test", () => {
  const chisq = readMc(MC_CHISQ_REPLY);

  it('has the two conditions with their counts, and the discordant pairs, the test and the odds ratio in the comparison column', () => {
    const sheet = mcnemarSheet(chisq, { c1: 'Before', c2: 'After' }, 'three', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Before', 'After', 'Comparison']);
    const cells = (key: string) => sheet.rows.find((r) => r.key === key)?.cells;
    expect(cells('subjects')).toEqual(['', '', '40']);
    expect(cells('events')).toEqual(['32', '24', '']);
    expect(cells('ratepct')).toEqual(['80', '60', '']);
    expect(cells('first')).toEqual(['', '', '12']);
    expect(cells('second')).toEqual(['', '', '4']);
    expect(cells('disc')).toEqual(['', '', '16']);
    expect(cells('stat')).toEqual(['', '', '3.063']);
    expect(cells('p')).toEqual(['', '', '0.0801']);
    expect(cells('stars')).toEqual(['', '', 'ns']);
    expect(cells('or')).toEqual(['', '', '3']);
    expect(cells('orci')).toEqual(['', '', '0.9092 to 12.76']);
  });

  it('reports the discordant pairs, the test and the odds ratio; the methods name the test chosen', () => {
    const text = interpretationText(mcnemarInterpretation(chisq, { c1: 'Before', c2: 'After' }, "McNemar's test", 4));
    expect(text).toContain('Before: 32 of 40 subjects had the outcome, 80%.');
    expect(text).toContain('The outcomes differed for 16 of 40 subjects: 12 had the outcome under Before only and 4 under After only.');
    expect(text).toContain("did not differ statistically significantly between the two conditions (McNemar's test: chi-squared(1) = 3.063, p = .080).");
    expect(text).toContain('Odds ratio of the discordant pairs, Before only over After only: 3 (95% CI [0.9092, 12.76]).');
    expect(text).toContain('continuity correction');
    expect(text).not.toContain('rstatix');
    expect(interpretationText(mcnemarInterpretation(readMc(MC_EXACT_REPLY), LABELS, "McNemar's test", 4))).toContain('exact binomial test');
    expect(interpretationText(mcnemarInterpretation(readMc(MC_SAME_REPLY), LABELS, "McNemar's test", 4))).toContain('No test, because no discordant pairs');
  });
});

describe("the reply of R to Cochran's Q test", () => {
  // R's own values (rstatix::cochran_qtest) for 12 subjects under three conditions with 8, 4 and 2 outcomes; Q worked out by hand
  // from the totals: (k - 1)(k sum(C^2) - T^2) / (k T - sum(R^2)) = 2 (3 * 84 - 196) / (3 * 14 - 30) = 28 / 3.
  it('agrees with R and with the formula: Q = 9.3333 on 2 df, p = 0.009404', () => {
    const reply = readCq(CQ_REPLY);
    expect(reply.status).toBe('ok');
    const g = reply.results[0];
    expect(g.n).toBe(12);
    expect(g.groups.map((x) => [x.id, x.events])).toEqual([['c1', 8], ['c2', 4], ['c3', 2]]);
    if (g.test.unavailable !== undefined) throw new Error('test expected');
    expect(g.test.statistic?.value.value).toBeCloseTo(2 * (3 * 84 - 196) / (3 * 14 - 30), 12);
    expect(g.test.statistic?.df.map((d) => d.value)).toEqual([2]);
    expect(g.test.p.value).toBeCloseTo(0.00940356255149521, 14);
  });

  it('has a column for each condition and the test in the comparison column', () => {
    const sheet = cochranSheet(readCq(CQ_REPLY), LABELS, 'three', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Before', 'After', 'Later', 'Comparison']);
    const cells = (key: string) => sheet.rows.find((r) => r.key === key)?.cells;
    expect(cells('events')).toEqual(['8', '4', '2', '']);
    expect(cells('ratepct')).toEqual(['66.67', '33.33', '16.67', '']);
    expect(cells('subjects')).toEqual(['', '', '', '12']);
    expect(cells('stat')).toEqual(['', '', '', '9.333']);
    expect(cells('df')).toEqual(['', '', '', '2']);
    expect(cells('p')).toEqual(['', '', '', '0.0094']);
    expect(cells('stars')).toEqual(['', '', '', '**']);
  });

  it('reports the conditions and the test, and the methods name cochran_qtest and rstatix', () => {
    const text = interpretationText(cochranInterpretation(readCq(CQ_REPLY), LABELS, "Cochran's Q test", 4));
    expect(text).toContain('Before: 8 of 12 subjects had the outcome, 66.67%.');
    expect(text).toContain("differed statistically significantly among the 3 conditions (Cochran's Q test: Q(2) = 9.333, p = .009; 12 subjects).");
    expect(text).toContain('cochran_qtest');
    expect(text).toContain('rstatix');
  });
});

describe('matchedRScript', () => {
  const t = table([[1, 0, 1, 1], [0, 0, 1, 0], [1, 1, 1, 0]]);
  const labels = { c1: 'Before', c2: 'After', c3: 'Later' };

  it("has the data, McNemar's table and the test chosen, with the odds ratio of the discordant pairs", () => {
    const chisq = matchedRScript(matchedRequest(MCNEMAR, 0.95, matchedInput(t, MCNEMAR))!, labels, 'Matched');
    expect(chisq).toContain('"Before" = c(1, 0, 1, 1),');
    expect(chisq).toContain('"After" = c(0, 0, 1, 0), check.names = FALSE)');
    expect(chisq).toContain('print(mcnemar.test(tab))');
    expect(chisq).toContain('conf.level = 0.95');
    expect(chisq).not.toContain('library(rstatix)');
    const exact = matchedRScript(matchedRequest({ ...MCNEMAR, test: 'exact' }, 0.9, matchedInput(t, MCNEMAR))!, labels, 'Matched');
    expect(exact).toContain('print(binom.test(tab[1, 2], discordant, 0.5))');
    expect(exact).not.toContain('mcnemar.test');
  });

  it("has rstatix's Cochran Q test on the data in long form, and the statistic by hand", () => {
    const script = matchedRScript(matchedRequest(COCHRAN, 0.95, matchedInput(t, COCHRAN))!, labels, 'Matched');
    expect(script).toContain('library(rstatix)');
    expect(script).toContain('print(cochran_qtest(long, value ~ group | id))');
    expect(script).toContain('"Later" = c(1, 1, 1, 0), check.names = FALSE)');
    expect(script).toContain('Q <- (k - 1)');
  });
});
