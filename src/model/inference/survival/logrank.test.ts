import { describe, expect, it } from 'vitest';
import { createColumnTable, createSurvivalTable } from '../../defaults';
import type { DataTable } from '../../types';
import { DEFAULT_LOGRANK_TEST, logRankInput, logRankRequest, logRankTestOf } from './logrank';
import { readLogRankReply } from './logrankReply';
import { logRankInterpretation, logRankNotes, logRankSheet } from './logrankText';
import { interpretationText } from '../methods';
import { logRankRScript } from '../rScript';

/** A survival table with the time and one column per group; a subject is [time, group index, 1 or 0] (null = leave the cell empty). */
function table(subjects: Array<[number | null, number, number | null]>, groups = 2): DataTable {
  const t = createSurvivalTable('Survival', false);
  const rows = subjects.length + 2;
  const mk = (id: string, name: string, cell: (i: number) => number | null) => ({
    ...t.groups[0],
    id,
    name,
    observations: Array.from({ length: rows }, (_, i) => ({ id: `${id}-${i}`, value: i < subjects.length ? cell(i) : null })),
  });
  return {
    ...t,
    rowCount: rows,
    rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, title: '' })),
    groups: [mk('t', 'Time', (i) => subjects[i][0]), ...Array.from({ length: groups }, (_, g) => mk(`g${g}`, `Arm ${g + 1}`, (i) => (subjects[i][1] === g ? subjects[i][2] : null)))],
  };
}

const SUBJECTS: Array<[number, number, number]> = [[3, 0, 1], [5, 0, 1], [8, 0, 0], [6, 1, 1], [9, 1, 0], [12, 1, 1]];

describe('logRankInput', () => {
  it('refuses a table that is not a survival table, with the reason', () => {
    expect(logRankInput(createColumnTable('C', false)).refusal).toMatch(/needs a survival table/);
  });

  it('reads each row as a subject of the group whose column holds its 1 or 0', () => {
    const input = logRankInput(table(SUBJECTS));
    expect(input.refusal).toBeNull();
    expect(input.groups.map((g) => [g.id, g.label, g.times, g.events])).toEqual([['g0', 'Arm 1', [3, 5, 8], [1, 1, 0]], ['g1', 'Arm 2', [6, 9, 12], [1, 0, 1]]]);
    expect(input.notes).toEqual([]);
  });

  it('refuses a row in two groups, a value other than 0 or 1 and a negative time, naming the place', () => {
    const two = table(SUBJECTS);
    two.groups[2].observations[0].value = 1;
    expect(logRankInput(two).refusal).toMatch(/Row 1 has a value in more than one group column \(Arm 1, Arm 2\)/);
    expect(logRankInput(table([[3, 0, 2], [4, 1, 1]])).refusal).toMatch(/cell of Arm 1 in row 1 holds 2/);
    expect(logRankInput(table([[-1, 0, 1], [4, 1, 1]])).refusal).toMatch(/time in row 1 is -1/);
  });

  it('leaves out a row with a time and no value, or a value and no time, and counts them; an empty group is not used', () => {
    const input = logRankInput(table([[3, 0, 1], [4, 0, null], [null, 1, 1], [5, 1, 0], [7, 1, 1], [2, 2, null]], 3));
    expect(input.groups.map((g) => g.id)).toEqual(['g0', 'g1']);
    expect(input.notes.join(' ')).toMatch(/2 rows have a time and no 1 or 0/);
    expect(input.notes.join(' ')).toMatch(/1 row has a 1 or 0 and no time/);
  });

  it('needs two groups with subjects, and at least one event', () => {
    expect(logRankInput(table([[3, 0, 1], [4, 0, 0]])).refusal).toMatch(/at least 2 groups with subjects/);
    expect(logRankInput(table([[3, 0, 0], [4, 1, 0]])).refusal).toMatch(/every time is censored/);
  });
});

describe('logRankRequest', () => {
  it('sends the times and events of each group, and nothing when the table is refused', () => {
    const req = logRankRequest(DEFAULT_LOGRANK_TEST, 0.9, logRankInput(table(SUBJECTS)));
    expect(req).toEqual({ protocol: 1, procedure: 'logrank', options: { level: 0.9, weights: 'logrank' }, input: { design: 'survival', groups: [{ id: 'g0', times: [3, 5, 8], events: [1, 1, 0] }, { id: 'g1', times: [6, 9, 12], events: [1, 0, 1] }] } });
    expect(logRankRequest(DEFAULT_LOGRANK_TEST, 0.95, logRankInput(createColumnTable('C', false)))).toBeNull();
    expect(logRankTestOf({ logRank: { weights: 'peto' } })).toEqual({ weights: 'peto' });
    expect(logRankTestOf({})).toEqual(DEFAULT_LOGRANK_TEST);
  });
});

