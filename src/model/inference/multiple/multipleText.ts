import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import type { RNum } from '../rReply';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, span, spanExact, type ResultNote } from '../report';
import type { MultipleInput } from './multiple';
import type { MultipleCoefficient, MultipleReply, MultipleResult } from './multipleReply';
import { checkLines, checksMethods, checksNotes, checksSentence, pLabelOf, pointsSheets, rowPointName, type PointsTable } from '../diagnostics/diagnosticsText';
import { residualPlotFits } from '../diagnostics/residualPlotData';
import { powerName } from '../regression';

/** The results of a multiple linear regression as R sent them, as a sheet and as a report to read: the same formatting as the other analyses. */

export type Labels = Record<Id, string>;

/** The name of a coefficient: "Intercept", or the name of its predictor. */
export const termName = (c: Pick<MultipleCoefficient, 'name'>, labels: Labels) => (c.name === 'Intercept' ? 'Intercept' : labels[c.name] ?? c.name.split(' \u00d7 ').map((id) => labels[id] ?? id).join(' \u00d7 '));

/** The predictors' coefficients: every coefficient but the intercept (a fit through the origin has none). */
export const predictorTerms = <C extends Pick<MultipleCoefficient, 'name'>>(coefficients: readonly C[]): C[] => coefficients.filter((c) => c.name !== 'Intercept');

/** The variable explained as it was fitted: its name, or a power of it (log Weight, √Weight, 1/Weight, ...). */
const fittedName = (name: string, power: number | undefined) => (power === undefined ? name : powerName(power).replace('Y', name));

/** A variance inflation factor this large says the predictor is largely a combination of the others (a common rule of thumb). */
export const VIF_HIGH = 10;

/**
 * The sheet: a table of the coefficients, a row for each term with its estimate, standard error, interval, t, P value and variance
 * inflation factor, after the rows of the fit as a whole (its value in the first column, the P value of the F test in its column).
 */
export function multipleSheet(reply: MultipleReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  const level = pct(reply.options.level);
  const standardised = g?.coefficients.some((c) => c.beta !== undefined) === true;
  const columns = [
    { id: 'value', label: 'Value' },
    { id: 'se', label: 'Std. error' },
    { id: 'ci', label: `${level} CI` },
    { id: 't', label: 't' },
    { id: 'p', label: 'P value' },
    ...(convention !== 'none' ? [{ id: 'stars', label: 'Summary' }] : []),
    { id: 'vif', label: 'VIF' },
    ...(standardised ? [{ id: 'beta', label: 'Std. beta' }, { id: 'partial', label: 'Partial r' }, { id: 'semipartial', label: 'Semipartial r' }] : []),
  ];
  const blank = columns.map(() => '');
  // A row of the fit: its value in the first column and, for the F test, the P value in its own.
  const line = (key: string, label: string, value: string, full = value, p?: RNum): SheetRow => {
    const cells = [...blank];
    const exactCells = [...blank];
    cells[0] = value;
    exactCells[0] = full;
    if (p) {
      cells[4] = pCell(p.value);
      exactCells[4] = exact(p);
      if (convention !== 'none') cells[5] = stars(p.value, convention);
    }
    return { key, label, cells, exact: exactCells };
  };
  const gap = (key: string): SheetRow => ({ key, label: '', cells: [...blank], blank: true });
  const rows: SheetRow[] = [];
  if (!g) return { corner: 'Multiple regression (lm)', columns, rows };
  const done = g.unavailable === undefined;
  rows.push(line('n', 'Complete rows used', String(g.n)));
  if (g.incomplete > 0) rows.push(line('incomplete', 'Rows left out (a value missing)', String(g.incomplete)));
  if (done) {
    rows.push(line('df', 'Residual degrees of freedom', String(g.df ?? '')));
    const about0 = reply.options.origin === true ? ' (about 0)' : '';
    rows.push(line('r2', `R squared${about0}`, n(g.rSquared, precision), exact(g.rSquared)));
    rows.push(line('adj', `Adjusted R squared${about0}`, n(g.adjustedRSquared, precision), exact(g.adjustedRSquared)));
    rows.push(line('sigma', 'Residual standard error (Sy.x)', n(g.sigma, precision), exact(g.sigma)));
    if (g.fTest) rows.push(line('f', `F test of the model (df ${g.fTest.df1}, ${g.fTest.df2})`, n(g.fTest.statistic, precision), exact(g.fTest.statistic), g.fTest.p));
    rows.push(gap('g-coefficients'));
    g.coefficients.forEach((c, i) => {
      const cells = [n(c.estimate, precision), n(c.se, precision), span(c.interval, precision), n(c.statistic, precision), pCell(c.p.value), ...(convention !== 'none' ? [stars(c.p.value, convention)] : []), c.vif ? n(c.vif, precision) : '', ...(standardised ? [n(c.beta, precision), n(c.partial, precision), n(c.semipartial, precision)] : [])];
      const exactCells = [exact(c.estimate), exact(c.se), spanExact(c.interval), exact(c.statistic), exact(c.p), ...(convention !== 'none' ? [''] : []), c.vif ? exact(c.vif) : '', ...(standardised ? [exact(c.beta), exact(c.partial), exact(c.semipartial)] : [])];
      rows.push({ key: `c${i}`, label: termName(c, labels), cells, exact: exactCells });
    });
    // The checks of the fit (contract 36): each test with its statistic in the first column and its P value in its own.
    if (g.diagnostics) {
      rows.push(gap('g-checks'), line('chk', 'Checks of the fit', ''));
      for (const c of checkLines(g.diagnostics, precision)) rows.push({ ...line(`chk-${c.key}`, c.pKind ? `${c.label}; ${pLabelOf(c)}` : c.label, c.value, c.full, c.p), indent: true });
    }
  }
  return { corner: `${fittedName(labels[g.id] ?? g.id, reply.options.power)} (multiple regression${reply.options.origin === true ? ' through the origin' : ''}, lm)`, columns, rows };
}

