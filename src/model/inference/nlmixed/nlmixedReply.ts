import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';

/** Reading the reply of R to a nonlinear mixed-effects model (protocol 1, procedure "nonlinear_mixed", scripts/plumber2.R, contract 93). */

interface NlMixedFixed {
  name: string;
  key: string;
  estimate: RNum;
  se: RNum;
  df: RNum;
  statistic: RNum;
  p: RNum;
  interval: RInterval;
}

interface NlMixedRandom {
  name: string;
  key: string;
  /** The SD of the parameter between subjects. */
  sd: RNum;
  /** An approximate interval of nlme (or NA with the reason). */
  interval: RInterval;
}

export interface NlMixedResult {
  n: number;
  subjects: number;
  dropped: number;
  fixed: NlMixedFixed[];
  random: NlMixedRandom[];
  /** The SD of the residual. */
  sigma?: RNum;
  logLik?: RNum;
  aic?: RNum;
  bic?: RNum;
  /** The nls fit to all the points with no subject effect, and the likelihood-ratio test that the random effects are needed. */
  pooled?: { logLik: RNum; aic: RNum; test: { statistic: RNum; df: number; p: RNum } };
  /** The parameters of each subject (the fixed effects plus its predicted random effects), by key. */
  subjectEstimates: Array<{ id: string; n: number; estimates: Record<string, RNum> }>;
  unavailable?: string;
  unavailableCode?: 'too_few_subjects' | 'too_few_points' | 'constant_x' | 'constant_y' | 'no_start' | 'error';
  warnings: string[];
  output: string;
}

const list = (v: unknown) => (Array.isArray(v) ? v : []);

function readResult(g: unknown, i: number): NlMixedResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: NlMixedResult = {
    n: need(num(g.n), `${at}.n`),
    subjects: need(num(g.subjects), `${at}.subjects`),
    dropped: num(g.dropped) ?? 0,
    fixed: list(g.fixed).map((f, k): NlMixedFixed => {
      const w = `${at}.fixed[${k}]`;
      if (!isObj(f)) throw new ShapeError(w);
      return { name: need(str(f.name), `${w}.name`), key: need(str(f.key), `${w}.key`), estimate: readNum(f.estimate, `${w}.estimate`), se: readNum(f.se, `${w}.se`), df: readNum(f.df, `${w}.df`), statistic: readNum(f.statistic, `${w}.statistic`), p: readNum(f.p, `${w}.p`), interval: readInterval(f.interval, `${w}.interval`) };
    }),
    random: list(g.random).map((x, k): NlMixedRandom => {
      const w = `${at}.random[${k}]`;
      if (!isObj(x)) throw new ShapeError(w);
      return { name: need(str(x.name), `${w}.name`), key: need(str(x.key), `${w}.key`), sd: readNum(x.sd, `${w}.sd`), interval: readInterval(x.interval, `${w}.interval`) };
    }),
    subjectEstimates: list(g.subjectEstimates).map((s, k) => {
      const w = `${at}.subjectEstimates[${k}]`;
      if (!isObj(s) || !isObj(s.estimates)) throw new ShapeError(w);
      return { id: need(str(s.id), `${w}.id`), n: need(num(s.n), `${w}.n`), estimates: Object.fromEntries(Object.entries(s.estimates).map(([key, v]) => [key, readNum(v, `${w}.estimates.${key}`)])) };
    }),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  for (const k of ['sigma', 'logLik', 'aic', 'bic'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (isObj(g.pooled) && isObj(g.pooled.test)) {
    const t = g.pooled.test;
    out.pooled = { logLik: readNum(g.pooled.logLik, `${at}.pooled.logLik`), aic: readNum(g.pooled.aic, `${at}.pooled.aic`), test: { statistic: readNum(t.statistic, `${at}.pooled.test.statistic`), df: need(num(t.df), `${at}.pooled.test.df`), p: readNum(t.p, `${at}.pooled.test.p`) } };
  }
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_subjects', 'too_few_points', 'constant_x', 'constant_y', 'no_start', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readNlMixedReply = (reply: unknown) =>
  readTestReply(
    reply,
    ['nonlinear_mixed'] as const,
    (o): { level: number; model: string; xScale: string; random: string[] } => ({ level: need(num(o.level), 'options.level'), model: need(str(o.model), 'options.model'), xScale: need(str(o.xScale), 'options.xScale'), random: strings(o.random) }),
    readResult,
  );
export type NlMixedReply = Extract<ReturnType<typeof readNlMixedReply>, { ok: true }>['reply'];
