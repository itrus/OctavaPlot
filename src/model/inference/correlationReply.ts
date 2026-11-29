import type { CorrelationMethod } from '../types';
import { need, num, readCommonOptions, readTestFields, readTestReply, ShapeError, str, type CommonOptions, type TestFields, type TestReply } from './rReply';
import { isObj } from '../../util/isObj';

/** Reading the reply of R to a request of a correlation (protocol 1, scripts/plumber2.R), on the readers of rReply.ts. */

/** The result for one Y series: the test as the other tests have it (`estimate` is the coefficient, `effect` is r squared for Pearson) and how the interval was calculated. */
export interface SeriesResult extends TestFields {
  /** The ID of the series, as the browser sent it. */
  id: string;
  /** The number of pairs. */
  n: number;
  /** How the interval of the coefficient was calculated, in words. */
  intervalMethod?: string;
  /** Why there is no result: fewer than 3 pairs, no variation in x (the first variable of a pair) or in y (the second), or an error of R. */
  unavailableCode?: 'too_few_pairs' | 'constant_x' | 'constant_y' | 'error';
  /** All against all: the IDs of the two variables of the pair (the first comes first in the table). */
  a?: string;
  b?: string;
}

export type CorrelationReply = TestReply<'correlation', CommonOptions & { method: CorrelationMethod; design: 'xy' | 'matrix' }, SeriesResult>;

const METHODS: readonly CorrelationMethod[] = ['pearson', 'spearman', 'kendall'];

function readSeries(g: unknown, i: number): SeriesResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: SeriesResult = { ...readTestFields(g, at), id: need(str(g.id), `${at}.id`), n: need(num(g.n), `${at}.n`) };
  if (typeof g.intervalMethod === 'string') out.intervalMethod = g.intervalMethod;
  const code = (['too_few_pairs', 'constant_x', 'constant_y', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  if (typeof g.a === 'string' && typeof g.b === 'string') {
    out.a = g.a;
    out.b = g.b;
  }
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readCorrelationReply = (reply: unknown) =>
  readTestReply(
    reply,
    ['correlation'] as const,
    (o): CorrelationReply['options'] => ({ ...readCommonOptions(o), method: need(METHODS.find((m) => m === o.method), 'options.method'), design: o.design === 'matrix' ? 'matrix' : 'xy' }),
    readSeries,
  );
