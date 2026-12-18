import type { Analysis, AucTest, DataTable } from '../../types';
import { regressionInput, type RegressionInput } from '../regression';
import { STATS_PROTOCOL } from '../rReply';

/**
 * The input of the area under the curve of an XY table, and the request sent to R (protocol 1, procedure "auc"): the pairs are those of the
 * linear regression (the Y of each series on the X column; a row with X or Y empty or excluded is left out; every replicate is sent), and R
 * takes the mean Y at each distinct X. A table that holds means and spreads, and a date, time or duration X, are refused with a reason.
 */

export const DEFAULT_AUC_TEST: AucTest = { baseline: 0 };

/** The settings of an area under the curve, with the defaults where it has none (an analysis of another kind has none). */
export const aucTestOf = (analysis: Pick<Analysis, 'auc'>): AucTest => ({ ...DEFAULT_AUC_TEST, ...analysis.auc });

export function aucInput(table: DataTable): RegressionInput {
  const input = regressionInput(table);
  return { ...input, refusal: input.refusal === null ? null : input.refusal.replace('A linear regression needs', 'The area under the curve needs').replace('fit a line to', 'measure the area of') };
}

/** The request of protocol 1 (null when the table is refused). */
export function aucRequest(test: AucTest, level: number, input: RegressionInput) {
  if (input.refusal) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'auc' as const,
    options: { level, baseline: test.baseline },
    input: { design: 'xy' as const, series: input.series.map((s) => ({ id: s.id, x: s.x, y: s.y })) },
  };
}
export type AucRequest = NonNullable<ReturnType<typeof aucRequest>>;
