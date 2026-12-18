import { describe, expect, it } from 'vitest';
import { createColumnTable, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { interpretationText } from '../methods';
import { outliersRScript } from '../rScript';
import { DEFAULT_OUTLIERS_TEST, outliersInput, outliersRequest, outliersTestOf } from './outliers';
import { readOutliersReply } from './outliersReply';
import { outliersInterpretation, outliersNotes, outliersSheet } from './outliersText';

/** A column table (null = empty cell); excluded cells by [column, row]; the rows titled when titles are given. */
function table(columns: Array<Array<number | null>>, excluded: Array<[number, number]> = [], titles: string[] = []): DataTable {
  const t = createColumnTable('Assay', false);
  const rows = Math.max(...columns.map((c) => c.length));
  return {
    ...t,
    rowCount: rows,
    rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, title: titles[i] ?? '' })),
    groups: columns.map((cells, gi) => ({
      ...t.groups[0],
      id: `c${gi + 1}`,
      name: `Plate ${gi + 1}`,
      observations: Array.from({ length: rows }, (_, ri) => ({ id: `o${gi}-${ri}`, value: cells[ri] ?? null, ...(excluded.some(([g, r]) => g === gi && r === ri) ? { excluded: true } : {}) })),
    })),
  };
}

const X = [9.1, 10.2, 9.8, 10.5, 9.9, 10.1, 25.0, 10.3, 9.7, 10.0, 18.2];

describe('outliersInput and outliersRequest', () => {
  it('refuses what is not a column table, and a table with no value', () => {
    expect(outliersInput(createXyTable('X', false)).refusal).toMatch(/need a column table/);
    expect(outliersInput(table([[null], [null]])).refusal).toMatch(/No column has a value/);
    expect(outliersTestOf({})).toEqual(DEFAULT_OUTLIERS_TEST);
  });

  it('sends the values without empty and excluded cells, keeps the row of each, and says what was left out', () => {
    const input = outliersInput(table([[1, null, 3, 4], [], [5, 6, 7, 8]], [[2, 1]], ['A', '', 'C']));
    expect(input.columns.map((c) => [c.id, c.values, c.rows])).toEqual([['c1', [1, 3, 4], ['A', 'C', 'Row 4']], ['c3', [5, 7, 8], ['A', 'C', 'Row 4']]]);
    expect(input.notes.join(' ')).toMatch(/Not used: the column Plate 2/);
    expect(input.notes.join(' ')).toMatch(/Excluded values were left out of Plate 3/);
  });

  it('sends only the settings of the method chosen', () => {
    const input = outliersInput(table([X]));
    expect(outliersRequest(DEFAULT_OUTLIERS_TEST, 0.95, input)?.options).toEqual({ level: 0.95, method: 'rout', q: 1 });
    expect(outliersRequest({ ...DEFAULT_OUTLIERS_TEST, method: 'grubbs', alpha: 0.01, iterate: false }, 0.95, input)?.options).toEqual({ level: 0.95, method: 'grubbs', alpha: 0.01, iterate: false });
    expect(outliersRequest(DEFAULT_OUTLIERS_TEST, 0.95, outliersInput(createXyTable('X', false)))).toBeNull();
  });
});

// The numbers R gave on the test server (contract 33) for X: Grubbs' test repeated at alpha 0.05, and ROUT at Q = 1%.
const describeX = { mean: 11.8909090909091, sd: 4.53419523447099, median: 10.1 };
const kept = { n: 9, describe: { mean: 9.95555555555556, sd: 0.406543697255016, median: 10 } };
const outliers = [{ position: 6, value: 25 }, { position: 10, value: 18.2 }];
const step = (n: number, position: number, value: number, G: number, critical: number, p: number, outlier: boolean) => ({ n, position, value, mean: 0, sd: 0, G, critical, p, outlier });
const GRUBBS = {
  status: 'partial', procedure: 'outliers', options: { level: 0.95, method: 'grubbs', alpha: 0.05, iterate: true },
  results: [
    { id: 'c1', n: 11, describe: describeX, steps: [step(11, 6, 25, 2.60468656800551, 2.35473005156554, 0.00667782933830346, true), step(10, 10, 18.2, 2.81578213508397, 2.2899540844796, 5.52555354822035e-7, true), step(9, 0, 9.1, 2.10446149167302, 2.21500422332553, 0.103033842869667, false)], outliers, kept, output: 'steps' },
    { id: 'c2', n: 3, describe: { mean: 1, sd: 0, median: 1 }, unavailable: 'every value is the same' },
  ],
  adjustment: null, errors: [], provenance: { protocol: 1, contract: 33, r: '4.6.0' },
};
const ROUT = {
  ...GRUBBS, options: { level: 0.95, method: 'rout', q: 1 },
  results: [{ id: 'c1', n: 11, describe: describeX, robust: { centre: 10.0184785192212, rsdr: 0.498646553272246, tested: 3 }, outliers, kept, output: 'rout' }],
};
const labels = { c1: 'Plate 1', c2: 'Plate 2' };
const input = { columns: [{ id: 'c1', label: 'Plate 1', values: X, rows: X.map((_, i) => `Row ${i + 1}`) }], notes: [] };

