import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id } from '../../types';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { routMethods, routRows } from '../rout/routText';
import { byStatistic, ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, sheetRows, span, spanExact, type ResultNote } from '../report';
import type { RInterval } from '../rReply';
import type { NonlinearInput } from './nonlinear';
import { NONLINEAR_INFO } from './nonlinear';
import type { NonlinearReply, NonlinearResult } from './nonlinearReply';
import { checkSheetRows, checksMethods, checksNotes, checksSentence, pointsSheets, xyPointName, type PointsTable } from '../diagnostics/diagnosticsText';
import { residualPlotFits } from '../diagnostics/residualPlotData';
import { comparisonMethods, comparisonNotes, comparisonSentence, comparisonSheetRows } from '../models/modelComparisonText';
import { variancePowerNotes, variancePowerSentence, variancePowerSheetRows } from '../models/variancePower';
import { weightingMethods, weightingName } from '../models/weighting';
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
    ...routRows(cols.map((c) => c.result?.rout)),
    ...(reply.results.some((g) => g.dropped > 0) ? [row('dropped', 'Points left out (X of 0 or less)', (c) => (c.result && c.result.dropped > 0 ? String(c.result.dropped) : ''))] : []),
    row('df', 'Degrees of freedom', ok((g) => String(g.df ?? ''))),
    row('r2', 'R squared', ok((g) => n(g.rSquared, precision)), ok((g) => exact(g.rSquared))),
    row('adj', 'Adjusted R squared', ok((g) => n(g.adjustedRSquared, precision)), ok((g) => exact(g.adjustedRSquared))),
    row('sigma', 'Residual standard error (Sy.x)', ok((g) => n(g.sigma, precision)), ok((g) => exact(g.sigma))),
    row('ss', 'Sum of squares of the residuals', ok((g) => n(g.sumSq, precision)), ok((g) => exact(g.sumSq))),
    // A weighted fit's likelihood needs its weights, which the reply does not carry.
    ...(reply.options.weighting === undefined ? [row('aicc', 'AICc', ok((g) => { const v = aicc(g); return v === null ? '' : n({ value: v }, precision); }), ok((g) => { const v = aicc(g); return v === null ? '' : exact({ value: v }); }))] : []),
  ];
  const first = reply.results.find((g) => g.coefficients.length > 0);
  const blocks: SheetRow[][] = [];
  (first?.coefficients ?? []).forEach((c0, i) => {
    const of = (g: NonlinearResult | undefined) => g?.coefficients[i];
    const block: SheetRow[] = [];
    block.push(row(`c${i}`, c0.name, ok((g) => n(of(g)?.estimate, precision)), ok((g) => exact(of(g)?.estimate))));
    block.push(row(`c${i}se`, 'Std. error', ok((g) => n(of(g)?.se, precision)), ok((g) => exact(of(g)?.se)), { indent: true }));
    block.push(row(`c${i}ci`, `${level} CI`, ok((g) => (of(g) ? span(of(g)?.interval, precision) : '')), ok((g) => (of(g) ? spanExact(of(g)?.interval) : '')), { indent: true }));
    // The profile-likelihood interval (contract 43), beside the t interval.
    if (reply.results.some((g) => g.profile !== undefined)) {
      const pr = (g: NonlinearResult) => g.profile?.coefficients.find((p) => p.name === c0.name);
      block.push(row(`c${i}pi`, `${level} CI (profile)`, ok((g) => { const p = pr(g); return p ? profileSpan(p, precision) : ''; }), ok((g) => { const p = pr(g); return p ? spanExact(p.interval) : ''; }), { indent: true }));
    }
    blocks.push(block);
  });
  const derived = reply.results.find((g) => g.derived.length > 0);
  derived?.derived.forEach((d0, i) => {
    const of = (g: NonlinearResult | undefined) => g?.derived[i];
    const block: SheetRow[] = [];
    block.push(row(`d${i}`, d0.name, ok((g) => n(of(g)?.value, precision)), ok((g) => exact(of(g)?.value))));
    block.push(row(`d${i}ci`, `${level} CI`, ok((g) => (of(g) ? span(of(g)?.interval, precision) : '')), ok((g) => (of(g) ? spanExact(of(g)?.interval) : '')), { indent: true }));
    if (d0.name === 'EC50' && reply.results.some((g) => g.profile?.ec50 !== undefined)) {
      block.push(row(`d${i}pi`, `${level} CI (profile)`, ok((g) => (g.profile?.ec50 ? span(g.profile.ec50.interval, precision) : '')), ok((g) => (g.profile?.ec50 ? spanExact(g.profile.ec50.interval) : '')), { indent: true }));
    }
    blocks.push(block);
  });
  rows.push(...byStatistic(blocks, cols.length));
  const fixed = reply.results.find((g) => g.fixed.length > 0);
  fixed?.fixed.forEach((f, i) => {
    rows.push(row(`fixed${i}`, `${f.name} (fixed)`, ok((g) => n(g.fixed[i]?.value, precision)), ok((g) => exact(g.fixed[i]?.value))));
  });
  // The bounds the user gave (contract 42), and whether the fit reached one.
  const bounded = reply.results.find((g) => g.bounds.length > 0);
  bounded?.bounds.forEach((b0, i) => {
    const of = (g: NonlinearResult) => g.bounds.find((b) => b.key === b0.key);
    rows.push(row(`bnd${i}`, `${b0.name} (bounds)`, ok((g) => { const b = of(g); return b ? boundsText(b, precision) : ''; })));
  });
  const checks = checkSheetRows(cols, (c) => (c.result && c.result.unavailable === undefined ? c.result.diagnostics : undefined), precision);
  if (checks.length > 0) rows.push(gap('g-checks'), ...checks);
  const variance = variancePowerSheetRows(cols, (c) => (c.result && c.result.unavailable === undefined ? c.result.variancePower : undefined), precision);
  if (variance.length > 0) rows.push(gap('g-variance'), ...variance);
  const models = comparisonSheetRows(cols, (c) => (c.result && c.result.unavailable === undefined ? c.result.modelComparison : undefined), precision);
  if (models.length > 0) rows.push(gap('g-models'), ...models);
  if (compared) {
    rows.push(gap('g-compare'));
    reply.comparison.forEach((c, i) => {
      const only = (f: () => string) => (col: Col) => (col.result ? '' : f());
      rows.push(row(`cmp${i}`, i === reply.comparison.length - 1 ? 'One curve for all: F (df1, df2)' : `Same ${c.parameter} in all: F (df1, df2)`, only(() => (c.statistic ? `${n(c.statistic, precision)} (${c.df1}, ${c.df2})` : '')), only(() => exact(c.statistic))));
      rows.push(row(`cmp${i}p`, 'P value', only(() => (c.p ? pCell(c.p.value) : c.unavailable ? 'NA' : '')), only(() => exact(c.p)), { indent: true }));
      // The fit that shares the parameter, as a result of its own (contract 69): the value the series have in common.
      (c.shared?.parameters ?? []).filter((q) => q.series === undefined).forEach((q, j) => {
        rows.push(row(`cmp${i}s${j}`, `Shared ${q.name}: estimate (SE)`, only(() => `${n(q.estimate, precision)} (${n(q.se, precision)})`), only(() => exact(q.estimate)), { indent: true }));
        rows.push(row(`cmp${i}s${j}ci`, `${level} CI`, only(() => span(q.interval, precision)), only(() => spanExact(q.interval)), { indent: true }));
      });
    });
  }
  return { corner: NONLINEAR_INFO[reply.options.model].label + (reply.options.weighting === undefined ? '' : `, weighted ${weightingName(reply.options.weighting)}`), columns: cols.map((c) => ({ id: c.id, label: c.label })), rows };
}

