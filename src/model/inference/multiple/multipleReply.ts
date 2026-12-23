import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';
import { readCoefficient, type Coefficient } from '../regressionReply';
import { readDiagnostics, type FitDiagnostics } from '../diagnostics/diagnosticsReply';

/** Reading the reply of R to a multiple linear regression (protocol 1, procedure "multiple_lm", scripts/plumber2.R), on the readers of rReply.ts and regressionReply.ts. */

/** A coefficient (its name is "Intercept" or the ID of the predictor) with the variance inflation factor of a predictor. */
export interface MultipleCoefficient extends Coefficient {
  vif?: RNum;
  /** Since contract 58, for a predictor of a fit with an intercept: the standardised coefficient (b sd(x) / sd(y)) with its standard error and interval, the partial correlation and the semipartial correlation. */
  beta?: RNum;
  betaSe?: RNum;
  betaInterval?: RInterval;
  partial?: RNum;
  semipartial?: RNum;
}

export interface MultipleResult {
  /** The ID of the variable explained. */
  id: string;
  /** The complete rows used, and the rows left out because a variable used had no value. */
  n: number;
  incomplete: number;
  df?: number;
  coefficients: MultipleCoefficient[];
  rSquared?: RNum;
  adjustedRSquared?: RNum;
  sigma?: RNum;
  fTest?: { statistic: RNum; df1: number; df2: number; p: RNum };
  /** The predictors that are constant or a combination of the others (the fit is refused). */
  /** The checks of the fit (contract 36); absent in a result kept from before. */
  diagnostics?: FitDiagnostics;
  aliased: string[];
  unavailable?: string;
  unavailableCode?: 'too_few_points' | 'constant_y' | 'collinear' | 'error';
  warnings: string[];
  output: string;
}

function readResult(g: unknown, i: number): MultipleResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const out: MultipleResult = {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    incomplete: num(g.incomplete) ?? 0,
    coefficients: list(g.coefficients).map((c, k): MultipleCoefficient => {
      const read: MultipleCoefficient = readCoefficient(c, `${at}.coefficients[${k}]`);
      if (isObj(c) && c.vif !== undefined) read.vif = readNum(c.vif, `${at}.coefficients[${k}].vif`);
      if (isObj(c)) {
        const where = `${at}.coefficients[${k}]`;
        if (c.beta !== undefined) read.beta = readNum(c.beta, `${where}.beta`);
        if (c.betaSe !== undefined) read.betaSe = readNum(c.betaSe, `${where}.betaSe`);
        if (c.betaInterval !== undefined) read.betaInterval = readInterval(c.betaInterval, `${where}.betaInterval`);
        if (c.partial !== undefined) read.partial = readNum(c.partial, `${where}.partial`);
        if (c.semipartial !== undefined) read.semipartial = readNum(c.semipartial, `${where}.semipartial`);
      }
      return read;
    }),
    aliased: strings(g.aliased),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  if (typeof g.df === 'number') out.df = g.df;
  for (const k of ['rSquared', 'adjustedRSquared', 'sigma'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (isObj(g.fTest)) out.fTest = { statistic: readNum(g.fTest.statistic, `${at}.fTest.statistic`), df1: need(num(g.fTest.df1), `${at}.fTest.df1`), df2: need(num(g.fTest.df2), `${at}.fTest.df2`), p: readNum(g.fTest.p, `${at}.fTest.p`) };
  const diagnostics = readDiagnostics(g.diagnostics, `${at}.diagnostics`);
  if (diagnostics) out.diagnostics = diagnostics;
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_points', 'constant_y', 'collinear', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readMultipleReply = (reply: unknown) =>
  readTestReply(
    reply,
    ['multiple_lm'] as const,
    (o): { level: number; dependent: string; predictors: string[]; origin?: true; power?: number; interactions?: true } => ({
      level: need(num(o.level), 'options.level'), dependent: need(str(o.dependent), 'options.dependent'), predictors: strings(o.predictors),
      ...(o.origin === true ? { origin: true as const } : {}), ...(typeof o.power === 'number' && o.power !== 1 ? { power: o.power } : {}), ...(o.interactions === true ? { interactions: true as const } : {}),
    }),
    readResult,
  );
export type MultipleReply = Extract<ReturnType<typeof readMultipleReply>, { ok: true }>['reply'];
