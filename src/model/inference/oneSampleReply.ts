import type { OneSampleProcedure } from '../types';
import { need, num, readCommonOptions, readDescribed, readTestFields, readTestReply, ShapeError, type CommonOptions, type Described, type TestFields, type TestReply } from './rReply';
import { isObj } from '../../util/isObj';

/** Reading the reply of R to a one-sample request (protocol 1, scripts/plumber2.R), on the readers of rReply.ts. */

/** One column's result: its description, and the test of it against the test value (or why there is none). */
export interface GroupResult extends Described, TestFields {}

export type OneSampleReply = TestReply<OneSampleProcedure, CommonOptions & { mu: number }, GroupResult>;

function readGroup(g: unknown, i: number): GroupResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  return { ...readDescribed(g, at), ...readTestFields(g, at) };
}

const PROCEDURES: readonly OneSampleProcedure[] = ['one_sample_t', 'wilcoxon_signed_rank'];

/** The reply as typed values, or what about its shape this version cannot read. */
export const readOneSampleReply = (reply: unknown) =>
  readTestReply(reply, PROCEDURES, (o) => ({ ...readCommonOptions(o), mu: need(num(o.mu), 'options.mu') }), readGroup);