/** The corrected Akaike criterion of an unweighted least-squares fit, as R's AIC of the nls fit plus the small-sample term; null when it has none. */
function aicc(g: NonlinearResult): number | null {
  const ss = g.sumSq?.value;
  if (g.df === undefined || !(typeof ss === 'number' && ss > 0)) return null;
  const points = g.df + g.coefficients.length;
  const k = g.coefficients.length + 1; // the parameters and the residual variance
  if (points - k - 1 <= 0) return null;
  return points * (Math.log(2 * Math.PI) + 1 + Math.log(ss / points)) + 2 * k + (2 * k * (k + 1)) / (points - k - 1);
}

/** The bounds of a parameter in words: "0 to 90 (reached the upper bound)"; a missing bound is open. */
function boundsText(b: { lower?: number; upper?: number; reached?: 'lower' | 'upper' }, precision = PRECISION_DEFAULT): string {
  return `${b.lower === undefined ? 'no lower bound' : fmt(b.lower, precision)} to ${b.upper === undefined ? 'no upper bound' : fmt(b.upper, precision)}${b.reached ? ` (reached the ${b.reached} bound)` : ''}`;
}

/** A profile interval as text, with the ends cut at a bound marked. */
function profileSpan(p: { interval: RInterval; cut: Array<'lower' | 'upper'> }, precision: number): string {
  const base = span(p.interval, precision);
  return p.cut.length > 0 ? `${base} (cut at the ${p.cut.join(' and ')} bound)` : base;
}

