import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';
import { readCoefficient, type Coefficient } from '../regressionReply';

/** Reading the reply of R to an ordinal regression (protocol 1, procedure "multiple_ordinal", scripts/plumber2.R, contract 65). */

/** A coefficient of the log odds of a higher category for one unit of a predictor, with its odds ratio, its VIF and the likelihood-ratio test of leaving it out. */
export interface OrdinalCoefficient extends Coefficient {
  oddsRatio?: { value: RNum; interval: RInterval };
  vif?: RNum;
  lrTest?: { statistic: RNum; df: number; p: RNum };
}

interface BrantTest { statistic: RNum; df: number; p: RNum }

export interface OrdinalResult {
  /** The ID of the variable explained. */
  id: string;
  n: number;
  incomplete: number;
  /** The different values of the variable explained, in order, with the rows of each. */
  categories: Array<{ value: number; n: number }>;
  coefficients: OrdinalCoefficient[];
  /** The cut between two neighbouring categories, named "a|b". */
  thresholds: Array<{ name: string; estimate: RNum; se: RNum }>;
  intervalMethod?: 'profile' | 'wald';
  likelihoodRatio?: { statistic: RNum; df: number; p: RNum };
  mcFadden?: RNum;
  aic?: RNum;
  deviance?: RNum;
  nullDeviance?: RNum;
  /** Rows observed (the first index) against the category predicted, in order of value. */
  classification?: { categories: number[]; counts: number[][]; accuracy: RNum; commonest: RNum };
  /** Brant's Wald test that the odds ratio is the same at every cut: for all predictors and for each, or why it was not made. */
  proportionalOdds?: { all: BrantTest; byPredictor: Array<BrantTest & { name: string }> } | { unavailable: string };
  aliased: string[];
  unavailable?: string;
  unavailableCode?: 'too_few_categories' | 'too_many_categories' | 'too_few_points' | 'collinear' | 'separation' | 'error';
  warnings: string[];
  output: string;
}

const list = (v: unknown) => (Array.isArray(v) ? v : []);
const numbers = (v: unknown, at: string) => list(v).map((x, i) => need(num(x), `${at}[${i}]`));
const readBrant = (t: unknown, at: string): BrantTest => {
  if (!isObj(t)) throw new ShapeError(at);
  return { statistic: readNum(t.statistic, `${at}.statistic`), df: need(num(t.df), `${at}.df`), p: readNum(t.p, `${at}.p`) };
};

function readResult(g: unknown, i: number): OrdinalResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: OrdinalResult = {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    incomplete: num(g.incomplete) ?? 0,
    categories: list(g.categories).map((c, k) => {
      if (!isObj(c)) throw new ShapeError(`${at}.categories[${k}]`);
      return { value: need(num(c.value), `${at}.categories[${k}].value`), n: need(num(c.n), `${at}.categories[${k}].n`) };
    }),
    coefficients: list(g.coefficients).map((c, k): OrdinalCoefficient => {
      const where = `${at}.coefficients[${k}]`;
      const read: OrdinalCoefficient = readCoefficient(c, where);
      if (isObj(c)) {
        if (isObj(c.oddsRatio)) read.oddsRatio = { value: readNum(c.oddsRatio.value, `${where}.oddsRatio.value`), interval: readInterval(c.oddsRatio.interval, `${where}.oddsRatio.interval`) };
        if (c.vif !== undefined) read.vif = readNum(c.vif, `${where}.vif`);
        if (isObj(c.lrTest)) read.lrTest = { statistic: readNum(c.lrTest.statistic, `${where}.lrTest.statistic`), df: need(num(c.lrTest.df), `${where}.lrTest.df`), p: readNum(c.lrTest.p, `${where}.lrTest.p`) };
      }
      return read;
    }),
    thresholds: list(g.thresholds).map((t, k) => {
      if (!isObj(t)) throw new ShapeError(`${at}.thresholds[${k}]`);
      return { name: need(str(t.name), `${at}.thresholds[${k}].name`), estimate: readNum(t.estimate, `${at}.thresholds[${k}].estimate`), se: readNum(t.se, `${at}.thresholds[${k}].se`) };
    }),
    aliased: strings(g.aliased),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  if (g.intervalMethod === 'profile' || g.intervalMethod === 'wald') out.intervalMethod = g.intervalMethod;
  if (isObj(g.likelihoodRatio)) out.likelihoodRatio = readBrant(g.likelihoodRatio, `${at}.likelihoodRatio`);
  for (const k of ['mcFadden', 'aic', 'deviance', 'nullDeviance'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (isObj(g.classification)) {
    const c = g.classification;
    out.classification = { categories: numbers(c.categories, `${at}.classification.categories`), counts: list(c.counts).map((row, k) => numbers(row, `${at}.classification.counts[${k}]`)), accuracy: readNum(c.accuracy, `${at}.classification.accuracy`), commonest: readNum(c.commonest, `${at}.classification.commonest`) };
  }
  if (isObj(g.proportionalOdds)) {
    const po = g.proportionalOdds;
    if (typeof po.unavailable === 'string') out.proportionalOdds = { unavailable: po.unavailable };
    else out.proportionalOdds = { all: readBrant(po.all, `${at}.proportionalOdds.all`), byPredictor: list(po.byPredictor).map((t, k) => ({ ...readBrant(t, `${at}.proportionalOdds.byPredictor[${k}]`), name: need(isObj(t) ? str(t.name) : undefined, `${at}.proportionalOdds.byPredictor[${k}].name`) })) };
  }
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_categories', 'too_many_categories', 'too_few_points', 'collinear', 'separation', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readOrdinalReply = (reply: unknown) =>
  readTestReply(
    reply,
    ['multiple_ordinal'] as const,
    (o): { level: number; dependent: string; predictors: string[] } => ({ level: need(num(o.level), 'options.level'), dependent: need(str(o.dependent), 'options.dependent'), predictors: strings(o.predictors) }),
    readResult,
  );
export type OrdinalReply = Extract<ReturnType<typeof readOrdinalReply>, { ok: true }>['reply'];
