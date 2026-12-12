import { describe, expect, it } from 'vitest';
import { readTableReply } from '../contingency/contingencyReply';
import { tableInterpretation, tableNotes, tableSheet } from '../contingency/contingencyWholeText';
import { readCochranReply } from '../matchedReply';
import { cochranInterpretation, cochranSheet, matchedNotes } from '../matchedText';
import { interpretationText } from '../methods';
import { pairCell, pairExact, pairLabel, readPairs } from './pairwise';
import { RC_FISHER_REPLY, CQ_REPLY } from '../__tests__/rReplies';
import { matchedRScript, tableRScript } from '../rScript';

const PAIRS = [
  { a: 'a', b: 'b', p: { raw: 0.0692, adjusted: 0.1384 } },
  { a: 'a', b: 'c', p: { raw: 0.000574, adjusted: 0.00172 } },
  { a: 'b', b: 'c', unavailable: 'the two conditions agree for every subject (no discordant pairs)' },
];
const labels = { a: 'Arm A', b: 'Arm B', c: 'Arm C' };

/** A reply with its first result given the pairs (as R sends them: the adjusted p only where the pair has a test). */
const withPairs = (reply: unknown) => {
  const r = reply as { results: Array<Record<string, unknown>> };
  return { ...r, results: [{ ...r.results[0], pairwise: PAIRS }, ...r.results.slice(1)] };
};

describe('the pairs after a test of three or more groups', () => {
  it('are read as R sent them, none when R sent none, and a shape that is not a pair is refused', () => {
    const pairs = readPairs(PAIRS, 'x');
    expect(pairs?.[0]).toMatchObject({ a: 'a', b: 'b', p: { raw: { value: 0.0692 }, adjusted: { value: 0.1384 } } });
    expect(pairs?.[2]).toEqual({ a: 'b', b: 'c', unavailable: PAIRS[2].unavailable });
    expect(readPairs(undefined, 'x')).toBeUndefined();
    expect(() => readPairs([{ a: 'a' }], 'x')).toThrow();
  });

  it('are written in a sheet row as the adjusted P value, NA when a pair has no test', () => {
    const [p0, , p2] = readPairs(PAIRS, 'x') ?? [];
    expect(pairLabel(p0, labels)).toBe('Arm A vs Arm B: P value (Holm)');
    expect([pairCell(p0), pairExact(p0)]).toEqual(['0.1384', '0.1384']);
    expect([pairCell(p2), pairExact(p2)]).toEqual(['NA', '']);
  });

  it('follow the test of a whole table: sheet rows, sentences, the method and a note for the pair with no test', () => {
    const read = readTableReply(withPairs(RC_FISHER_REPLY));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const ids = read.reply.results[0].groups.map((g) => g.id);
    const lab = Object.fromEntries(ids.map((id) => [id, id]));
    const sheet = tableSheet(read.reply, lab, {}, {}, 'three', 4);
    expect(sheet.rows.filter((r) => r.key.startsWith('pair'))).toHaveLength(3);
    const words = interpretationText(tableInterpretation(read.reply, lab, 'Test of the table', 4));
    expect(words).toMatch(/a against b: p = \.138 \(Holm-adjusted\)/);
    expect(words).toMatch(/b against c: no test, because the two conditions agree/);
    expect(words).toMatch(/Every pair of groups was then tested on its own two columns/);
    expect(tableNotes(read.reply.results[0], { notes: [], empty: [] }, lab).map((n) => n.text)).toContain(`No test: ${PAIRS[2].unavailable}.`);
  });

  it("follow Cochran's Q test: sheet rows, sentences and the method naming McNemar's test", () => {
    const read = readCochranReply(withPairs(CQ_REPLY));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const lab = Object.fromEntries(read.reply.results[0].groups.map((g) => [g.id, g.id]));
    expect(cochranSheet(read.reply, lab, 'three', 4).rows.filter((r) => r.key.startsWith('pair'))).toHaveLength(3);
    const words = interpretationText(cochranInterpretation(read.reply, lab, "Cochran's Q test", 4));
    expect(words).toMatch(/a against c: p = \.002 \(Holm-adjusted\)/);
    expect(words).toMatch(/Every pair of conditions was then compared by McNemar's test/);
    expect(words).not.toMatch(/were not compared/);
    expect(matchedNotes(read.reply.results[0], { notes: [] }, lab).map((n) => n.text)).toContain(`No test: ${PAIRS[2].unavailable}.`);
  });

  it('are absent from a reply that has none: the old words stay', () => {
    const read = readCochranReply(CQ_REPLY);
    expect(read.ok && read.reply.results[0].pairwise).toBeFalsy();
    expect(read.ok && interpretationText(cochranInterpretation(read.reply, {}, "Cochran's Q test", 4))).toMatch(/The pairs of conditions were not compared/);
  });

  it('are in the R scripts of three or more groups, and not of two', () => {
    const request = (n: number, test: 'fisher' | 'chisq') => ({ protocol: 1, procedure: 'table_test' as const, options: { level: 0.95, test }, input: { design: 'table' as const, rows: ['y', 'n'], groups: ['a', 'b', 'c'].slice(0, n).map((id) => ({ id, counts: [3, 4] })) } });
    const three = tableRScript(request(3, 'fisher') as never, {}, {}, 'T');
    expect(three).toContain('combn(colnames(tab), 2)');
    expect(three).toContain('fisher.test(sub, workspace = 2e7)$p.value');
    expect(three).toContain('p.adjust(raw, "holm")');
    expect(tableRScript(request(3, 'chisq') as never, {}, {}, 'T')).toContain('chisq.test(sub)$p.value');
    expect(tableRScript(request(2, 'fisher') as never, {}, {}, 'T')).not.toContain('combn');
    const q = (n: number) => ({ protocol: 1, procedure: 'cochran_q' as const, options: { level: 0.95 }, input: { design: 'matched' as const, conditions: ['a', 'b', 'c'].slice(0, n).map((id) => ({ id, values: [1, 0, 1, 0] })) } });
    expect(matchedRScript(q(3) as never, {}, 'T')).toContain('mcnemar.test(table(x, y))$p.value');
    expect(matchedRScript(q(2) as never, {}, 'T')).not.toContain('mcnemar.test');
  });
});
