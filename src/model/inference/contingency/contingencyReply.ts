import type { ContingencyComparisonTest, ContingencyInterval } from '../../types';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum, type TestReply } from '../rReply';
import { isObj } from '../../../util/isObj';
import { readPairs, type PairResult } from '../pvalues/pairwise';

/** Reading the reply of R to a request of a contingency analysis (protocol 1, scripts/plumber2.R), on the readers of rReply.ts. */

/** The response rate of one group as R calculated it, or why there is none. */
export interface RateResult {
  id: string;
  /** The subjects of the group, and those with the outcome. */
  n: number;
  events: number;
  /** The name of the interval, as R's reply words it ("Clopper-Pearson (exact)"). */
  method: string;
  estimate?: { name: string; value: RNum; interval: RInterval; level: number };
  unavailable?: string;
  warnings: string[];
  /** R's printed output, word for word. */
  output: string;
}

export type ContingencyReply = TestReply<'response_rate', { level: number; interval: ContingencyInterval }, RateResult>;

const INTERVALS: readonly ContingencyInterval[] = ['clopper_pearson', 'wilson', 'agresti_coull'];
const PROCEDURES = ['response_rate'] as const;
function readRate(g: unknown, i: number): RateResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: RateResult = { id: need(str(g.id), `${at}.id`), n: need(num(g.n), `${at}.n`), events: need(num(g.events), `${at}.events`), method: str(g.method) ?? '', warnings: strings(g.warnings), output: str(g.output) ?? '' };
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  if (isObj(g.estimate)) out.estimate = { name: str(g.estimate.name) ?? '', value: readNum(g.estimate.value, `${at}.estimate.value`), interval: readInterval(g.estimate.interval, `${at}.estimate.interval`), level: need(num(g.estimate.level), `${at}.estimate.level`) };
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readContingencyReply = (reply: unknown) =>
  readTestReply(
    reply,
    PROCEDURES,
    (o): ContingencyReply['options'] => ({ level: need(num(o.level), 'options.level'), interval: need(INTERVALS.find((m) => m === o.interval), 'options.interval') }),
    readRate,
  );

/** One of the three parts of a 2 × 2 comparison that is an estimate with an interval (risk difference, odds ratio), or why R has none. */
export interface ComparisonEstimate {
  name: string;
  definition: string;
  value: RNum;
  interval: RInterval;
  level: number;
  method: string;
}

/** The test of the two proportions: Fisher's exact test or the chi-squared test. */
export interface ComparisonTestResult {
  name: string;
  method: string;
  statistic?: { name: string; value: RNum; df: RNum[] };
  p: RNum;
  calculation: string;
}

/** A part of the comparison as R sent it: the numbers, or why there are none. */
export type Part<T> = ({ unavailable?: undefined } & T) | { unavailable: string };

/** The comparison of two groups as a 2 × 2 table, as R calculated it. */
export interface ComparisonResult {
  id: string;
  a: { id: string; n: number; events: number; proportion: RNum };
  b: { id: string; n: number; events: number; proportion: RNum };
  riskDifference: Part<ComparisonEstimate>;
  oddsRatio: Part<ComparisonEstimate>;
  test: Part<ComparisonTestResult>;
  warnings: string[];
  output: string;
}

export type ComparisonReply = TestReply<'two_by_two', { level: number; test: ContingencyComparisonTest }, ComparisonResult>;

export const readSide = (v: unknown, at: string) => {
  if (!isObj(v)) throw new ShapeError(at);
  return { id: need(str(v.id), `${at}.id`), n: need(num(v.n), `${at}.n`), events: need(num(v.events), `${at}.events`), proportion: readNum(v.proportion, `${at}.proportion`) };
};

export function readEstimatePart(v: unknown, at: string): Part<ComparisonEstimate> {
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  return { name: str(v.name) ?? '', definition: str(v.definition) ?? '', value: readNum(v.value, `${at}.value`), interval: readInterval(v.interval, `${at}.interval`), level: need(num(v.level), `${at}.level`), method: str(v.method) ?? '' };
}

export function readTestPart(v: unknown, at: string): Part<ComparisonTestResult> {
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  const out: ComparisonTestResult = { name: str(v.name) ?? '', method: str(v.method) ?? '', p: readNum(v.p, `${at}.p`), calculation: str(v.calculation) ?? '' };
  if (isObj(v.statistic)) out.statistic = { name: str(v.statistic.name) ?? '', value: readNum(v.statistic.value, `${at}.statistic.value`), df: (Array.isArray(v.statistic.df) ? v.statistic.df : []).map((x) => readNum(x, `${at}.statistic.df`)) };
  return out;
}

function readComparison(g: unknown, i: number): ComparisonResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  return {
    id: need(str(g.id), `${at}.id`),
    a: readSide(g.a, `${at}.a`),
    b: readSide(g.b, `${at}.b`),
    riskDifference: readEstimatePart(g.riskDifference, `${at}.riskDifference`),
    oddsRatio: readEstimatePart(g.oddsRatio, `${at}.oddsRatio`),
    test: readTestPart(g.test, `${at}.test`),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
}

const TESTS: readonly ContingencyComparisonTest[] = ['fisher', 'chisq'];

/** The reply to a 2 × 2 comparison as typed values, or what about its shape this version cannot read. */
export const readComparisonReply = (reply: unknown) =>
  readTestReply(reply, ['two_by_two'] as const, (o): ComparisonReply['options'] => ({ level: need(num(o.level), 'options.level'), test: need(TESTS.find((t) => t === o.test), 'options.test') }), readComparison);

