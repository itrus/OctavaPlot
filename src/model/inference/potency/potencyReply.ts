import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, ShapeError, str, type RInterval, type RNum } from '../rReply';

/** Reading the relative potency of a nonlinear reply (contract 50, scripts/plumber2.R): for each test series against the reference. */

interface Parallelism {
  sumSqShared?: RNum;
  sumSqSeparate?: RNum;
  df1?: number;
  df2?: number;
  statistic?: RNum;
  p?: RNum;
  unavailable?: string;
}

export interface PotencyRow {
  id: string;
  /** Residual degrees of freedom of the shared fit. */
  df?: number;
  /** EC50(reference) / EC50(test). */
  ratio?: RNum;
  ratioInterval?: RInterval;
  log10Ratio?: RNum;
  log10Se?: RNum;
  ec50Reference?: RNum;
  ec50Test?: RNum;
  parallel?: Parallelism;
  unavailable?: string;
}

export interface PotencyResult {
  reference: string;
  rows: PotencyRow[];
}

function readParallel(v: unknown, at: string): Parallelism {
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  return {
    sumSqShared: readNum(v.sumSqShared, `${at}.sumSqShared`), sumSqSeparate: readNum(v.sumSqSeparate, `${at}.sumSqSeparate`),
    df1: need(num(v.df1), `${at}.df1`), df2: need(num(v.df2), `${at}.df2`), statistic: readNum(v.statistic, `${at}.statistic`), p: readNum(v.p, `${at}.p`),
  };
}

function readRow(x: unknown, at: string): PotencyRow {
  if (!isObj(x)) throw new ShapeError(at);
  const row: PotencyRow = { id: need(str(x.id), `${at}.id`) };
  if (typeof x.unavailable === 'string') return { ...row, unavailable: x.unavailable };
  const df = num(x.df);
  if (df !== undefined) row.df = df;
  row.ratio = readNum(x.ratio, `${at}.ratio`);
  if (x.ratioInterval !== undefined) row.ratioInterval = readInterval(x.ratioInterval, `${at}.ratioInterval`);
  for (const k of ['log10Ratio', 'log10Se', 'ec50Reference', 'ec50Test'] as const) if (x[k] !== undefined) row[k] = readNum(x[k], `${at}.${k}`);
  row.parallel = readParallel(x.parallel, `${at}.parallel`);
  return row;
}

/** The potency of a reply, or undefined when none was asked for. */
export function readPotency(v: unknown): PotencyResult | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw new ShapeError('potency');
  return { reference: need(str(v.reference), 'potency.reference'), rows: (Array.isArray(v.rows) ? v.rows : []).map((x, i) => readRow(x, `potency.rows[${i}]`)) };
}
