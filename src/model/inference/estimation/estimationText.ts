import type { Id } from '../../types';
import { b, r, type Interpretation, type Rich } from '../methods';
import { fmt, pct, PRECISION_DEFAULT, type ResultNote } from '../report';
import { ESTIMATION_SEED_DEFAULT, type EstimationResult } from './estimationReply';

/** The estimation part of a test of groups as R sent it, as words: a block of the Interpretation, notes and the lines of R's output. */

type Labels = Record<Id, string>;

/** The id R gives the test value of a one-sample test in the place of a control group. */
const REFERENCE = 'reference';

/** The references of the estimation plot, in Vancouver style, in the order the methods cite them: Cumming's estimation approach, then Efron's BCa interval. */
const EFRON = 'Efron B. Better bootstrap confidence intervals. J Am Stat Assoc. 1987;82(397):171-85. doi:10.1080/01621459.1987.10478410';
const CUMMING = 'Cumming G. Understanding the new statistics: effect sizes, confidence intervals, and meta-analysis. New York: Routledge; 2012. doi:10.4324/9780203807002';

/** The Interpretation of the test with the estimation added: one bullet for each comparison with the control, and the method. */
export function withEstimation(interpretation: Interpretation, results: readonly EstimationResult[], labels: Labels, precision = PRECISION_DEFAULT): Interpretation {
  if (results.length === 0) return interpretation;
  const F = (v: number) => fmt(v, precision);
  const first = results.find((g) => g.difference && g.bootstrap);
  const level = pct(first?.difference?.level ?? 0.95);
  const items: Rich[] = results.map((g): Rich => {
    const name = b(labels[g.group.id] ?? g.group.id);
    const one = g.control.id === REFERENCE;
    const control = one ? 'the test value' : b(labels[g.control.id] ?? g.control.id);
    if (!g.difference) return r`${name}: no comparison with ${control}, because ${g.unavailable ?? 'R gave no result'}.`;
    const d = g.difference;
    const excludesZero = d.interval[0].value > 0 || d.interval[1].value < 0;
    return r`${name} against ${control}: the ${g.ranked === 'signed' ? 'mean signed rank' : g.ranked ? 'mean rank difference' : 'mean difference'} ${g.paired ? 'of the pairs ' : ''}was ${F(d.value.value)} (${level} CI [${F(d.interval[0].value)}, ${F(d.interval[1].value)}]; ${one ? `${g.group.n} values` : g.paired ? `${g.group.n} pairs` : `${g.group.n} and ${g.control.n} values`}); the interval ${excludesZero ? 'does not include' : 'includes'} 0.`;
  });
  // Cited after everything else in the methods, so the numbers follow those already used (the software).
  const first1 = interpretation.references.length + 1;
  const one = first?.control.id === REFERENCE;
  const pairs = results.some((g) => g.paired);
  const ranked = first?.ranked;
  // Every comparison of a test has the same control.
  const control = b(labels[results[0].control.id] ?? results[0].control.id);
  const ranksNote = ranked === 'signed' ? ' It is of ranks, as the Wilcoxon signed-rank test is: the signed ranks of the values minus the test value, sign(x - mu) * rank(|x - mu|), and their mean.' : ranked ? ` It is of ranks, as the ${first?.control.id === REFERENCE ? '' : 'rank test is: the values of the groups compared are ranked together (ties take the mean of their ranks) and the ' + (pairs ? 'difference is the mean of the differences of the ranks of the pairs' : 'difference is of the mean ranks')}.` : '';
  const method: Rich = r`The ${b('estimation plot')} [${first1}] shows the ${b(pairs ? 'mean difference' : 'difference of means')} of each ${one ? 'column minus the test value' : pairs ? 'pair, minus ' : 'group against '}${one ? '' : control}${one ? '' : ' (the control)'} with its ${b('bias-corrected and accelerated (BCa) bootstrap')} interval [${first1 + 1}]: ${first?.bootstrap?.resamples ?? 5000} resamples of ${one ? 'each column' : pairs ? 'the pairs' : 'each group on its own'}, with the fixed random seed ${first?.bootstrap?.seed ?? ESTIMATION_SEED_DEFAULT}; the acceleration is the ${one ? 'jackknife of the column' : pairs ? 'jackknife of the pairs' : 'jackknife of both groups together'}. The curve beside the difference is the density of the bootstrap distribution (Gaussian kernel, Silverman's bandwidth).${ranksNote}`;
  return {
    ...interpretation,
    results: [...interpretation.results, { heading: [b('Estimation plot')], items }],
    methods: [...interpretation.methods, ' ', ...method],
    references: [...interpretation.references, CUMMING, EFRON],
  };
}

/** What R said besides its numbers about the estimation, one line each. */
export function estimationNotes(results: readonly EstimationResult[], labels: Labels): ResultNote[] {
  const out: ResultNote[] = [];
  for (const g of results) {
    const name = labels[g.group.id] ?? g.group.id;
    if (g.unavailable) out.push({ id: g.id, label: name, text: `No estimation: ${g.unavailable}.` });
    for (const w of g.warnings) out.push({ id: g.id, label: name, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  }
  return out;
}

/** R's printed output of the estimation, headed by the comparison. */
export const estimationOutput = (results: readonly EstimationResult[], labels: Labels): string =>
  results.filter((g) => g.output.trim() !== '').map((g) => `# Estimation: ${labels[g.group.id] ?? g.group.id} against ${g.control.id === REFERENCE ? 'the test value' : (labels[g.control.id] ?? g.control.id)}\n${g.output.trim()}`).join('\n\n');