/** The test of the whole table of counts, as R calculated it. */
export interface TableResult {
  id: string;
  /** The subjects in the table. */
  n: number;
  /** The IDs of the rows (outcomes) tested, in the order of the table. */
  rows: string[];
  groups: Array<{ id: string; n: number }>;
  test: Part<ComparisonTestResult>;
  /** Cramer's V. */
  effect: Part<{ name: string; definition: string; value: RNum }>;
  /** The smallest expected count, and how many of the cells are under 5. */
  expected: Part<{ min: RNum; below5: number; cells: number }>;
  /** The standardised (adjusted) residual of every cell, by group and in the order of the rows: about standard normal under independence. `critical` is 1.96, `bonferroni` the same cut-off for the number of cells. */
  residuals?: Part<{ values: Record<string, RNum[]>; critical: RNum; bonferroni: RNum; cells: number }>;
  /** Three or more groups: every pair of groups, tested as the whole table was, with a Holm adjustment. */
  pairwise?: PairResult[];
  warnings: string[];
  output: string;
}

export type TableReply = TestReply<'table_test', { level: number; test: ContingencyComparisonTest }, TableResult>;

function readTable(g: unknown, i: number): TableResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const effect = isObj(g.effect) ? g.effect : undefined;
  const expected = isObj(g.expected) ? g.expected : undefined;
  if (!effect || !expected) throw new ShapeError(at);
  return {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    rows: strings(g.rows),
    groups: (Array.isArray(g.groups) ? g.groups : []).map((x, k) => {
      if (!isObj(x)) throw new ShapeError(`${at}.groups[${k}]`);
      return { id: need(str(x.id), `${at}.groups[${k}].id`), n: need(num(x.n), `${at}.groups[${k}].n`) };
    }),
    test: readTestPart(g.test, `${at}.test`),
    effect: typeof effect.unavailable === 'string' ? { unavailable: effect.unavailable } : { name: str(effect.name) ?? '', definition: str(effect.definition) ?? '', value: readNum(effect.value, `${at}.effect.value`) },
    expected: typeof expected.unavailable === 'string' ? { unavailable: expected.unavailable } : { min: readNum(expected.min, `${at}.expected.min`), below5: need(num(expected.below5), `${at}.expected.below5`), cells: need(num(expected.cells), `${at}.expected.cells`) },
    ...(g.residuals === undefined ? {} : { residuals: readResiduals(g.residuals, `${at}.residuals`) }),
    ...(g.pairwise === undefined ? {} : { pairwise: readPairs(g.pairwise, `${at}.pairwise`) }),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
}

function readResiduals(v: unknown, at: string): NonNullable<TableResult['residuals']> {
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  if (!isObj(v.values)) throw new ShapeError(`${at}.values`);
  const values: Record<string, RNum[]> = {};
  for (const [id, col] of Object.entries(v.values)) values[id] = (Array.isArray(col) ? col : []).map((x, k) => readNum(x, `${at}.values.${id}[${k}]`));
  return { values, critical: readNum(v.critical, `${at}.critical`), bonferroni: readNum(v.bonferroni, `${at}.bonferroni`), cells: need(num(v.cells), `${at}.cells`) };
}

/** The reply to a test of the whole table as typed values, or what about its shape this version cannot read. */
export const readTableReply = (reply: unknown) =>
  readTestReply(reply, ['table_test'] as const, (o): TableReply['options'] => ({ level: need(num(o.level), 'options.level'), test: need(TESTS.find((t) => t === o.test), 'options.test') }), readTable);

/** The trend of the response over the groups, as R calculated it. */
export interface TrendResult {
  id: string;
  /** The groups in the order of the trend, with their score (1, 2, 3 ...). */
  groups: Array<{ id: string; n: number; events: number; proportion: RNum; score: number }>;
  test: Part<ComparisonTestResult>;
  /** The change of the proportion per step of the score, from the weighted least squares line. */
  slope: Part<{ value: RNum; definition: string }>;
  warnings: string[];
  output: string;
}

export type TrendReply = TestReply<'proportion_trend', { level: number }, TrendResult>;

function readTrend(g: unknown, i: number): TrendResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const slope = isObj(g.slope) ? g.slope : undefined;
  if (!slope) throw new ShapeError(`${at}.slope`);
  return {
    id: need(str(g.id), `${at}.id`),
    groups: (Array.isArray(g.groups) ? g.groups : []).map((x, k) => {
      if (!isObj(x)) throw new ShapeError(`${at}.groups[${k}]`);
      return { id: need(str(x.id), `${at}.groups[${k}].id`), n: need(num(x.n), `${at}.groups[${k}].n`), events: need(num(x.events), `${at}.groups[${k}].events`), proportion: readNum(x.proportion, `${at}.groups[${k}].proportion`), score: need(num(x.score), `${at}.groups[${k}].score`) };
    }),
    test: readTestPart(g.test, `${at}.test`),
    slope: typeof slope.unavailable === 'string' ? { unavailable: slope.unavailable } : { value: readNum(slope.value, `${at}.slope.value`), definition: str(slope.definition) ?? '' },
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
}

/** The reply to a trend as typed values, or what about its shape this version cannot read. */
export const readTrendReply = (reply: unknown) =>
  readTestReply(reply, ['proportion_trend'] as const, (o): TrendReply['options'] => ({ level: need(num(o.level), 'options.level') }), readTrend);
