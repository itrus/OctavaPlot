import { rowTitleAt } from '../table/rows';
import { layoutOf, xySeries } from '../table/tableLayout';
import type { DataTable, Id } from '../types';

/**
 * A grouped table read for the tests of groups (one sample, two groups, three or more): for each category (row) the series are the
 * groups and the replicates of a series in that category are its values. It is handed to the builders of the tests as a column table
 * with a column for each category and series (named "Category: Series"), in the order of the table, category by category, so that
 * what is written for a column table (counts, notes, requests, sheets, scripts) serves unchanged.
 * - the table must hold the values themselves (one value or replicates): means and spreads, sizes or X errors are refused;
 * - a category is a row that has a title or a value in some series; a series with no value in a category is a column with none, which
 *   the tests set aside as they do an empty column.
 */
/** Between the ID of a category (a row, whose ID can hold any character but this) and the ID of a series in the ID of a group of a grouped table. */
export const CELL_SEP = '§';

/** The series part of the ID of a group of a grouped table, or of a pair of them ("category§series~category§series"): what is the same in every category. */
export function seriesOfGroupId(id: string): string {
  const t = id.split(CELL_SEP);
  if (t.length === 2) return t[1];
  if (t.length === 3) return `${t[1].split('~')[0]}~${t[2]}`;
  return id;
}

export interface GroupedColumns {
  /** The column table; null when the table is refused. */
  table: DataTable | null;
  /** Why the grouped table cannot be tested; null when it can. */
  refusal: string | null;
  /** The categories, in the order of the table. */
  categories: Array<{ id: Id; label: string }>;
  /** The names of the series, in the order of the table. */
  series: string[];
}

export function groupedAsColumns(source: DataTable): GroupedColumns {
  const layout = layoutOf(source);
  if (layout.kind !== 'single' && layout.kind !== 'replicates') {
    return { table: null, refusal: 'A test of groups needs the values themselves: this grouped table holds means and spreads, sizes or errors, not values or replicates.', categories: [], series: [] };
  }
  const defs = xySeries(source);
  const rows: number[] = [];
  for (let r = 0; r < source.rowCount; r += 1) {
    if (rowTitleAt(source, r).trim() !== '' || defs.some((s) => s.columns.some((c) => c.observations[r]?.value != null))) rows.push(r);
  }
  const categories = rows.map((r) => ({ id: source.rows[r].id, label: rowTitleAt(source, r).trim() || `Row ${r + 1}` }));
  const series = defs.map((s) => s.name);
  if (rows.length === 0 || defs.length === 0) return { table: null, refusal: 'The table has no categories and series to test.', categories, series };
  const base = source.groups[0];
  const replicates = Math.max(1, ...defs.map((s) => s.columns.length));
  const groups = rows.flatMap((r, ci) =>
    defs.map((s) => ({
      ...base,
      id: `${source.rows[r].id}${CELL_SEP}${s.id}`,
      name: `${categories[ci].label}: ${s.name}`,
      title: '',
      observations: s.columns.map((c, k) => ({ ...(c.observations[r] ?? { id: `${source.id}-${r}-${k}`, value: null }) })),
    })),
  );
  const table: DataTable = { ...source, kind: 'column', layout: undefined, rowCount: replicates, rows: Array.from({ length: replicates }, (_, i) => ({ id: `${source.id}-rep${i}`, title: '' })), groups };
  return { table, refusal: null, categories, series };
}
