import type { Analysis, DataTable, Id, OneSampleProcedure, OneSampleTest, TestSides } from '../types';

/**
 * The input of a one-sample test, and the request sent to R (protocol 1). What is sent and what it means:
 * - one group for each column of a column table, by its ID; the names stay in the browser;
 * - each value is an independent experimental unit;
 * - an empty cell is left out; an excluded value is left out; both are counted here and shown with the results.
 * Other table kinds are refused with a reason, never guessed.
 */

const PROTOCOL = 1;

export const DEFAULT_ONE_SAMPLE_TEST: OneSampleTest = { procedure: 'one_sample_t', mu: 0, sides: 'two', adjust: 'none' };

/** The procedures, with the rstatix function that runs each (it calls R's own stats function). */
export const PROCEDURE_INFO: Record<OneSampleProcedure, { label: string; about: string; rstatix: string; stats: string }> = {
  one_sample_t: { label: 't test (mean)', about: 'Whether the mean differs from the test value', rstatix: 't_test', stats: 't.test' },
  wilcoxon_signed_rank: { label: 'Wilcoxon signed-rank (location)', about: 'Whether the values are centred on the test value (symmetric about their centre)', rstatix: 'wilcox_test', stats: 'wilcox.test' },
};

export const SIDES_INFO: Record<TestSides, { label: string; r: string }> = {
  two: { label: 'Two-sided', r: 'two.sided' },
  less: { label: 'Less than the test value', r: 'less' },
  greater: { label: 'Greater than the test value', r: 'greater' },
};

/** The settings of a one-sample analysis, with the defaults where it has none (an analysis of another kind has none). */
export const oneSampleTestOf = (analysis: Pick<Analysis, 'test'>): OneSampleTest => ({ ...DEFAULT_ONE_SAMPLE_TEST, ...analysis.test });

/** One column as it is sent: the values used, and how many cells were left out and why. */
interface OneSampleColumn {
  id: Id;
  label: string;
  values: number[];
  /** Empty cells among the column's values (the empty rows after its last value are not counted). */
  missing: number;
  /** Values excluded in the table (they stay in the table, but no calculation uses them). */
  excluded: number;
}

export interface OneSampleInput {
  columns: OneSampleColumn[];
  /** Why this table cannot be tested; null when it can. */
  refusal: string | null;
}

export function oneSampleInput(table: DataTable): OneSampleInput {
  if (table.kind !== 'column') {
    return { columns: [], refusal: 'A one-sample test needs a column table: each column holds the values of one sample, one value per independent unit.' };
  }
  const columns = table.groups.map((g): OneSampleColumn => {
    const last = g.observations.reduce((at, o, i) => (o.value !== null ? i : at), -1);
    const cells = g.observations.slice(0, last + 1);
    return {
      id: g.id,
      label: g.name,
      values: cells.flatMap((o) => (o.value !== null && !o.excluded && Number.isFinite(o.value) ? [o.value] : [])),
      missing: cells.filter((o) => o.value === null).length,
      excluded: cells.filter((o) => o.value !== null && o.excluded).length,
    };
  });
  if (columns.every((c) => c.values.length === 0)) return { columns, refusal: 'The table has no values to test.' };
  return { columns, refusal: null };
}

/** The request of protocol 1. Columns without a value are not sent (there is nothing to test). */
export function oneSampleRequest(test: OneSampleTest, level: number, input: OneSampleInput, normality: boolean) {
  return {
    protocol: PROTOCOL,
    procedure: test.procedure,
    options: { mu: test.mu, sides: test.sides, level, adjust: test.adjust, normality },
    input: {
      design: 'one-sample',
      groups: input.columns.filter((c) => c.values.length > 0).map((c) => ({ id: c.id, values: c.values })),
    },
  };
}
export type OneSampleRequest = ReturnType<typeof oneSampleRequest>;
