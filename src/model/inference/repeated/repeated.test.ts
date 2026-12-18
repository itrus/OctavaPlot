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
    // The error is summed from the residuals, not taken as the total less the other two (which loses it to rounding when it is small).
    expect(script).toContain('ss_e <- sum((Y - outer(rowMeans(Y), colMeans(Y), "+") + gm)^2)');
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

describe('the mixed-effects model', () => {
  it('keeps every subject with a value, sends a gap as null, and refuses a table where nothing is matched', () => {
    const input = repeatedInput(table([[1, 2, 3, 4], [2, null, 4, 5], [3, 4, null, 6]]), 'rm_mixed');
    expect(input.refusal).toBeNull();
    expect(input.subjects).toBe(4);
    expect(input.conditions.map((c) => c.values)).toEqual([[1, 2, 3, 4], [2, null, 4, 5], [3, 4, null, 6]]);
    expect(input.notes.join(' ')).toMatch(/2 values are empty or excluded: the mixed-effects model keeps the other values/);
    expect(repeatedRequest({ procedure: 'rm_mixed', postHoc: 'pairwise' }, 0.95, input)?.input.conditions[1].values).toEqual([2, null, 4, 5]);
    expect(repeatedInput(table([[1, 2, null, null], [null, null, 3, 4]]), 'rm_mixed').refusal).toMatch(/No subject has values under two conditions/);
  });

  // What R gave on the test server (contract 33): 8 subjects, 3 conditions, 3 values missing.
  const mean = (value: number, se: number, df: number, lo: number, hi: number) => ({ value, se, df, interval: [lo, hi] });
  const REPLY = {
    status: 'ok', procedure: 'rm_mixed', options: { level: 0.95, postHoc: 'pairwise' },
    results: [{
      id: 'repeated', n: 8, values: 21, missing: 3,
      groups: [
        { id: 'c1', n: 8, mean: 10, sd: 1.31583759310508, median: 10.05, modelMean: mean(10, 0.525700563365811, 7.32557935728971, 8.76802823718986, 11.2319717628103) },
        { id: 'c2', n: 7, mean: 11.4571428571429, sd: 1.4987296207757, median: 11.8, modelMean: mean(11.7520512434444, 0.527867860796655, 7.44331932144765, 10.5187557277271, 12.9853467591616) },
        { id: 'c3', n: 6, mean: 11.1166666666667, sd: 1.32878390518047, median: 10.85, modelMean: mean(10.789474571473, 0.530743823936977, 7.60064584026869, 9.55429288597676, 12.0246562569692) },
      ],
      model: { sdSubjects: 1.4582913132875, sdResidual: 0.290301746765818, singular: false },
      test: { name: 'Mixed-effects model (REML), Kenward-Roger F test', method: 'lme4', statistic: { name: 'F', value: 65.7432983185947, df: [2, 11.0318096955572] }, p: 7.42323263069078e-7, calculation: 'F distribution (Kenward-Roger)' },
      pairwise: [
        { a: 'c1', b: 'c2', statistic: 11.4652403131158, df: 11.0149604798964, estimate: 1.7520512434443, se: 0.152814175333072, interval: [1.41576523752043, 2.08833724936816], p: { raw: 1.83225596699717e-7, adjusted: 5.4967679009915e-7 } },
        { a: 'c1', b: 'c3', statistic: 4.85918377925797, df: 11.0308275570696, estimate: 0.789474571472942, se: 0.162470613859659, interval: [0.43200105199097, 1.14694809095491], p: { raw: 0.000499289164366238, adjusted: 0.000499289164366238 } },
        { a: 'c2', b: 'c3', statistic: -5.6100476233063, df: 11.0543841645143, estimate: -0.962576671971354, se: 0.171580837918815, interval: [-1.33999699761153, -0.585156346331175], p: { raw: 0.000155067252241517, adjusted: 0.000310134504483033 } },
      ],
      warnings: [], output: 'lmer',
    }],
    adjustment: null, errors: [], provenance: { protocol: 1, contract: 33, r: '4.6.0', packages: { stats: '4.6.0', lme4: '2.1.0', pbkrtest: '0.5.5' } },
  };
  const labels = { c1: 'Before', c2: 'Week 1', c3: 'Week 2' };

  it('shows the model means, the Kenward-Roger F test, the SDs and each pair with its difference', () => {
    const read = readRepeatedReply(REPLY);
    if (!read.ok) throw new Error(read.error);
    const sheet = repeatedSheet(read.reply, labels, 'four', 4);
    expect(sheet.corner).toBe('Mixed-effects model');
    const row = (key: string) => sheet.rows.find((r) => r.key === key)?.cells;
    expect(row('n')).toEqual(['8', '7', '6', '8']);
    expect(row('mm')).toEqual(['10', '11.75', '10.79', '']);
    expect(row('mmci')).toEqual(['8.768 to 11.23', '10.52 to 12.99', '9.554 to 12.02', '']);
    expect(row('df2')?.[3]).toBe('11.03');
    expect(row('missing')?.[3]).toBe('3');
    expect(row('sde')?.[3]).toBe('0.2903');
    expect(row('pairD0')?.[3]).toBe('1.752 (1.416 to 2.088)');
    const text = interpretationText(repeatedInterpretation(read.reply, labels, 'Mixed-effects model', 4));
    expect(text).toMatch(/Before: model mean 10 \(95% CI \[8\.768, 11\.23\]\); 8 values/);
    expect(text).toMatch(/The model means differed statistically significantly among the 3 conditions \(Mixed-effects model \(REML\), Kenward-Roger F test: F\(2, 11\.03\) = 65\.74, p < \.001; 8 subjects\)/);
    expect(text).toMatch(/Week 1 minus Before: 1\.752 \(95% CI \[1\.416, 2\.088\]\), t\(11\.01\) = 11\.47, p < \.001 \(Holm-adjusted\)/);
    expect(text).toMatch(/Kenward-Roger/);
    expect(text).toMatch(/Bates D, Mächler M, Bolker B, Walker S/);
    expect(text).toMatch(/Halekoh U, Højsgaard S/);
  });

  it('has an R script with lme4 and pbkrtest, and NA for a missing value', () => {
    const input = repeatedInput(table([[1, 2, 3, 4], [2, null, 4, 5], [3, 4, 5, 6]]), 'rm_mixed');
    const request = repeatedRequest({ procedure: 'rm_mixed', postHoc: 'pairwise' }, 0.95, input);
    if (!request) throw new Error('no request');
    const script = repeatedRScript(request, { c1: 'Visit 1', c2: 'Visit 2', c3: 'Visit 3' }, 'Visits');
    expect(script).toContain('library(lme4)');
    expect(script).toContain('"Visit 2" = c(2, NA, 4, 5)');
    expect(script).toContain('lmer(y ~ 0 + condition + (1 | subject), data = d, REML = TRUE)');
    expect(script).toContain('KRmodcomp(');
    expect(script).toContain('out$p.holm <- p.adjust(out$p, "holm")');
  });
});

describe('the subjects of a long table', () => {
  it('are found in one pass: 40 000 subjects, some incomplete, counted right and without a quadratic scan', () => {
    const n = 40000;
    const a = Array.from({ length: n }, (_, i) => i + 1);
    const b = Array.from({ length: n }, (_, i) => (i % 1000 === 0 ? null : i + 2));
    const start = performance.now();
    const input = repeatedInput(table([a, b]));
    const ms = performance.now() - start;
    expect(input.subjects).toBe(n - 40);
    expect(input.notes.join(' ')).toContain('40 subjects');
    // It took about 1.8 s when every row was searched for in the list of those kept; a generous bound so that a slow machine does not fail it.
    expect(ms).toBeLessThan(1000);
  });
});