/** What R said besides its numbers, and what the browser left out, one line each. */
export function multipleNotes(g: MultipleResult, labels: Labels): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) {
    const named = g.aliased.length > 0 ? ` (${g.aliased.map((a) => labels[a] ?? a).join(', ')}: leave ${g.aliased.length === 1 ? 'it' : 'them'} out in Options)` : '';
    out.push({ id: g.id, label, text: `No fit: ${g.unavailable}${named}.` });
  }
  if (g.incomplete > 0) out.push({ id: g.id, label, text: `${g.incomplete} ${g.incomplete === 1 ? 'row was' : 'rows were'} left out because a variable used had no value there.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  const high = g.coefficients.filter((c) => c.vif && c.vif.value >= VIF_HIGH);
  if (high.length > 0) out.push({ id: g.id, label, text: `${high.map((c) => termName(c, labels)).join(', ')} ${high.length === 1 ? 'has' : 'have'} a variance inflation factor of ${VIF_HIGH} or more: ${high.length === 1 ? 'it is' : 'they are'} largely explained by the other predictors, so ${high.length === 1 ? 'its coefficient is' : 'their coefficients are'} uncertain and hard to read on ${high.length === 1 ? 'its' : 'their'} own.` });
  const predictors = predictorTerms(g.coefficients).length;
  if (g.unavailable === undefined && g.df !== undefined && g.df < 10 && predictors > 1) out.push({ id: g.id, label, text: `Only ${g.df} residual degrees of freedom for ${predictors} predictors: the estimates are imprecise.` });
  out.push(...checksNotes(g.id, label, g.diagnostics, g.unavailable === undefined));
  return out;
}

/** The Interpretation: the fit, a line for each predictor, then the methods. */
export function multipleInterpretation(reply: MultipleReply, labels: Labels, heading: string, input: Pick<MultipleInput, 'averaged'>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const g = reply.results[0];
  const named = labels[reply.options.dependent] ?? reply.options.dependent;
  const power = reply.options.power;
  const origin = reply.options.origin === true;
  const dependent = fittedName(named, power);
  const items: Rich[] = [];
  if (!g || g.unavailable !== undefined || !g.fTest || !g.rSquared || g.df === undefined) items.push(r`${b(dependent)}: no fit, because ${g?.unavailable ?? 'R gave no fit'}.`);
  else {
    const f = g.fTest;
    items.push(r`The predictors together ${f.p.value <= ALPHA ? 'explained a statistically significant part' : 'did not explain a statistically significant part'} of ${b(dependent)} (F(${f.df1}, ${f.df2}) = ${F(f.statistic.value)}, ${pText(f.p.value)}): R² = ${F(g.rSquared.value)}, adjusted R² = ${F(g.adjustedRSquared?.value ?? NaN)}${origin ? ' (about 0)' : ''}, Sy.x = ${F(g.sigma?.value ?? NaN)}; ${g.n} complete rows.`);
    for (const c of predictorTerms(g.coefficients)) {
      const name = termName(c, labels);
      const significant = c.p.value <= ALPHA;
      items.push(r`${b(name)}: ${significant ? 'statistically significant' : 'not statistically significant'} with the other predictors held fixed (B = ${F(c.estimate.value)}, ${level} CI [${F(c.interval[0].value)}, ${F(c.interval[1].value)}], t(${g.df}) = ${F(c.statistic.value)}, ${pText(c.p.value)}${c.vif ? `; VIF = ${F(c.vif.value)}` : ''}).`);
    }
    // Which predictor matters most: the largest standardised coefficient (a fit with an intercept and more than one predictor).
    const ranked = predictorTerms(g.coefficients).filter((c) => c.beta !== undefined && Number.isFinite(c.beta.value)).sort((x, y) => Math.abs(y.beta!.value) - Math.abs(x.beta!.value));
    if (ranked.length > 1) items.push(r`In standard deviations, ${b(termName(ranked[0], labels))} has the largest effect on ${b(dependent)} (standardised coefficient ${F(ranked[0].beta!.value)}), then ${ranked.slice(1).map((c) => `${termName(c, labels)} (${F(c.beta!.value)})`).join(', ')}.`);
  }
  const predictors = reply.options.predictors.map((id) => labels[id] ?? id);
  const standardised = g?.coefficients.some((c) => c.beta !== undefined) === true;
  const methods: Rich[] = [
    r`A ${b('multiple linear regression')} of ${dependent} on ${predictors.join(', ')}${origin ? ', through the origin (no intercept),' : ''} was fitted by least squares with ${b('lm')}, on the rows where every one of these variables had a value${input.averaged ? ' (the replicates of a series were averaged, for one value in each row)' : ''}.`,
    r`The ${b('coefficients')} are given with their standard errors, ${level} confidence intervals and t tests against 0; each is the change of ${dependent} for one unit of its predictor with the other predictors held fixed. The ${b('F test')} compares the model with the one with no predictor. The ${b('variance inflation factor')} of a predictor is 1 / (1 - R²) of it regressed on the other predictors.`,
    ...(power !== undefined ? [r`Each value of ${named} was replaced by ${b(dependent)} before the fit (every value must be above 0): the coefficients, R², the tests and the checks of the fit are those of ${dependent}.`] : []),
    ...(origin ? [r`Without an intercept the residual degrees of freedom are n − p (p predictors), and ${b('R²')} and the adjusted R² are measured about 0, as R does for a model without an intercept, not about the mean: they are larger than for a model with an intercept and are not comparable with it. The ${b('F test')} then compares the model with ${dependent} = 0.`] : []),
    ...(standardised ? [r`The ${b('standardised coefficient')} (Std. beta) is the coefficient times the SD of its predictor over the SD of ${dependent}: the change of ${dependent} in its own SDs for one SD of the predictor, the other predictors held fixed, so predictors measured in different units can be compared. The ${b('partial correlation')} is the correlation of the predictor with ${dependent} once the other predictors are taken out of both (t / √(t² + df)); the ${b('semipartial correlation')} takes them out of the predictor only (t √((1 − R²) / df)), and its square is the part of the variance of ${dependent} that this predictor alone explains. A standardised coefficient is not a measure of importance when the predictors are correlated (see the VIF).`] : []),
    r`The tests assume that the rows are independent, that ${dependent} depends linearly on the predictors, and that the residuals are roughly normal with the same spread throughout.`,
  ];
  // The checks of the fit (contract 36), when R sent them.
  const checks = g && g.unavailable === undefined && g.diagnostics ? [checksSentence(dependent, g.diagnostics, 'the model', rowPointName, precision)] : [];
  if (checks.length > 0) methods.push(...checksMethods('rows', 'lm', g?.diagnostics?.boxCox?.level));
  return buildInterpretation({ heading, items, after: checks.length > 0 ? [{ heading: 'Checks of the fit', items: checks }] : [], tested: [], methods, software: reply.provenance, usesRstatix: false, usesLmtest: checks.length > 0 });
}

/** The Residuals tab: each complete row with its residuals and influence. */
export function multiplePointsSheets(reply: MultipleReply, precision = PRECISION_DEFAULT): PointsTable[] | undefined {
  const g = reply.results[0];
  return g && g.unavailable === undefined && g.diagnostics ? pointsSheets([{ label: g.id, d: g.diagnostics }], 'rows', precision, reply.options.power === undefined ? 'Y' : powerName(reply.options.power)) : undefined;
}

/** The plots of the residuals (the Residual plots tab), against the fitted value, and a note when there are none. */
export function multiplePlotFits(reply: MultipleReply, labels: Labels) {
  const g = reply.results[0];
  return residualPlotFits(g && g.unavailable === undefined ? [{ id: g.id, label: labels[g.id] ?? g.id, d: g.diagnostics, name: rowPointName }] : []);
}
