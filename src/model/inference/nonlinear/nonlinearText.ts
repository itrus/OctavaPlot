import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, sheetRows, span, spanExact, type ResultNote } from '../report';
import type { NonlinearInput } from './nonlinear';
import { NONLINEAR_INFO } from './nonlinear';
import type { NonlinearReply, NonlinearResult } from './nonlinearReply';
import { checkSheetRows, checksMethods, checksNotes, checksSentence, pointsSheets, xyPointName, type PointsTable } from '../diagnostics/diagnosticsText';
import { residualPlotFits } from '../diagnostics/residualPlotData';
import type { RegressionInput } from '../regression';

/** The results of a nonlinear regression as R sent them, as a sheet and as a report to read: the same formatting as the other analyses. */

type Labels = Record<Id, string>;
type Col = { id: string; label: string; result: NonlinearResult | undefined };

/** The sheet: a column for each series with its fit, its coefficients and what is derived from them; for two or more series a column of the comparison of the curves. */
export function nonlinearSheet(reply: NonlinearReply, labels: Labels, precision = PRECISION_DEFAULT): Sheet {
  const cols: Col[] = reply.results.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id, result: g }));
  const compared = reply.comparison.length > 0;
  if (compared) cols.push({ id: 'comparison', label: 'Comparison', result: undefined });
  const { row, gap } = sheetRows(cols);
  const level = pct(reply.options.level);
  const ok = (f: (g: NonlinearResult) => string) => (c: Col) => (c.result && c.result.unavailable === undefined ? f(c.result) : '');
  const rows = [
    row('n', 'Number of points fitted', (c) => (c.result ? String(c.result.n) : '')),
    ...(reply.results.some((g) => g.dropped > 0) ? [row('dropped', 'Points left out (X of 0 or less)', (c) => (c.result && c.result.dropped > 0 ? String(c.result.dropped) : ''))] : []),
    row('df', 'Degrees of freedom', ok((g) => String(g.df ?? ''))),
    row('r2', 'R squared', ok((g) => n(g.rSquared, precision)), ok((g) => exact(g.rSquared))),
    row('adj', 'Adjusted R squared', ok((g) => n(g.adjustedRSquared, precision)), ok((g) => exact(g.adjustedRSquared))),
    row('sigma', 'Residual standard error (Sy.x)', ok((g) => n(g.sigma, precision)), ok((g) => exact(g.sigma))),
    row('ss', 'Sum of squares of the residuals', ok((g) => n(g.sumSq, precision)), ok((g) => exact(g.sumSq))),
  ];
  const first = reply.results.find((g) => g.coefficients.length > 0);
  (first?.coefficients ?? []).forEach((c0, i) => {
    const of = (g: NonlinearResult | undefined) => g?.coefficients[i];
    rows.push(gap(`g-c${i}`));
    rows.push(row(`c${i}`, c0.name, ok((g) => n(of(g)?.estimate, precision)), ok((g) => exact(of(g)?.estimate))));
    rows.push(row(`c${i}se`, 'Std. error', ok((g) => n(of(g)?.se, precision)), ok((g) => exact(of(g)?.se)), { indent: true }));
    rows.push(row(`c${i}ci`, `${level} CI`, ok((g) => (of(g) ? span(of(g)?.interval, precision) : '')), ok((g) => (of(g) ? spanExact(of(g)?.interval) : '')), { indent: true }));
  });
  const fixed = reply.results.find((g) => g.fixed.length > 0);
  fixed?.fixed.forEach((f, i) => {
    rows.push(row(`fixed${i}`, `${f.name} (fixed)`, ok((g) => n(g.fixed[i]?.value, precision)), ok((g) => exact(g.fixed[i]?.value))));
  });
  const derived = reply.results.find((g) => g.derived.length > 0);
  if (derived) rows.push(gap('g-derived'));
  derived?.derived.forEach((d0, i) => {
    const of = (g: NonlinearResult | undefined) => g?.derived[i];
    rows.push(row(`d${i}`, d0.name, ok((g) => n(of(g)?.value, precision)), ok((g) => exact(of(g)?.value))));
    rows.push(row(`d${i}ci`, `${level} CI`, ok((g) => (of(g) ? span(of(g)?.interval, precision) : '')), ok((g) => (of(g) ? spanExact(of(g)?.interval) : '')), { indent: true }));
  });
  const checks = checkSheetRows(cols, (c) => (c.result && c.result.unavailable === undefined ? c.result.diagnostics : undefined), precision);
  if (checks.length > 0) rows.push(gap('g-checks'), ...checks);
  if (compared) {
    rows.push(gap('g-compare'));
    reply.comparison.forEach((c, i) => {
      const only = (f: () => string) => (col: Col) => (col.result ? '' : f());
      rows.push(row(`cmp${i}`, i === reply.comparison.length - 1 ? 'One curve for all: F (df1, df2)' : `Same ${c.parameter} in all: F (df1, df2)`, only(() => (c.statistic ? `${n(c.statistic, precision)} (${c.df1}, ${c.df2})` : '')), only(() => exact(c.statistic))));
      rows.push(row(`cmp${i}p`, 'P value', only(() => (c.p ? pCell(c.p.value) : c.unavailable ? 'NA' : '')), only(() => exact(c.p)), { indent: true }));
    });
  }
  return { corner: NONLINEAR_INFO[reply.options.model].label, columns: cols.map((c) => ({ id: c.id, label: c.label })), rows };
}

