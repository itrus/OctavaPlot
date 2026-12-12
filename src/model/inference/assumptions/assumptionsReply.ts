import type { LeveneCenter } from '../../types';
import { readTestPart, type ComparisonTestResult, type Part } from '../contingency/contingencyReply';
import { need, num, readInterval, readNormality, readNum, readTestReply, ShapeError, str, strings, type NormalityResult, type RInterval, type RNum, type TestReply } from '../rReply';
import { isObj } from '../../../util/isObj';

/** Reading the reply of R to an assumption-checks request (protocol 1, scripts/plumber2.R), on the readers of rReply.ts and contingencyReply.ts. */

/** The outliers of a column by Tukey's fences: beyond 1.5 times the interquartile range from the quartiles, and beyond 3 times (extreme). */
interface Outliers {
  lower: RNum;
  upper: RNum;
  count: number;
  extreme: number;
  values: number[];
  extremeValues: number[];
}

export interface AssumptionsColumnResult {
  id: string;
  n: number;
  normality: NormalityResult;
  outliers: Outliers;
}

/** The F test of the ratio of two variances (first over second). */
interface VarianceRatio {
  name: string;
  statistic: { name: string; value: RNum; df: RNum[] };
  p: RNum;
  ratio: RNum;
  interval: RInterval;
  level: number;
}

export interface AssumptionsResult {
  id: string;
  columns: AssumptionsColumnResult[];
  /** The equality of variances of the columns with two values or more. */
  variances: Part<{ groups: string[]; levene: Part<ComparisonTestResult>; bartlett: Part<ComparisonTestResult>; fligner: Part<ComparisonTestResult> }>;
  /** Exactly two such columns: the F test of the ratio of their variances. */
  varianceRatio?: Part<VarianceRatio>;
  /** Exactly two such columns: the Kolmogorov-Smirnov test of whether they have one distribution. */
  distribution?: Part<ComparisonTestResult>;
  warnings: string[];
  output: string;
}

export type AssumptionsReply = TestReply<'assumptions', { level: number; center: LeveneCenter }, AssumptionsResult>;

const numbers = (v: unknown, at: string): number[] => (Array.isArray(v) ? v : []).map((x) => need(num(x), at));

function readColumn(c: unknown, at: string): AssumptionsColumnResult {
  if (!isObj(c) || !isObj(c.normality) || !isObj(c.outliers)) throw new ShapeError(at);
  const o = c.outliers;
  return {
    id: need(str(c.id), `${at}.id`),
    n: need(num(c.n), `${at}.n`),
    normality: readNormality(c.normality, `${at}.normality`),
    outliers: { lower: readNum(o.lower, `${at}.outliers.lower`), upper: readNum(o.upper, `${at}.outliers.upper`), count: need(num(o.count), `${at}.outliers.count`), extreme: need(num(o.extreme), `${at}.outliers.extreme`), values: numbers(o.values, `${at}.outliers.values`), extremeValues: numbers(o.extremeValues, `${at}.outliers.extremeValues`) },
  };
}

function readVarianceRatio(v: unknown, at: string): Part<VarianceRatio> {
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  const s = isObj(v.statistic) ? v.statistic : undefined;
  if (!s) throw new ShapeError(`${at}.statistic`);
  return {
    name: str(v.name) ?? '',
    statistic: { name: str(s.name) ?? '', value: readNum(s.value, `${at}.statistic.value`), df: (Array.isArray(s.df) ? s.df : []).map((x) => readNum(x, `${at}.statistic.df`)) },
    p: readNum(v.p, `${at}.p`),
    ratio: readNum(v.ratio, `${at}.ratio`),
    interval: readInterval(v.interval, `${at}.interval`),
    level: need(num(v.level), `${at}.level`),
  };
}

function readAssumptions(g: unknown, i: number): AssumptionsResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const v = g.variances;
  if (!isObj(v)) throw new ShapeError(`${at}.variances`);
  return {
    id: need(str(g.id), `${at}.id`),
    columns: (Array.isArray(g.columns) ? g.columns : []).map((x, k) => readColumn(x, `${at}.columns[${k}]`)),
    variances: typeof v.unavailable === 'string' ? { unavailable: v.unavailable } : { groups: strings(v.groups), levene: readTestPart(v.levene, `${at}.variances.levene`), bartlett: readTestPart(v.bartlett, `${at}.variances.bartlett`), fligner: readTestPart(v.fligner, `${at}.variances.fligner`) },
    ...(g.varianceRatio === undefined ? {} : { varianceRatio: readVarianceRatio(g.varianceRatio, `${at}.varianceRatio`) }),
    ...(g.distribution === undefined ? {} : { distribution: readTestPart(g.distribution, `${at}.distribution`) }),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
}

const CENTERS: readonly LeveneCenter[] = ['median', 'mean'];

/** The reply to an assumption-checks request as typed values, or what about its shape this version cannot read. */
export const readAssumptionsReply = (reply: unknown) =>
  readTestReply(reply, ['assumptions'] as const, (o): AssumptionsReply['options'] => ({ level: need(num(o.level), 'options.level'), center: need(CENTERS.find((c) => c === o.center), 'options.center') }), readAssumptions);