const NUM = (value: number) => value;
const NA = { special: 'NA', reason: 'not reached' };
const REPLY = (extra: object = {}, groups = 2) => ({
  status: 'ok',
  procedure: 'logrank',
  options: { level: 0.95, weights: 'logrank' },
  results: [{
    id: 'logrank', n: 20, events: 14,
    groups: [
      { id: 'g0', n: 10, events: 8, censored: 2, expected: NUM(4.3), median: { value: NUM(11), interval: [NUM(3), NA] } },
      { id: 'g1', n: 10, events: 6, censored: 4, expected: NUM(9.7), median: { value: { special: 'NA', reason: 'the curve does not fall to 0.5' }, interval: [NUM(6), NA] } },
      ...(groups === 3 ? [{ id: 'g2', n: 10, events: 8, censored: 2, expected: NUM(6), median: { value: NUM(17), interval: [NUM(2), NA] } }] : []),
    ],
    test: { name: 'Log-rank test (Mantel-Cox)', method: 'survival::survdiff', statistic: { name: 'chi-squared', value: 5.26, df: [groups - 1] }, p: 0.0218, calculation: 'chi-squared distribution' },
    warnings: [], output: 'survdiff output',
    ...extra,
  }],
  adjustment: null,
  errors: [],
  provenance: { protocol: 1, contract: 21, r: '4.6.0', packages: { stats: '4.6.0', survival: '3.8.6' } },
});
const HR = { name: 'hazard ratio', definition: 'd', value: 0.26, interval: [0.0758, 0.892], level: 0.95, method: 'Cox' };
const PAIRS = [
  { a: 'g0', b: 'g1', statistic: 4.59, p: { raw: 0.032, adjusted: 0.097 } },
  { a: 'g0', b: 'g2', statistic: 0.28, p: { raw: 0.6, adjusted: 0.6 } },
  { a: 'g1', b: 'g2', unavailable: 'no subject of the two groups had the event' },
];

describe('the reply, its sheet and its words', () => {
  const labels = { g0: 'Arm 1', g1: 'Arm 2', g2: 'Arm 3' };

  it('reads two groups with the hazard ratio, and the median that is not reached', () => {
    const read = readLogRankReply(REPLY({ hazardRatio: HR }));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const g = read.reply.results[0];
    expect(g.groups[1].median.value.value).toBeNaN();
    expect(g.hazardRatio).toMatchObject({ value: { value: 0.26 } });
    const sheet = logRankSheet(read.reply, labels, 'three', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Arm 1', 'Arm 2', 'Comparison']);
    const cell = (key: string, col: number) => sheet.rows.find((r) => r.key === key)?.cells[col];
    expect(cell('events', 0)).toBe('8');
    expect(cell('median', 0)).toBe('11');
    expect(cell('median', 1)).toBe('not reached');
    expect(cell('p', 2)).toBe('0.0218');
    expect(cell('hr', 2)).toBe('0.26');
    const words = interpretationText(logRankInterpretation(read.reply, labels, 'Log-rank test', 4));
    expect(words).toMatch(/differed statistically significantly among the 2 groups/);
    expect(words).toMatch(/Hazard ratio, Arm 2 over Arm 1: 0\.26/);
    expect(words).toMatch(/survival package version 3\.8\.6/);
  });

  it('reads three groups with every pair, adjusted by Holm, and says the pair that has no test', () => {
    const read = readLogRankReply(REPLY({ pairwise: PAIRS }, 3));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const sheet = logRankSheet(read.reply, labels, 'three', 4);
    expect(sheet.rows.find((r) => r.key === 'pair0')?.cells[3]).toBe('0.0970');
    expect(sheet.rows.find((r) => r.key === 'pair2')?.cells[3]).toBe('NA');
    expect(sheet.rows.some((r) => r.key === 'hr')).toBe(false);
    const words = interpretationText(logRankInterpretation(read.reply, labels, 'Log-rank test', 4));
    expect(words).toMatch(/Arm 1 against Arm 2: p = \.097 \(Holm-adjusted\)/);
    expect(words).toMatch(/Arm 2 against Arm 3: no test/);
    expect(logRankNotes(read.reply.results[0], { notes: ['a note'] }).map((n) => n.text)).toEqual(['a note', 'No test: no subject of the two groups had the event.']);
  });

  it('reports a reply it cannot read, and an unavailable test', () => {
    expect(readLogRankReply({ ...REPLY(), options: { level: 0.95, weights: 'other' } }).ok).toBe(false);
    const read = readLogRankReply(REPLY({ test: { unavailable: 'no subject had the event' } }));
    expect(read.ok && logRankNotes(read.reply.results[0], { notes: [] }).map((n) => n.text)).toEqual(['No test: no subject had the event.']);
  });
});

describe('logRankRScript', () => {
  const req = logRankRequest({ weights: 'logrank' }, 0.95, logRankInput(table(SUBJECTS)));
  it('uses survdiff, survfit and, for two groups, coxph', () => {
    const script = logRankRScript(req as NonNullable<typeof req>, { g0: 'Arm 1', g1: 'Arm 2' }, 'Survival');
    expect(script).toContain('library(survival)');
    expect(script).toContain('print(survdiff(Surv(time, event) ~ group, data = d, rho = 0))');
    expect(script).toContain('"Arm 1" = data.frame(time = c(3, 5, 8), event = c(1, 1, 0))');
    expect(script).toContain('coxph(');
    expect(script).not.toContain('combn');
  });

  it('has the Peto-Peto weights, and every pair with a Holm adjustment for three groups', () => {
    const three = logRankRequest({ weights: 'peto' }, 0.9, logRankInput(table([...SUBJECTS, [4, 2, 1], [7, 2, 0]], 3)));
    const script = logRankRScript(three as NonNullable<typeof three>, { g0: 'A', g1: 'B', g2: 'C' }, 'S');
    expect(script).toContain('rho = 1');
    expect(script).toContain('combn(names(groups), 2)');
    expect(script).toContain('p.adjust(raw, "holm")');
    expect(script).not.toContain('coxph(');
  });
});
