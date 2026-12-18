import type { Sheet } from '../project/resultSheet';
import type { Id, StarsConvention } from '../types';
import { stars } from './display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from './methods';
import type { RegressionInput } from './regression';
import type { LmResult, RegressionReply } from './regressionReply';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, sheetRows, span, spanExact, type ResultNote } from './report';

/** The results of a linear regression as R sent them, as a sheet and as a report to read: the same formatting as the other analyses. */

type Labels = Record<Id, string>;

/** The sheet: a column for each series with its fit, its two coefficients and its analysis of variance table. */
export function regressionSheet(reply: RegressionReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const items = reply.results;
  const { row, gap } = sheetRows(items);
  const level = pct(reply.options.level);
  // A line forced through the origin: R measures R squared about 0, not about the mean of Y.
  const origin = reply.options.origin === true;
  const ok = (f: (g: LmResult) => string) => (g: LmResult) => (g.unavailable === undefined ? f(g) : '');
  const rows = [
    row('n', 'Number of points', (g) => String(g.n)),
    row('df', 'Residual degrees of freedom', ok((g) => String(g.df ?? ''))),
    row('r2', origin ? 'R squared (about 0)' : 'R squared', ok((g) => n(g.rSquared, precision)), ok((g) => exact(g.rSquared))),
    row('adj', origin ? 'Adjusted R squared (about 0)' : 'Adjusted R squared', ok((g) => n(g.adjustedRSquared, precision)), ok((g) => exact(g.adjustedRSquared))),
    row('sigma', 'Residual standard error (Sy.x)', ok((g) => n(g.sigma, precision)), ok((g) => exact(g.sigma))),
  ];
  const names = items.find((g) => g.coefficients.length > 0)?.coefficients.map((c) => c.name) ?? ['Intercept', 'Slope'];
  names.forEach((name, i) => {
    const of = (g: LmResult) => g.coefficients[i];
    rows.push(gap(`g-c${i}`));
    rows.push(row(`c${i}`, name, ok((g) => n(of(g)?.estimate, precision)), ok((g) => exact(of(g)?.estimate))));
    rows.push(row(`c${i}se`, 'Std. error', ok((g) => n(of(g)?.se, precision)), ok((g) => exact(of(g)?.se)), { indent: true }));
    rows.push(row(`c${i}ci`, `${level} CI`, ok((g) => (of(g) ? span(of(g).interval, precision) : '')), ok((g) => (of(g) ? spanExact(of(g).interval) : '')), { indent: true }));
    rows.push(row(`c${i}t`, 't', ok((g) => n(of(g)?.statistic, precision)), ok((g) => exact(of(g)?.statistic)), { indent: true }));
    rows.push(row(`c${i}p`, 'P value', ok((g) => (of(g) ? pCell(of(g).p.value) : '')), ok((g) => exact(of(g)?.p)), { indent: true }));
    if (convention !== 'none') rows.push(row(`c${i}s`, 'P value summary', ok((g) => (of(g) ? stars(of(g).p.value, convention) : '')), undefined, { indent: true }));
  });
  rows.push(gap('g-anova'));
  const sources = items.find((g) => g.anova.length > 0)?.anova.map((a) => a.source) ?? [];
  sources.forEach((source, i) => {
    const of = (g: LmResult) => g.anova[i];
    const regressionRow = i === 0;
    rows.push(row(`a${i}`, regressionRow ? 'ANOVA: Regression (X)' : `ANOVA: ${source}`, () => ''));
    rows.push(row(`a${i}df`, 'df', ok((g) => String(of(g)?.df ?? '')), undefined, { indent: true }));
    rows.push(row(`a${i}ss`, 'Sum of squares', ok((g) => n(of(g)?.sumSq, precision)), ok((g) => exact(of(g)?.sumSq)), { indent: true }));
    rows.push(row(`a${i}ms`, 'Mean square', ok((g) => n(of(g)?.meanSq, precision)), ok((g) => exact(of(g)?.meanSq)), { indent: true }));
    if (regressionRow) {
      rows.push(row('aF', 'F', ok((g) => n(of(g)?.statistic, precision)), ok((g) => exact(of(g)?.statistic)), { indent: true }));
      rows.push(row('aP', 'P value', ok((g) => (of(g) ? pCell(of(g).p.value) : '')), ok((g) => exact(of(g)?.p)), { indent: true }));
    }
  });
  return { corner: 'Linear regression (lm)', columns: items.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })), rows };
}

