import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';
import { readCoefficient, type Coefficient } from '../regressionReply';

/** Reading the reply of R to a multinomial regression (protocol 1, procedure "multiple_multinomial", scripts/plumber2.R, contract 64). */

/** A coefficient of the log odds of a category against the reference; a predictor's has its relative risk ratio (exp of the coefficient and of its interval). */
export interface MultinomialCoefficient extends Coefficient {
  relativeRisk?: { value: RNum; interval: RInterval };
}

export interface MultinomialResult {
  /** The ID of the variable explained. */
  id: string;
  n: number;
  incomplete: number;
  /** The different values of the variable explained (the categories) with the rows of each. */
  categories: Array<{ value: number; n: number }>;
  /** The value taken as the reference category. */
  reference?: number;
  /** One for each category but the reference. */
  models: Array<{ value: number; coefficients: MultinomialCoefficient[] }>;
  /** The likelihood-ratio test of leaving each predictor out (all categories together). */
  predictors: Array<{ name: string; vif?: RNum; lrTest: { statistic: RNum; df: number; p: RNum } }>;
  likelihoodRatio?: { statistic: RNum; df: number; p: RNum };
  mcFadden?: RNum;
  aic?: RNum;
  deviance?: RNum;
  nullDeviance?: RNum;
  /** Rows observed (the first index) against the category predicted, in the order of `categories`, the reference first. */
  classification?: { categories: number[]; counts: number[][]; accuracy: RNum; commonest: RNum };
  aliased: string[];
  unavailable?: string;
  unavailableCode?: 'too_few_categories' | 'too_many_categories' | 'bad_reference' | 'too_few_points' | 'collinear' | 'separation' | 'error';
  warnings: string[];
  output: string;
}

const list = (v: unknown) => (Array.isArray(v) ? v : []);
const numbers = (v: unknown, at: string) => list(v).map((x, i) => need(num(x), `${at}[${i}]`));

function readResult(g: unknown, i: number): MultinomialResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: MultinomialResult = {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    incomplete: num(g.incomplete) ?? 0,
    categories: list(g.categories).map((c, k) => {
      if (!isObj(c)) throw new ShapeError(`${at}.categories[${k}]`);
      return { value: need(num(c.value), `${at}.categories[${k}].value`), n: need(num(c.n), `${at}.categories[${k}].n`) };
    }),
    models: list(g.models).map((m, k) => {
      const where = `${at}.models[${k}]`;
      if (!isObj(m)) throw new ShapeError(where);
      return {
        value: need(num(m.value), `${where}.value`),
        coefficients: list(m.coefficients).map((c, j): MultinomialCoefficient => {
          const read: MultinomialCoefficient = readCoefficient(c, `${where}.coefficients[${j}]`);
          if (isObj(c) && isObj(c.relativeRisk)) read.relativeRisk = { value: readNum(c.relativeRisk.value, `${where}.coefficients[${j}].relativeRisk.value`), interval: readInterval(c.relativeRisk.interval, `${where}.coefficients[${j}].relativeRisk.interval`) };
          return read;
        }),
      };
    }),
    predictors: list(g.predictors).map((p, k) => {
      const where = `${at}.predictors[${k}]`;
      if (!isObj(p) || !isObj(p.lrTest)) throw new ShapeError(where);
      return {
        name: need(str(p.name), `${where}.name`),
        ...(p.vif !== undefined ? { vif: readNum(p.vif, `${where}.vif`) } : {}),
        lrTest: { statistic: readNum(p.lrTest.statistic, `${where}.lrTest.statistic`), df: need(num(p.lrTest.df), `${where}.lrTest.df`), p: readNum(p.lrTest.p, `${where}.lrTest.p`) },
      };
    }),
    aliased: strings(g.aliased),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  if (typeof g.reference === 'number') out.reference = g.reference;
  if (isObj(g.likelihoodRatio)) out.likelihoodRatio = { statistic: readNum(g.likelihoodRatio.statistic, `${at}.likelihoodRatio.statistic`), df: need(num(g.likelihoodRatio.df), `${at}.likelihoodRatio.df`), p: readNum(g.likelihoodRatio.p, `${at}.likelihoodRatio.p`) };
  for (const k of ['mcFadden', 'aic', 'deviance', 'nullDeviance'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (isObj(g.classification)) {
    const c = g.classification;
    out.classification = { categories: numbers(c.categories, `${at}.classification.categories`), counts: list(c.counts).map((row, k) => numbers(row, `${at}.classification.counts[${k}]`)), accuracy: readNum(c.accuracy, `${at}.classification.accuracy`), commonest: readNum(c.commonest, `${at}.classification.commonest`) };
  }
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_categories', 'too_many_categories', 'bad_reference', 'too_few_points', 'collinear', 'separation', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readMultinomialReply = (reply: unknown) =>
  readTestReply(
    reply,
    ['multiple_multinomial'] as const,
    (o): { level: number; dependent: string; predictors: string[]; reference?: number } => ({ level: need(num(o.level), 'options.level'), dependent: need(str(o.dependent), 'options.dependent'), predictors: strings(o.predictors), ...(num(o.reference) !== undefined ? { reference: num(o.reference) } : {}) }),
    readResult,
  );
export type MultinomialReply = Extract<ReturnType<typeof readMultinomialReply>, { ok: true }>['reply'];
