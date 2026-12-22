import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';
import { readCoefficient, type Coefficient } from '../regressionReply';

/** Reading the reply of R to a simple logistic regression (protocol 1, procedure "logistic", scripts/plumber2.R), on the readers of rReply.ts and regressionReply.ts. */

/** The X at a probability of an event, with its standard error and interval (delta method). */
interface XAt {
  probability: number;
  value: RNum;
  se: RNum;
  interval: RInterval;
}

export interface LogisticResult {
  id: string;
  n: number;
  /** The points with Y = 1 and with Y = 0 (absent when a Y is neither). */
  events?: number;
  nonEvents?: number;
  df?: number;
  /** The intercept and the slope; the statistic is Wald's z. */
  coefficients: Coefficient[];
  /** How the intervals of the coefficients and of the odds ratio were made: profile likelihood, or Wald when the profile failed. */
  intervalMethod?: 'profile' | 'wald';
  oddsRatio?: { value: RNum; interval: RInterval };
  xAt: XAt[];
  likelihoodRatio?: { statistic: RNum; df: number; p: RNum };
  tjur?: RNum;
  /** Firth's fit (contract 67): the penalised log-likelihood, and whether the ordinary fit has no maximum because an X separates the 0s and 1s. Then the statistic of a coefficient is its penalised likelihood-ratio chi-squared, and there is no AIC or deviance. */
  firth?: boolean;
  separated?: boolean;
  penalisedLogLik?: RNum;
  aic?: RNum;
  deviance?: RNum;
  nullDeviance?: RNum;
  unavailable?: string;
  unavailableCode?: 'too_few_points' | 'not_binary' | 'constant_y' | 'constant_x' | 'separation' | 'error';
  warnings: string[];
  output: string;
}

function readResult(g: unknown, i: number): LogisticResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const out: LogisticResult = {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    coefficients: list(g.coefficients).map((c, k) => readCoefficient(c, `${at}.coefficients[${k}]`)),
    xAt: list(g.xAt).map((x, k) => {
      if (!isObj(x)) throw new ShapeError(`${at}.xAt[${k}]`);
      return { probability: need(num(x.probability), `${at}.xAt[${k}].probability`), value: readNum(x.value, `${at}.xAt[${k}].value`), se: readNum(x.se, `${at}.xAt[${k}].se`), interval: readInterval(x.interval, `${at}.xAt[${k}].interval`) };
    }),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  if (g.firth === true) out.firth = true;
  if (typeof g.separated === 'boolean') out.separated = g.separated;
  if (g.penalisedLogLik !== undefined) out.penalisedLogLik = readNum(g.penalisedLogLik, `${at}.penalisedLogLik`);
  if (typeof g.events === 'number') out.events = g.events;
  if (typeof g.nonEvents === 'number') out.nonEvents = g.nonEvents;
  if (typeof g.df === 'number') out.df = g.df;
  if (g.intervalMethod === 'profile' || g.intervalMethod === 'wald') out.intervalMethod = g.intervalMethod;
  if (isObj(g.oddsRatio)) out.oddsRatio = { value: readNum(g.oddsRatio.value, `${at}.oddsRatio.value`), interval: readInterval(g.oddsRatio.interval, `${at}.oddsRatio.interval`) };
  if (isObj(g.likelihoodRatio)) out.likelihoodRatio = { statistic: readNum(g.likelihoodRatio.statistic, `${at}.likelihoodRatio.statistic`), df: need(num(g.likelihoodRatio.df), `${at}.likelihoodRatio.df`), p: readNum(g.likelihoodRatio.p, `${at}.likelihoodRatio.p`) };
  for (const k of ['tjur', 'aic', 'deviance', 'nullDeviance'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_points', 'not_binary', 'constant_y', 'constant_x', 'separation', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readLogisticReply = (reply: unknown) =>
  readTestReply(reply, ['logistic'] as const, (o): { level: number; xAt?: number; firth?: boolean } => ({ level: need(num(o.level), 'options.level'), ...(num(o.xAt) !== undefined ? { xAt: num(o.xAt) } : {}), ...(o.firth === true ? { firth: true } : {}) }), readResult);
export type LogisticReply = Extract<ReturnType<typeof readLogisticReply>, { ok: true }>['reply'];
