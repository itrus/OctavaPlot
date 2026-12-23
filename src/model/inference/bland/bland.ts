import type { Analysis, BlandTest, DataTable } from '../../types';
import { regressionInput, type RegressionInput } from '../regression';
import { STATS_PROTOCOL } from '../rReply';
import { resamplesUpTo } from '../bootstrap/bootstrap';

/**
 * The input of a Bland-Altman analysis of an XY table, and the request sent to R (protocol 1, procedure "bland"): the pairs are those of the linear regression (a row with
 * X or Y empty or excluded is left out). X is the first method (A), each Y series a second method (B) that measured the same samples. A table that holds means and spreads,
 * and a date, time or duration X, are refused with a reason, never guessed.
 */

export const DEFAULT_BLAND_TEST: BlandTest = { scale: 'difference' };

/** The settings of an agreement analysis, with the defaults where it has none. */
export const blandTestOf = (analysis: Pick<Analysis, 'bland'>): BlandTest => ({ ...DEFAULT_BLAND_TEST, ...analysis.bland });

export const BOOTSTRAP_MAX = 10000;
/** A number of bootstrap resamples of the agreement lines: a whole number from 200 to 10000. */
export const normalBootstrap = resamplesUpTo(BOOTSTRAP_MAX);

/** The settings as they are kept (a bootstrap only with a line to give intervals to). */
export const normalBlandTest = (test: BlandTest): BlandTest => ({
  scale: test.scale === 'ratio' ? 'ratio' : 'difference',
  ...(typeof test.deming === 'number' && Number.isFinite(test.deming) && test.deming > 0 ? { deming: test.deming } : {}),
  ...(test.passingBablok === true ? { passingBablok: true } : {}),
  ...(test.regressionLimits === true ? { regressionLimits: true as const } : {}),
  ...(normalBootstrap(test.bootstrap) !== undefined && ((typeof test.deming === 'number' && Number.isFinite(test.deming) && test.deming > 0) || test.passingBablok === true) ? { bootstrap: normalBootstrap(test.bootstrap) } : {}),
});

/** Whether two settings are the same once normal. */
export const sameBlandTest = (a: BlandTest, b: BlandTest): boolean => a.scale === b.scale && a.deming === b.deming && (a.passingBablok ?? false) === (b.passingBablok ?? false) && a.bootstrap === b.bootstrap && (a.regressionLimits ?? false) === (b.regressionLimits ?? false);

export function blandInput(table: DataTable): RegressionInput {
  const input = regressionInput(table);
  return { ...input, refusal: input.refusal === null ? null : input.refusal.replace('A linear regression needs', 'An agreement analysis needs').replace('fit a line to', 'compare the methods of') };
}

/** The request of protocol 1 (null when the table is refused). */
export function blandRequest(test: BlandTest, level: number, input: RegressionInput) {
  if (input.refusal) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'bland' as const,
    options: { level, ...normalBlandTest(test) },
    input: { design: 'xy' as const, series: input.series.map((s) => ({ id: s.id, x: s.x, y: s.y })) },
  };
}
export type BlandRequest = NonNullable<ReturnType<typeof blandRequest>>;
