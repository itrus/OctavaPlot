import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import type { RegressionInput } from '../regression';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, sheetRows, span, spanExact, type ResultNote } from '../report';
import type { BlandReply, BlandResult } from './blandReply';

/** The results of a Bland-Altman analysis as R sent them, as a sheet and as a report to read: the same formatting as the other analyses. */

type Labels = Record<Id, string>;

const finite = (v: { value: number } | undefined) => v !== undefined && Number.isFinite(v.value);
const has = (g: BlandResult) => g.unavailable === undefined;

/** The sheet: a column for each series with the bias, the limits of agreement with their intervals, the proportional bias and the normality of the differences. */
export function blandSheet(reply: BlandReply, labels: Labels, precision = PRECISION_DEFAULT): Sheet {
  const items = reply.results;
  const { row, gap } = sheetRows(items);
  const level = pct(reply.options.level);
  const ratio = reply.options.scale === 'ratio';
  const ok = (f: (g: BlandResult) => string) => (g: BlandResult) => (has(g) ? f(g) : '');
  const num = (pick: (g: BlandResult) => { value: number } | undefined) => ok((g) => (finite(pick(g)) ? n(pick(g), precision) : ''));
  const numExact = (pick: (g: BlandResult) => { value: number } | undefined) => ok((g) => (finite(pick(g)) ? exact(pick(g)) : ''));
  const ci = (pick: (g: BlandResult) => BlandResult['biasInterval']) => ok((g) => { const v = pick(g); return v && Number.isFinite(v[0].value) ? span(v, precision) : ''; });
  const ciExact = (pick: (g: BlandResult) => BlandResult['biasInterval']) => ok((g) => { const v = pick(g); return v && Number.isFinite(v[0].value) ? spanExact(v) : ''; });
  const rows = [
    row('n', 'Number of pairs', (g) => String(g.n)),
    gap('g-bias'),
    row('bias', ratio ? 'Bias (mean ratio B / A)' : 'Bias (mean of B − A)', num((g) => g.bias), numExact((g) => g.bias)),
    row('bias-ci', `${level} CI`, ci((g) => g.biasInterval), ciExact((g) => g.biasInterval), { indent: true }),
    row('bias-t', 't (bias = ' + (ratio ? '1)' : '0)'), num((g) => g.t), numExact((g) => g.t), { indent: true }),
    row('bias-df', 'df', ok((g) => String(g.df ?? '')), undefined, { indent: true }),
    row('bias-p', 'P value', ok((g) => (g.p && finite(g.p) ? pCell(g.p.value) : '')), ok((g) => (g.p && finite(g.p) ? exact(g.p) : '')), { indent: true }),
    row('sd', ratio ? 'SD of the differences of the logarithms' : 'SD of the differences', num((g) => g.sd), numExact((g) => g.sd)),
    gap('g-loa'),
    row('lower', 'Lower limit of agreement', num((g) => g.lower), numExact((g) => g.lower)),
    row('lower-ci', `${level} CI`, ci((g) => g.lowerInterval), ciExact((g) => g.lowerInterval), { indent: true }),
    row('upper', 'Upper limit of agreement', num((g) => g.upper), numExact((g) => g.upper)),
    row('upper-ci', `${level} CI`, ci((g) => g.upperInterval), ciExact((g) => g.upperInterval), { indent: true }),
    gap('g-prop'),
    row('slope', ratio ? 'Proportional bias: slope of the log difference on the log mean' : 'Proportional bias: slope of the difference on the mean', num((g) => g.slope), numExact((g) => g.slope)),
    row('slope-ci', `${level} CI`, ci((g) => g.slopeInterval), ciExact((g) => g.slopeInterval), { indent: true }),
    row('slope-p', 'P value (slope = 0)', ok((g) => (g.slopeP && finite(g.slopeP) ? pCell(g.slopeP.value) : '')), ok((g) => (g.slopeP && finite(g.slopeP) ? exact(g.slopeP) : '')), { indent: true }),
    gap('g-norm'),
    row('w', 'Shapiro-Wilk W of the differences', num((g) => g.normality?.w), numExact((g) => g.normality?.w)),
    row('w-p', 'P value', ok((g) => (g.normality?.p && finite(g.normality.p) ? pCell(g.normality.p.value) : '')), ok((g) => (g.normality?.p && finite(g.normality.p) ? exact(g.normality.p) : '')), { indent: true }),
  ];
  return { corner: `Bland-Altman agreement (${ratio ? 'ratio B / A' : 'difference B − A'}, B the Y series, A the X column)`, columns: items.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })), rows };
}

