import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';
import { readCoefficient, type Coefficient } from '../regressionReply';

/** Reading the reply of R to a multiple logistic regression (protocol 1, procedure "multiple_logistic", scripts/plumber2.R, contract 59). */

/** A coefficient of the logit; a predictor's has its variance inflation factor, its adjusted odds ratio and the likelihood-ratio test of leaving it out. */
interface LogisticCoefficient extends Coefficient {
  vif?: RNum;
  oddsRatio?: { value: RNum; interval: RInterval };
  lrTest?: { statistic: RNum; df: number; p: RNum };
}

/** The Hosmer-Lemeshow test and the groups of the calibration plot (contract 60). */
export interface Calibration {
  groups?: number;
  test?: { statistic: RNum; df: number; p: RNum };
  table: Array<{ n: number; observed: number; expected: RNum; meanPredicted: RNum; observedRate: RNum; interval: RInterval }>;
  /** The groups with fewer than 5 expected events or non-events: the test is then unreliable. */
  lowExpected?: number;
  unavailable?: string;
}

export interface MultipleLogisticResult {
  /** The ID of the variable explained (0 or 1). */
  id: string;
  n: number;
  incomplete: number;
  events?: number;
  nonEvents?: number;
  df?: number;
  coefficients: LogisticCoefficient[];
  intervalMethod?: 'profile' | 'wald';
  likelihoodRatio?: { statistic: RNum; df: number; p: RNum };
  tjur?: RNum;
  mcFadden?: RNum;
  aic?: RNum;
  deviance?: RNum;
  nullDeviance?: RNum;
  /** The smaller of the events and the non-events, over the number of predictors. */
  eventsPerPredictor?: RNum;
  calibration?: Calibration;
  aliased: string[];
  unavailable?: string;
  unavailableCode?: 'too_few_points' | 'not_binary' | 'constant_y' | 'collinear' | 'separation' | 'error';
  warnings: string[];
  output: string;
}

function readCalibration(c: unknown, at: string): Calibration | undefined {
  if (c === undefined) return undefined;
  if (!isObj(c)) throw new ShapeError(at);
  if (typeof c.unavailable === 'string') return { table: [], unavailable: c.unavailable };
  const t = isObj(c.test) ? c.test : undefined;
  return {
    ...(typeof c.groups === 'number' ? { groups: c.groups } : {}),
    ...(t ? { test: { statistic: readNum(t.statistic, `${at}.test.statistic`), df: need(num(t.df), `${at}.test.df`), p: readNum(t.p, `${at}.test.p`) } } : {}),
    ...(typeof c.lowExpected === 'number' ? { lowExpected: c.lowExpected } : {}),
    table: (Array.isArray(c.table) ? c.table : []).map((r, k) => {
      if (!isObj(r)) throw new ShapeError(`${at}.table[${k}]`);
      return { n: need(num(r.n), `${at}.table[${k}].n`), observed: need(num(r.observed), `${at}.table[${k}].observed`), expected: readNum(r.expected, `${at}.table[${k}].expected`), meanPredicted: readNum(r.meanPredicted, `${at}.table[${k}].meanPredicted`), observedRate: readNum(r.observedRate, `${at}.table[${k}].observedRate`), interval: readInterval(r.interval, `${at}.table[${k}].interval`) };
    }),
  };
}

function readResult(g: unknown, i: number): MultipleLogisticResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const out: MultipleLogisticResult = {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    incomplete: num(g.incomplete) ?? 0,
    coefficients: list(g.coefficients).map((c, k): LogisticCoefficient => {
      const where = `${at}.coefficients[${k}]`;
      const read: LogisticCoefficient = readCoefficient(c, where);
      if (isObj(c)) {
        if (c.vif !== undefined) read.vif = readNum(c.vif, `${where}.vif`);
        if (isObj(c.oddsRatio)) read.oddsRatio = { value: readNum(c.oddsRatio.value, `${where}.oddsRatio.value`), interval: readInterval(c.oddsRatio.interval, `${where}.oddsRatio.interval`) };
        if (isObj(c.lrTest)) read.lrTest = { statistic: readNum(c.lrTest.statistic, `${where}.lrTest.statistic`), df: need(num(c.lrTest.df), `${where}.lrTest.df`), p: readNum(c.lrTest.p, `${where}.lrTest.p`) };
      }
      return read;
    }),
    aliased: strings(g.aliased),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  for (const k of ['events', 'nonEvents', 'df'] as const) if (typeof g[k] === 'number') out[k] = g[k];
  if (g.intervalMethod === 'profile' || g.intervalMethod === 'wald') out.intervalMethod = g.intervalMethod;
  if (isObj(g.likelihoodRatio)) out.likelihoodRatio = { statistic: readNum(g.likelihoodRatio.statistic, `${at}.likelihoodRatio.statistic`), df: need(num(g.likelihoodRatio.df), `${at}.likelihoodRatio.df`), p: readNum(g.likelihoodRatio.p, `${at}.likelihoodRatio.p`) };
  for (const k of ['tjur', 'mcFadden', 'aic', 'deviance', 'nullDeviance', 'eventsPerPredictor'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  const calibration = readCalibration(g.calibration, `${at}.calibration`);
  if (calibration) out.calibration = calibration;
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_points', 'not_binary', 'constant_y', 'collinear', 'separation', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readMultipleLogisticReply = (reply: unknown) =>
  readTestReply(
    reply,
    ['multiple_logistic'] as const,
    (o): { level: number; dependent: string; predictors: string[]; calibrationGroups?: number } => ({ level: need(num(o.level), 'options.level'), dependent: need(str(o.dependent), 'options.dependent'), predictors: strings(o.predictors), ...(typeof o.calibrationGroups === 'number' ? { calibrationGroups: o.calibrationGroups } : {}) }),
    readResult,
  );
export type MultipleLogisticReply = Extract<ReturnType<typeof readMultipleLogisticReply>, { ok: true }>['reply'];
