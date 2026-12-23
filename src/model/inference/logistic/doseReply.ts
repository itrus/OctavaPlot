import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';
import { readCoefficient, type Coefficient } from '../regressionReply';

/** Reading the reply of R to a dose-response of proportions (protocol 1, procedure "dose_proportion", scripts/plumber2.R). */

/** One dose: the responders out of n, the rate and its exact (Clopper-Pearson) interval. */
interface DoseGroup {
  x: number;
  n: number;
  responders: number;
  rate: number;
  interval: [number, number];
}

/** The dose at a response, with its standard error (delta method) and two intervals: Fieller's (absent when unbounded) and the delta-method interval. */
interface DoseAt {
  probability: number;
  value: RNum;
  se: RNum;
  interval: RInterval;
  intervalDelta: RInterval;
}

interface DoseTest {
  statistic: RNum;
  df: number;
  /** The second degrees of freedom of an F test (a quasi-binomial fit); absent for a chi-squared test. */
  df2?: number;
  p: RNum;
}

export interface DoseResult {
  id: string;
  /** The groups used, and the rows left out for a missing value. */
  n: number;
  incomplete: number;
  link: 'logit' | 'probit' | 'cloglog';
  /** A quasi-binomial fit: t tests, an F test of the slope, no AIC. */
  quasi?: true;
  responders?: number;
  total?: number;
  df?: number;
  groups: DoseGroup[];
  /** The intercept and the slope; the statistic is Wald's z. */
  coefficients: Coefficient[];
  intervalMethod?: 'profile' | 'wald';
  ed: DoseAt[];
  likelihoodRatio?: DoseTest;
  goodnessOfFit?: DoseTest;
  pearson?: DoseTest;
  dispersion?: RNum;
  devianceExplained?: RNum;
  aic?: RNum;
  deviance?: RNum;
  nullDeviance?: RNum;
  curve?: { x: number[]; p: number[]; lower: number[]; upper: number[] };
  unavailable?: string;
  unavailableCode?: 'not_counts' | 'too_few_points' | 'constant_x' | 'constant_y' | 'separation' | 'error';
  warnings: string[];
  output: string;
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const numbers = (v: unknown): number[] => list(v).map((x) => num(x) ?? Number.NaN);

function readTest(v: unknown, at: string): DoseTest {
  if (!isObj(v)) throw new ShapeError(at);
  return { statistic: readNum(v.statistic, `${at}.statistic`), df: need(num(v.df), `${at}.df`), ...(typeof v.df2 === 'number' ? { df2: v.df2 } : {}), p: readNum(v.p, `${at}.p`) };
}

function readResult(g: unknown, i: number): DoseResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const link = g.link === 'probit' || g.link === 'cloglog' ? g.link : 'logit';
  const out: DoseResult = {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    incomplete: num(g.incomplete) ?? 0,
    link,
    groups: list(g.groups).map((x, k): DoseGroup => {
      if (!isObj(x)) throw new ShapeError(`${at}.groups[${k}]`);
      const ci = numbers(x.interval);
      if (ci.length !== 2) throw new ShapeError(`${at}.groups[${k}].interval`);
      return { x: need(num(x.x), `${at}.groups[${k}].x`), n: need(num(x.n), `${at}.groups[${k}].n`), responders: need(num(x.responders), `${at}.groups[${k}].responders`), rate: need(num(x.rate), `${at}.groups[${k}].rate`), interval: [ci[0], ci[1]] };
    }),
    coefficients: list(g.coefficients).map((c, k) => readCoefficient(c, `${at}.coefficients[${k}]`)),
    ed: list(g.ed).map((x, k): DoseAt => {
      if (!isObj(x)) throw new ShapeError(`${at}.ed[${k}]`);
      return { probability: need(num(x.probability), `${at}.ed[${k}].probability`), value: readNum(x.value, `${at}.ed[${k}].value`), se: readNum(x.se, `${at}.ed[${k}].se`), interval: readInterval(x.interval, `${at}.ed[${k}].interval`), intervalDelta: readInterval(x.intervalDelta, `${at}.ed[${k}].intervalDelta`) };
    }),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  for (const k of ['responders', 'total', 'df'] as const) if (typeof g[k] === 'number') out[k] = g[k];
  if (g.quasi === true) out.quasi = true;
  if (g.intervalMethod === 'profile' || g.intervalMethod === 'wald') out.intervalMethod = g.intervalMethod;
  if (g.likelihoodRatio !== undefined) out.likelihoodRatio = readTest(g.likelihoodRatio, `${at}.likelihoodRatio`);
  if (g.goodnessOfFit !== undefined) out.goodnessOfFit = readTest(g.goodnessOfFit, `${at}.goodnessOfFit`);
  if (g.pearson !== undefined) out.pearson = readTest(g.pearson, `${at}.pearson`);
  for (const k of ['dispersion', 'devianceExplained', 'aic', 'deviance', 'nullDeviance'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (isObj(g.curve)) out.curve = { x: numbers(g.curve.x), p: numbers(g.curve.p), lower: numbers(g.curve.lower), upper: numbers(g.curve.upper) };
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['not_counts', 'too_few_points', 'constant_x', 'constant_y', 'separation', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readDoseReply = (reply: unknown) =>
  readTestReply(
    reply,
    ['dose_proportion'] as const,
    (o): { level: number; link: 'logit' | 'probit' | 'cloglog'; xAt?: number; quasi?: true } => ({ level: need(num(o.level), 'options.level'), link: o.link === 'probit' || o.link === 'cloglog' ? o.link : 'logit', ...(num(o.xAt) !== undefined ? { xAt: num(o.xAt) } : {}), ...(o.quasi === true ? { quasi: true as const } : {}) }),
    readResult,
  );
export type DoseReply = Extract<ReturnType<typeof readDoseReply>, { ok: true }>['reply'];