/** What R said besides its numbers, and why a series has no result, one line each. */
export function blandNotes(g: BlandResult, labels: Labels): ResultNote[] {
  const label = labels[g.id] ?? g.id;
  const out: ResultNote[] = [];
  if (g.unavailable) out.push({ id: g.id, label, text: `No agreement analysis: ${g.unavailable}.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `${w.replace(/\s+/g, ' ')}.`.replace(/^./, (c) => c.toUpperCase()) });
  if (has(g) && g.normality?.unavailable) out.push({ id: g.id, label, text: `No test of normality of the differences: ${g.normality.unavailable}.` });
  return out;
}

/** The Interpretation: a line for each series (the bias, the limits of agreement, the proportional bias), then the methods. */
export function blandInterpretation(reply: BlandReply, labels: Labels, heading: string, input: Pick<RegressionInput, 'xLabel'>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const ratio = reply.options.scale === 'ratio';
  const a = input.xLabel || 'The first method';
  const range = (v: BlandResult['biasInterval']) => (v ? `[${F(v[0].value)}, ${F(v[1].value)}]` : '');
  const items: Rich[] = reply.results.map((g): Rich => {
    const name = b(labels[g.id] ?? g.id);
    if (!has(g) || !g.bias || !g.lower || !g.upper) return r`${name}: no agreement analysis, because ${g.unavailable ?? 'R gave none'}.`;
    const test = g.p && finite(g.p) ? `${pText(g.p.value)}, ${g.p.value <= ALPHA ? (ratio ? 'so the method reads systematically higher or lower than the first' : 'so the methods differ on average') : 'so no systematic difference was shown'}` : 'no test (the differences do not vary)';
    const bias = ratio
      ? `on average it read ${F(g.bias.value)} times ${a} (${level} CI ${range(g.biasInterval)}; ${test}).`
      : `the mean difference (the bias) was ${F(g.bias.value)} (${level} CI ${range(g.biasInterval)}; ${test}).`;
    const limits = ` Ninety-five percent of the differences are expected between ${F(g.lower.value)} (${level} CI ${range(g.lowerInterval)}) and ${F(g.upper.value)} (${level} CI ${range(g.upperInterval)}), the limits of agreement${ratio ? ', as ratios' : ''}.`;
    const prop = g.slope && finite(g.slope) && g.slopeP && finite(g.slopeP)
      ? ` The ${ratio ? 'log ' : ''}difference ${g.slopeP.value <= ALPHA ? `changed with the size of the measurement (slope ${F(g.slope.value)}, ${level} CI ${range(g.slopeInterval)}, ${pText(g.slopeP.value)}): there is a proportional bias, and one bias and one pair of limits do not describe the agreement everywhere` : `did not change with the size of the measurement (slope ${F(g.slope.value)}, ${pText(g.slopeP.value)})`}.`
      : '';
    return r`${name} against ${a}: ${bias}${limits}${prop}`;
  });
  const methods: Rich[] = [
    r`The ${b('Bland-Altman')} analysis compares two methods that measured the same samples. For each pair the difference ${ratio ? 'of the logarithms (the ratio B / A once back-transformed)' : 'B − A'} is plotted against the mean of the two. The ${b('bias')} is the mean difference, with a ${level} confidence interval from its standard error (SD / √n and the t distribution) and a t test of ${ratio ? 'a ratio of 1' : 'a difference of 0'}. The ${b('limits of agreement')} are the bias ± 1.96 SD of the differences, between which about 95% of the differences are expected; each limit has a ${level} interval from its own standard error, SD √(1/n + 1.96²/(2(n − 1))), as in the approximate method of Bland and Altman. The limits assume the differences are about normal (Shapiro-Wilk of the differences is given) and have the same spread at every size.`,
    r`A ${b('proportional bias')} is looked for by the line of the ${ratio ? 'log ' : ''}difference on the mean (least squares): a slope that differs from 0 means the disagreement grows or shrinks with the size of the measurement. ${ratio ? 'The ratio scale suits errors that grow with the size; the bias and the limits are shown as ratios, their standard errors on the logarithmic scale.' : 'If the spread grows with the size, the ratio scale may suit better.'} The limits show agreement, not whether it is good enough: that is a decision about the clinical or scientific difference that matters.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
