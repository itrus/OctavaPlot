import { describe, expect, it } from 'vitest';
import { createColumnTable, createGroupedTable } from '../../defaults';
import type { DataTable } from '../../types';
import { CELL_SEP } from '../groupedGroups';
import { interpretationText } from '../methods';
import { twoWayRScript } from '../rScript';
import { DEFAULT_TWO_WAY_TEST, twoWayInput, twoWayRequest, twoWayTestOf } from './twoway';
import { readTwoWayReply } from './twowayReply';
import { twoWayInterpretation, twoWayNotes, twoWaySheet } from './twowayText';

const sample = (): DataTable => createGroupedTable('G', true, { kind: 'replicates', n: 3 });

describe('twoWayInput', () => {
  it('refuses a table that is not grouped, and one that has no replicates or only means and spreads', () => {
    expect(twoWayInput(createColumnTable('C', false)).refusal).toMatch(/needs a grouped table/);
    expect(twoWayInput(createGroupedTable('G', true, { kind: 'summary', format: 'mean-sd' } as never)).refusal).toMatch(/values themselves/);
    expect(twoWayInput(createGroupedTable('G', true)).refusal).toMatch(/needs replicates/);
  });

  it('reads each category and series as a cell with its replicates', () => {
    const input = twoWayInput(sample());
    expect(input.refusal).toBeNull();
    expect(input.rows.map((r) => r.label)).toEqual(['Male', 'Female']);
    expect(input.columns.map((c) => c.label)).toEqual(['Group A', 'Group B']);
    expect(input.cells).toHaveLength(4);
    expect(input.cells.map((c) => c.label)).toEqual(['Male: Group A', 'Male: Group B', 'Female: Group A', 'Female: Group B']);
    expect(input.cells.every((c) => c.id.includes(CELL_SEP) && c.values.length === 3)).toBe(true);
    expect(input.notes).toEqual([]);
  });

  it('refuses an empty cell, naming it, and says when the cells have different numbers of values', () => {
    const t = sample();
    // The replicates of a series are sub-columns: the first three are Group A, row 0 is the first category.
    const blank = (cols: number[]): DataTable => ({ ...t, groups: t.groups.map((g, i) => (cols.includes(i) ? { ...g, observations: g.observations.map((o, k) => (k === 0 ? { ...o, value: null } : o)) } : g)) });
    expect(twoWayInput(blank([0, 1, 2])).refusal).toMatch(/Every category needs values in every series for a two-way ANOVA; this cell has none: Male: Group A/);
    const input = twoWayInput(blank([1]));
    expect(input.refusal).toBeNull();
    expect(input.notes.join(' ')).toMatch(/unbalanced/);
  });
});

describe('twoWayRequest', () => {
  it('sends the cells with their category, series and values, and nothing when the table is refused', () => {
    const req = twoWayRequest({ ssType: 'II', postHoc: 'tukey', repeated: false }, 0.9, twoWayInput(sample()));
    expect(req?.options).toEqual({ level: 0.9, ssType: 'II', postHoc: 'tukey' });
    expect(req?.input.design).toBe('twoway');
    expect(req?.input.design === 'twoway' && req.input.cells).toHaveLength(4);
    expect(req?.input.design === 'twoway' && req.input.cells[0]).toMatchObject({ row: expect.any(String), column: expect.any(String), values: expect.any(Array) });
    expect(twoWayRequest(DEFAULT_TWO_WAY_TEST, 0.95, twoWayInput(createColumnTable('C', false)))).toBeNull();
    expect(twoWayTestOf({})).toEqual(DEFAULT_TWO_WAY_TEST);
  });
});

