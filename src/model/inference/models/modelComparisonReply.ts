import { isObj } from '../../../util/isObj';
import { need, num, readNum, ShapeError, str, type RNum } from '../rReply';

/**
 * Reading the comparison of two models of the same data that R sends with a linear or nonlinear regression when the analysis names a second model
 * (`modelComparison`, contract 41, scripts/plumber2.R). The first model is the one fitted and reported; the second is `compareWith`.
 */

/** One model of the comparison: its least-squares fit and its information criteria (K = parameters + 1, sigma counted, as stats::logLik). */
interface ComparedModel {
  label: string;
  parameters: number;
  df: number;
  sumSq: RNum;
  logLik: RNum;
  aic: RNum;
  /** Not a number when n − K − 1 is not above 0 (the weights then come from AIC). */
  aicc: RNum;
  bic: RNum;
  /** The Akaike weight: the chance that this model is the better of the two, by `criterion`. */
  weight: RNum;
}

/** The extra sum-of-squares F test of the model that is a special case of the other, or why it was not made. */
interface NestedTest {
  df1?: number;
  df2?: number;
  statistic?: RNum;
  p?: RNum;
  unavailable?: string;
}

export interface ModelComparison {
  /** The model fitted, then the one compared with it. */
  models: [ComparedModel, ComparedModel];
  /** What the Akaike weights come from: AICc, or AIC when a model has too few points for AICc. */
  criterion: 'AICc' | 'AIC';
  /** The weight of the better model by the criterion over that of the other. */
  evidenceRatio: RNum;
  /** The model with the smaller criterion (0 or 1). */
  better: 0 | 1;
  /** The model the data support (0 or 1): by the F test when one model is a special case of the other, otherwise by the criterion. */
  preferred: 0 | 1;
  by: 'F test' | 'AICc' | 'AIC';
  /** The significance level of the F test. */
  alpha: number;
  /** The model that is a special case of the other (0 or 1); absent when neither is. */
  simpler?: 0 | 1;
  fTest?: NestedTest;
}

/** A comparison, or why there is none (the second model could not be fitted, or was fitted to other points). */
export type ModelComparisonResult = ModelComparison | { unavailable: string };

export const comparisonMade = (c: ModelComparisonResult | undefined): c is ModelComparison => c !== undefined && !('unavailable' in c);

const index = (v: unknown, at: string): 0 | 1 => {
  if (v === 0 || v === 1) return v;
  throw new ShapeError(at);
};

function readModel(m: unknown, at: string): ComparedModel {
  if (!isObj(m)) throw new ShapeError(at);
  return {
    label: need(str(m.label), `${at}.label`),
    parameters: need(num(m.parameters), `${at}.parameters`),
    df: need(num(m.df), `${at}.df`),
    sumSq: readNum(m.sumSq, `${at}.sumSq`),
    logLik: readNum(m.logLik, `${at}.logLik`),
    aic: readNum(m.aic, `${at}.aic`),
    aicc: readNum(m.aicc, `${at}.aicc`),
    bic: readNum(m.bic, `${at}.bic`),
    weight: readNum(m.weight, `${at}.weight`),
  };
}

/** The comparison of a result, or undefined when it has none (no second model asked for, or a result from before contract 41). */
export function readModelComparison(v: unknown, at: string): ModelComparisonResult | undefined {
  if (v === undefined || v === null) return undefined;
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  if (!Array.isArray(v.models) || v.models.length !== 2) throw new ShapeError(`${at}.models`);
  const criterion = v.criterion === 'AIC' ? 'AIC' : 'AICc';
  const by = v.by === 'F test' || v.by === 'AIC' ? v.by : 'AICc';
  const out: ModelComparison = {
    models: [readModel(v.models[0], `${at}.models[0]`), readModel(v.models[1], `${at}.models[1]`)],
    criterion,
    evidenceRatio: readNum(v.evidenceRatio, `${at}.evidenceRatio`),
    better: index(v.better, `${at}.better`),
    preferred: index(v.preferred, `${at}.preferred`),
    by,
    alpha: num(v.alpha) ?? 0.05,
  };
  if (v.simpler !== undefined) out.simpler = index(v.simpler, `${at}.simpler`);
  if (isObj(v.fTest)) {
    const f = v.fTest;
    out.fTest = typeof f.unavailable === 'string'
      ? { unavailable: f.unavailable }
      : { df1: need(num(f.df1), `${at}.fTest.df1`), df2: need(num(f.df2), `${at}.fTest.df2`), statistic: readNum(f.statistic, `${at}.fTest.statistic`), p: readNum(f.p, `${at}.fTest.p`) };
  }
  return out;
}