/** What R said besides its numbers, and what the browser left out, one line each. */
export function nonlinearNotes(g: NonlinearResult, labels: Labels, reply: NonlinearReply): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) out.push({ id: g.id, label, text: `No curve: ${g.unavailable}.` });
  if (g.dropped > 0 && g.droppedByLog) out.push({ id: g.id, label, text: `${g.dropped} ${g.dropped === 1 ? 'point has' : 'points have'} an X of 0 or less, which has no logarithm, and ${g.dropped === 1 ? 'was' : 'were'} left out (untick the log X option to keep ${g.dropped === 1 ? 'it' : 'them'}).` });
  else if (g.dropped > 0) out.push({ id: g.id, label, text: `${g.dropped} ${g.dropped === 1 ? 'point has' : 'points have'} an X of 0 or less, which the curve cannot take on the concentration scale, and ${g.dropped === 1 ? 'was' : 'were'} left out (give X as its logarithm and choose "X is log10 of the concentration" to keep ${g.dropped === 1 ? 'it' : 'them'}).` });
  for (const f of g.fixed) out.push({ id: g.id, label, text: f.byUser ? `${f.name} is fixed at ${fmt(f.value.value)} in the Options: the curve has one parameter fewer, and one degree of freedom more.` : `${f.name} is fixed at ${fmt(f.value.value)}: ${f.reason}.` });
  if (g.unavailable === undefined && g.bounds.length > 0 && g.bounds.every((b) => b.reached === undefined)) out.push({ id: g.id, label, text: `The fit stayed inside the bounds of ${g.bounds.map((b) => b.name).join(', ')}: they did not change it.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  if (g.profile?.unavailable) out.push({ id: g.id, label, text: `No profile intervals: ${g.profile.unavailable}.` });
  else if (g.profile) {
    const cut = g.profile.coefficients.filter((p) => p.cut.length > 0).map((p) => p.name);
    if (cut.length > 0) out.push({ id: g.id, label, text: `The profile of ${cut.join(', ')} met a bound of the Options before it reached the limit of the interval: that end of the interval is the bound.` });
    for (const w of g.profile.warnings) out.push({ id: g.id, label, text: `R (profile): ${w.replace(/\s+/g, ' ')}.` });
  }
  if (g.unavailable === undefined && g.df !== undefined && g.df < 3) out.push({ id: g.id, label, text: `Only ${g.df} degrees of freedom are left: the intervals are wide and the fit may not be reliable.` });
  out.push(...checksNotes(g.id, label, g.diagnostics, g.unavailable === undefined));
  if (g.unavailable === undefined) out.push(...variancePowerNotes(g.id, label, g.variancePower), ...comparisonNotes(g.id, label, g.modelComparison));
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
    const profiled = g.profile && !g.profile.unavailable ? `; the profile-likelihood ${level} intervals are ${g.profile.coefficients.map((p) => `${p.name} [${F(p.interval[0].value)}, ${F(p.interval[1].value)}]`).join(', ')}` : '';
    const derived = g.derived.map((d) => (Number.isFinite(d.interval[0].value) ? `${d.name} = ${F(d.value.value)} (${level} CI [${F(d.interval[0].value)}, ${F(d.interval[1].value)}])` : `${d.name} = ${F(d.value.value)}`));
    const fixed = g.fixed.filter((f) => f.byUser).map((f) => `${f.name} = ${F(f.value.value)}`);
    const bounded = g.bounds.map((b) => `${b.name} ${boundsText(b, precision)}`);
    const kept = [...(fixed.length > 0 ? [`fixed in the Options: ${fixed.join(', ')}`] : []), ...(bounded.length > 0 ? [`bounded in the Options: ${bounded.join('; ')}`] : [])];
    return r`${name}: ${[...values, ...derived].join('; ')}${profiled}${kept.length > 0 ? ` (${kept.join('; ')})` : ''}. The curve explained ${F(g.rSquared.value * 100)}% of the variance of Y (R² = ${F(g.rSquared.value)}; Sy.x = ${F(g.sigma?.value ?? NaN)}; ${g.n} points, ${g.df} degrees of freedom).`;
  });
  const done = reply.results.filter((g) => g.unavailable === undefined).length;
  if (done >= 2) {
    for (const c of reply.comparison) {
      if (!c.statistic || !c.p || c.df1 === undefined) continue;
      const all = c === reply.comparison[reply.comparison.length - 1];
      const differs = c.p.value <= ALPHA;
      // The fit that shares the parameter, as a result of its own (contract 69): the common value, when the test did not reject sharing it.
      const common = (c.shared?.parameters ?? []).filter((q) => q.series === undefined).map((q) => ({ name: q.name, value: `${F(q.estimate.value)} (${level} CI [${F(q.interval[0].value)}, ${F(q.interval[1].value)}])` }));
      const shared = differs || common.length === 0 ? '' : all ? ` The common curve: ${common.map((q) => `${q.name} = ${q.value}`).join('; ')}.` : ` The common ${c.parameter} was ${common[0].value}.`;
      items.push([all
        ? `${differs ? 'One curve did not fit all the series' : 'One curve could not be rejected for all the series'}: F(${c.df1}, ${c.df2}) = ${F(c.statistic.value)}, ${pText(c.p.value)}.${shared}`
        : `The ${c.parameter} ${differs ? 'differed statistically significantly among the series' : 'did not differ statistically significantly among the series'} (F(${c.df1}, ${c.df2}) = ${F(c.statistic.value)}, ${pText(c.p.value)}).${shared}`]);
    }
  }
  const x = input.xLabel || 'X';
  const methods: Rich[] = [
    r`A ${b('nonlinear regression')} of Y on ${x} was fitted to each series by least squares with ${b('nls')}: ${b(info.label)}, ${info.equation}${reply.options.model === 'dr3' ? ' (the Hill slope was fixed at 1, or at -1 when Y falls with X, as the trend of the data showed)' : ''}. ${input.pooled ? 'Every replicate was a point of its own. ' : ''}Points with a missing X or Y were left out${info.doseResponse ? (reply.options.xScale === 'log10' ? `; X was taken as the base 10 logarithm of the concentration, so the curve has a LogEC50 and the EC50 is 10 to its power${reply.results.some((g) => g.droppedByLog) ? '; points with an X of 0 or less, which have no logarithm, were left out' : ''}` : '; X was the concentration, and points with an X of 0 or less were left out') : ''}. The starting values come from the data (the extremes of Y and the X halfway between them); if the first start did not converge other starts and the port algorithm with bounds were tried.`,
    ...(reply.options.weighting !== undefined ? [weightingMethods(reply.options.weighting)] : []),
    r`The ${b('coefficients')} are given with their asymptotic standard errors and ${level} confidence intervals (t distribution); the ${b('derived quantities')} (EC50 from LogEC50, the span, ECx, half-life or doubling time) have intervals by the ${b('delta method')} or by transforming the ends of the interval of a coefficient. ${b('R²')} is 1 minus the residual sum of squares over the total sum of squares. The ${b('curve')} on a graph, with its confidence and prediction bands, comes from the same fit by the delta method.`,
    ...(done >= 2 ? [r`With more than one series, the ${b('extra sum-of-squares F test')} compares, for each parameter, a fit that shares it among the series (the others kept separate) with the separate fits: F = ((SS shared - SS separate) / (df shared - df separate)) / (SS separate / df separate). A small P value says the parameter is not the same; the last test shares all of them (one curve for all). Each of these fits is a result of its own: the ${b('common value')} of the shared parameter (or parameters) is given with its standard error and interval from that fit, as the sheet shows; a parameter that the test rejected has a common value that describes no series well, so the Interpretation gives it only when the test did not reject it.`] : []),
    ...(reply.results.some((g) => g.fixed.some((f) => f.byUser) || g.bounds.length > 0)
      ? [r`Some parameters were ${b('constrained')}: a ${b('fixed')} parameter was written into the formula as a constant (the fit has one parameter fewer and one degree of freedom more), and a ${b('bounded')} one was kept between its bounds by the port algorithm of nls. A parameter that ends at a bound has no reliable standard error or interval (they assume it was free), and a constrained fit cannot fit better than the free one: a poor fit with a parameter at a bound says the bound is wrong or the model does not suit the data. EC50 and Kd are kept above 0.`]
      : []),
    ...(reply.results.some((g) => g.profile && !g.profile.unavailable)
      ? [r`The ${b('profile-likelihood intervals')} are those of ${b('confint')} on the nls fit (profile.nls): for each parameter in turn, the parameter is held at a value and the others refitted, and the interval is the set of values whose profile t statistic, sign(value - estimate) sqrt((SS held - SS fit) / s²), lies within the t quantiles. They need not be symmetric about the estimate, and they respect the curve where the t intervals can include impossible values; a limit the profile did not reach is shown as not calculated, or as the bound of the Options that stopped it.`]
      : []),
    r`The tests assume that the points are independent, that the scatter around the curve is roughly normal and has the same spread all along it, and that the curve describes the relation; the intervals of a nonlinear fit are approximate.`,
  ];
  const outliers = routMethods(reply.results);
  if (outliers) methods.splice(1, 0, outliers);
  // The checks of each curve: a block after the results, and their methods, when R sent them (contract 38).
  const checks = reply.results.flatMap((g) => {
    if (g.unavailable !== undefined || !g.diagnostics) return [];
    const s = input.series?.find((v) => v.id === g.id);
    return [checksSentence(labels[g.id] ?? g.id, g.diagnostics, 'the curve', xyPointName(s?.x, s?.y, precision), precision)];
  });
  if (checks.length > 0) methods.push(...checksMethods('x', 'nls', undefined, reply.results.some((g) => g.diagnostics?.outlier !== undefined), reply.results.some((g) => g.diagnostics?.points.covRatio !== undefined)));
  // The comparison with the second curve, when the analysis asked for one (contract 41).
  const compared = reply.results.flatMap((g) => (g.unavailable === undefined && g.modelComparison ? [comparisonSentence(labels[g.id] ?? g.id, g.modelComparison, precision, reply.options.constraints !== undefined)] : []));
  if (compared.length > 0) methods.push(comparisonMethods());
  const weights = reply.results.flatMap((g) => (g.unavailable === undefined && g.variancePower ? [variancePowerSentence(labels[g.id] ?? g.id, g.variancePower, level, precision)] : []));
  const after = [...(weights.length > 0 ? [{ heading: 'Estimated weights', items: weights }] : []), ...(compared.length > 0 ? [{ heading: 'Comparison of models', items: compared }] : []), ...(checks.length > 0 ? [{ heading: 'Checks of the fit', items: checks }] : [])];
  return buildInterpretation({ heading, items, after, tested: [], methods, software: reply.provenance, usesRstatix: false, usesLmtest: checks.length > 0 });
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
