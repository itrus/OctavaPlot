import type { LogRankWeights, SurvivalDistribution } from '../../types';
import { readEstimatePart, readTestPart, type ComparisonEstimate, type ComparisonTestResult, type Part } from '../contingency/contingencyReply';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum, type TestReply } from '../rReply';
import { isObj } from '../../../util/isObj';
import { readPairs, type PairResult } from '../pvalues/pairwise';
import { readParametric, SURVIVAL_DISTRIBUTIONS, type Parametric } from './parametric';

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

/** The Cox proportional hazards model with the group as a factor: the hazard ratio of each group over the first, the tests of the model, the test of proportional hazards. */
interface CoxGroup {
  id: string;
  hazardRatio: RNum;
  interval: RInterval;
  z: RNum;
  p: RNum;
}
interface CoxTest {
  name: string;
  statistic: RNum;
  df: RNum;
  p: RNum;
}
interface CoxResult {
  level: number;
  /** The groups after the first, each against the first. */
  groups: CoxGroup[];
  tests: CoxTest[];
  concordance: RNum;
  proportionalHazards: Part<{ statistic: RNum; df: RNum; p: RNum }>;
}

/** The restricted mean survival time up to tau of each group, and the difference of each from the first. */
interface RmstGroup {
  id: string;
  value: RNum;
  se: RNum;
  interval: RInterval;
  /** The longest time of the group, and whether tau is beyond it (the curve is then carried on from its last value). */
  longest: RNum;
  beyond: boolean;
}
interface RmstDifference {
  id: string;
  value: RNum;
  se: RNum;
  interval: RInterval;
  z: RNum;
  p: RNum;
}
interface RmstResult {
  tau: RNum;
  /** True when tau was chosen by R (the shortest of the longest times of the groups). */
  automatic: boolean;
  level: number;
  groups: RmstGroup[];
  differences: RmstDifference[];
}

export interface LogRankResult {
  id: string;
  n: number;
  events: number;
  groups: LogRankGroupResult[];
  test: Part<ComparisonTestResult>;
  /** Two groups: the hazard ratio of the second over the first. */
  hazardRatio?: Part<ComparisonEstimate>;
  /** Two groups: the log-rank (Mantel-Haenszel) hazard ratio, exp(-(O - E) / V), of the other group over the reference. */
  mantelHaenszel?: Part<ComparisonEstimate>;
  /** Three or more groups: every pair of groups. */
  pairwise?: PairResult[];
  /** The Cox model of all the groups, and the restricted mean survival times: absent in a stored result of an older version. */
  cox?: Part<CoxResult>;
  rmst?: Part<RmstResult>;
  /** The parametric survival model (contract 90), when asked for. */
  parametric?: Parametric;
  warnings: string[];
  output: string;
}

export type LogRankReply = TestReply<'logrank', { level: number; weights: LogRankWeights; reference?: string; parametric?: SurvivalDistribution }, LogRankResult>;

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

function readCox(v: unknown, at: string): Part<CoxResult> {
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  const ph = v.proportionalHazards;
  return {
    level: need(num(v.level), `${at}.level`),
    groups: (Array.isArray(v.groups) ? v.groups : []).map((x, k) => {
      if (!isObj(x)) throw new ShapeError(`${at}.groups[${k}]`);
      return { id: need(str(x.id), `${at}.groups[${k}].id`), hazardRatio: readNum(x.hazardRatio, `${at}.groups[${k}].hazardRatio`), interval: readInterval(x.interval, `${at}.groups[${k}].interval`), z: readNum(x.z, `${at}.groups[${k}].z`), p: readNum(x.p, `${at}.groups[${k}].p`) };
    }),
    tests: (Array.isArray(v.tests) ? v.tests : []).map((x, k) => {
      if (!isObj(x)) throw new ShapeError(`${at}.tests[${k}]`);
      return { name: str(x.name) ?? '', statistic: readNum(x.statistic, `${at}.tests[${k}].statistic`), df: readNum(x.df, `${at}.tests[${k}].df`), p: readNum(x.p, `${at}.tests[${k}].p`) };
    }),
    concordance: readNum(v.concordance, `${at}.concordance`),
    proportionalHazards: !isObj(ph) ? { unavailable: 'not calculated' } : typeof ph.unavailable === 'string' ? { unavailable: ph.unavailable } : { statistic: readNum(ph.statistic, `${at}.ph.statistic`), df: readNum(ph.df, `${at}.ph.df`), p: readNum(ph.p, `${at}.ph.p`) },
  };
}

function readRmst(v: unknown, at: string): Part<RmstResult> {
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  const list = (x: unknown) => (Array.isArray(x) ? x : []);
  return {
    tau: readNum(v.tau, `${at}.tau`),
    automatic: v.automatic === true,
    level: need(num(v.level), `${at}.level`),
    groups: list(v.groups).map((x, k) => {
      if (!isObj(x)) throw new ShapeError(`${at}.groups[${k}]`);
      return { id: need(str(x.id), `${at}.groups[${k}].id`), value: readNum(x.value, `${at}.groups[${k}].value`), se: readNum(x.se, `${at}.groups[${k}].se`), interval: readInterval(x.interval, `${at}.groups[${k}].interval`), longest: readNum(x.longest, `${at}.groups[${k}].longest`), beyond: x.beyond === true };
    }),
    differences: list(v.differences).map((x, k) => {
      if (!isObj(x)) throw new ShapeError(`${at}.differences[${k}]`);
      return { id: need(str(x.id), `${at}.differences[${k}].id`), value: readNum(x.value, `${at}.differences[${k}].value`), se: readNum(x.se, `${at}.differences[${k}].se`), interval: readInterval(x.interval, `${at}.differences[${k}].interval`), z: readNum(x.z, `${at}.differences[${k}].z`), p: readNum(x.p, `${at}.differences[${k}].p`) };
    }),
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
    ...(g.mantelHaenszel === undefined ? {} : { mantelHaenszel: readEstimatePart(g.mantelHaenszel, `${at}.mantelHaenszel`) }),
    ...(g.pairwise === undefined ? {} : { pairwise: readPairs(g.pairwise, `${at}.pairwise`) }),
    ...(g.cox === undefined ? {} : { cox: readCox(g.cox, `${at}.cox`) }),
    ...(g.rmst === undefined ? {} : { rmst: readRmst(g.rmst, `${at}.rmst`) }),
    ...(g.parametric === undefined ? {} : { parametric: readParametric(g.parametric, `${at}.parametric`) }),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
}

const WEIGHTS: readonly LogRankWeights[] = ['logrank', 'peto', 'gehan', 'trend'];

/** The reply to a log-rank request as typed values, or what about its shape this version cannot read. */
export const readLogRankReply = (reply: unknown) =>
  readTestReply(reply, ['logrank'] as const, (o): LogRankReply['options'] => ({ level: need(num(o.level), 'options.level'), weights: need(WEIGHTS.find((w) => w === o.weights), 'options.weights'), ...(typeof o.reference === 'string' ? { reference: o.reference } : {}), ...(SURVIVAL_DISTRIBUTIONS.find((d) => d === o.parametric) ? { parametric: SURVIVAL_DISTRIBUTIONS.find((d) => d === o.parametric) } : {}) }), readLogRank);
