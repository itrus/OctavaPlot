import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';
import { readCoefficient, type Coefficient } from '../regressionReply';

/** Reading the reply of R to a Poisson regression (protocol 1, procedure "multiple_poisson", scripts/plumber2.R, contract 61). */

/** A coefficient of the log rate; a predictor's has its variance inflation factor, its rate ratio and the likelihood-ratio test of leaving it out. */
export interface PoissonCoefficient extends Coefficient {
  vif?: RNum;
  rateRatio?: { value: RNum; interval: RInterval };
  lrTest?: { statistic: RNum; df: number; p: RNum; test: 'chisq' | 'F'; dfResidual?: number };
}

export type PoissonFamily = 'poisson' | 'quasipoisson' | 'negbin' | 'gamma';

export interface MultiplePoissonResult {
  /** The ID of the variable explained (a count). */
  id: string;
  n: number;
  incomplete: number;
  /** The sum of the counts, and their mean. */
  total?: number;
  meanCount?: RNum;
  df?: number;
  coefficients: PoissonCoefficient[];
  intervalMethod?: 'profile' | 'wald';
  likelihoodRatio?: { statistic: RNum; df: number; p: RNum; test: 'chisq' | 'F'; dfResidual?: number };
  mcFadden?: RNum;
  aic?: RNum;
  deviance?: RNum;
  nullDeviance?: RNum;
  /** The residual deviance against chi-squared on the residual df: a small P says the model does not fit. */
  goodnessOfFit?: { statistic: RNum; df: number; p: RNum };
  /** Pearson chi-squared over the residual df: well above 1 is more variation than Poisson allows. */
  dispersion?: RNum;
  /** Since contract 62: the model (poisson when absent), whether the coefficients are tested by z or by t (on df), the regression test of the dispersion from the Poisson fit (a one-sided P for more than Poisson), and for the negative binomial theta, its SE and the test against Poisson. */
  family: PoissonFamily;
  testKind: 'z' | 't';
  dispersionTest?: { alpha: RNum; se: RNum; statistic: RNum; df: number; p: RNum };
  /** Gamma regression: 1 - deviance / null deviance. */
  devianceExplained?: RNum;
  theta?: RNum;
  thetaSe?: RNum;
  poissonVsNegbin?: { statistic: RNum; p: RNum };
  aliased: string[];
  unavailable?: string;
  unavailableCode?: 'too_few_points' | 'not_count' | 'bad_offset' | 'constant_y' | 'collinear' | 'nonpositive_y' | 'error';
  warnings: string[];
  output: string;
}

const readTest = (t: unknown, at: string) => {
  if (!isObj(t)) throw new ShapeError(at);
  const dfResidual = num(t.dfResidual);
  return { statistic: readNum(t.statistic, `${at}.statistic`), df: need(num(t.df), `${at}.df`), p: readNum(t.p, `${at}.p`), test: t.test === 'F' ? ('F' as const) : ('chisq' as const), ...(dfResidual !== undefined ? { dfResidual } : {}) };
};

function readResult(g: unknown, i: number): MultiplePoissonResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const out: MultiplePoissonResult = {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    incomplete: num(g.incomplete) ?? 0,
    coefficients: list(g.coefficients).map((c, k): PoissonCoefficient => {
      const where = `${at}.coefficients[${k}]`;
      const read: PoissonCoefficient = readCoefficient(c, where);
      if (isObj(c)) {
        if (c.vif !== undefined) read.vif = readNum(c.vif, `${where}.vif`);
        if (isObj(c.rateRatio)) read.rateRatio = { value: readNum(c.rateRatio.value, `${where}.rateRatio.value`), interval: readInterval(c.rateRatio.interval, `${where}.rateRatio.interval`) };
        if (c.lrTest !== undefined) read.lrTest = readTest(c.lrTest, `${where}.lrTest`);
      }
      return read;
    }),
    family: g.family === 'quasipoisson' || g.family === 'negbin' || g.family === 'gamma' ? g.family : 'poisson',
    testKind: g.testKind === 't' ? 't' : 'z',
    aliased: strings(g.aliased),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  for (const k of ['total', 'df'] as const) if (typeof g[k] === 'number') out[k] = g[k];
  if (g.intervalMethod === 'profile' || g.intervalMethod === 'wald') out.intervalMethod = g.intervalMethod;
  if (g.likelihoodRatio !== undefined) out.likelihoodRatio = readTest(g.likelihoodRatio, `${at}.likelihoodRatio`);
  if (g.goodnessOfFit !== undefined) out.goodnessOfFit = readTest(g.goodnessOfFit, `${at}.goodnessOfFit`);
  for (const k of ['meanCount', 'mcFadden', 'aic', 'deviance', 'nullDeviance', 'dispersion', 'devianceExplained'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (isObj(g.dispersionTest)) {
    const t = g.dispersionTest;
    out.dispersionTest = { alpha: readNum(t.alpha, `${at}.dispersionTest.alpha`), se: readNum(t.se, `${at}.dispersionTest.se`), statistic: readNum(t.statistic, `${at}.dispersionTest.statistic`), df: need(num(t.df), `${at}.dispersionTest.df`), p: readNum(t.p, `${at}.dispersionTest.p`) };
  }
  for (const k of ['theta', 'thetaSe'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (isObj(g.poissonVsNegbin)) out.poissonVsNegbin = { statistic: readNum(g.poissonVsNegbin.statistic, `${at}.poissonVsNegbin.statistic`), p: readNum(g.poissonVsNegbin.p, `${at}.poissonVsNegbin.p`) };
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_points', 'not_count', 'bad_offset', 'constant_y', 'collinear', 'nonpositive_y', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readMultiplePoissonReply = (reply: unknown) =>
  readTestReply(
    reply,
    ['multiple_poisson', 'multiple_gamma'] as const,
    (o): { level: number; dependent: string; predictors: string[]; offset?: string; family: PoissonFamily } => ({ level: need(num(o.level), 'options.level'), dependent: need(str(o.dependent), 'options.dependent'), predictors: strings(o.predictors), family: o.family === 'quasipoisson' || o.family === 'negbin' || o.family === 'gamma' ? o.family : 'poisson', ...(str(o.offset) !== undefined ? { offset: str(o.offset) } : {}) }),
    readResult,
  );
export type MultiplePoissonReply = Extract<ReturnType<typeof readMultiplePoissonReply>, { ok: true }>['reply'];
