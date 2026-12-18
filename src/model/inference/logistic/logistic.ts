import type { Analysis, DataTable, LogisticTest } from '../../types';
import { regressionInput, type RegressionInput } from '../regression';
import { STATS_PROTOCOL } from '../rReply';

/**
 * The input of a simple logistic regression of an XY table, and the request sent to R (protocol 1, procedure "logistic"): the pairs are those of
 * the linear regression (the Y of each series on the X column; a row with X or Y empty or excluded is left out; replicates are pooled), every Y
 * 0 (no event) or 1 (an event). R checks the 0s and 1s and refuses a series it cannot fit, with the reason. A table that holds means and spreads,
 * and a date, time or duration X, are refused with a reason, never guessed.
 */

export const DEFAULT_LOGISTIC_TEST: LogisticTest = {};

/** The settings of a logistic regression, with the defaults where it has none (an analysis of another kind has none). */
export const logisticTestOf = (analysis: Pick<Analysis, 'logistic'>): LogisticTest => ({ ...DEFAULT_LOGISTIC_TEST, ...analysis.logistic });

export function logisticInput(table: DataTable): RegressionInput {
  const input = regressionInput(table);
  return { ...input, refusal: input.refusal === null ? null : input.refusal.replace('A linear regression needs', 'A logistic regression needs').replace('fit a line to', 'fit a logistic curve to') };
}

/** The request of protocol 1 (null when the table is refused). */
export function logisticRequest(test: LogisticTest, level: number, input: RegressionInput) {
  if (input.refusal) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'logistic' as const,
    options: { level, ...(test.xAt !== undefined ? { xAt: test.xAt } : {}) },
    input: { design: 'xy' as const, series: input.series.map((s) => ({ id: s.id, x: s.x, y: s.y })) },
  };
}
export type LogisticRequest = NonNullable<ReturnType<typeof logisticRequest>>;

/** A percent above 0 and below 100 as typed ("90", "97,5"): undefined when empty, null when it is not one. Used by the windows of the logistic and nonlinear regressions. */
export function parsePercent(text: string): number | undefined | null {
  const t = text.trim().replace(',', '.');
  if (t === '') return undefined;
  const v = Number(t);
  return Number.isFinite(v) && v > 0 && v < 100 ? v : null;
}
