import type { SheetRow } from '../../project/resultSheet';
import { b, r, type Rich } from '../methods';
import { exact, fmt, n, pCell, pText, PRECISION_DEFAULT, sheetRows, type ResultNote } from '../report';
import { comparisonMade, type ModelComparison, type ModelComparisonResult } from './modelComparisonReply';

/**
 * The comparison of two models of the same data (modelComparisonReply.ts) as rows of a results sheet with a column for each series, a sentence of the
 * Interpretation for each series, the methods and the notes: the same for the linear and the nonlinear regression.
 */

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A weight as a percent: "97.3%"; below 0.1% or above 99.9% as "< 0.1%" and "> 99.9%". */
export const weightText = (w: number, precision = PRECISION_DEFAULT): string =>
  !Number.isFinite(w) ? '' : w < 0.001 ? '< 0.1%' : w > 0.999 ? '> 99.9%' : `${fmt(w * 100, Math.max(2, precision - 1))}%`;

/** An evidence ratio: large ones in powers of ten would mislead, so above a million it is "> 1,000,000". */
export const ratioText = (v: number, precision = PRECISION_DEFAULT): string => (!Number.isFinite(v) ? '' : v > 1e6 ? '> 1,000,000' : fmt(v, precision));

/** The model the F test is of: the simpler within the larger, in words. */
const nestedName = (c: ModelComparison): string => (c.simpler === undefined ? '' : `${c.models[c.simpler].label} within ${c.models[1 - c.simpler].label}`);

/**
 * The rows of the comparison for a sheet with a column for each item (a series, or the column of the comparison of the series, which has none): a heading,
 * then each model's sum of squares and criterion, the F test when one model is a special case of the other, the weights, the evidence ratio and the model the
 * data support. None when no item has a comparison.
 */
export function comparisonSheetRows<T>(items: readonly T[], of: (g: T) => ModelComparisonResult | undefined, precision = PRECISION_DEFAULT): SheetRow[] {
  const all = items.map(of);
  if (!all.some((c) => c !== undefined)) return [];
  const { row } = sheetRows(items.map((_, i) => i));
  const made = (i: number): ModelComparison | undefined => (comparisonMade(all[i]) ? (all[i] as ModelComparison) : undefined);
  const first = all.find(comparisonMade);
  const labels = first ? first.models.map((m) => m.label) : ['the model fitted', 'the other model'];
  const criterion = first?.criterion ?? 'AICc';
  const nested = all.some((c) => comparisonMade(c) && c.simpler !== undefined);
  const each = (f: (c: ModelComparison) => string) => (i: number) => {
    const c = made(i);
    return c ? f(c) : '';
  };
  const ind = { indent: true };
  const rows: SheetRow[] = [row('mc', 'Comparison of models', (i) => (all[i] !== undefined && !comparisonMade(all[i]) ? 'not made' : ''))];
  [0, 1].forEach((k) => {
    rows.push(row(`mc${k}ss`, `${capital(labels[k])}${k === 0 ? ' (fitted)' : ''}: sum of squares (df)`, each((c) => `${n(c.models[k].sumSq, precision)} (${c.models[k].df})`), each((c) => exact(c.models[k].sumSq)), ind));
  });
  if (nested) {
    const name = first && first.simpler !== undefined ? nestedName(first) : '';
    rows.push(row('mcF', `F test of ${name} (df1, df2)`, each((c) => (c.fTest?.statistic ? `${n(c.fTest.statistic, precision)} (${c.fTest.df1}, ${c.fTest.df2})` : c.fTest ? 'NA' : '')), each((c) => exact(c.fTest?.statistic)), ind));
    rows.push(row('mcFp', 'P value', each((c) => (c.fTest?.p ? pCell(c.fTest.p.value) : '')), each((c) => exact(c.fTest?.p)), ind));
  }
  [0, 1].forEach((k) => {
    rows.push(row(`mc${k}ic`, `${criterion}, ${labels[k]}`, each((c) => n(c.criterion === 'AIC' ? c.models[k].aic : c.models[k].aicc, precision)), each((c) => exact(c.criterion === 'AIC' ? c.models[k].aic : c.models[k].aicc)), ind));
  });
  [0, 1].forEach((k) => {
    rows.push(row(`mc${k}w`, `Probability of ${labels[k]} (Akaike weight)`, each((c) => weightText(c.models[k].weight.value, precision)), each((c) => exact(c.models[k].weight)), ind));
  });
  rows.push(row('mcer', 'Evidence ratio (better over the other)', each((c) => ratioText(c.evidenceRatio.value, precision)), each((c) => exact(c.evidenceRatio)), ind));
  rows.push(row('mcpref', 'Model the data support', each((c) => `${capital(c.models[c.preferred].label)} (${c.by === 'F test' ? 'F test' : `smaller ${c.by}`})`), undefined, ind));
  return rows;
}

