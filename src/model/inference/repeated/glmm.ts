import { isObj } from '../../../util/isObj';
import { decidingP, exact, n, pText, span } from '../report';
import { need, num, readInterval, readNum, ShapeError, str, type RInterval, type RNum } from '../rReply';
import type { PairResult } from '../pvalues/pairwise';

/**
 * The generalised mixed model of repeated measures (contract 92, plan item 7.9): a yes/no (0/1) outcome or a count of each subject under each
 * condition, with a random intercept for each subject (lme4::glmer, adaptive Gauss-Hermite quadrature). Reading R's `glmm` part and what the sheet,
 * the Interpretation and the R script say of it.
 */

export type GlmmFamily = 'binomial' | 'poisson';

interface GlmmMean {
  id: string;
  /** The log odds or the log rate of the condition, for a subject whose random intercept is 0. */
  estimate: RNum;
  se: RNum;
  /** The probability or the rate on the response scale, with its Wald interval from the link scale. */
  response: { value: RNum; interval: RInterval };
}

export interface Glmm {
  family: GlmmFamily;
  link: string;
  nAGQ: number;
  /** The SD of the subjects' random intercept on the link scale. */
  sdSubjects: RNum;
  singular: boolean;
  logLik: RNum;
  aic: RNum;
  bic: RNum;
  /** The median odds ratio (binomial) or rate ratio (Poisson) between two random subjects. */
  medianRatio: RNum;
  /** Binomial only: the intraclass correlation on the latent logistic scale. */
  icc?: RNum;
  means: GlmmMean[];
}

export function readGlmm(v: unknown, at: string): Glmm | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v) || !Array.isArray(v.means) || (v.family !== 'binomial' && v.family !== 'poisson')) throw new ShapeError(at);
  return {
    family: v.family,
    link: str(v.link) ?? '',
    nAGQ: num(v.nAGQ) ?? 1,
    sdSubjects: readNum(v.sdSubjects, `${at}.sdSubjects`),
    singular: v.singular === true,
    logLik: readNum(v.logLik, `${at}.logLik`),
    aic: readNum(v.aic, `${at}.aic`),
    bic: readNum(v.bic, `${at}.bic`),
    medianRatio: readNum(v.medianRatio, `${at}.medianRatio`),
    ...(v.icc === undefined ? {} : { icc: readNum(v.icc, `${at}.icc`) }),
    means: v.means.map((m, i): GlmmMean => {
      const p = `${at}.means[${i}]`;
      if (!isObj(m) || !isObj(m.response)) throw new ShapeError(p);
      return { id: need(str(m.id), `${p}.id`), estimate: readNum(m.estimate, `${p}.estimate`), se: readNum(m.se, `${p}.se`), response: { value: readNum(m.response.value, `${p}.response.value`), interval: readInterval(m.response.interval, `${p}.response.interval`) } };
    }),
  };
}

const ratioName = (f: GlmmFamily) => (f === 'binomial' ? 'odds ratio' : 'rate ratio');
const responseName = (f: GlmmFamily) => (f === 'binomial' ? 'probability' : 'rate');

/** The model's part of the sheet: the SD of the subjects, the median ratio, the ICC and the AIC. */
export function glmmRows(m: Glmm, precision: number): Array<{ key: string; label: string; value: string; exact?: string }> {
  return [
    { key: 'sds', label: `SD between subjects (${m.link} scale)`, value: n(m.sdSubjects, precision), exact: exact(m.sdSubjects) },
    { key: 'mor', label: `Median ${ratioName(m.family)} between two subjects`, value: n(m.medianRatio, precision), exact: exact(m.medianRatio) },
    ...(m.icc ? [{ key: 'icc', label: 'Intraclass correlation (latent scale)', value: n(m.icc, precision), exact: exact(m.icc) }] : []),
    { key: 'aic', label: 'AIC', value: n(m.aic, precision), exact: exact(m.aic) },
  ];
}

/** The estimate of a condition on the response scale as a sheet cell, "0.43 (0.22 to 0.66)". */
export const glmmResponseCell = (x: GlmmMean, precision: number): string => `${n(x.response.value, precision)} (${span(x.response.interval, precision)})`;
export const glmmResponseLabel = (m: Glmm, label: string, level: number): string => `${label}: ${responseName(m.family)} (${Math.round(level * 100)}% CI)`;

/** The ratio of a pair (second over first) with its interval, from the difference on the link scale. */
function glmmPairRatio(p: PairResult): { value: number; interval: [number, number] } | undefined {
  if (!p.estimate || !p.interval) return undefined;
  return { value: Math.exp(p.estimate.value), interval: [Math.exp(p.interval[0].value), Math.exp(p.interval[1].value)] };
}

/** The words of the Interpretation about the subjects' variation, and a sentence for each pair. */
export function glmmWords(m: Glmm, pairs: readonly PairResult[], labels: Record<string, string>, level: number, precision: number): string[] {
  const F = (v: number) => n({ value: v }, precision);
  const out: string[] = [];
  const pc = Math.round(level * 100);
  out.push(`The SD of the subjects' random intercept is ${F(m.sdSubjects.value)} on the ${m.link} scale: the median ${ratioName(m.family)} between two randomly chosen subjects is ${F(m.medianRatio.value)}${m.icc ? `, and ${F(100 * m.icc.value)}% of the variance (on the latent logistic scale) lies between subjects` : ''}.`);
  for (const x of m.means) out.push(`${labels[x.id] ?? x.id}: ${responseName(m.family)} ${F(x.response.value.value)} (${pc}% CI ${span(x.response.interval, precision)}) for a subject with a random intercept of 0.`);
  for (const p of pairs) {
    const pv = decidingP(p.p);
    const ratio = glmmPairRatio(p);
    const x = labels[p.b] ?? p.b;
    const y = labels[p.a] ?? p.a;
    out.push(pv && ratio ? `${x} against ${y}: ${ratioName(m.family)} ${F(ratio.value)} (${pc}% CI ${F(ratio.interval[0])} to ${F(ratio.interval[1])}), z = ${F(p.statistic?.value ?? NaN)}, ${pText(pv.value)} (Holm-adjusted).` : `${x} against ${y}: no test, because ${p.unavailable ?? 'R gave no result'}.`);
  }
  return out;
}