const N = (value: number) => value;
const TERM = (term: string, ss: number, df: number, f: number, p: number, peta: number, eta: number) => ({ term, ss: N(ss), df: N(df), ms: N(ss / df), f: N(f), p: N(p), partialEtaSquared: N(peta), etaSquared: N(eta) });
const REPLY = (extra: object = {}) => ({
  status: 'ok', procedure: 'twoway', options: { level: 0.95, ssType: 'III', postHoc: 'series' },
  results: [{
    id: 'twoway', n: 24, rows: ['r1', 'r2'], columns: ['c1', 'c2', 'c3'], balanced: false,
    cells: [['r1', 'c1', 10.4], ['r1', 'c2', 12.6], ['r1', 'c3', 14.4], ['r2', 'c1', 10.8], ['r2', 'c2', 11.85], ['r2', 'c3', 16.8]].map(([row, column, mean]) => ({ id: `${row}${CELL_SEP}${column}`, row, column, n: 4, mean, sd: 0.5 })),
    anova: { terms: [TERM('row', 2.74, 1, 9.019, 0.00763, 0.334, 0.023), TERM('column', 100.1, 2, 164.7, 2.69e-12, 0.948, 0.848), TERM('interaction', 9.787, 2, 16.1, 9.79e-05, 0.641, 0.083)], residuals: { ss: N(5.47), df: N(18), ms: N(0.3039) }, ssType: 'III' },
    levene: { name: "Levene's test of the cells (about the median)", method: 'm', statistic: { name: 'F', value: 0.0772, df: [5, 18] }, p: 0.995, calculation: 'F distribution' },
    residualNormality: { test: 'Shapiro-Wilk (residuals)', W: 0.944, p: 0.205, warnings: [] },
    simple: { by: 'series within each category', comparisons: [{ a: `r1${CELL_SEP}c1`, b: `r1${CELL_SEP}c2`, difference: 2.2, interval: [1.38, 3.02], level: 0.95, statistic: 5.64, df: 18, p: { raw: 2.4e-05, adjusted: 7.1e-05 } }] },
    warnings: [], output: 'out', ...extra,
  }],
  adjustment: null, errors: [], provenance: { protocol: 1, contract: 26, r: '4.6.0', packages: { stats: '4.6.0' } },
});
const labels: Record<string, string> = { r1: 'Control', r2: 'Treated', c1: 'Low', c2: 'Mid', c3: 'High', [`r1${CELL_SEP}c1`]: 'Control: Low', [`r1${CELL_SEP}c2`]: 'Control: Mid' };

