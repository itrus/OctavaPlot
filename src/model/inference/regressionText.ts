import type { Sheet, SheetRow } from '../project/resultSheet';
import type { Id, StarsConvention } from '../types';
import { stars } from './display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from './methods';
import { routMethods, routRows } from './rout/routText';
import { powerName, type RegressionInput } from './regression';
import type { LmResult, RegressionReply } from './regressionReply';
import { checkSheetRows, checksMethods, checksNotes, checksSentence, pointsSheets, xyPointName, type PointsTable } from './diagnostics/diagnosticsText';
import { residualPlotFits } from './diagnostics/residualPlotData';
import { lineComparisonWords } from './lines/lineCompare';
import { comparisonMethods, comparisonNotes, comparisonSentence, comparisonSheetRows } from './models/modelComparisonText';
import { variancePowerNotes, variancePowerSentence, variancePowerSheetRows } from './models/variancePower';
import { weightingMethods, weightingName } from './models/weighting';
import { byStatistic, ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, sheetRows, span, spanExact, type ResultNote } from './report';

/** The results of a linear regression as R sent them, as a sheet and as a report to read: the same formatting as the other analyses. */

type Labels = Record<Id, string>;

/** The powers of X of a polynomial, for a label: "X, X^2, X^3". */
const powersOf = (degree: number): string => ['X', ...Array.from({ length: degree - 1 }, (_, i) => `X^${i + 2}`)].join(', ');

/** The equation of a polynomial in words: "Y = B0 + B1 X + B2 X^2" (no B0 through the origin; `y` the power of Y fitted). */
const polynomialEquation = (degree: number, origin = false, y = 'Y'): string => `${y} = ${origin ? '' : 'B0 + '}B1 X${Array.from({ length: degree - 1 }, (_, i) => ` + B${i + 2} X^${i + 2}`).join('')}`;

/** What was fitted on the Y side: Y, or the power of Y of the reply (log Y, √Y, ...). */
const fittedY = (reply: Pick<RegressionReply, 'options'>): string => (reply.options.power === undefined ? 'Y' : powerName(reply.options.power));

/** Whether the fit of a reply is drawn as a curve: a polynomial, or a line fitted to a power of Y (taken back to Y it bends). */
export const fitsCurve = (reply: Pick<RegressionReply, 'options'>): boolean => reply.options.degree !== undefined || reply.options.power !== undefined;

