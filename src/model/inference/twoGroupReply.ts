import type { TwoGroupProcedure } from '../types';
import { need, readCommonOptions, readDescribed, readLevene, readNormality, readTestFields, readTestReply, ShapeError, str, type CommonOptions, type Described, type LeveneResult, type NormalityResult, type TestFields, type TestReply } from './rReply';
import { isObj } from '../../util/isObj';

import { readEstimationEntry, type EstimationResult } from './estimation/estimationReply';

/** Reading the reply of R to a request of a test of two groups (protocol 1, scripts/plumber2.R), on the readers of rReply.ts. */

export interface ComparisonResult extends TestFields {
  /** The ID of the comparison, as the browser sent it. */
  id: string;
  a: Described;
  b: Described;
  /** The t test of independent groups: which test was used (the variances taken as equal or not), and Levene's test of them. */
  variances?: 'welch' | 'student' | 'pooled';
  levene?: LeveneResult;
  /** Student's test with one SD pooled over the comparisons (variances `pooled`): that SD, its degrees of freedom and how many comparisons share it. */
  pooled?: { sd: number; df: number; comparisons: number };
  /** Paired: the Shapiro-Wilk test of the differences (A - B), when asked for. */
  differences?: { normality?: NormalityResult };
  /** Independent groups of a column table: the difference of means of B against A with its BCa bootstrap interval (the estimation plot). */
  estimation?: EstimationResult;
}

export type TwoGroupReply = TestReply<TwoGroupProcedure, CommonOptions & { paired: boolean; variances: 'welch' | 'student' | 'levene' | 'pooled'; hedges: boolean }, ComparisonResult>;

function readSide(s: unknown, at: string): Described {
  if (!isObj(s)) throw new ShapeError(at);
  return readDescribed(s, at);
}

function readComparison(g: unknown, i: number): ComparisonResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: ComparisonResult = { ...readTestFields(g, at), id: need(str(g.id), `${at}.id`), a: readSide(g.a, `${at}.a`), b: readSide(g.b, `${at}.b`) };
  if (g.variances === 'welch' || g.variances === 'student' || g.variances === 'pooled') out.variances = g.variances;
  if (isObj(g.pooled) && typeof g.pooled.sd === 'number' && typeof g.pooled.df === 'number' && typeof g.pooled.comparisons === 'number') out.pooled = { sd: g.pooled.sd, df: g.pooled.df, comparisons: g.pooled.comparisons };
  if (isObj(g.levene)) out.levene = readLevene(g.levene, `${at}.levene`);
  if (isObj(g.differences) && isObj(g.differences.normality)) out.differences = { normality: readNormality(g.differences.normality, `${at}.differences.normality`) };
  if (g.estimation !== undefined) out.estimation = readEstimationEntry(g.estimation, `${at}.estimation`);
  return out;
}

const PROCEDURES: readonly TwoGroupProcedure[] = ['two_sample_t', 'two_sample_wilcoxon', 'paired_sign_test'];

/** The reply as typed values, or what about its shape this version cannot read. */
export const readTwoGroupReply = (reply: unknown) =>
  readTestReply(
    reply,
    PROCEDURES,
    (o): TwoGroupReply['options'] => ({ ...readCommonOptions(o), paired: o.paired === true, variances: o.variances === 'student' || o.variances === 'levene' || o.variances === 'pooled' ? o.variances : 'welch', hedges: o.hedges === true }),
    readComparison,
  );
