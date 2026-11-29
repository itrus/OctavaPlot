import { meanOf } from '../../stats/moments';
import { layoutOf, xySeries } from '../table/tableLayout';
import type { Analysis, CorrelationMethod, CorrelationTest, DataTable, Id, TestSides } from '../types';
import { scanColumn } from './columns';
import { STATS_PROTOCOL } from './rReply';

/**
 * The input of a correlation, and the request sent to R (protocol 1). Two designs:
 * - X against each Y (XY tables): X (the first column) against each Y series, by the ID of the series; the values of one row
 *   are one pair; a row with X or Y empty or excluded is left out, and counted; replicates are pooled (every replicate column
 *   of a series is a separate point, paired with the X of its row);
 * - all against all (column, grouped and XY tables): every variable against every other, on the rows where both values are
 *   present. A variable is a column (column table), or a series with one value for each row: its value, or the mean of its
 *   replicates (so each pair is a row, and independent of the other rows).
 * A variable with no value is not sent, and is said in the notes with the results. Other table kinds, and tables that hold
 * means and spreads instead of values, are refused with a reason, never guessed.
 */

export const DEFAULT_CORRELATION_TEST: CorrelationTest = { method: 'pearson', sides: 'two', adjust: 'none', pairs: 'xy' };

/** The most variables of a matrix (435 pairs): beyond it the sheet and the notes cannot be read. */
const MAX_MATRIX_VARIABLES = 30;

/** The methods: what each says about the association, and the words for its coefficient. */
export const CORRELATION_INFO: Record<CorrelationMethod, { label: string; about: string; coefficient: string; symbol: string }> = {
  pearson: { label: "Pearson's r (linear)", about: 'How well a straight line describes the association (with r squared and a confidence interval)', coefficient: "Pearson's r", symbol: 'r' },
  spearman: { label: "Spearman's rho (ranks)", about: 'Whether the association is monotonic, from the ranks (with an approximate confidence interval)', coefficient: "Spearman's rho", symbol: 'rho' },
  kendall: { label: "Kendall's tau (ranks)", about: 'Whether the association is monotonic, from the concordance of the pairs (tau-b; no interval)', coefficient: "Kendall's tau", symbol: 'tau' },
};

/** The alternatives, as the Options window words them. */
export const CORRELATION_SIDES: Record<TestSides, string> = {
  two: 'Two-sided (any association)',
  greater: 'Positive association (greater than 0)',
  less: 'Negative association (less than 0)',
};

/** The settings of a correlation, with the defaults where it has none (an analysis of another kind has none). */
export const correlationTestOf = (analysis: Pick<Analysis, 'correlation'>): CorrelationTest => ({ ...DEFAULT_CORRELATION_TEST, ...analysis.correlation });

/** The name of the test as a heading: "Pearson correlation". */
export const correlationHeading = (method: CorrelationMethod): string => ({ pearson: 'Pearson correlation', spearman: 'Spearman correlation', kendall: 'Kendall correlation' })[method];

/** One Y series with the pairs used and how many rows were left out. */
export interface CorrelationSeries {
  id: Id;
  label: string;
  x: number[];
  y: number[];
  /** Cells left out because the other value of the row was empty or excluded (counted for every replicate column). */
  incomplete: number;
}

/** One variable of a matrix: a value for each row (null = empty), how many rows have one, and whether they are not all the same (a constant variable has no correlation, not even with itself). */
export interface CorrelationVariable {
  id: Id;
  label: string;
  values: Array<number | null>;
  count: number;
  varies: boolean;
}

export interface CorrelationInput {
  /** X against each Y (\`xy\`), or every variable against every other (\`matrix\`). */
  design: 'xy' | 'matrix';
  /** The name of the X column (\`xy\`). */
  xLabel: string;
  /** \`xy\`: the series with at least one pair, in the order of the table. */
  series: CorrelationSeries[];
  /** \`matrix\`: the variables with at least one value, in the order of the table. */
  variables: CorrelationVariable[];
  /** The names of the series or variables with no pair or no value (not tested). */
  empty: string[];
  /** \`xy\`: replicates are pooled, every replicate is a point of its own. */
  pooled: boolean;
  /** \`matrix\`: the replicates of a series were averaged, for one value in each row. */
  averaged: boolean;
  /** Why this table cannot be tested; null when it can. */
  refusal: string | null;
}

const refused = (refusal: string): CorrelationInput => ({ design: 'xy', xLabel: '', series: [], variables: [], empty: [], pooled: false, averaged: false, refusal });

/** The mean of the cells that have a value, or null when none has: the mean of the stats layer, which does not overflow for values near 1e308 (two of them make 1e308, not Infinity, which would reach R as an empty cell). */
const meanOfCells = (cells: Array<number | null>): number | null => {
  const have = cells.filter((v): v is number => v !== null);
  return have.length === 0 ? null : meanOf(have);
};

