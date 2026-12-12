import { describe, expect, it } from 'vitest';
import { createColumnTable, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { assumptionsInput, assumptionsRequest, assumptionsTestOf, DEFAULT_ASSUMPTIONS_TEST } from './assumptions';
import { readAssumptionsReply } from './assumptionsReply';
import { assumptionsInterpretation, assumptionsNotes, assumptionsSheet } from './assumptionsText';
import { interpretationText } from '../methods';
import { assumptionsRScript } from '../rScript';

function table(columns: Array<Array<number | null>>, excluded: Array<[number, number]> = []): DataTable {
  const t = createColumnTable('Groups', false);
  const rows = Math.max(...columns.map((c) => c.length)) + 2;
  return {
    ...t,
    rowCount: rows,
    rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, title: '' })),
    groups: columns.map((cells, gi) => ({
      ...t.groups[0],
      id: `c${gi + 1}`,
      name: `Arm ${gi + 1}`,
      observations: Array.from({ length: rows }, (_, ri) => ({ id: `o${gi}-${ri}`, value: cells[ri] ?? null, ...(excluded.some(([g, r]) => g === gi && r === ri) ? { excluded: true } : {}) })),
    })),
  };
}

describe('assumptionsInput', () => {
  it('refuses a table that is not a column table, and a table with no value', () => {
    expect(assumptionsInput(createXyTable('X', false)).refusal).toMatch(/need a column table/);
    expect(assumptionsInput(table([[], []])).refusal).toMatch(/No column has a value/);
  });

  it('takes the values of each column that has some, leaving out empty and excluded cells, with notes', () => {
    const input = assumptionsInput(table([[1, 2, null, 4], [5, 6, 7, 8], []], [[1, 3]]));
    expect(input.refusal).toBeNull();
    expect(input.columns.map((c) => [c.id, c.values])).toEqual([['c1', [1, 2, 4]], ['c2', [5, 6, 7]]]);
    expect(input.notes.join(' ')).toMatch(/Not used: the column Arm 3/);
    expect(input.notes.join(' ')).toMatch(/left out of Arm 1/);
  });
});

describe('assumptionsRequest', () => {
  it('sends the values and the settings, and nothing when the table is refused', () => {
    const req = assumptionsRequest({ center: 'mean' }, 0.9, assumptionsInput(table([[1, 2], [3, 4]])));
    expect(req).toEqual({ protocol: 1, procedure: 'assumptions', options: { level: 0.9, center: 'mean' }, input: { design: 'columns', groups: [{ id: 'c1', values: [1, 2] }, { id: 'c2', values: [3, 4] }] } });
    expect(assumptionsRequest(DEFAULT_ASSUMPTIONS_TEST, 0.95, assumptionsInput(createXyTable('X', false)))).toBeNull();
    expect(assumptionsTestOf({})).toEqual(DEFAULT_ASSUMPTIONS_TEST);
  });
});

const NUM = (value: number) => value;
const TEST = (name: string, stat: string, value: number, df: number[], p: number) => ({ name, method: 'm', statistic: { name: stat, value, df }, p, calculation: 'x' });
const REPLY = (extra: object = {}) => ({
  status: 'ok', procedure: 'assumptions', options: { level: 0.95, center: 'median' },
  results: [{
    id: 'assumptions',
    columns: [
      { id: 'a', n: 10, normality: { test: 'Shapiro-Wilk', W: 0.68, p: 0.0005, warnings: [] }, outliers: { lower: NUM(2.175), upper: NUM(7.975), count: 1, extreme: 1, values: [12], extremeValues: [12] } },
      { id: 'b', n: 10, normality: { test: 'Shapiro-Wilk', W: 0.947, p: 0.635, warnings: [] }, outliers: { lower: NUM(3.9), upper: NUM(8.6), count: 0, extreme: 0, values: [], extremeValues: [] } },
    ],
    variances: { groups: ['a', 'b'], levene: TEST("Levene's test (Brown-Forsythe, about the median)", 'F', 1.227, [1, 18], 0.2826), bartlett: TEST("Bartlett's test", 'chi-squared', 9.876, [1], 0.00167), fligner: TEST('Fligner-Killeen test', 'chi-squared', 1.66, [1], 0.197) },
    varianceRatio: { name: 'F test of two variances', statistic: { name: 'F', value: 10.64, df: [9, 9] }, p: 0.00164, ratio: 10.64, interval: [2.64, 42.85], level: 0.95, calculation: 'F distribution' },
    distribution: { name: 'Two-sample Kolmogorov-Smirnov test', method: 'Exact', statistic: { name: 'D', value: 0.5, df: [] }, p: 0.1516, calculation: 'exact' },
    warnings: [], output: 'out', ...extra,
  }],
  adjustment: null, errors: [], provenance: { protocol: 1, contract: 24, r: '4.6.0', packages: { stats: '4.6.0' } },
});
const labels = { a: 'Control', b: 'Treated' };

