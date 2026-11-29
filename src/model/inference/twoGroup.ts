import type { Analysis, DataTable, Id, TestSides, TwoGroupProcedure, TwoGroupTest } from '../types';
import { scanColumn } from './columns';
import { STATS_PROTOCOL } from './rReply';

/**
 * The input of a test of two groups, and the request sent to R (protocol 1). What is sent and what it means:
 * - the first two columns of a column table are the two groups, by their IDs, with their values; the names stay in the
 *   browser. The other columns are not used, and the notes with the results say so;
 * - independent groups: each value is an independent unit; an empty or excluded value is left out;
 * - paired groups: the values of a row of the two columns are one pair; a pair with a value empty or excluded in either
 *   column is left out whole, and the pairs left out are counted and shown with the results.
 * Other table kinds are refused with a reason, never guessed.
 */


export const DEFAULT_TWO_GROUP_TEST: TwoGroupTest = { procedure: 'two_sample_t', paired: false, variances: 'welch', hedges: false, sides: 'two' };

/** The procedures, with the rstatix function that runs each (it calls R's own stats function). */
export const TWO_GROUP_INFO: Record<TwoGroupProcedure, { label: string; about: string; rstatix: string; stats: string }> = {
  two_sample_t: { label: 't test (means)', about: 'Whether the means of the two groups differ (Welch\'s test, Student\'s, or the one Levene\'s test chooses; with Cohen\'s d or Hedges\' g and its interval)', rstatix: 't_test', stats: 't.test' },
  two_sample_wilcoxon: { label: 'Wilcoxon (Mann-Whitney) test', about: 'Whether the locations of the two groups differ (rank-sum test; signed-rank test of the differences when paired)', rstatix: 'wilcox_test', stats: 'wilcox.test' },
};

/** The settings of a two-group analysis, with the defaults where it has none (an analysis of another kind has none). */
export const twoGroupTestOf = (analysis: Pick<Analysis, 'twoGroup'>): TwoGroupTest => ({ ...DEFAULT_TWO_GROUP_TEST, ...analysis.twoGroup });

/** The name of the test as a heading: "Welch's t test", "Paired t test", "Wilcoxon rank-sum (Mann-Whitney) test"... */
export function twoGroupHeading(test: Pick<TwoGroupTest, 'procedure' | 'paired' | 'variances'>): string {
  if (test.procedure === 'two_sample_t') return test.paired ? 'Paired t test' : test.variances === 'student' ? "Student's t test" : test.variances === 'levene' ? "Welch's or Student's t test (chosen by Levene's test)" : "Welch's t test";
  return test.paired ? 'Wilcoxon signed-rank test of the differences' : 'Wilcoxon rank-sum (Mann-Whitney) test';
}

/** One column as the table holds it: its cells in order (null: empty or excluded), and how many were left out and why. */
interface TwoGroupColumn {
  id: Id;
  label: string;
  cells: Array<number | null>;
  /** Empty cells among the column's values (the empty rows after its last value are not counted). */
  missing: number;
  /** Values excluded in the table (they stay in the table, but no calculation uses them). */
  excluded: number;
}

/** One comparison: the first group (a) and the second (b), with what was left out. */
export interface TwoGroupComparison {
  id: string;
  a: { id: Id; label: string; values: number[]; missing: number; excluded: number };
  b: { id: Id; label: string; values: number[]; missing: number; excluded: number };
  /** Paired: the rows left out because one of the two values was empty or excluded. */
  pairsLeftOut: number;
}

export interface TwoGroupInput {
  columns: TwoGroupColumn[];
  /** The names of the columns after the first two, which are not compared. */
  unused: string[];
  /** Why this table cannot be compared; null when it can. */
  refusal: string | null;
}

export function twoGroupInput(table: DataTable): TwoGroupInput {
  if (table.kind !== 'column') {
    return { columns: [], unused: [], refusal: 'A test of two groups needs a column table: each column holds the values of one group.' };
  }
  const columns = table.groups.map((g): TwoGroupColumn => {
    const { cells, missing, excluded } = scanColumn(g);
    return { id: g.id, label: g.name, cells, missing, excluded };
  });
  const unused = columns.slice(2).map((c) => c.label);
  if (columns.length < 2) return { columns, unused, refusal: 'A test of two groups needs at least 2 columns to compare.' };
  if (columns.every((c) => c.cells.every((v) => v === null))) return { columns, unused, refusal: 'The table has no values to compare.' };
  return { columns, unused, refusal: null };
}

/** The comparison of the first two columns (none when the table has fewer): one comparison, in a list as the request has it. */
export function twoGroupComparisons(input: TwoGroupInput, test: Pick<TwoGroupTest, 'paired'>): TwoGroupComparison[] {
  const cols = input.columns;
  const pairs: Array<[TwoGroupColumn, TwoGroupColumn]> = cols.length >= 2 ? [[cols[0], cols[1]]] : [];
  return pairs.map(([a, b]): TwoGroupComparison => {
    const rows = Math.max(a.cells.length, b.cells.length);
    const side = (c: TwoGroupColumn, values: number[]) => ({ id: c.id, label: c.label, values, missing: c.missing, excluded: c.excluded });
    if (!test.paired) {
      return { id: `${a.id}~${b.id}`, a: side(a, a.cells.filter((v): v is number => v !== null)), b: side(b, b.cells.filter((v): v is number => v !== null)), pairsLeftOut: 0 };
    }
    const xs: number[] = [];
    const ys: number[] = [];
    let left = 0;
    for (let i = 0; i < rows; i += 1) {
      const x = a.cells[i] ?? null;
      const y = b.cells[i] ?? null;
      if (x !== null && y !== null) {
        xs.push(x);
        ys.push(y);
      } else if (x !== null || y !== null) left += 1;
    }
    return { id: `${a.id}~${b.id}`, a: side(a, xs), b: side(b, ys), pairsLeftOut: left };
  });
}

/** The request of protocol 1 (null when there is no comparison to make); the server accepts several comparisons, the browser sends one. */
export function twoGroupRequest(test: TwoGroupTest, level: number, comparisons: TwoGroupComparison[], normality: boolean, lognormality: boolean) {
  if (comparisons.length === 0) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: test.procedure,
    options: { sides: test.sides, level, normality, lognormality, paired: test.paired, variances: test.variances, hedges: test.hedges },
    input: {
      design: 'two-group',
      comparisons: comparisons.map((c) => ({ id: c.id, a: { id: c.a.id, values: c.a.values }, b: { id: c.b.id, values: c.b.values } })),
    },
  };
}
export type TwoGroupRequest = NonNullable<ReturnType<typeof twoGroupRequest>>;

/** The alternatives of a test of two groups, as the Options window words them. */
export const TWO_GROUP_SIDES: Record<TestSides, string> = {
  two: 'Two-sided',
  less: 'The first group is less than the second',
  greater: 'The first group is greater than the second',
};
