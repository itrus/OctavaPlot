import { readTestPart, type ComparisonTestResult, type Part } from '../contingency/contingencyReply';
import { readPairs, type PairResult } from '../pvalues/pairwise';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum, type TestReply } from '../rReply';
import { isObj } from '../../../util/isObj';

/** Reading the reply of R to a nested-replicates request (protocol 1, scripts/plumber2.R, contract 89), on the readers of rReply.ts and contingencyReply.ts. */

interface NestedGroup {
  id: string;
  /** The wells, and the plates (experiments in which the group was measured). */
  n: number;
  plates: number;
  /** The mean and SD of the raw wells, and the SE the mean would have if every well were independent (SD / sqrt(n)). */
  mean: RNum;
  sd: RNum;
  naiveSe: RNum;
  /** The model's mean of the group, with its Kenward-Roger standard error, degrees of freedom and interval. */
  modelMean?: { value: RNum; se: RNum; df: RNum; interval: RInterval };
}

/** One level of variation: its SD, variance and share of the total variance. */
interface NestedComponent {
  level: 'experiment' | 'plate' | 'well';
  sd: RNum;
  variance: RNum;
  share: RNum;
}

export interface NestedResult {
  id: string;
  /** The wells. */
  n: number;
  experiments: number;
  plates: number;
  groups: NestedGroup[];
  components: NestedComponent[];
  /** A variance was estimated as 0. */
  singular: boolean;
  test: Part<ComparisonTestResult>;
  pairwise?: PairResult[];
  warnings: string[];
  output: string;
}

export type NestedReply = TestReply<'nested', { level: number }, NestedResult>;

function readGroup(g: unknown, at: string): NestedGroup {
  if (!isObj(g)) throw new ShapeError(at);
  const m = g.modelMean;
  return {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    plates: need(num(g.plates), `${at}.plates`),
    mean: readNum(g.mean, `${at}.mean`),
    sd: readNum(g.sd, `${at}.sd`),
    naiveSe: readNum(g.naiveSe, `${at}.naiveSe`),
    ...(isObj(m) ? { modelMean: { value: readNum(m.value, `${at}.modelMean.value`), se: readNum(m.se, `${at}.modelMean.se`), df: readNum(m.df, `${at}.modelMean.df`), interval: readInterval(m.interval, `${at}.modelMean.interval`) } } : {}),
  };
}

function readComponent(c: unknown, at: string): NestedComponent {
  if (!isObj(c)) throw new ShapeError(at);
  const level = c.level === 'experiment' || c.level === 'plate' || c.level === 'well' ? c.level : undefined;
  return { level: need(level, `${at}.level`), sd: readNum(c.sd, `${at}.sd`), variance: readNum(c.variance, `${at}.variance`), share: readNum(c.share, `${at}.share`) };
}

function readNested(g: unknown, i: number): NestedResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  return {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    experiments: need(num(g.experiments), `${at}.experiments`),
    plates: need(num(g.plates), `${at}.plates`),
    groups: (Array.isArray(g.groups) ? g.groups : []).map((x, k) => readGroup(x, `${at}.groups[${k}]`)),
    components: (Array.isArray(g.components) ? g.components : []).map((x, k) => readComponent(x, `${at}.components[${k}]`)),
    singular: g.singular === true,
    test: readTestPart(g.test, `${at}.test`),
    ...(g.pairwise === undefined ? {} : { pairwise: readPairs(g.pairwise, `${at}.pairwise`) }),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
}

/** The reply to a nested-replicates request as typed values, or what about its shape this version cannot read. */
export const readNestedReply = (reply: unknown) =>
  readTestReply(reply, ['nested'] as const, (o): NestedReply['options'] => ({ level: need(num(o.level), 'options.level') }), readNested);