/** The variables of a matrix: the columns of a column table; X and the series of an XY table; the series of a grouped table. */
function matrixInput(table: DataTable): CorrelationInput {
  if (table.kind !== 'column' && table.kind !== 'xy' && table.kind !== 'grouped') return refused('A correlation needs a column, XY or grouped table: columns, or series, of values.');
  const layout = layoutOf(table);
  if (table.kind !== 'column' && layout.kind === 'summary') return refused('A correlation needs the values themselves: this table holds means and spreads that were calculated elsewhere.');
  const averaged = table.kind !== 'column' && layout.kind === 'replicates';
  const raw: Array<{ id: Id; label: string; cells: Array<number | null> }> = [];
  if (table.kind === 'column') for (const g of table.groups) raw.push({ id: g.id, label: g.name, cells: scanColumn(g).cells });
  else {
    if (table.kind === 'xy' && table.groups[0]) raw.push({ id: table.groups[0].id, label: table.groups[0].name, cells: scanColumn(table.groups[0]).cells });
    for (const s of xySeries(table)) {
      // The replicates of a row become one value, their mean; a table with a size or an X error beside Y uses the Y column.
      const columns = (averaged ? s.columns : s.columns.slice(0, 1)).map((g) => scanColumn(g).cells);
      const rows = Math.max(0, ...columns.map((c) => c.length));
      raw.push({ id: s.id, label: s.name, cells: Array.from({ length: rows }, (_, i) => meanOfCells(columns.map((c) => c[i] ?? null))) });
    }
  }
  const rows = Math.max(0, ...raw.map((v) => v.cells.length));
  const all = raw.map((v): CorrelationVariable => {
    const values = Array.from({ length: rows }, (_, i) => v.cells[i] ?? null);
    const have = values.filter((c): c is number => c !== null);
    return { id: v.id, label: v.label, values, count: have.length, varies: new Set(have).size > 1 };
  });
  const variables = all.filter((v) => v.count > 0);
  const empty = all.filter((v) => v.count === 0).map((v) => v.label);
  const base = { design: 'matrix' as const, xLabel: '', series: [], variables, empty, pooled: false, averaged };
  if (variables.length < 2) return { ...base, refusal: 'A correlation of every variable with every other needs at least 2 columns, or series, with values.' };
  if (variables.length > MAX_MATRIX_VARIABLES) return { ...base, refusal: `A correlation of every variable with every other takes at most ${MAX_MATRIX_VARIABLES} variables; this table has ${variables.length}.` };
  return { ...base, refusal: null };
}

/** The input of a correlation of the table: X against each Y series (\`pairs\` \`xy\`, XY tables only), or every variable against every other. */
export function correlationInput(table: DataTable, pairs: CorrelationTest['pairs'] = 'xy'): CorrelationInput {
  if (table.kind !== 'xy' || pairs === 'all') return matrixInput(table);
  const layout = layoutOf(table);
  if (layout.kind === 'summary') return refused('A correlation needs the values themselves: this table holds means and spreads that were calculated elsewhere.');
  const xGroup = table.groups[0];
  if (!xGroup) return refused('The table has no X column.');
  const xs = scanColumn(xGroup).cells;
  const pooled = layout.kind === 'replicates';
  const all = xySeries(table).map((s): CorrelationSeries => {
    // Replicates are all used; a table with a size or an X error uses the first column (Y) only.
    const columns = pooled ? s.columns : s.columns.slice(0, 1);
    const x: number[] = [];
    const y: number[] = [];
    let incomplete = 0;
    for (const g of columns) {
      const ys = scanColumn(g).cells;
      for (let i = 0; i < Math.max(xs.length, ys.length); i += 1) {
        const a = xs[i] ?? null;
        const b = ys[i] ?? null;
        if (a !== null && b !== null) {
          x.push(a);
          y.push(b);
        } else if (a !== null || b !== null) incomplete += 1;
      }
    }
    return { id: s.id, label: s.name, x, y, incomplete };
  });
  const series = all.filter((s) => s.x.length > 0);
  const empty = all.filter((s) => s.x.length === 0).map((s) => s.label);
  const base = { design: 'xy' as const, xLabel: xGroup.name, series, variables: [], empty, pooled, averaged: false };
  if (series.length === 0) return { ...base, refusal: 'The table has no pair of X and Y values to correlate.' };
  return { ...base, refusal: null };
}

/** The request of protocol 1 (null when the table is refused). */
export function correlationRequest(test: CorrelationTest, level: number, input: CorrelationInput) {
  if (input.refusal) return null;
  const options = { method: test.method, sides: test.sides, level, adjust: test.adjust };
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'correlation',
    options,
    input:
      input.design === 'matrix'
        ? { design: 'matrix' as const, variables: input.variables.map((v) => ({ id: v.id, values: v.values })) }
        : { design: 'xy' as const, series: input.series.map((s) => ({ id: s.id, x: s.x, y: s.y })) },
  };
}
export type CorrelationRequest = NonNullable<ReturnType<typeof correlationRequest>>;
