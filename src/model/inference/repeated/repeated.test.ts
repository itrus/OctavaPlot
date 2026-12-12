import { describe, expect, it } from 'vitest';
import { createColumnTable, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { DEFAULT_REPEATED_TEST, repeatedInput, repeatedRequest, repeatedTestOf } from './repeated';
import { readRepeatedReply } from './repeatedReply';
import { repeatedInterpretation, repeatedNotes, repeatedSheet } from './repeatedText';
import { interpretationText } from '../methods';
import { repeatedRScript } from '../rScript';

/** A column table (null = empty cell); every cell has an ID of its own. */
function table(columns: Array<Array<number | null>>, excluded: Array<[number, number]> = []): DataTable {
  const t = createColumnTable('Visits', false);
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

describe('repeatedInput', () => {
  it('refuses a table that is not a column table, one condition and fewer than two complete subjects', () => {
    expect(repeatedInput(createXyTable('X', false)).refusal).toMatch(/needs a column table/);
    expect(repeatedInput(table([[1, 2, 3]])).refusal).toMatch(/at least 2 columns with values/);
    expect(repeatedInput(table([[1, null, null], [2, 3, 4], [5, 6, 7]])).refusal).toMatch(/At least 2 subjects/);
  });

  it('keeps the subjects with a value under every condition and counts the others; an empty column is not used', () => {
    const input = repeatedInput(table([[1, 2, 3, 4], [2, null, 4, 5], [3, 4, 5, 6], []], [[0, 3]]));
    expect(input.refusal).toBeNull();
    expect(input.conditions.map((c) => [c.id, c.values])).toEqual([['c1', [1, 3]], ['c2', [2, 4]], ['c3', [3, 5]]]);
    expect(input.subjects).toBe(2);
    expect(input.notes.join(' ')).toMatch(/Not used: the column Visit 4/);
    expect(input.notes.join(' ')).toMatch(/2 subjects with an empty or excluded value/);
  });
});

describe('repeatedRequest', () => {
  it('sends the values of each condition and the settings, and nothing when the table is refused', () => {
    const req = repeatedRequest({ procedure: 'friedman', postHoc: 'none' }, 0.9, repeatedInput(table([[1, 2, 3], [2, 3, 5]])));
    expect(req).toEqual({ protocol: 1, procedure: 'friedman', options: { level: 0.9, postHoc: 'none' }, input: { design: 'repeated', conditions: [{ id: 'c1', values: [1, 2, 3] }, { id: 'c2', values: [2, 3, 5] }] } });
    expect(repeatedRequest(DEFAULT_REPEATED_TEST, 0.95, repeatedInput(createXyTable('X', false)))).toBeNull();
    expect(repeatedTestOf({})).toEqual(DEFAULT_REPEATED_TEST);
    expect(repeatedTestOf({ repeated: { procedure: 'friedman', postHoc: 'none' } })).toEqual({ procedure: 'friedman', postHoc: 'none' });
  });
});

const N = (value: number) => value;
const GROUPS = ['a', 'b', 'c'].map((id, i) => ({ id, n: 8, mean: N(8 + i), sd: N(1.3), median: N(8 + i) }));
const ANOVA = {
  status: 'ok', procedure: 'rm_anova', options: { level: 0.95, postHoc: 'pairwise' },
  results: [{
    id: 'repeated', n: 8, groups: GROUPS,
    test: { name: 'One-way repeated-measures ANOVA', method: 'ss', statistic: { name: 'F', value: 146.44, df: [3, 21] }, p: 3.09e-14, calculation: 'F distribution' },
    effect: { generalizedEtaSquared: 0.536, partialEtaSquared: 0.954 },
    sphericity: { name: "Mauchly's test of sphericity", W: 0.442, p: 0.464 },
    greenhouseGeisser: { epsilon: 0.683, df: [2.05, 14.34], p: 2.57e-10 },
    huynhFeldt: { epsilon: 0.969, df: [2.9, 20.4], p: 7.4e-14 },
    pairwise: [{ a: 'a', b: 'b', statistic: 7.6, p: { raw: 0.0001, adjusted: 0.0003 } }, { a: 'a', b: 'c', unavailable: 'every subject changes by the same amount, so the t test is not defined' }],
    warnings: [], output: 'out',
  }],
  adjustment: null, errors: [], provenance: { protocol: 1, contract: 23, r: '4.6.0', packages: { stats: '4.6.0' } },
};
const FRIEDMAN = {
  ...ANOVA, procedure: 'friedman',
  results: [{ ...ANOVA.results[0], groups: GROUPS.map((g, i) => ({ ...g, meanRank: N(1 + i) })), test: { name: 'Friedman test', method: 'Friedman rank sum test', statistic: { name: 'chi-squared', value: 23.5, df: [3] }, p: 3.1e-5, calculation: 'chi-squared distribution' }, effect: { kendallW: 0.98 }, sphericity: undefined, greenhouseGeisser: undefined, huynhFeldt: undefined }],
};
const labels = { a: 'Week 0', b: 'Week 4', c: 'Week 8' };

describe('the reply, its sheet and its words', () => {
  it('the ANOVA: sphericity, both corrections, the effect sizes and the pairs', () => {
    const read = readRepeatedReply(ANOVA);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const sheet = repeatedSheet(read.reply, labels, 'three', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Week 0', 'Week 4', 'Week 8', 'Comparison']);
    const cell = (key: string, col: number) => sheet.rows.find((r) => r.key === key)?.cells[col];
    expect(cell('mean', 1)).toBe('9');
    expect(cell('stat', 3)).toBe('146.4');
    expect([cell('df', 3), cell('df2', 3)]).toEqual(['3', '21']);
    expect(cell('ges', 3)).toBe('0.536');
    expect(cell('mauchlyp', 3)).toBe('0.4640');
    expect(cell('gge', 3)).toBe('0.683');
    expect(cell('pair0', 3)).toBe('0.0003');
    expect(cell('pair1', 3)).toBe('NA');
    expect(sheet.rows.some((r) => r.key === 'rank')).toBe(false);
    const words = interpretationText(repeatedInterpretation(read.reply, labels, 'Repeated-measures ANOVA', 4));
    expect(words).toMatch(/differed statistically significantly among the 3 conditions/);
    expect(words).toMatch(/did not reject sphericity/);
    expect(words).toMatch(/Greenhouse-Geisser correction \(epsilon = 0\.683\)/);
    expect(words).toMatch(/Week 0 against Week 4: p < \.001 \(Holm-adjusted\)/);
    expect(repeatedNotes(read.reply.results[0], { notes: ['a note'] }, labels).map((n) => n.text)).toEqual(['a note', 'No test: every subject changes by the same amount, so the t test is not defined.']);
  });

  it('the Friedman test: mean ranks, Kendall\'s W and no sphericity', () => {
    const read = readRepeatedReply(FRIEDMAN);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const sheet = repeatedSheet(read.reply, labels, 'three', 4);
    expect(sheet.corner).toBe('Friedman test');
    expect(sheet.rows.find((r) => r.key === 'rank')?.cells.slice(0, 3)).toEqual(['1', '2', '3']);
    expect(sheet.rows.find((r) => r.key === 'w')?.cells[3]).toBe('0.98');
    expect(sheet.rows.some((r) => r.key === 'mauchly')).toBe(false);
    const words = interpretationText(repeatedInterpretation(read.reply, labels, 'Friedman test', 4));
    expect(words).toMatch(/Kendall's W = 0\.98/);
    expect(words).toMatch(/paired Wilcoxon signed-rank test/);
  });

  it('reports a reply it cannot read, and a test that is not available', () => {
    expect(readRepeatedReply({ ...ANOVA, options: { level: 0.95, postHoc: 'other' } }).ok).toBe(false);
    const read = readRepeatedReply({ ...ANOVA, results: [{ ...ANOVA.results[0], test: { unavailable: 'no variation' }, effect: undefined, sphericity: undefined, greenhouseGeisser: undefined, huynhFeldt: undefined, pairwise: undefined }] });
    expect(read.ok && repeatedNotes(read.reply.results[0], { notes: [] }).map((n) => n.text)).toEqual(['No test: no variation.']);
  });
});

describe('repeatedRScript', () => {
  const req = (procedure: 'rm_anova' | 'friedman', postHoc: 'pairwise' | 'none', k = 3) => repeatedRequest({ procedure, postHoc }, 0.95, repeatedInput(table([[1, 2, 3, 4], [2, 3, 5, 5], [3, 5, 6, 8]].slice(0, k)))) as NonNullable<ReturnType<typeof repeatedRequest>>;
  it('the ANOVA: sums of squares, Mauchly, the epsilons and paired t tests', () => {
    const script = repeatedRScript(req('rm_anova', 'pairwise'), { c1: 'Week 0' }, 'Visits');
    expect(script).toContain('ss_c <- n * sum((colMeans(Y) - gm)^2)');
    expect(script).toContain('mauchly.test(lm(Y ~ 1), X = ~1)');
    expect(script).toContain('GG_epsilon');
    expect(script).toContain('t.test(Y[, p[2]], Y[, p[1]], paired = TRUE)$p.value');
    expect(script).toContain('"Week 0" = c(1, 2, 3, 4)');
  });
  it('Friedman: friedman.test, Kendall\'s W and paired Wilcoxon tests; no pairs when none are asked for or with two conditions', () => {
    const script = repeatedRScript(req('friedman', 'pairwise'), {}, 'V');
    expect(script).toContain('friedman.test(Y)');
    expect(script).toContain('wilcox.test(Y[, p[2]], Y[, p[1]], paired = TRUE)$p.value');
    expect(repeatedRScript(req('friedman', 'none'), {}, 'V')).not.toContain('combn');
    const two = repeatedRScript(req('rm_anova', 'pairwise', 2), {}, 'V');
    expect(two).not.toContain('combn');
    expect(two).not.toContain('mauchly');
  });
});