/** The comparison of one series in words: which model the data support and how strongly. */
/** `constrained`: parameters were fixed or bounded (contract 42), so the models were not taken as nested. */
export function comparisonSentence(name: string, c: ModelComparisonResult, precision = PRECISION_DEFAULT, constrained = false): Rich {
  if (!comparisonMade(c)) return r`${b(name)}: the models were not compared, because ${c.unavailable}.`;
  const F = (v: number) => fmt(v, precision);
  const [a, o] = c.models;
  const better = c.models[c.better];
  const worse = c.models[1 - c.better];
  const ic = (m: typeof a) => (c.criterion === 'AIC' ? m.aic : m.aicc).value;
  const byCriterion = `by ${c.criterion} ${better.label} is ${weightText(better.weight.value, precision)} likely to be the better of the two (${c.criterion} ${F(ic(better))} against ${F(ic(worse))}; evidence ratio ${ratioText(c.evidenceRatio.value, precision)})`;
  const f = c.fTest;
  if (c.simpler !== undefined && f && f.unavailable === undefined && f.statistic && f.p) {
    const simple = c.models[c.simpler];
    const large = c.models[1 - c.simpler];
    const test = `F(${f.df1}, ${f.df2}) = ${F(f.statistic.value)}, ${pText(f.p.value)}`;
    const verdict = f.p.value <= c.alpha
      ? `the data support ${large.label} over ${simple.label}, which is a special case of it: the extra parameters reduced the scatter statistically significantly (${test})`
      : `${large.label} did not fit statistically significantly better than ${simple.label}, a special case of it (${test}), so the simpler model is preferred`;
    return r`${b(name)}: ${verdict}; ${byCriterion}.`;
  }
  const why = c.simpler === undefined && constrained ? `with fixed or bounded parameters the models are not taken as nested, so they were compared by ${c.criterion}` : c.simpler === undefined ? `neither ${a.label} nor ${o.label} is a special case of the other, so they were compared by ${c.criterion}` : `the F test was not made (${f?.unavailable ?? 'no test'}), so the models were compared by ${c.criterion}`;
  return r`${b(name)}: ${why}: the data support ${c.models[c.preferred].label}; ${byCriterion}.`;
}

/** The methods of the comparison of models. */
export const comparisonMethods = (): Rich =>
  r`The model fitted was ${b('compared with a second model')} fitted to the same points (the same Y). When one model is a special case of the other (nested), the ${b('extra sum-of-squares F test')}, F = ((SS simpler − SS larger) / (df simpler − df larger)) / (SS larger / df larger), decided at the 5% level whether the larger model fits statistically significantly better; otherwise the model with the smaller ${b('AICc')} was preferred. For each model the log-likelihood of normal errors, −n/2 (log(2π) + log(SS/n) + 1), gave AIC = −2 log L + 2K, AICc = AIC + 2K(K + 1)/(n − K − 1) and BIC = −2 log L + K log n, with K the number of parameters plus 1 (the scatter counted), as R's logLik does for lm and nls. The ${b('Akaike weight')} of a model, exp(−Δ/2) over the sum of both, with Δ its AICc less the smaller one, is the probability that it is the better of the two, and the ${b('evidence ratio')} is the weight of the better over the other (AIC is used in place of AICc when n is not above K + 1). The criteria compare models of the same data only: not a fit to Y with one to log Y.`;

/** Notes of the comparison of one series: why it was not made, why the F test was not made, and when AIC took the place of AICc. */
export function comparisonNotes(id: string, label: string, c: ModelComparisonResult | undefined): ResultNote[] {
  if (c === undefined) return [];
  if (!comparisonMade(c)) return [{ id, label, text: `No comparison of models: ${c.unavailable}.` }];
  const out: ResultNote[] = [];
  if (c.fTest?.unavailable !== undefined) out.push({ id, label, text: `No F test of ${nestedName(c)}: ${c.fTest.unavailable}.` });
  if (c.criterion === 'AIC') out.push({ id, label, text: 'The Akaike weights are from AIC, not AICc: a model has too few points for AICc (n must be above the parameters + 2).' });
  return out;
}