describe('the reply, its sheet and its words', () => {
  it('reads two columns with the outliers, the three variance tests, the F test and the KS test', () => {
    const read = readAssumptionsReply(REPLY());
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const sheet = assumptionsSheet(read.reply, labels, 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Control', 'Treated', 'Comparison']);
    const cell = (key: string, col: number) => sheet.rows.find((r) => r.key === key)?.cells[col];
    expect(cell('wp', 0)).toBe('0.0005');
    expect(cell('out', 0)).toBe('1');
    expect(cell('outv', 0)).toBe('12');
    expect(cell('outv', 1)).toBe('');
    expect(cell('levenep', 2)).toBe('0.2826');
    expect(cell('bartlettp', 2)).toBe('0.0017');
    expect(cell('ratio', 2)).toBe('10.64');
    expect(cell('ksp', 2)).toBe('0.1516');
    const words = interpretationText(assumptionsInterpretation(read.reply, labels, 'Assumption checks', 4));
    expect(words).toMatch(/Control \(n = 10\): the Shapiro-Wilk test rejected normality \(W = 0\.68, p < \.001\); 1 outlier \(1 extreme\): 12\./);
    expect(words).toMatch(/Treated \(n = 10\): the Shapiro-Wilk test did not reject normality/);
    expect(words).toMatch(/Bartlett's test: the variances differed statistically significantly among the 2 columns/);
    expect(words).toMatch(/F test of two variances: the ratio \(first over second\) was 10\.64/);
    expect(words).toMatch(/did not differ statistically significantly in distribution/);
  });

  it('says what has no result: one column has no comparison, a test that could not be run', () => {
    const one = readAssumptionsReply(REPLY({ variances: { unavailable: 'needs at least 2 columns with 2 values or more' }, varianceRatio: undefined, distribution: undefined }));
    expect(one.ok && assumptionsNotes(one.reply.results[0], { notes: ['n'] }).map((n) => n.text)).toEqual(['n', 'No comparison of variances: needs at least 2 columns with 2 values or more.']);
    const bad = readAssumptionsReply(REPLY({ distribution: { unavailable: 'ties' } }));
    expect(bad.ok && assumptionsNotes(bad.reply.results[0], { notes: [] }).map((n) => n.text)).toEqual(['No test: ties.']);
    expect(readAssumptionsReply({ ...REPLY(), options: { level: 0.95, center: 'other' } }).ok).toBe(false);
  });
});

describe('assumptionsRScript', () => {
  const req = (cols: number[][], center: 'median' | 'mean' = 'median') => assumptionsRequest({ center }, 0.95, assumptionsInput(table(cols))) as NonNullable<ReturnType<typeof assumptionsRequest>>;
  it('has the checks of each column and the tests of variances; two columns add the F and KS tests', () => {
    const two = assumptionsRScript(req([[1, 2, 3, 4], [2, 4, 6, 9]]), { c1: 'Control' }, 'Groups');
    expect(two).toContain('"Control" = c(1, 2, 3, 4)');
    expect(two).toContain('shapiro.test(x)');
    expect(two).toContain('abs(x - median(x))');
    expect(two).toContain('bartlett.test(usable)');
    expect(two).toContain('var.test(usable[[1]], usable[[2]], conf.level = 0.95)');
    expect(two).toContain('ks.test(usable[[1]], usable[[2]])');
    const three = assumptionsRScript(req([[1, 2, 3], [2, 4, 6], [3, 5, 9]], 'mean'), {}, 'G');
    expect(three).toContain('abs(x - mean(x))');
    expect(three).not.toContain('var.test');
    expect(assumptionsRScript(req([[1, 2, 3]]), {}, 'G')).not.toContain('bartlett');
  });
});
