import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';
import { readCoefficient, type Coefficient } from '../regressionReply';

/** Reading the reply of R to a Cox regression with several predictors (protocol 1, procedure "multiple_cox", scripts/plumber2.R, contract 91). */

/** A predictor: the log hazard ratio for one unit (Wald z test and interval), the hazard ratio, the VIF and the likelihood-ratio test of leaving it out. */
export interface CoxCoefficient extends Coefficient {
  hazardRatio?: { value: RNum; interval: RInterval };
  vif?: RNum;
  lrTest?: { statistic: RNum; df: number; p: RNum };
}

interface ZphTest { statistic: RNum; df: number; p: RNum }

export interface CoxResult {
  /** The ID of the variable that holds the time. */
  id: string;
  n: number;
  incomplete: number;
  events: number;
  censored: number;
  ties?: string;
  coefficients: CoxCoefficient[];
  /** The tests of the whole model: likelihood ratio, Wald and score. */
  tests: Array<{ name: string; statistic: RNum; df: number; p: RNum }>;
  logLik?: RNum;
  nullLogLik?: RNum;
  aic?: RNum;
  concordance?: { value: RNum; se: RNum };
  /** The test of proportional hazards (Schoenfeld residuals) for all predictors and for each, or why it was not made. */
  proportionalHazards?: { all: ZphTest; byPredictor: Array<ZphTest & { name: string }> } | { unavailable: string };
  aliased: string[];
  unavailable?: string;
  unavailableCode?: 'bad_time' | 'bad_event' | 'no_events' | 'too_few_events' | 'collinear' | 'error';
  warnings: string[];
  output: string;
}

const list = (v: unknown) => (Array.isArray(v) ? v : []);
const readZph = (t: unknown, at: string): ZphTest => {
  if (!isObj(t)) throw new ShapeError(at);
  return { statistic: readNum(t.statistic, `${at}.statistic`), df: need(num(t.df), `${at}.df`), p: readNum(t.p, `${at}.p`) };
};

function readResult(g: unknown, i: number): CoxResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: CoxResult = {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    incomplete: num(g.incomplete) ?? 0,
    events: num(g.events) ?? 0,
    censored: num(g.censored) ?? 0,
    coefficients: list(g.coefficients).map((c, k): CoxCoefficient => {
      const where = `${at}.coefficients[${k}]`;
      const read: CoxCoefficient = readCoefficient(c, where);
      if (isObj(c)) {
        if (isObj(c.hazardRatio)) read.hazardRatio = { value: readNum(c.hazardRatio.value, `${where}.hazardRatio.value`), interval: readInterval(c.hazardRatio.interval, `${where}.hazardRatio.interval`) };
        if (c.vif !== undefined) read.vif = readNum(c.vif, `${where}.vif`);
        if (isObj(c.lrTest)) read.lrTest = readZph(c.lrTest, `${where}.lrTest`);
      }
      return read;
    }),
    tests: list(g.tests).map((t, k) => ({ name: need(isObj(t) ? str(t.name) : undefined, `${at}.tests[${k}].name`), ...readZph(t, `${at}.tests[${k}]`) })),
    aliased: strings(g.aliased),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  if (typeof g.ties === 'string') out.ties = g.ties;
  for (const k of ['logLik', 'nullLogLik', 'aic'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (isObj(g.concordance)) out.concordance = { value: readNum(g.concordance.value, `${at}.concordance.value`), se: readNum(g.concordance.se, `${at}.concordance.se`) };
  if (isObj(g.proportionalHazards)) {
    const ph = g.proportionalHazards;
    if (typeof ph.unavailable === 'string') out.proportionalHazards = { unavailable: ph.unavailable };
    else out.proportionalHazards = { all: readZph(ph.all, `${at}.proportionalHazards.all`), byPredictor: list(ph.byPredictor).map((t, k) => ({ ...readZph(t, `${at}.proportionalHazards.byPredictor[${k}]`), name: need(isObj(t) ? str(t.name) : undefined, `${at}.proportionalHazards.byPredictor[${k}].name`) })) };
  }
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['bad_time', 'bad_event', 'no_events', 'too_few_events', 'collinear', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readCoxReply = (reply: unknown) =>
  readTestReply(
    reply,
    ['multiple_cox'] as const,
    (o): { level: number; dependent: string; predictors: string[]; event: string } => ({ level: need(num(o.level), 'options.level'), dependent: need(str(o.dependent), 'options.dependent'), predictors: strings(o.predictors), event: need(str(o.event), 'options.event') }),
    readResult,
  );
export type CoxReply = Extract<ReturnType<typeof readCoxReply>, { ok: true }>['reply'];
