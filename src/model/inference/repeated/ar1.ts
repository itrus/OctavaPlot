import { isObj } from '../../../util/isObj';
import { exact, n, pCell, pText, span } from '../report';
import { num, readInterval, readNum, ShapeError, str, type RInterval, type RNum } from '../rReply';

/**
 * The mixed model of repeated measures with AR(1) errors (contract 88, plan item 7.7): the conditions are visits one step apart, in the order of the
 * columns, and the errors of a subject are correlated as phi to the number of steps (nlme::gls, REML). Reading R's `ar1` part and what the sheet,
 * the Interpretation and the R script say of it.
 */

interface Ar1ModelRow {
  name: string;
  formula: string;
  parameters: number;
  logLik: RNum;
  aic: RNum;
  bic: RNum;
  deltaAic: RNum;
}

export interface Ar1Model {
  phi: RNum;
  phiInterval: RInterval;
  /** The SD of one error. */
  sigma: RNum;
  /** -2 times the REML log-likelihood. */
  reml: RNum;
  /** AR(1), compound symmetry and independent errors, all by REML with the same fixed effects (so the AIC and BIC compare). */
  models: Ar1ModelRow[];
  /** The likelihood-ratio test of phi = 0 (REML, chi-squared on 1 df). */
  phiTest?: { chiSquare: RNum; df: number; p: RNum };
}

export function readAr1(v: unknown, at: string): Ar1Model | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v) || !Array.isArray(v.models)) throw new ShapeError(at);
  return {
    phi: readNum(v.phi, `${at}.phi`),
    phiInterval: readInterval(v.phiInterval, `${at}.phiInterval`),
    sigma: readNum(v.sigma, `${at}.sigma`),
    reml: readNum(v.reml, `${at}.reml`),
    models: v.models.map((m, i): Ar1ModelRow => {
      const p = `${at}.models[${i}]`;
      if (!isObj(m)) throw new ShapeError(p);
      return { name: str(m.name) ?? '', formula: str(m.formula) ?? '', parameters: num(m.parameters) ?? 0, logLik: readNum(m.logLik, `${p}.logLik`), aic: readNum(m.aic, `${p}.aic`), bic: readNum(m.bic, `${p}.bic`), deltaAic: readNum(m.deltaAic, `${p}.deltaAic`) };
    }),
    ...(isObj(v.phiTest) ? { phiTest: { chiSquare: readNum(v.phiTest.chiSquare, `${at}.phiTest.chiSquare`), df: num(v.phiTest.df) ?? 1, p: readNum(v.phiTest.p, `${at}.phiTest.p`) } } : {}),
  };
}

/** The model's part of the sheet: the correlation with its interval, the SD of an error, and the AIC of the three correlation structures. */
export function ar1Rows(m: Ar1Model, level: number, precision: number): Array<{ key: string; label: string; value: string; exact?: string; indent?: boolean }> {
  const rows: Array<{ key: string; label: string; value: string; exact?: string; indent?: boolean }> = [
    { key: 'phi', label: 'AR(1) correlation of neighbouring conditions (phi)', value: n(m.phi, precision), exact: exact(m.phi) },
  ];
  if (Number.isFinite(m.phiInterval[0].value)) rows.push({ key: 'phici', label: `${Math.round(level * 100)}% CI (approximate)`, value: span(m.phiInterval, precision), indent: true });
  rows.push({ key: 'sig', label: 'SD of one error', value: n(m.sigma, precision), exact: exact(m.sigma) });
  for (const [i, x] of m.models.entries()) rows.push({ key: `aic${i}`, label: `AIC, ${x.name.toLowerCase()} (REML)`, value: n(x.aic, precision), exact: exact(x.aic) });
  if (m.phiTest) rows.push({ key: 'phit', label: 'Likelihood-ratio test of phi = 0, P value', value: pCell(m.phiTest.p.value), exact: exact(m.phiTest.p) });
  return rows;
}

/** The words of the Interpretation about the correlation and which structure fits best. */
export function ar1Words(m: Ar1Model, level: number, precision: number): string[] {
  const F = (v: number) => n({ value: v }, precision);
  const out: string[] = [];
  const ci = Number.isFinite(m.phiInterval[0].value) ? ` (approximate ${Math.round(level * 100)}% CI ${span(m.phiInterval, precision)})` : '';
  out.push(`The correlation of the errors of one subject between neighbouring conditions is phi = ${F(m.phi.value)}${ci}; the SD of one error is ${F(m.sigma.value)}.`);
  if (m.phiTest) out.push(`A likelihood-ratio test of phi = 0 (restricted likelihood, chi-squared(${m.phiTest.df}) = ${F(m.phiTest.chiSquare.value)}) gave ${pText(m.phiTest.p.value)}.`);
  const best = m.models.reduce((a, x) => (x.aic.value < a.aic.value ? x : a), m.models[0]);
  if (best) out.push(`By AIC (restricted likelihood, the same means) the best correlation structure is "${best.name}" (${F(best.aic.value)})${best.name === 'AR(1) errors' ? '' : `; AR(1) is ${F((m.models.find((x) => x.name === 'AR(1) errors')?.deltaAic.value ?? NaN) - best.deltaAic.value)} higher`}.`);
  return out;
}