describe('the reply, its sheet and its words', () => {
  it('reads the ANOVA table, the assumptions and the comparisons within a category', () => {
    const read = readTwoWayReply(REPLY());
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const sheet = twoWaySheet(read.reply, labels, 'three', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Categories', 'Series', 'Categories × series', 'Residuals', 'Value']);
    const cell = (key: string, col: number) => sheet.rows.find((r) => r.key === key)?.cells[col];
    expect(cell('ss', 0)).toBe('2.74');
    expect(cell('ss', 3)).toBe('5.47');
    expect(cell('df', 3)).toBe('18');
    expect(cell('f', 1)).toBe('164.7');
    expect(cell('p', 1)).toBe('< 0.0001');
    expect(cell('peta', 2)).toBe('0.641');
    expect(cell('levenep', 4)).toBe('0.9950');
    expect(cell('simple0', 4)).toBe('< 0.0001');
    expect(sheet.rows.find((r) => r.key === 'simple0')?.label).toBe('Control: Low vs Control: Mid: P value (Holm)');
    const words = interpretationText(twoWayInterpretation(read.reply, labels, 'Two-way ANOVA', 4));
    expect(words).toMatch(/Categories: the effect was statistically significant \(F\(1, 18\) = 9\.019, p = \.008; partial eta squared = 0\.334\)/);
    expect(words).toMatch(/Because the interaction was statistically significant/);
    expect(words).toMatch(/Control: Low against Control: Mid: difference 2\.2 \(95% CI \[1\.38, 3\.02\]\), p < \.001 \(Holm-adjusted\)/);
    expect(words).toMatch(/type III sums of squares/);
    expect(words).toMatch(/unbalanced design/);
  });

  it("Tukey's comparisons of the main effects", () => {
    const tukey = [{ factor: 'row', comparisons: [{ a: 'r1', b: 'r2', difference: 1.14, interval: [0.67, 1.61], level: 0.95, p: 8.4e-05 }] }, { factor: 'column', comparisons: [{ a: 'c1', b: 'c2', difference: 1.6, interval: [0.9, 2.3], level: 0.95, p: 4e-05 }] }];
    const read = readTwoWayReply({ ...REPLY({ simple: undefined, tukey }), options: { level: 0.95, ssType: 'II', postHoc: 'tukey' } });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const sheet = twoWaySheet(read.reply, labels, 'three', 4);
    expect(sheet.rows.find((r) => r.key === 'tukey-row-0')?.label).toBe('Tukey, categories: Control vs Treated: P value');
    expect(interpretationText(twoWayInterpretation(read.reply, labels, 'Two-way ANOVA', 4))).toMatch(/Series, Low against Mid: difference 1\.6 .* \(Tukey\)/);
  });

  it('says why there is no ANOVA, and what could not be run', () => {
    const read = readTwoWayReply(REPLY({ anova: { unavailable: 'needs more values than cells' }, levene: undefined, residualNormality: undefined, simple: undefined }));
    expect(read.ok && twoWayNotes(read.reply.results[0], { notes: ['n'] }).map((x) => x.text)).toEqual(['n', 'No ANOVA: needs more values than cells.']);
    expect(read.ok && twoWaySheet(read.reply, labels).rows).toEqual([]);
    expect(readTwoWayReply({ ...REPLY(), options: { level: 0.95, ssType: 'IV', postHoc: 'none' } }).ok).toBe(false);
  });
});

describe('twoWayRScript', () => {
  const req = (ssType: 'II' | 'III', postHoc: 'none' | 'tukey' | 'series' | 'categories') => twoWayRequest({ ssType, postHoc, repeated: false }, 0.95, twoWayInput(sample())) as NonNullable<ReturnType<typeof twoWayRequest>>;
  it('type III is drop1 with sum-to-zero contrasts, type II the differences of residual sums of squares', () => {
    const three = twoWayRScript(req('III', 'none'), {}, 'G');
    expect(three).toContain('options(contrasts = c("contr.sum", "contr.poly"))');
    expect(three).toContain('drop1(fit, scope = ~ ., test = "F")');
    expect(three).toContain('shapiro.test(resid(fit))');
    expect(three).not.toContain('TukeyHSD');
    const two = twoWayRScript(req('II', 'none'), {}, 'G');
    expect(two).toContain('rss(y ~ col) - rss(y ~ row + col)');
    expect(two).not.toContain('drop1');
  });
  it('has the comparisons that were asked for', () => {
    expect(twoWayRScript(req('III', 'tukey'), {}, 'G')).toContain('TukeyHSD(aov(y ~ row * col, data = d), which = c("row", "col"), conf.level = 0.95)');
    const series = twoWayRScript(req('III', 'series'), {}, 'G');
    expect(series).toContain('by_level <- levels(d$row)');
    expect(series).toContain('p.adjust(out$p, "holm")');
    expect(twoWayRScript(req('III', 'categories'), {}, 'G')).toContain('by_level <- levels(d$col)');
  });
});

describe('repeated measures on the categories (a mixed design)', () => {
  const rep = { ssType: 'III' as const, postHoc: 'series' as const, repeated: true };

  it('reads each replicate of a series as a subject measured in every category', () => {
    const input = twoWayInput(sample(), true);
    expect(input.refusal).toBeNull();
    expect(input.subjects).toHaveLength(6);
    expect(input.subjects?.map((s) => [s.label, s.values.length])).toEqual([['Group A: subject 1', 2], ['Group A: subject 2', 2], ['Group A: subject 3', 2], ['Group B: subject 1', 2], ['Group B: subject 2', 2], ['Group B: subject 3', 2]]);
    expect(input.notes).toEqual([]);
    const req = twoWayRequest(rep, 0.9, input);
    expect(req?.options).toEqual({ level: 0.9, ssType: 'III', postHoc: 'series', repeated: true });
    expect(req?.input.design).toBe('mixed');
    if (req?.input.design === 'mixed') {
      expect(req.input.rows).toHaveLength(2);
      expect(req.input.columns).toHaveLength(2);
      expect(req.input.subjects[0]).toMatchObject({ column: input.columns[0].id, values: expect.any(Array) });
    }
  });

  it('leaves out a subject with a value missing in some category, and counts it', () => {
    const t = sample();
    // The first replicate (the first sub-column) of the first series, in the first category.
    const blank: DataTable = { ...t, groups: t.groups.map((g, i) => (i === 0 ? { ...g, observations: g.observations.map((o, k) => (k === 0 ? { ...o, value: null } : o)) } : g)) };
    const input = twoWayInput(blank, true);
    expect(input.refusal).toBeNull();
    expect(input.subjects).toHaveLength(5);
    expect(input.notes.join(' ')).toMatch(/1 subject with a value missing in some category was left out/);
    expect(input.notes.join(' ')).toMatch(/different numbers of subjects/);
  });

  it('needs a subject in every series, and more subjects than series', () => {
    expect(twoWayInput(createGroupedTable('G', true), true).refusal).toMatch(/more subjects than series/);
  });

  it('writes an R input that does what the server does', () => {
    const req = twoWayRequest(rep, 0.95, twoWayInput(sample(), true)) as NonNullable<ReturnType<typeof twoWayRequest>>;
    const script = twoWayRScript(req, {}, 'G');
    expect(script).toContain('Y <- rbind(');
    expect(script).toContain('hyp <- function(L)');
    expect(script).toContain('Welch');
    expect(script).toContain('t.test(y, x, conf.level = 0.95)');
    const cat = twoWayRScript({ ...req, options: { ...req.options, postHoc: 'categories' } }, {}, 'G');
    expect(cat).toContain('paired = TRUE');
    expect(twoWayRScript({ ...req, options: { ...req.options, postHoc: 'none' } }, {}, 'G')).not.toContain('p.holm');
  });
});

const MIXED = {
  status: 'ok', procedure: 'twoway', options: { level: 0.95, ssType: 'III', postHoc: 'series', repeated: true },
  results: [{
    id: 'twoway', n: 15, design: 'mixed', rows: ['t1', 't2', 't3', 't4'], columns: ['a', 'b', 'c'], balanced: false,
    cells: [{ id: `t1${CELL_SEP}a`, row: 't1', column: 'a', n: 5, mean: 9.73, sd: 2.32 }, { id: `t1${CELL_SEP}b`, row: 't1', column: 'b', n: 6, mean: 11.39, sd: 1.79 }],
    anova: {
      terms: [
        { term: 'row', ss: 56.81, df: 3, dfError: 36, ms: 18.94, f: 94.459, p: 3.98e-17, partialEtaSquared: 0.887, etaSquared: 0.194, within: true },
        { term: 'column', ss: 63.98, df: 2, dfError: 12, ms: 31.99, f: 2.5155, p: 0.1224, partialEtaSquared: 0.295, etaSquared: 0.218, within: false },
        { term: 'interaction', ss: 12.92, df: 6, dfError: 36, ms: 2.154, f: 10.743, p: 7.88e-07, partialEtaSquared: 0.642, etaSquared: 0.044, within: true },
      ],
      subjects: { ss: 152.6, df: 12, ms: 12.72 }, residuals: { ss: 7.217, df: 36, ms: 0.2005 }, ssType: 'III', repeated: true,
    },
    sphericity: { name: "Mauchly's test of sphericity", W: 0.3744, p: 0.0625 },
    greenhouseGeisser: { epsilon: 0.676, row: { df: [2.03, 24.34], p: 3.02e-12 }, interaction: { df: [4.06, 24.34], p: 3.49e-05 } },
    huynhFeldt: { epsilon: 0.815, row: { df: [2.44, 29.33], p: 2.46e-14 }, interaction: { df: [4.89, 29.33], p: 6.85e-06 } },
    simple: { by: 'groups within each row (Welch t tests)', comparisons: [{ a: `t1${CELL_SEP}a`, b: `t1${CELL_SEP}b`, difference: 1.654, interval: [-1.31, 4.61], level: 0.95, statistic: 1.30, df: 7.5, p: { raw: 0.231, adjusted: 1 } }], skipped: [{ a: `t2${CELL_SEP}a`, b: `t2${CELL_SEP}c`, unavailable: 'needs 2 subjects or more in each of the two' }] },
    warnings: [], output: 'out',
  }],
  adjustment: null, errors: [], provenance: { protocol: 1, contract: 27, r: '4.6.0', packages: { stats: '4.6.0' } },
};

describe('the reply of a mixed design, its sheet and its words', () => {
  const mlabels: Record<string, string> = { [`t1${CELL_SEP}a`]: 'Time 1: Drug', [`t1${CELL_SEP}b`]: 'Time 1: Placebo', [`t2${CELL_SEP}a`]: 'Time 2: Drug', [`t2${CELL_SEP}c`]: 'Time 2: Other' };

  it('has the subjects as an error term, the error df of each effect, and both sphericity corrections', () => {
    const read = readTwoWayReply(MIXED);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.reply.options.repeated).toBe(true);
    const sheet = twoWaySheet(read.reply, mlabels, 'three', 4);
    expect(sheet.corner).toBe('Two-way ANOVA, repeated measures');
    expect(sheet.columns.map((c) => c.label)).toEqual(['Categories (within)', 'Series (between)', 'Categories × series', 'Subjects', 'Residuals', 'Value']);
    const cell = (key: string, col: number) => sheet.rows.find((r) => r.key === key)?.cells[col];
    expect([cell('df', 0), cell('dfe', 0), cell('dfe', 1)]).toEqual(['3', '36', '12']);
    expect(cell('ss', 3)).toBe('152.6');
    expect(cell('ss', 4)).toBe('7.217');
    expect(cell('f', 0)).toBe('94.46');
    expect(cell('ggp', 0)).toBe('< 0.0001');
    expect(cell('ggp', 1)).toBe('');
    expect(cell('hfp', 2)).toBe('< 0.0001');
    expect(cell('mauchlyp', 5)).toBe('0.0625');
    expect(cell('gge', 5)).toBe('0.676');
    const words = interpretationText(twoWayInterpretation(read.reply, mlabels, 'Two-way ANOVA', 4));
    expect(words).toMatch(/Series \(between subjects\): the effect was not statistically significant \(F\(2, 12\) = 2\.515, p = \.122/);
    expect(words).toMatch(/Categories \(within subjects\): the effect was statistically significant \(F\(3, 36\) = 94\.46/);
    expect(words).toMatch(/Mauchly's test did not reject sphericity \(W = 0\.3744, p = \.063\); with the Greenhouse-Geisser correction \(epsilon = 0\.676\)/);
    expect(words).toMatch(/two-way analysis of variance with repeated measures/);
    expect(words).toMatch(/groups were compared in each category/);
    expect(twoWayNotes(read.reply.results[0], { notes: ['n'] }, ).map((x) => x.text)).toEqual(['n', 'No comparison: needs 2 subjects or more in each of the two.']);
  });

  it('keeps reading an independent reply without dfError: the error df is the residual df', () => {
    const read = readTwoWayReply(REPLY());
    expect(read.ok && read.reply.results[0].anova.unavailable === undefined && read.reply.results[0].anova.terms.map((t) => t.dfError.value)).toEqual([18, 18, 18]);
    expect(read.ok && read.reply.options.repeated).toBe(false);
  });
});