/** The sheet: a column for each series with its fit, its coefficients (two for a line, one for each power of a polynomial) and its analysis of variance table. */
export function regressionSheet(reply: RegressionReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const items = reply.results;
  const { row, gap } = sheetRows(items);
  const level = pct(reply.options.level);
  // A line forced through the origin: R measures R squared about 0, not about the mean of Y.
  const origin = reply.options.origin === true;
  const degree = reply.options.degree;
  const ok = (f: (g: LmResult) => string) => (g: LmResult) => (g.unavailable === undefined ? f(g) : '');
  const rows = [
    row('n', 'Number of points', (g) => String(g.n)),
    ...routRows(items.map((g) => g.rout)),
    row('df', 'Residual degrees of freedom', ok((g) => String(g.df ?? ''))),
    row('r2', origin ? 'R squared (about 0)' : 'R squared', ok((g) => n(g.rSquared, precision)), ok((g) => exact(g.rSquared))),
    row('adj', origin ? 'Adjusted R squared (about 0)' : 'Adjusted R squared', ok((g) => n(g.adjustedRSquared, precision)), ok((g) => exact(g.adjustedRSquared))),
    row('sigma', 'Residual standard error (Sy.x)', ok((g) => n(g.sigma, precision)), ok((g) => exact(g.sigma))),
  ];
  const names = items.find((g) => g.coefficients.length > 0)?.coefficients.map((c) => c.name) ?? ['Intercept', 'Slope'];
  const blocks: SheetRow[][] = [];
  names.forEach((name, i) => {
    const of = (g: LmResult) => g.coefficients[i];
    const block: SheetRow[] = [];
    block.push(row(`c${i}`, name, ok((g) => n(of(g)?.estimate, precision)), ok((g) => exact(of(g)?.estimate))));
    block.push(row(`c${i}se`, 'Std. error', ok((g) => n(of(g)?.se, precision)), ok((g) => exact(of(g)?.se)), { indent: true }));
    block.push(row(`c${i}ci`, `${level} CI`, ok((g) => (of(g) ? span(of(g).interval, precision) : '')), ok((g) => (of(g) ? spanExact(of(g).interval) : '')), { indent: true }));
    block.push(row(`c${i}t`, 't', ok((g) => n(of(g)?.statistic, precision)), ok((g) => exact(of(g)?.statistic)), { indent: true }));
    block.push(row(`c${i}p`, 'P value', ok((g) => (of(g) ? pCell(of(g).p.value) : '')), ok((g) => exact(of(g)?.p)), { indent: true }));
    if (convention !== 'none') block.push(row(`c${i}s`, 'P value summary', ok((g) => (of(g) ? stars(of(g).p.value, convention) : '')), undefined, { indent: true }));
    blocks.push(block);
  });
  rows.push(...byStatistic(blocks, items.length));
  rows.push(gap('g-anova'));
  const sources = items.find((g) => g.anova.length > 0)?.anova.map((a) => a.source) ?? [];
  sources.forEach((source, i) => {
    const of = (g: LmResult) => g.anova[i];
    const regressionRow = i === 0;
    rows.push(row(`a${i}`, regressionRow ? (degree ? `ANOVA: Polynomial (${powersOf(degree)})` : 'ANOVA: Regression (X)') : `ANOVA: ${source}`, () => ''));
    rows.push(row(`a${i}df`, 'df', ok((g) => String(of(g)?.df ?? '')), undefined, { indent: true }));
    rows.push(row(`a${i}ss`, 'Sum of squares', ok((g) => n(of(g)?.sumSq, precision)), ok((g) => exact(of(g)?.sumSq)), { indent: true }));
    rows.push(row(`a${i}ms`, 'Mean square', ok((g) => n(of(g)?.meanSq, precision)), ok((g) => exact(of(g)?.meanSq)), { indent: true }));
    if (regressionRow) {
      rows.push(row('aF', 'F', ok((g) => n(of(g)?.statistic, precision)), ok((g) => exact(of(g)?.statistic)), { indent: true }));
      rows.push(row('aP', 'P value', ok((g) => (of(g) ? pCell(of(g).p.value) : '')), ok((g) => exact(of(g)?.p)), { indent: true }));
    }
  });
  const checks = checkSheetRows(items, (g) => (g.unavailable === undefined ? g.diagnostics : undefined), precision);
  if (checks.length > 0) rows.push(gap('g-checks'), ...checks);
  const variance = variancePowerSheetRows(items, (g) => (g.unavailable === undefined ? g.variancePower : undefined), precision);
  if (variance.length > 0) rows.push(gap('g-variance'), ...variance);
  const compared = comparisonSheetRows(items, (g) => (g.unavailable === undefined ? g.modelComparison : undefined), precision);
  if (compared.length > 0) rows.push(gap('g-models'), ...compared);
  const of = reply.options.power === undefined ? '' : ` of ${fittedY(reply)}`;
  const weighted = reply.options.weighting === undefined ? '' : `, weighted ${weightingName(reply.options.weighting)}`;
  return { corner: degree ? `Polynomial of degree ${degree}${of}${weighted} (lm)` : `Linear regression${of}${weighted} (lm)`, columns: items.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })), rows };
}