describe('the reply, its sheet and its words', () => {
  it("lists the outliers by row with the mean and SD without them, and each step of Grubbs' test", () => {
    const read = readOutliersReply(GRUBBS);
    if (!read.ok) throw new Error(read.error);
    const sheet = outliersSheet(read.reply, labels, input, 4);
    expect(sheet.corner).toBe("Grubbs' test (alpha = 0.05, repeated)");
    const row = (key: string) => sheet.rows.find((r) => r.key === key)?.cells;
    expect(row('count')).toEqual(['2', '']);
    expect(row('list')).toEqual(['25 (Row 7); 18.2 (Row 11)', '']);
    expect(row('kmean')).toEqual(['9.956', '']);
    expect(row('G')).toEqual(['2.605', '']);
    expect(row('crit')).toEqual(['2.355', '']);
    expect(row('steps')).toEqual(['3', '']);
    const text = interpretationText(outliersInterpretation(read.reply, labels, input, 'Outliers', 4));
    expect(text).toMatch(/Plate 1: 2 outliers among 11 values, 25 \(Row 7\); 18\.2 \(Row 11\); without them the mean is 9\.956 \(SD 0\.4065, n = 9\)/);
    expect(text).toMatch(/G = 2\.104 for 9\.1 among 9 values \(critical 2\.215, p = \.103\)/);
    expect(text).toMatch(/Plate 2: not searched, because every value is the same/);
    expect(text).toMatch(/repeated without each outlier found/);
    const notes = outliersNotes(read.reply, labels, { notes: [] }).map((n) => n.text).join(' ');
    expect(notes).toMatch(/Not searched: every value is the same/);
    expect(notes).toMatch(/choose Exclude/);
  });

  it('gives the robust centre and RSDR of ROUT', () => {
    const read = readOutliersReply(ROUT);
    if (!read.ok) throw new Error(read.error);
    const sheet = outliersSheet(read.reply, labels, input, 4);
    expect(sheet.corner).toBe('ROUT (Q = 1%)');
    expect(sheet.rows.find((r) => r.key === 'centre')?.cells).toEqual(['10.02']);
    expect(sheet.rows.find((r) => r.key === 'rsdr')?.cells).toEqual(['0.4986']);
    expect(interpretationText(outliersInterpretation(read.reply, labels, input, 'Outliers', 4))).toMatch(/ROUT method.*Q = 1%/);
  });
});

describe('outliersRScript', () => {
  const req = (options: object) => ({ protocol: 1 as const, procedure: 'outliers' as const, options: { level: 0.95, ...options } as never, input: { design: 'columns' as const, groups: [{ id: 'c1', values: X }] } });
  it("has the data and the same Grubbs' test or ROUT as the server", () => {
    const g = outliersRScript(req({ method: 'grubbs', alpha: 0.05, iterate: false }), labels, 'Assay');
    expect(g).toContain('"Plate 1" = c(9.1, 10.2');
    expect(g).toContain('grubbs_p <- function(G, n)');
    expect(g).toMatch(/keep <- keep\[-i\]\n {4}break/);
    const r = outliersRScript(req({ method: 'rout', q: 1 }), labels, 'Assay');
    expect(r).toContain('Q <- 0.01');
    expect(r).toContain('quantile(abs(x - mu), 0.6827');
  });
});
