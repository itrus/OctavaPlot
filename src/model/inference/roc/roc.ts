import type { Analysis, DataTable, RocTest } from '../../types';
import { regressionInput, type RegressionInput } from '../regression';
import { STATS_PROTOCOL } from '../rReply';

/**
 * The input of a ROC curve of an XY table, and the request sent to R (protocol 1, procedure "roc"): the pairs are those of the linear regression (the Y of each
 * series on the X column; a row with X or Y empty or excluded is left out; every replicate is a point of its own). X is the score, each Y series the outcome of its
 * points: 1 (the event) or 0. A table that holds means and spreads, and a date, time or duration X, are refused with a reason, never guessed.
 */

export const DEFAULT_ROC_TEST: RocTest = { direction: 'higher' };

/** The settings of a ROC curve, with the defaults where it has none (an analysis of another kind has none). */
export const rocTestOf = (analysis: Pick<Analysis, 'roc'>): RocTest => ({ ...DEFAULT_ROC_TEST, ...analysis.roc });

/** A range of the false positive rate that the partial area can be taken over: two numbers, 0 <= from < to <= 1. */
export const validPartialRange = (p: { from: unknown; to: unknown } | undefined): p is { from: number; to: number } =>
  p !== undefined && typeof p.from === 'number' && typeof p.to === 'number' && Number.isFinite(p.from) && Number.isFinite(p.to) && p.from >= 0 && p.to <= 1 && p.from < p.to;

/** The settings as they are kept: the direction, a cutoff only when it is a finite number, and a partial-area range only when it is valid. */
export const normalRocTest = (test: RocTest): RocTest => ({
  direction: test.direction === 'lower' ? 'lower' : 'higher',
  ...(typeof test.cutoff === 'number' && Number.isFinite(test.cutoff) ? { cutoff: test.cutoff } : {}),
  ...(validPartialRange(test.partialAuc) ? { partialAuc: { from: test.partialAuc.from, to: test.partialAuc.to } } : {}),
});

export const sameRocTest = (a: RocTest, b: RocTest): boolean =>
  a.direction === b.direction && a.cutoff === b.cutoff && a.partialAuc?.from === b.partialAuc?.from && a.partialAuc?.to === b.partialAuc?.to;

export function rocInput(table: DataTable): RegressionInput {
  const input = regressionInput(table);
  return { ...input, refusal: input.refusal === null ? null : input.refusal.replace('A linear regression needs', 'A ROC curve needs').replace('fit a line to', 'draw a ROC curve of') };
}

/** The request of protocol 1 (null when the table is refused). */
export function rocRequest(test: RocTest, level: number, input: RegressionInput) {
  if (input.refusal) return null;
  const t = normalRocTest(test);
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'roc' as const,
    options: { level, direction: t.direction, ...(t.cutoff !== undefined ? { cutoff: t.cutoff } : {}), ...(t.partialAuc ? { partialAuc: t.partialAuc } : {}) },
    input: { design: 'xy' as const, series: input.series.map((s) => ({ id: s.id, x: s.x, y: s.y })) },
  };
}
export type RocRequest = NonNullable<ReturnType<typeof rocRequest>>;
