import type { Analysis, DataTable, Id, RegressionTest } from '../types';
import { correlationInput } from './correlation';
import { STATS_PROTOCOL } from './rReply';

/**
 * The input of a linear regression, and the request sent to R (protocol 1, procedure "lm"): the Y of each series of an XY table on its
 * X (the first column), with the line, its coefficients and its analysis of variance table calculated by `lm` in R. The pairs are those
 * of a correlation: a row with X or Y empty or excluded is left out, and replicates are pooled (every replicate is a point of its own).
 * A table that holds means and spreads, and a date, time or duration X, are refused with a reason, never guessed.
 */

interface RegressionSeries {
  id: Id;
  label: string;
  x: number[];
  y: number[];
  /** Cells left out because the other value of the row was empty or excluded. */
  incomplete: number;
}

export interface RegressionInput {
  xLabel: string;
  /** The series with at least one pair, in the order of the table. */
  series: RegressionSeries[];
  /** The names of the series with no pair. */
  empty: string[];
  /** Replicates are pooled: every replicate is a point of its own. */
  pooled: boolean;
  /** Why this table cannot be fitted; null when it can. */
  refusal: string | null;
}

export function regressionInput(table: DataTable): RegressionInput {
  if (table.kind !== 'xy') return { xLabel: '', series: [], empty: [], pooled: false, refusal: 'A linear regression needs an XY table: the X column and the Y series.' };
  if (table.groups[0]?.time) return { xLabel: '', series: [], empty: [], pooled: false, refusal: 'A linear regression needs numbers: the X values here are dates or times.' };
  const c = correlationInput(table, 'xy');
  const refusal = c.refusal === null ? null : c.refusal.replace('correlate', 'fit a line to').replace('A correlation needs', 'A linear regression needs');
  return { xLabel: c.xLabel, series: c.series, empty: c.empty, pooled: c.pooled, refusal };
}

/** The line has an intercept unless it is forced through the origin. */
export const DEFAULT_REGRESSION_TEST: RegressionTest = { origin: false };

export const regressionTestOf = (analysis: Pick<Analysis, 'regression'>): RegressionTest => ({ ...DEFAULT_REGRESSION_TEST, ...analysis.regression });

/**
 * The request of protocol 1 (null when the table is refused). `origin` is sent only when it is true, so that the request of a line with an
 * intercept stays what it was (and so does the result kept with an older analysis).
 */
export function regressionRequest(level: number, input: RegressionInput, test: RegressionTest = DEFAULT_REGRESSION_TEST) {
  if (input.refusal) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'lm' as const,
    options: { level, ...(test.origin ? { origin: true as const } : {}) },
    input: { design: 'xy' as const, series: input.series.map((s) => ({ id: s.id, x: s.x, y: s.y })) },
  };
}
export type RegressionRequest = NonNullable<ReturnType<typeof regressionRequest>>;

/** The request of the analysis of a table, as text: what a stored result is keyed by and what the graph checks it against; null when there is none. */
export function regressionKey(table: DataTable, level: number, test: RegressionTest = DEFAULT_REGRESSION_TEST): string | null {
  const request = regressionRequest(level, regressionInput(table), test);
  return request === null ? null : JSON.stringify(request);
}
