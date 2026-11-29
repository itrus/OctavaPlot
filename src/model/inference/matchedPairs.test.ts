import { describe, expect, it } from 'vitest';
import { createColumnTable, createContingencyTable } from '../defaults';
import type { DataTable, MatchedTest } from '../types';
import { DEFAULT_MATCHED_TEST, matchedInput, matchedRequest } from './matched';
import { readMcNemarReply, type McNemarReply } from './matchedReply';
import { mcnemarInterpretation, mcnemarSheet } from './matchedText';
import { interpretationText } from './methods';
import { matchedRScript } from './rScript';
import { MC_CHISQ_REPLY, PC_CHISQ_REPLY } from './__tests__/rReplies';

const MCNEMAR = DEFAULT_MATCHED_TEST;
const COCHRAN: MatchedTest = { procedure: 'cochran_q', test: 'chisq' };

/** A contingency table: columns of counts (null = empty cell) with the titles of the rows; every cell has an ID of its own. */
function table(columns: Array<Array<number | null>>, titles: string[], excluded: Array<[number, number]> = []): DataTable {
  const t = createContingencyTable('Pairs', false);
  const rows = Math.max(titles.length, ...columns.map((c) => c.length)) + 2;
  return {
    ...t,
    rowCount: rows,
    rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, title: titles[i] ?? '' })),
    groups: columns.map((cells, gi) => ({
      ...t.groups[0],
      id: `g${gi + 1}`,
      name: `After ${gi === 0 ? '+' : '-'}`,
      observations: Array.from({ length: rows }, (_, ri) => ({ id: `o${gi}-${ri}`, value: cells[ri] ?? null, ...(excluded.some(([g, r]) => g === gi && r === ri) ? { excluded: true } : {}) })),
    })),
  };
}

// 40 pairs: the outcome under both conditions 20, under the first only 12, under the second only 4, under neither 4.
// Rows are the result under the first condition (outcome, then none), columns under the second.
const PAIRS = table([[20, 4], [12, 4]], ['Before +', 'Before -']);

describe('matchedInput from a table of pair counts', () => {
  it('reads the first two rows and columns: rows are the first condition, columns the second, the first of each is the outcome', () => {
    const input = matchedInput(PAIRS, MCNEMAR);
    expect(input.refusal).toBeNull();
    expect(input.pairs).toEqual({ both: 20, firstOnly: 12, secondOnly: 4, neither: 4 });
    expect(input.subjects).toBe(40);
    expect(input.conditions).toEqual([]);
    expect(input.labels).toEqual({ first: 'Rows: Before + / Before -', second: 'Columns: After + / After -' });
    expect(input.notes[0]).toMatch(/^Read as a table of pairs/);
  });

  it('counts an empty cell as 0 (said), and says that further rows and columns are not used', () => {
    const input = matchedInput(table([[20, null], [12, 4], [3, 3]], ['A', 'B', 'C']), MCNEMAR);
    expect(input.pairs).toEqual({ both: 20, firstOnly: 12, secondOnly: 0, neither: 4 });
    expect(input.notes).toEqual([expect.stringMatching(/^Read as a table of pairs/), 'Only the first two rows and the first two columns are used.', '1 empty cell was counted as 0.']);
  });

  it('refuses a count that is not a whole number of 0 or more, an excluded cell, no pair at all, and a table that is too small', () => {
    expect(matchedInput(table([[2.5, 1], [1, 1]], ['A', 'B']), MCNEMAR).refusal).toBe('the cell of After + in the row A holds 2.5; a count must be a whole number of 0 or more.');
    expect(matchedInput(table([[1, 1], [1, -1]], ['A', 'B']), MCNEMAR).refusal).toMatch(/After - in the row B holds -1/);
    expect(matchedInput(table([[1, 1], [1, 1]], ['A', 'B'], [[0, 1]]), MCNEMAR).refusal).toMatch(/After \+ in the row B is excluded/);
    expect(matchedInput(table([[0, 0], [0, 0]], ['A', 'B']), MCNEMAR).refusal).toMatch(/there is no pair/);
    expect(matchedInput(table([[5, 5]], ['A', 'B']), MCNEMAR).refusal).toMatch(/needs 2 rows and 2 columns/);
  });

  it("refuses Cochran's Q test on counts (it needs the subjects), and still reads a column table as before", () => {
    expect(matchedInput(PAIRS, COCHRAN).refusal).toMatch(/needs a column table of 0 and 1/);
    expect(matchedInput(createColumnTable('C', false), MCNEMAR).pairs).toBeUndefined();
  });
});

