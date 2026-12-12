import type { LogRankWeights } from '../../types';
import { readEstimatePart, readTestPart, type ComparisonEstimate, type ComparisonTestResult, type Part } from '../contingency/contingencyReply';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum, type TestReply } from '../rReply';
import { isObj } from '../../../util/isObj';
import { readPairs, type PairResult } from '../pvalues/pairwise';

/** Reading the reply of R to a log-rank request (protocol 1, scripts/plumber2.R), on the readers of rReply.ts and contingencyReply.ts. */

export interface LogRankGroupResult {
  id: string;
  n: number;
  events: number;
  censored: number;
  /** The events expected if the groups had the same hazard (not calculated for the weighted test). */
  expected: RNum;
  /** The median survival time, with its interval; NA where the curve does not fall to 0.5 (or the interval does not reach it). */
  median: { value: RNum; interval: RInterval };
}

export interface LogRankResult {
  id: string;
  n: number;
  events: number;
  groups: LogRankGroupResult[];
  test: Part<ComparisonTestResult>;
  /** Two groups: the hazard ratio of the second over the first. */
  hazardRatio?: Part<ComparisonEstimate>;
  /** Three or more groups: every pair of groups. */
  pairwise?: PairResult[];
  warnings: string[];
  output: string;
}

export type LogRankReply = TestReply<'logrank', { level: number; weights: LogRankWeights }, LogRankResult>;

function readGroup(g: unknown, at: string): LogRankGroupResult {
  if (!isObj(g) || !isObj(g.median)) throw new ShapeError(at);
  return {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    events: need(num(g.events), `${at}.events`),
    censored: need(num(g.censored), `${at}.censored`),
    expected: readNum(g.expected, `${at}.expected`),
    median: { value: readNum(g.median.value, `${at}.median.value`), interval: readInterval(g.median.interval, `${at}.median.interval`) },
  };
}

function readLogRank(g: unknown, i: number): LogRankResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  return {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    events: need(num(g.events), `${at}.events`),
    groups: (Array.isArray(g.groups) ? g.groups : []).map((x, k) => readGroup(x, `${at}.groups[${k}]`)),
    test: readTestPart(g.test, `${at}.test`),
    ...(g.hazardRatio === undefined ? {} : { hazardRatio: readEstimatePart(g.hazardRatio, `${at}.hazardRatio`) }),
    ...(g.pairwise === undefined ? {} : { pairwise: readPairs(g.pairwise, `${at}.pairwise`) }),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
}

const WEIGHTS: readonly LogRankWeights[] = ['logrank', 'peto'];

/** The reply to a log-rank request as typed values, or what about its shape this version cannot read. */
export const readLogRankReply = (reply: unknown) =>
  readTestReply(reply, ['logrank'] as const, (o): LogRankReply['options'] => ({ level: need(num(o.level), 'options.level'), weights: need(WEIGHTS.find((w) => w === o.weights), 'options.weights') }), readLogRank);