/** What R said besides its numbers, and what the browser left out or assumed, one line each. */
export function regressionNotes(g: LmResult, labels: Labels, input: Pick<RegressionInput, 'xLabel'>): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) out.push({ id: g.id, label, text: `No line: ${g.unavailable}.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  if (g.unavailable === undefined && input.xLabel === '') out.push({ id: g.id, label, text: 'The X column has no name.' });
  return out;
}

/** The Interpretation: a line for each series (slope, intercept, fit and the F test), then the methods. */
export function regressionInterpretation(reply: RegressionReply, labels: Labels, heading: string, xLabel: string, pooled: boolean, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const x = xLabel || 'X';
  const origin = reply.options.origin === true;
  const items: Rich[] = reply.results.map((g): Rich => {
    const name = b(labels[g.id] ?? g.id);
    if (g.unavailable !== undefined || g.coefficients.length < (origin ? 1 : 2) || g.anova.length < 1 || !g.rSquared || g.df === undefined) return r`${name}: no line, because ${g.unavailable ?? 'R gave no fit'}.`;
    const slope = g.coefficients[origin ? 0 : 1];
    const intercept = origin ? undefined : g.coefficients[0];
    const where = intercept ? `; intercept = ${F(intercept.estimate.value)}, ${level} CI [${F(intercept.interval[0].value)}, ${F(intercept.interval[1].value)}]` : '; the line was forced through the origin';
    const explained = origin ? `of the sum of squares of Y about 0` : 'of the variance of Y';
    const significant = slope.p.value <= ALPHA;
    const a = g.anova[0];
    return r`${name}: ${significant ? `Y depended statistically significantly on ${x}` : `Y did not depend statistically significantly on ${x}`} (slope = ${F(slope.estimate.value)}, ${level} CI [${F(slope.interval[0].value)}, ${F(slope.interval[1].value)}], t(${g.df}) = ${F(slope.statistic.value)}, ${pText(slope.p.value)}${where}). The line explained ${F(g.rSquared.value * 100)}% ${explained} (R² = ${F(g.rSquared.value)}; F(${a.df}, ${g.df}) = ${F(a.statistic.value)}, ${pText(a.p.value)}; ${g.n} points).`;
  });
  const methods: Rich[] = [
    r`A ${b('linear regression')} of Y on ${x} was fitted to each series by least squares with ${b('lm')}${origin ? ', forced through the origin (the intercept is 0)' : ''}. ${pooled ? 'Every replicate was a point of its own. ' : ''}Points with a missing X or Y were left out. The ${b('coefficients')} were tested against 0 with t tests and given with ${level} confidence intervals; the ${b('analysis of variance table')} (${b('anova')}) tests the slope with F, which for one predictor is the square of its t. The ${b('fitted line')} drawn on a graph, with its ${b('confidence band')} (where the line itself lies) and its ${b('prediction band')} (where new values lie), comes from ${b('predict')} at ${level}.`,
    ...(origin ? [r`Without an intercept the residual degrees of freedom are n − 1, and ${b('R²')} and the adjusted R² are measured about 0, as R does for a model without an intercept, not about the mean of Y: they are larger than for a line with an intercept and are not comparable with it. The P value of the slope is the same as that of the F test.`] : []),
    r`The tests assume that the points are independent, that the residuals are roughly normal with the same spread along the line, and that a straight line describes the relation.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