/** What R said besides its numbers, and what the browser left out, one line each. */
export function nonlinearNotes(g: NonlinearResult, labels: Labels, reply: NonlinearReply): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) out.push({ id: g.id, label, text: `No curve: ${g.unavailable}.` });
  if (g.dropped > 0) out.push({ id: g.id, label, text: `${g.dropped} ${g.dropped === 1 ? 'point has' : 'points have'} an X of 0 or less, which the curve cannot take on the concentration scale, and ${g.dropped === 1 ? 'was' : 'were'} left out (give X as its logarithm and choose "X is log10 of the concentration" to keep ${g.dropped === 1 ? 'it' : 'them'}).` });
  for (const f of g.fixed) out.push({ id: g.id, label, text: `${f.name} is fixed at ${fmt(f.value.value)}: ${f.reason}.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  if (g.unavailable === undefined && g.df !== undefined && g.df < 3) out.push({ id: g.id, label, text: `Only ${g.df} degrees of freedom are left: the intervals are wide and the fit may not be reliable.` });
  out.push(...checksNotes(g.id, label, g.diagnostics, g.unavailable === undefined));
  if (g === reply.results.find((x) => x.unavailable === undefined)) {
    for (const c of reply.comparison) if (c.unavailable) out.push({ id: 'comparison', label: 'Comparison', text: `${c.parameter}: no test, because ${c.unavailable}.` });
  }
  return out;
}

/** The Interpretation: a paragraph for each series, the comparison, then the methods. */
export function nonlinearInterpretation(reply: NonlinearReply, labels: Labels, heading: string, input: Pick<NonlinearInput, 'xLabel' | 'pooled'> & Partial<Pick<NonlinearInput, 'series'>>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const info = NONLINEAR_INFO[reply.options.model];
  const items: Rich[] = reply.results.map((g): Rich => {
    const name = b(labels[g.id] ?? g.id);
    if (g.unavailable !== undefined || g.coefficients.length === 0 || !g.rSquared || g.df === undefined) return r`${name}: no curve, because ${g.unavailable ?? 'R gave no fit'}.`;
    const values = g.coefficients.map((c) => `${c.name} = ${F(c.estimate.value)} (${level} CI [${F(c.interval[0].value)}, ${F(c.interval[1].value)}])`);
    const derived = g.derived.map((d) => (Number.isFinite(d.interval[0].value) ? `${d.name} = ${F(d.value.value)} (${level} CI [${F(d.interval[0].value)}, ${F(d.interval[1].value)}])` : `${d.name} = ${F(d.value.value)}`));
    return r`${name}: ${[...values, ...derived].join('; ')}. The curve explained ${F(g.rSquared.value * 100)}% of the variance of Y (R² = ${F(g.rSquared.value)}; Sy.x = ${F(g.sigma?.value ?? NaN)}; ${g.n} points, ${g.df} degrees of freedom).`;
  });
  const done = reply.results.filter((g) => g.unavailable === undefined).length;
  if (done >= 2) {
    for (const c of reply.comparison) {
      if (!c.statistic || !c.p || c.df1 === undefined) continue;
      const all = c === reply.comparison[reply.comparison.length - 1];
      const differs = c.p.value <= ALPHA;
      items.push([all
        ? `${differs ? 'One curve did not fit all the series' : 'One curve could not be rejected for all the series'}: F(${c.df1}, ${c.df2}) = ${F(c.statistic.value)}, ${pText(c.p.value)}.`
        : `The ${c.parameter} ${differs ? 'differed statistically significantly among the series' : 'did not differ statistically significantly among the series'} (F(${c.df1}, ${c.df2}) = ${F(c.statistic.value)}, ${pText(c.p.value)}).`]);
    }
  }
  const x = input.xLabel || 'X';
  const methods: Rich[] = [
    r`A ${b('nonlinear regression')} of Y on ${x} was fitted to each series by least squares with ${b('nls')}: ${b(info.label)}, ${info.equation}${reply.options.model === 'dr3' ? ' (the Hill slope was fixed at 1, or at -1 when Y falls with X, as the trend of the data showed)' : ''}. ${input.pooled ? 'Every replicate was a point of its own. ' : ''}Points with a missing X or Y were left out${reply.options.model === 'dr4' || reply.options.model === 'dr3' ? (reply.options.xScale === 'log10' ? '; X was taken as the base 10 logarithm of the concentration, so the curve has a LogEC50 and the EC50 is 10 to its power' : '; X was the concentration, and points with an X of 0 or less were left out') : ''}. The starting values come from the data (the extremes of Y and the X halfway between them); if the first start did not converge other starts and the port algorithm with bounds were tried.`,
    r`The ${b('coefficients')} are given with their asymptotic standard errors and ${level} confidence intervals (t distribution); the ${b('derived quantities')} (EC50 from LogEC50, the span, ECx, half-life or doubling time) have intervals by the ${b('delta method')} or by transforming the ends of the interval of a coefficient. ${b('R²')} is 1 minus the residual sum of squares over the total sum of squares. The ${b('curve')} on a graph, with its confidence and prediction bands, comes from the same fit by the delta method.`,
    ...(done >= 2 ? [r`With more than one series, the ${b('extra sum-of-squares F test')} compares, for each parameter, a fit that shares it among the series (the others kept separate) with the separate fits: F = ((SS shared - SS separate) / (df shared - df separate)) / (SS separate / df separate). A small P value says the parameter is not the same; the last test shares all of them (one curve for all).`] : []),
    r`The tests assume that the points are independent, that the scatter around the curve is roughly normal and has the same spread all along it, and that the curve describes the relation; the intervals of a nonlinear fit are approximate.`,
  ];
  // The checks of each curve: a block after the results, and their methods, when R sent them (contract 38).
  const checks = reply.results.flatMap((g) => {
    if (g.unavailable !== undefined || !g.diagnostics) return [];
    const s = input.series?.find((v) => v.id === g.id);
    return [checksSentence(labels[g.id] ?? g.id, g.diagnostics, 'the curve', xyPointName(s?.x, s?.y, precision), precision)];
  });
  if (checks.length > 0) methods.push(...checksMethods('x', 'nls', undefined, reply.results.some((g) => g.diagnostics?.outlier !== undefined)));
  return buildInterpretation({ heading, items, after: checks.length > 0 ? [{ heading: 'Checks of the fit', items: checks }] : [], tested: [], methods, software: reply.provenance, usesRstatix: false, usesLmtest: checks.length > 0 });
}

/** The Residuals tabs: for each curve a table of its points with their residuals and leverage (undefined when no result has checks). */
export function nonlinearPointsSheets(reply: NonlinearReply, labels: Labels, series: RegressionInput['series'], precision = PRECISION_DEFAULT): PointsTable[] | undefined {
  const fits = reply.results.flatMap((g) => {
    if (g.unavailable !== undefined || !g.diagnostics) return [];
    const s = series.find((v) => v.id === g.id);
    return [{ label: labels[g.id] ?? g.id, d: g.diagnostics, x: s?.x, y: s?.y }];
  });
  return fits.length > 0 ? pointsSheets(fits, 'xy', precision) : undefined;
}

/** The plots of the residuals of each curve, against X. */
export function nonlinearPlotFits(reply: NonlinearReply, labels: Labels, series: RegressionInput['series'], precision = PRECISION_DEFAULT) {
  return residualPlotFits(reply.results.filter((g) => g.unavailable === undefined).map((g) => {
    const s = series.find((v) => v.id === g.id);
    return { id: g.id, label: labels[g.id] ?? g.id, d: g.diagnostics, name: xyPointName(s?.x, s?.y, precision), x: s?.x };
  }));
}
