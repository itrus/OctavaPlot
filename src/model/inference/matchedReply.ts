import type { MatchedTestKind } from '../types';
import { readEstimatePart, readSide, readTestPart, type ComparisonEstimate, type ComparisonTestResult, type Part } from './contingency/contingencyReply';
import { need, num, readNum, readTestReply, ShapeError, str, strings, type RNum, type TestReply } from './rReply';
import { isObj } from '../../util/isObj';
import { readPairs, type PairResult } from './pvalues/pairwise';

/** Reading the reply of R to a request of matched binary outcomes (protocol 1, scripts/plumber2.R), on the readers of rReply.ts and contingencyReply.ts. */

interface Condition {
  id: string;
  n: number;
  events: number;
  proportion: RNum;
}

/** McNemar's test of two conditions, as R calculated it. */
export interface McNemarResult {
  id: string;
  /** The subjects. */
  n: number;
  a: Condition;
  b: Condition;
  /** The four kinds of subject: the outcome under both conditions, under the first only, under the second only, under neither. */
  table: { both: number; firstOnly: number; secondOnly: number; neither: number };
  test: Part<ComparisonTestResult>;
  /** The odds ratio of the discordant pairs (first only over second only), with its exact interval. */
  oddsRatio: Part<ComparisonEstimate>;
  warnings: string[];
  output: string;
}

export type McNemarReply = TestReply<'mcnemar', { level: number; test: MatchedTestKind }, McNemarResult>;

function readMcNemar(g: unknown, i: number): McNemarResult {
  const at = `results[${i}]`;
  if (!isObj(g) || !isObj(g.table)) throw new ShapeError(at);
  const t = g.table;
  return {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    a: readSide(g.a, `${at}.a`),
    b: readSide(g.b, `${at}.b`),
    table: { both: need(num(t.both), `${at}.table.both`), firstOnly: need(num(t.firstOnly), `${at}.table.firstOnly`), secondOnly: need(num(t.secondOnly), `${at}.table.secondOnly`), neither: need(num(t.neither), `${at}.table.neither`) },
    test: readTestPart(g.test, `${at}.test`),
    oddsRatio: readEstimatePart(g.oddsRatio, `${at}.oddsRatio`),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
}

const TESTS: readonly MatchedTestKind[] = ['chisq', 'exact'];

/** The reply to McNemar's test as typed values, or what about its shape this version cannot read. */
export const readMcNemarReply = (reply: unknown) =>
  readTestReply(reply, ['mcnemar'] as const, (o): McNemarReply['options'] => ({ level: need(num(o.level), 'options.level'), test: need(TESTS.find((t) => t === o.test), 'options.test') }), readMcNemar);

/** Cochran's Q test of two or more conditions, as R calculated it. */
export interface CochranResult {
  id: string;
  n: number;
  /** The conditions, in the order of the table, with the number of subjects with the outcome under each. */
  groups: Condition[];
  test: Part<ComparisonTestResult>;
  /** Three or more conditions: McNemar's test of every pair of conditions, with a Holm adjustment. */
  pairwise?: PairResult[];
  warnings: string[];
  output: string;
}

export type CochranReply = TestReply<'cochran_q', { level: number }, CochranResult>;

function readCochran(g: unknown, i: number): CochranResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  return {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    groups: (Array.isArray(g.groups) ? g.groups : []).map((x, k) => {
      if (!isObj(x)) throw new ShapeError(`${at}.groups[${k}]`);
      return { id: need(str(x.id), `${at}.groups[${k}].id`), n: need(num(x.n), `${at}.groups[${k}].n`), events: need(num(x.events), `${at}.groups[${k}].events`), proportion: readNum(x.proportion, `${at}.groups[${k}].proportion`) };
    }),
    test: readTestPart(g.test, `${at}.test`),
    ...(g.pairwise === undefined ? {} : { pairwise: readPairs(g.pairwise, `${at}.pairwise`) }),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
}

/** The reply to Cochran's Q test as typed values, or what about its shape this version cannot read. */
export const readCochranReply = (reply: unknown) =>
  readTestReply(reply, ['cochran_q'] as const, (o): CochranReply['options'] => ({ level: need(num(o.level), 'options.level') }), readCochran);

