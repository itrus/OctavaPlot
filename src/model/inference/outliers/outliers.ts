import type { Analysis, DataTable, Id, OutlierMethod, OutliersTest } from '../../types';
import { rowTitleAt } from '../../table/rows';
import { scanColumn } from '../columns';
import { STATS_PROTOCOL } from '../rReply';

/**
 * The input of the outliers of a column table, and the request sent to R (protocol 1, procedure "outliers"): every column with a value is searched on
 * its own. Empty and excluded cells are left out (an outlier already excluded is not found again); the row of each value sent is kept, so that an
 * outlier is named by its row. A column with no value is not used and is said in the notes.
 */

export const DEFAULT_OUTLIERS_TEST: OutliersTest = { method: 'rout', alpha: 0.05, iterate: true, q: 1 };

/** The methods: what each is about (a card of the Options window). */
export const OUTLIER_INFO: Record<OutlierMethod, { label: string; about: string }> = {
  rout: {
    label: 'ROUT',
    about: 'A robust centre of the column (little moved by outliers), then the values farthest from it tested with a false discovery rate Q: can find several outliers at once, and does not assume a normal distribution of the other values as strictly as Grubbs\' test',
  },
  grubbs: {
    label: "Grubbs' test",
    about: 'Whether the value farthest from the mean is an outlier, from how many SDs away it is; repeated without it to find more. Assumes that the other values are from a normal distribution, and finds one outlier at a time (one outlier can hide another)',
  },
};

/** The settings of an outliers analysis, with the defaults where it has none (an analysis of another kind has none). */
export const outliersTestOf = (analysis: Pick<Analysis, 'outliers'>): OutliersTest => ({ ...DEFAULT_OUTLIERS_TEST, ...analysis.outliers });

interface OutliersColumn {
  id: Id;
  label: string;
  values: number[];
  /** The row of each value, as the table names it (its title, or "Row 3"). */
  rows: string[];
  /** The index of the row of each value in the table (from 0): the tables of the cleaned data and of the outliers line the columns up by it. */
  index?: number[];
}

export interface OutliersInput {
  /** The columns used, in the order of the table. */
  columns: OutliersColumn[];
  notes: string[];
  /** Why this table cannot be searched; null when it can. */
  refusal: string | null;
}

export function outliersInput(table: DataTable): OutliersInput {
  if (table.kind !== 'column') return { columns: [], notes: [], refusal: 'The outlier tests need a column table: each column is a group of values.' };
  const rowName = (i: number) => rowTitleAt(table, i).trim() || `Row ${i + 1}`;
  const scanned = table.groups.map((g) => ({ id: g.id, label: g.name, ...scanColumn(g) }));
  const notes: string[] = [];
  const columns = scanned
    .map((c) => {
      const at = c.cells.flatMap((v, i) => (v === null ? [] : [i]));
      return { id: c.id, label: c.label, values: at.map((i) => c.cells[i] as number), rows: at.map(rowName), index: at, excluded: c.excluded };
    })
    .filter((c) => c.values.length > 0);
  const empty = scanned.filter((c) => c.cells.every((v) => v === null)).map((c) => c.label);
  if (empty.length > 0) notes.push(`Not used: ${empty.length === 1 ? 'the column' : 'the columns'} ${empty.join(', ')} ${empty.length === 1 ? 'has' : 'have'} no values.`);
  const excluded = columns.filter((c) => c.excluded > 0);
  if (excluded.length > 0) notes.push(`Excluded values were left out of ${excluded.map((c) => c.label).join(', ')}: they are not searched again.`);
  if (columns.length === 0) return { columns: [], notes, refusal: 'No column has a value.' };
  return { columns: columns.map((c) => ({ id: c.id, label: c.label, values: c.values, rows: c.rows, index: c.index })), notes, refusal: null };
}

/** The request of protocol 1 (null when there is nothing to search). Only the settings of the method chosen are sent. */
export function outliersRequest(test: OutliersTest, level: number, input: OutliersInput) {
  if (input.refusal) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'outliers' as const,
    options: { level, method: test.method, ...(test.method === 'grubbs' ? { alpha: test.alpha, iterate: test.iterate } : { q: test.q }) },
    input: { design: 'columns' as const, groups: input.columns.map((c) => ({ id: c.id, values: c.values })) },
  };
}
export type OutliersRequest = NonNullable<ReturnType<typeof outliersRequest>>;