describe('matchedRequest for pair counts', () => {
  it('sends the four counts, with the test and level, and no conditions', () => {
    expect(matchedRequest({ ...MCNEMAR, test: 'exact' }, 0.9, matchedInput(PAIRS, MCNEMAR))).toEqual({
      protocol: 1,
      procedure: 'mcnemar',
      options: { level: 0.9, test: 'exact' },
      input: { design: 'pairs', both: 20, firstOnly: 12, secondOnly: 4, neither: 4 },
    });
  });
});

const read = (reply: unknown): McNemarReply => {
  const r = readMcNemarReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};

describe('the reply of R to McNemar for pair counts', () => {
  it("is the reply for the same pairs given subject by subject (R's own values: X-squared = 3.0625, p = 0.08012, odds ratio 3), with the conditions named first and second", () => {
    const counts = read(PC_CHISQ_REPLY).results[0];
    const subjects = read(MC_CHISQ_REPLY).results[0];
    expect(counts.table).toEqual(subjects.table);
    expect(counts.n).toBe(40);
    expect([counts.a.id, counts.b.id]).toEqual(['first', 'second']);
    expect([counts.a.events, counts.b.events]).toEqual([subjects.a.events, subjects.b.events]);
    expect(counts.test).toEqual(subjects.test);
    expect(counts.oddsRatio).toEqual(subjects.oddsRatio);
    if (counts.test.unavailable !== undefined) throw new Error('test expected');
    expect(counts.test.p.value).toBeCloseTo(0.0801183137276343, 13);
  });

  it('is named by the labels of the table in the sheet, and the Interpretation says the counts were read as a table', () => {
    const input = matchedInput(PAIRS, MCNEMAR);
    const reply = read(PC_CHISQ_REPLY);
    const sheet = mcnemarSheet(reply, input.labels ?? {}, 'three', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Rows: Before + / Before -', 'Columns: After + / After -', 'Comparison']);
    expect(sheet.rows.find((r) => r.key === 'disc')?.cells[2]).toBe('16');
    const text = interpretationText(mcnemarInterpretation(reply, input.labels ?? {}, "McNemar's test", 4, true));
    expect(text).toContain('The outcomes differed for 16 of 40 subjects: 12 had the outcome under Rows: Before + / Before - only and 4 under Columns: After + / After - only.');
    expect(text).toContain('The counts of the four kinds of pair');
    expect(text).not.toContain('subjects with a value missing');
  });
});

describe('matchedRScript for pair counts', () => {
  it('has the 2 x 2 table of the counts and the test chosen, as for subjects', () => {
    const chisq = matchedRScript(matchedRequest(MCNEMAR, 0.95, matchedInput(PAIRS, MCNEMAR))!, {}, 'Pairs');
    expect(chisq).toContain('tab <- matrix(c(20, 12, 4, 4), nrow = 2, byrow = TRUE, dimnames = list(first = c("1", "0"), second = c("1", "0")))');
    expect(chisq).toContain('print(mcnemar.test(tab))');
    expect(chisq).toContain('conf.level = 0.95');
    expect(chisq).not.toContain('data.frame');
    const exact = matchedRScript(matchedRequest({ ...MCNEMAR, test: 'exact' }, 0.95, matchedInput(PAIRS, MCNEMAR))!, {}, 'Pairs');
    expect(exact).toContain('print(binom.test(tab[1, 2], discordant, 0.5))');
  });
});