/** What R said besides its numbers, and what the browser left out or assumed, one line each. */
export function regressionNotes(g: LmResult, labels: Labels, input: Pick<RegressionInput, 'xLabel'>, polynomial = false): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) out.push({ id: g.id, label, text: `${polynomial ? 'No curve' : 'No line'}: ${g.unavailable}.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  if (g.unavailable === undefined && input.xLabel === '') out.push({ id: g.id, label, text: 'The X column has no name.' });
  out.push(...checksNotes(g.id, label, g.diagnostics, g.unavailable === undefined));
  if (g.unavailable === undefined) out.push(...variancePowerNotes(g.id, label, g.variancePower), ...comparisonNotes(g.id, label, g.modelComparison));
  return out;
}

/** The Residuals tabs: for each series a table of its points with their residuals and influence, by X and Y. */
export function regressionPointsSheets(reply: RegressionReply, labels: Labels, series: RegressionInput['series'], precision = PRECISION_DEFAULT): PointsTable[] | undefined {
  const fits = reply.results.flatMap((g) => {
    if (g.unavailable !== undefined || !g.diagnostics) return [];
    const s = series.find((v) => v.id === g.id);
    // The residuals are those of the power of Y that was fitted, so the Y beside them is that power too.
    const power = reply.options.power;
    const y = power === undefined ? s?.y : s?.y.map((v) => (power === 0 ? Math.log(v) : v ** power));
    return [{ label: labels[g.id] ?? g.id, d: g.diagnostics, x: s?.x, y }];
  });
  return fits.length > 0 ? pointsSheets(fits, 'xy', precision, fittedY(reply)) : undefined;
}

/** The Interpretation: a line for each series (slope, intercept, fit and the F test), then the methods. */
export function regressionInterpretation(reply: RegressionReply, labels: Labels, heading: string, xLabel: string, pooled: boolean, precision = PRECISION_DEFAULT, series: RegressionInput['series'] = []): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const x = xLabel || 'X';
  const origin = reply.options.origin === true;
  const degree = reply.options.degree;
  const y = fittedY(reply);
  const items: Rich[] = reply.results.map((g): Rich => {
    const name = b(labels[g.id] ?? g.id);
    if (degree !== undefined) return polynomialItem(g, name, degree, x, level, F, origin, y);
    if (g.unavailable !== undefined || g.coefficients.length < (origin ? 1 : 2) || g.anova.length < 1 || !g.rSquared || g.df === undefined) return r`${name}: no line, because ${g.unavailable ?? 'R gave no fit'}.`;
    const slope = g.coefficients[origin ? 0 : 1];
    const intercept = origin ? undefined : g.coefficients[0];
    const where = intercept ? `; intercept = ${F(intercept.estimate.value)}, ${level} CI [${F(intercept.interval[0].value)}, ${F(intercept.interval[1].value)}]` : '; the line was forced through the origin';
    const explained = origin ? `of the sum of squares of Y about 0` : `of the variance of ${y}`;
    const significant = slope.p.value <= ALPHA;
    const a = g.anova[0];
    return r`${name}: ${significant ? `${y} depended statistically significantly on ${x}` : `${y} did not depend statistically significantly on ${x}`} (slope = ${F(slope.estimate.value)}, ${level} CI [${F(slope.interval[0].value)}, ${F(slope.interval[1].value)}], t(${g.df}) = ${F(slope.statistic.value)}, ${pText(slope.p.value)}${where}). The line explained ${F(g.rSquared.value * 100)}% ${explained} (R² = ${F(g.rSquared.value)}; F(${a.df}, ${g.df}) = ${F(a.statistic.value)}, ${pText(a.p.value)}; ${g.n} points).`;
  });
  const methods: Rich[] = degree !== undefined ? polynomialMethods(degree, x, level, pooled, origin, y) : [
    r`A ${b('linear regression')} of Y on ${x} was fitted to each series by least squares with ${b('lm')}${origin ? ', forced through the origin (the intercept is 0)' : ''}. ${pooled ? 'Every replicate was a point of its own. ' : ''}Points with a missing X or Y were left out. The ${b('coefficients')} were tested against 0 with t tests and given with ${level} confidence intervals; the ${b('analysis of variance table')} (${b('anova')}) tests the slope with F, which for one predictor is the square of its t. The ${b('fitted line')} drawn on a graph, with its ${b('confidence band')} (where the line itself lies) and its ${b('prediction band')} (where new values lie), comes from ${b('predict')} at ${level}.`,
    ...(origin ? [r`Without an intercept the residual degrees of freedom are n − 1, and ${b('R²')} and the adjusted R² are measured about 0, as R does for a model without an intercept, not about the mean of Y: they are larger than for a line with an intercept and are not comparable with it. The P value of the slope is the same as that of the F test.`] : []),
    r`The tests assume that the points are independent, that the residuals are roughly normal with the same spread along the line, and that a straight line describes the relation.`,
  ];
  if (reply.options.power !== undefined) methods.splice(1, 0, powerMethods(reply.options.power));
  if (reply.options.weighting !== undefined) methods.splice(1, 0, weightingMethods(reply.options.weighting));
  const outliers = routMethods(reply.results);
  if (outliers) methods.splice(1, 0, outliers);
  // The checks of each fit: a block after the results, and their methods, when R sent them (contract 36).
  const shape = reply.options.degree !== undefined ? 'the polynomial' : origin ? 'a line through the origin' : 'a straight line';
  const checks = reply.results.flatMap((g) => {
    if (g.unavailable !== undefined || !g.diagnostics) return [];
    const s = series.find((v) => v.id === g.id);
    return [checksSentence(labels[g.id] ?? g.id, g.diagnostics, shape, xyPointName(s?.x, s?.y, precision), precision)];
  });
  const boxCoxLevel = reply.results.find((g) => g.unavailable === undefined && g.diagnostics?.boxCox?.level !== undefined)?.diagnostics?.boxCox?.level;
  if (checks.length > 0) methods.push(...checksMethods('x', 'lm', boxCoxLevel));
  // The comparison with the second model, when the analysis asked for one (contract 41).
  const compared = reply.results.flatMap((g) => (g.unavailable === undefined && g.modelComparison ? [comparisonSentence(labels[g.id] ?? g.id, g.modelComparison, precision)] : []));
  if (compared.length > 0) methods.push(comparisonMethods());
  const lines = lineComparisonWords(reply.lineComparison, labels, reply.options.level, precision);
  if (lines) methods.push(...lines.methods);
  const weights = reply.results.flatMap((g) => (g.unavailable === undefined && g.variancePower ? [variancePowerSentence(labels[g.id] ?? g.id, g.variancePower, level, precision)] : []));
  const after = [...(weights.length > 0 ? [{ heading: 'Estimated weights', items: weights }] : []), ...(compared.length > 0 ? [{ heading: 'Comparison of models', items: compared }] : []), ...(lines ? [{ heading: 'Comparison of lines', items: lines.items }] : []), ...(checks.length > 0 ? [{ heading: 'Checks of the fit', items: checks }] : [])];
  return buildInterpretation({ heading, items, after, tested: [], methods, software: reply.provenance, usesRstatix: false, usesLmtest: checks.length > 0 });
}

/**
 * A polynomial of one series in words: how much of the variance it explained and the F test of all its powers, the coefficients, and the t test of the highest
 * power, which is the test of the polynomial against one of a degree less (the same P as the F test of adding that power last).
 */
function polynomialItem(g: LmResult, name: Rich[number], degree: number, x: string, level: string, F: (v: number) => string, origin = false, y = 'Y'): Rich {
  if (g.unavailable !== undefined || g.coefficients.length !== degree + (origin ? 0 : 1) || g.anova.length < 1 || !g.rSquared || !g.adjustedRSquared || g.df === undefined) return r`${name}: no curve, because ${g.unavailable ?? 'R gave no fit'}.`;
  const a = g.anova[0];
  const top = g.coefficients[g.coefficients.length - 1];
  const each = g.coefficients.map((c) => `${c.name} ${F(c.estimate.value)} [${F(c.interval[0].value)}, ${F(c.interval[1].value)}]`).join('; ');
  const needed = top.p.value <= ALPHA;
  return r`${name}: the polynomial of degree ${degree} in ${x}${origin ? ' through the origin' : ''} explained ${F(g.rSquared.value * 100)}% ${origin ? 'of the sum of squares of Y about 0' : `of the variance of ${y}`} (R² = ${F(g.rSquared.value)}, adjusted R² = ${F(g.adjustedRSquared.value)}; F(${a.df}, ${g.df}) = ${F(a.statistic.value)}, ${pText(a.p.value)}; ${g.n} points). The coefficients, with ${level} confidence intervals: ${each}. The highest power, ${top.name}, ${needed ? `was statistically significant (t(${g.df}) = ${F(top.statistic.value)}, ${pText(top.p.value)}): a polynomial of degree ${degree - 1} would not describe the data as well` : `was not statistically significant (t(${g.df}) = ${F(top.statistic.value)}, ${pText(top.p.value)}): a polynomial of degree ${degree - 1}${degree === 2 ? ' (a straight line)' : ''} may describe the data as well`}.`;
}

/** The methods of a polynomial (through the origin: no intercept, X scaled but not centred; `y` the power of Y fitted). */
function polynomialMethods(degree: number, x: string, level: string, pooled: boolean, origin = false, y = 'Y'): Rich[] {
  const k = degree + (origin ? 0 : 1);
  return [
    origin
      ? r`A ${b(`polynomial regression of degree ${degree}`)} of ${y} on ${x} ${b('through the origin')}, ${polynomialEquation(degree, true, y)} (no intercept), was fitted to each series by least squares with ${b('lm')}. ${pooled ? 'Every replicate was a point of its own. ' : ''}Points with a missing X or Y were left out. X was scaled by the root of its mean square but not centred, so that the curve still passes through 0 (lm(y ~ 0 + poly(z, ${degree}, raw = TRUE)), z = X / √mean(X²)); the coefficients and their covariance were then converted to those of the powers of X, which are reported. Without an intercept ${b('R²')} and the adjusted R² are measured about 0, as R does, and are not comparable with those of a fit with an intercept.`
      : r`A ${b(`polynomial regression of degree ${degree}`)} of ${y} on ${x}, ${polynomialEquation(degree, false, y)}, was fitted to each series by least squares with ${b('lm')}. ${pooled ? 'Every replicate was a point of its own. ' : ''}Points with a missing X or Y were left out. X was centred on its mean and scaled by its standard deviation before the powers were taken (lm(y ~ poly(z, ${degree}, raw = TRUE)), z = (X − mean) / SD), because the powers of an X far from 0 are nearly collinear; the coefficients and their covariance were then converted to those of the powers of X, which are reported.`,
    ...(y === 'Y' ? [] : [powerMethodsOf(y)]),
    r`The ${b('coefficients')} were tested against 0 with t tests on n − ${k} degrees of freedom and given with ${level} confidence intervals. The t test of the highest power is the test of this polynomial against one of a degree less. The ${b('analysis of variance table')} tests all the powers together with F on ${degree} and n − ${k} degrees of freedom. The ${b('fitted curve')} drawn on a graph, with its ${b('confidence band')} and ${b('prediction band')}, comes from ${b('predict')} at ${level}. A polynomial is not to be trusted beyond the data, and a high degree follows the scatter of the points rather than the relation.`,
    r`The tests assume that the points are independent, that the residuals are roughly normal with the same spread along the curve, and that a polynomial of degree ${degree} describes the relation.`,
  ];
}

/** The methods of a fit to a power of Y. */
const powerMethods = (power: number): Rich => powerMethodsOf(powerName(power));
const powerMethodsOf = (y: string): Rich =>
  r`Each Y was replaced by ${b(y)} before the fit (every Y must be above 0): the coefficients, R², the tests and the checks of the fit are those of ${y}. The ${b('fitted curve')} on a graph and its bands were taken back to the scale of Y by the inverse of the power (the band of a negative power turned round, as the power reverses the order); taken back, the fit is the median of Y when the errors of ${y} are symmetric, not its mean.`;

/** The plots of the residuals of each fitted series (the Residual plots tab), against X, and a note for a series that has none. */
export function regressionPlotFits(reply: RegressionReply, labels: Labels, series: RegressionInput['series'], precision = PRECISION_DEFAULT) {
  return residualPlotFits(reply.results.filter((g) => g.unavailable === undefined).map((g) => {
    const s = series.find((v) => v.id === g.id);
    return { id: g.id, label: labels[g.id] ?? g.id, d: g.diagnostics, name: xyPointName(s?.x, s?.y, precision), x: s?.x };
  }));
}
