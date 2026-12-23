import { isObj } from '../../../util/isObj';
import type { Sheet } from '../../project/resultSheet';
import { exact, n, pCell, PRECISION_DEFAULT, pText } from '../report';
import { num, readNum, ShapeError, str, type RNum } from '../rReply';

/** The comparison of mixed models (contract 85, plan item 7.3): the model and the same without the conditions and without the subject effect, by maximum likelihood, with AIC, BIC and the likelihood-ratio test of each term. */
interface MixedModelRow {
  name: string;
  formula: string;
  parameters: number;
  logLik: RNum;
  aic: RNum;
  bic: RNum;
  deltaAic: RNum;
}

interface MixedTest {
  term: 'conditions' | 'subjects';
  against: string;
  chiSquare: RNum;
  df: number;
  p: RNum;
  /** The null value of the term (a variance of 0) is on the edge of the parameter space: p is half the chi-squared tail. */
  boundary: boolean;
}

export interface MixedComparison {
  values?: number;
  models: MixedModelRow[];
  tests: MixedTest[];
  unavailable?: string;
}

export function readMixedComparison(v: unknown, at: string): MixedComparison | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw new ShapeError(at);
  const why = str(v.unavailable);
  if (why !== undefined) return { models: [], tests: [], unavailable: why };
  if (!Array.isArray(v.models) || !Array.isArray(v.tests)) throw new ShapeError(`${at}.models`);
  return {
    ...(num(v.values) !== undefined ? { values: num(v.values) } : {}),
    models: v.models.map((m, i): MixedModelRow => {
      const p = `${at}.models[${i}]`;
      if (!isObj(m)) throw new ShapeError(p);
      return { name: str(m.name) ?? '', formula: str(m.formula) ?? '', parameters: num(m.parameters) ?? 0, logLik: readNum(m.logLik, `${p}.logLik`), aic: readNum(m.aic, `${p}.aic`), bic: readNum(m.bic, `${p}.bic`), deltaAic: readNum(m.deltaAic, `${p}.deltaAic`) };
    }),
    tests: v.tests.map((t, i): MixedTest => {
      const p = `${at}.tests[${i}]`;
      if (!isObj(t)) throw new ShapeError(p);
      return { term: t.term === 'subjects' ? 'subjects' : 'conditions', against: str(t.against) ?? '', chiSquare: readNum(t.chiSquare, `${p}.chiSquare`), df: num(t.df) ?? 0, p: readNum(t.p, `${p}.p`), boundary: t.boundary === true };
    }),
  };
}

/** The three models and the two tests as a table (a tab of the results): a column of numbers for each model. */
export function mixedComparisonTables(c: MixedComparison | undefined, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  if (c === undefined || c.unavailable !== undefined || c.models.length === 0) return [];
  const line = (key: string, label: string, f: (m: MixedModelRow) => string, ex: (m: MixedModelRow) => string = f) => ({ key, label, cells: c.models.map(f), exact: c.models.map(ex) });
  const test = (m: MixedModelRow, i: number): MixedTest | undefined => (i === 0 ? undefined : c.tests.find((t) => t.against === m.name));
  const sheet: Sheet = {
    corner: 'Comparison of mixed models (maximum likelihood)',
    columns: c.models.map((m, i) => ({ id: `m${i}`, label: m.name })),
    rows: [
      line('formula', 'Model', (m) => m.formula),
      line('npar', 'Parameters', (m) => String(m.parameters)),
      line('ll', 'Log-likelihood', (m) => n(m.logLik, precision), (m) => exact(m.logLik)),
      line('aic', 'AIC', (m) => n(m.aic, precision), (m) => exact(m.aic)),
      line('daic', 'AIC minus the lowest', (m) => n(m.deltaAic, precision), (m) => exact(m.deltaAic)),
      line('bic', 'BIC', (m) => n(m.bic, precision), (m) => exact(m.bic)),
      { key: 'chi', label: 'Likelihood-ratio chi-squared against the first model', cells: c.models.map((m, i) => { const t = test(m, i); return t ? `${n(t.chiSquare, precision)} (${t.df} df)` : ''; }), exact: c.models.map((m, i) => { const t = test(m, i); return t ? exact(t.chiSquare) : ''; }) },
      { key: 'p', label: 'P value', indent: true, cells: c.models.map((m, i) => { const t = test(m, i); return t ? pCell(t.p.value) : ''; }), exact: c.models.map((m, i) => { const t = test(m, i); return t ? exact(t.p) : ''; }) },
    ],
  };
  const note = 'All three models are refitted by maximum likelihood, because REML values are not comparable between models with different fixed effects (the variance estimates of the main table are REML). Each term is tested by the likelihood-ratio test against the first model. The test of the conditions is approximate and can be too liberal with few subjects: the Kenward-Roger F test of the main table is the one to report. The subject variance is tested on the edge of its range (a variance of 0), so the P value is half the chi-squared tail (the usual 50:50 mixture of chi-squared on 0 and 1 df). AIC = -2 log-likelihood + 2 parameters; the model with the lowest AIC and BIC is the one the data support best, differences of more than about 10 being strong evidence against the other (a common rule of thumb, not verified here against a source).';
  return [{ label: 'Model comparison', sheet, note }];
}

/** The words of the Interpretation: each term tested, and which model has the lowest AIC. */
export function mixedComparisonWords(c: MixedComparison | undefined, precision = PRECISION_DEFAULT): string[] {
  if (c === undefined || c.unavailable !== undefined || c.models.length === 0) return [];
  const F = (v: number) => n({ value: v }, precision);
  const out = c.tests.map((t) => `By maximum likelihood, ${t.term === 'conditions' ? 'the conditions' : 'the variance between subjects'} ${t.p.value <= 0.05 ? 'improved' : 'did not statistically significantly improve'} the model (likelihood-ratio chi-squared(${t.df}) = ${F(t.chiSquare.value)}, ${pText(t.p.value)}${t.boundary ? ', on the edge of the parameter space, so half the chi-squared tail' : ''}).`);
  const best = c.models.reduce((a, m) => (m.aic.value < a.aic.value ? m : a));
  out.push(`The lowest AIC (${F(best.aic.value)}) is that of the model "${best.name}"; the other models are ${c.models.filter((m) => m !== best).map((m) => `${F(m.deltaAic.value - best.deltaAic.value)} higher (${m.name})`).join(' and ')}.`);
  return out;
}
