import type { Sheet } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import type { RegressionInput } from '../regression';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, sheetRows, span, spanExact, type ResultNote } from '../report';
import type { LogisticReply, LogisticResult } from './logisticReply';

/** The results of a simple logistic regression as R sent them, as a sheet and as a report to read: the same formatting as the other analyses. */

type Labels = Record<Id, string>;

const COEFFICIENT_NAMES: Record<string, string> = { Intercept: 'B0 (intercept)', Slope: 'B1 (slope)' };

/** "50%": a probability as the sheet and the text write it. */
const probability = (p: number) => `${Number((p * 100).toPrecision(4))}%`;

/** The sheet: a column for each series with its counts, its two coefficients, the odds ratio, the X at a probability and the tests of the fit. */
export function logisticSheet(reply: LogisticReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const items = reply.results;
  const { row, gap } = sheetRows(items);
  const level = pct(reply.options.level);
  const ok = (f: (g: LogisticResult) => string) => (g: LogisticResult) => (g.unavailable === undefined ? f(g) : '');
  const rows = [
    row('n', 'Number of points', (g) => String(g.n)),
    row('events', 'Events (Y = 1)', (g) => (g.events === undefined ? '' : String(g.events))),
    row('none', 'Non-events (Y = 0)', (g) => (g.nonEvents === undefined ? '' : String(g.nonEvents))),
  ];
  const names = items.find((g) => g.coefficients.length > 0)?.coefficients.map((c) => c.name) ?? ['Intercept', 'Slope'];
  names.forEach((name, i) => {
    const of = (g: LogisticResult) => g.coefficients[i];
    rows.push(gap(`g-c${i}`));
    rows.push(row(`c${i}`, COEFFICIENT_NAMES[name] ?? name, ok((g) => n(of(g)?.estimate, precision)), ok((g) => exact(of(g)?.estimate))));
    rows.push(row(`c${i}se`, 'Std. error', ok((g) => n(of(g)?.se, precision)), ok((g) => exact(of(g)?.se)), { indent: true }));
    rows.push(row(`c${i}ci`, `${level} CI`, ok((g) => (of(g) ? span(of(g).interval, precision) : '')), ok((g) => (of(g) ? spanExact(of(g).interval) : '')), { indent: true }));
    rows.push(row(`c${i}z`, 'z (Wald)', ok((g) => n(of(g)?.statistic, precision)), ok((g) => exact(of(g)?.statistic)), { indent: true }));
    rows.push(row(`c${i}p`, 'P value', ok((g) => (of(g) ? pCell(of(g).p.value) : '')), ok((g) => exact(of(g)?.p)), { indent: true }));
    if (convention !== 'none') rows.push(row(`c${i}s`, 'P value summary', ok((g) => (of(g) ? stars(of(g).p.value, convention) : '')), undefined, { indent: true }));
  });
  rows.push(gap('g-or'));
  rows.push(row('or', 'Odds ratio (one unit of X)', ok((g) => n(g.oddsRatio?.value, precision)), ok((g) => exact(g.oddsRatio?.value))));
  rows.push(row('orci', `${level} CI`, ok((g) => span(g.oddsRatio?.interval, precision)), ok((g) => spanExact(g.oddsRatio?.interval)), { indent: true }));
  const probs = items.find((g) => g.xAt.length > 0)?.xAt.map((x) => x.probability) ?? [];
  probs.forEach((p, i) => {
    const of = (g: LogisticResult) => g.xAt[i];
    rows.push(row(`x${i}`, `X at ${probability(p)} probability`, ok((g) => n(of(g)?.value, precision)), ok((g) => exact(of(g)?.value))));
    rows.push(row(`x${i}ci`, `${level} CI`, ok((g) => (of(g) ? span(of(g).interval, precision) : '')), ok((g) => (of(g) ? spanExact(of(g).interval) : '')), { indent: true }));
  });
  rows.push(gap('g-fit'));
  rows.push(row('lr', 'Likelihood-ratio test: chi-squared (df)', ok((g) => (g.likelihoodRatio ? `${n(g.likelihoodRatio.statistic, precision)} (${g.likelihoodRatio.df})` : '')), ok((g) => exact(g.likelihoodRatio?.statistic))));
  rows.push(row('lrp', 'P value', ok((g) => (g.likelihoodRatio ? pCell(g.likelihoodRatio.p.value) : '')), ok((g) => exact(g.likelihoodRatio?.p)), { indent: true }));
  if (convention !== 'none') rows.push(row('lrs', 'P value summary', ok((g) => (g.likelihoodRatio ? stars(g.likelihoodRatio.p.value, convention) : '')), undefined, { indent: true }));
  rows.push(row('tjur', "Tjur's R squared", ok((g) => n(g.tjur, precision)), ok((g) => exact(g.tjur))));
  rows.push(row('aic', 'AIC', ok((g) => n(g.aic, precision)), ok((g) => exact(g.aic))));
  return { corner: 'Logistic regression (glm)', columns: items.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })), rows };
}

