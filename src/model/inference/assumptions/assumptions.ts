import type { Analysis, AssumptionsTest, DataTable, Id, LeveneCenter } from '../../types';
import { scanColumn } from '../columns';
import { STATS_PROTOCOL } from '../rReply';

/**
 * The input of the assumption checks of a column table, and the request sent to R (protocol 1): every column with a value is checked on its own
 * (normality, outliers) and the columns with two values or more are compared (equal variances; two columns also the F test and the Kolmogorov-Smirnov
 * test). Empty and excluded cells are left out; a column with no value is not used and is said in the notes.
 */

export const DEFAULT_ASSUMPTIONS_TEST: AssumptionsTest = { center: 'median' };

/** What Levene's test is centred on (a card-less choice in the Options window). */
export const LEVENE_CENTER_INFO: Record<LeveneCenter, { label: string }> = {
  median: { label: 'Median (Brown-Forsythe: robust to skewed data)' },
  mean: { label: 'Mean (the original Levene test)' },
};

/** The settings of an assumptions analysis, with the defaults where it has none (an analysis of another kind has none). */
export const assumptionsTestOf = (analysis: Pick<Analysis, 'assumptions'>): AssumptionsTest => ({ ...DEFAULT_ASSUMPTIONS_TEST, ...analysis.assumptions });

interface AssumptionsColumn {
  id: Id;
  label: string;
  values: number[];
}

export interface AssumptionsInput {
  /** The columns used, in the order of the table. */
  columns: AssumptionsColumn[];
  notes: string[];
  /** Why this table cannot be checked; null when it can. */
  refusal: string | null;
}

export function assumptionsInput(table: DataTable): AssumptionsInput {
  if (table.kind !== 'column') return { columns: [], notes: [], refusal: 'The assumption checks need a column table: each column is a group of values.' };
  const scanned = table.groups.map((g) => ({ id: g.id, label: g.name, ...scanColumn(g) }));
  const notes: string[] = [];
  const columns = scanned
    .map((c) => ({ id: c.id, label: c.label, values: c.cells.filter((v): v is number => v !== null), left: c.missing + c.excluded }))
    .filter((c) => c.values.length > 0);
  const empty = scanned.filter((c) => c.cells.every((v) => v === null)).map((c) => c.label);
  if (empty.length > 0) notes.push(`Not used: ${empty.length === 1 ? 'the column' : 'the columns'} ${empty.join(', ')} ${empty.length === 1 ? 'has' : 'have'} no values.`);
  const left = columns.filter((c) => c.left > 0);
  if (left.length > 0) notes.push(`Empty or excluded cells were left out of ${left.map((c) => c.label).join(', ')}.`);
  if (columns.length === 0) return { columns: [], notes, refusal: 'No column has a value.' };
  return { columns: columns.map((c) => ({ id: c.id, label: c.label, values: c.values })), notes, refusal: null };
}

/** The request of protocol 1 (null when there is nothing to check). */
export function assumptionsRequest(test: AssumptionsTest, level: number, input: AssumptionsInput) {
  if (input.refusal) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'assumptions' as const,
    options: { level, center: test.center },
    input: { design: 'columns' as const, groups: input.columns.map((c) => ({ id: c.id, values: c.values })) },
  };
}
export type AssumptionsRequest = NonNullable<ReturnType<typeof assumptionsRequest>>;