/** What R said besides its numbers, and how the intervals were made when it was not the usual way, one line each. */
export function logisticNotes(g: LogisticResult, labels: Labels): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) out.push({ id: g.id, label, text: `No curve: ${g.unavailable}.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  if (g.unavailable === undefined && g.events !== undefined && g.nonEvents !== undefined && Math.min(g.events, g.nonEvents) < 10) {
    out.push({ id: g.id, label, text: `Only ${Math.min(g.events, g.nonEvents)} ${g.events < g.nonEvents ? 'events' : 'non-events'}: the estimates of a logistic regression are approximate with so few, and the intervals may be wide.` });
  }
  return out;
}

export const logisticFootnote =
  'Each series is fitted on its own by maximum likelihood (glm in R, binomial family, logit link): the probability that Y is 1 is 1 / (1 + e^-(B0 + B1 X)). The P values of the coefficients are Wald z tests; the likelihood-ratio test compares the model with one that has no slope. The intervals of the coefficients and of the odds ratio are profile-likelihood intervals (Wald intervals when R could not make them, said in the notes); the X at a probability has a delta-method interval. Tjur\'s R squared is the mean fitted probability of the 1s minus that of the 0s.';

/** The Interpretation: a paragraph for each series, then the methods. */
export function logisticInterpretation(reply: LogisticReply, labels: Labels, heading: string, input: Pick<RegressionInput, 'xLabel' | 'pooled'>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const x = input.xLabel || 'X';
  const ci = (i: [{ value: number }, { value: number }]) => `${level} CI [${F(i[0].value)}, ${F(i[1].value)}]`;
  const items: Rich[] = reply.results.map((g): Rich => {
    const name = b(labels[g.id] ?? g.id);
    const slope = g.coefficients[1];
    if (g.unavailable !== undefined || !slope || !g.oddsRatio || !g.likelihoodRatio) return r`${name}: no curve, because ${g.unavailable ?? 'R gave no fit'}.`;
    const lr = g.likelihoodRatio;
    const significant = lr.p.value <= ALPHA;
    const direction = slope.estimate.value >= 0 ? 'rose' : 'fell';
    const trend = significant ? `The probability of an event ${direction} statistically significantly as ${x} increased` : `The probability of an event did not change statistically significantly with ${x}`;
    const at = g.xAt.map((a) => `${probability(a.probability)} at ${x} = ${F(a.value.value)} (${ci(a.interval)})`).join('; ');
    return r`${name}: ${trend} (likelihood-ratio chi-squared(${lr.df}) = ${F(lr.statistic.value)}, ${pText(lr.p.value)}; B1 = ${F(slope.estimate.value)}, z = ${F(slope.statistic.value)}, ${pText(slope.p.value)}). Each unit of ${x} multiplied the odds of an event by ${F(g.oddsRatio.value.value)} (${ci(g.oddsRatio.interval)}). ${at ? `The fitted probability was ${at}. ` : ''}Tjur's R² = ${F(g.tjur?.value ?? NaN)}; ${g.n} points, ${g.events ?? '?'} events.`;
  });
  const wald = reply.results.some((g) => g.intervalMethod === 'wald');
  const methods: Rich[] = [
    r`A ${b('simple logistic regression')} of the probability that Y is 1 (an event) rather than 0 on ${x} was fitted to each series by maximum likelihood with ${b('glm')} (binomial family, logit link): P = 1 / (1 + e^-(B0 + B1 X)). ${input.pooled ? 'Every replicate was a point of its own. ' : ''}Points with a missing X or Y were left out; a series whose 0s and 1s are separated by an X value (perfect separation) has no finite estimate and was not fitted.`,
    r`The ${b('coefficients')} are given with Wald z tests and ${level} ${b(wald ? 'profile-likelihood intervals (Wald intervals where R could not make them)' : 'profile-likelihood intervals')}. The ${b('odds ratio')} is e^B1, how the odds of an event are multiplied for each unit of ${x}, with the interval of B1 transformed. The ${b('X at a probability')} p is (logit(p) - B0) / B1, with an interval by the delta method. The ${b('likelihood-ratio test')} compares the model with the one with no slope (the difference of the deviances, chi-squared with 1 degree of freedom). ${b("Tjur's R²")} is the mean fitted probability of the 1s minus that of the 0s.`,
    r`The test assumes that the observations are independent and that the logit of the probability changes linearly with ${x}; with few events the estimates and intervals are approximate.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
