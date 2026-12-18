import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import type { RNum } from '../rReply';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, span, spanExact, type ResultNote } from '../report';
import type { MultipleInput } from './multiple';
import type { MultipleCoefficient, MultipleReply, MultipleResult } from './multipleReply';

/** The results of a multiple linear regression as R sent them, as a sheet and as a report to read: the same formatting as the other analyses. */

type Labels = Record<Id, string>;

/** The name of a coefficient: "Intercept", or the name of its predictor. */
const termName = (c: Pick<MultipleCoefficient, 'name'>, labels: Labels) => (c.name === 'Intercept' ? 'Intercept' : labels[c.name] ?? c.name);

/** A variance inflation factor this large says the predictor is largely a combination of the others (a common rule of thumb). */
const VIF_HIGH = 10;

/**
 * The sheet: a table of the coefficients, a row for each term with its estimate, standard error, interval, t, P value and variance
 * inflation factor, after the rows of the fit as a whole (its value in the first column, the P value of the F test in its column).
 */
export function multipleSheet(reply: MultipleReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  const level = pct(reply.options.level);
  const columns = [
    { id: 'value', label: 'Value' },
    { id: 'se', label: 'Std. error' },
    { id: 'ci', label: `${level} CI` },
    { id: 't', label: 't' },
    { id: 'p', label: 'P value' },
    ...(convention !== 'none' ? [{ id: 'stars', label: 'Summary' }] : []),
    { id: 'vif', label: 'VIF' },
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
    rows.push(line('r2', 'R squared', n(g.rSquared, precision), exact(g.rSquared)));
    rows.push(line('adj', 'Adjusted R squared', n(g.adjustedRSquared, precision), exact(g.adjustedRSquared)));
    rows.push(line('sigma', 'Residual standard error (Sy.x)', n(g.sigma, precision), exact(g.sigma)));
    if (g.fTest) rows.push(line('f', `F test of the model (df ${g.fTest.df1}, ${g.fTest.df2})`, n(g.fTest.statistic, precision), exact(g.fTest.statistic), g.fTest.p));
    rows.push(gap('g-coefficients'));
    g.coefficients.forEach((c, i) => {
      const cells = [n(c.estimate, precision), n(c.se, precision), span(c.interval, precision), n(c.statistic, precision), pCell(c.p.value), ...(convention !== 'none' ? [stars(c.p.value, convention)] : []), c.vif ? n(c.vif, precision) : ''];
      const exactCells = [exact(c.estimate), exact(c.se), spanExact(c.interval), exact(c.statistic), exact(c.p), ...(convention !== 'none' ? [''] : []), c.vif ? exact(c.vif) : ''];
      rows.push({ key: `c${i}`, label: termName(c, labels), cells, exact: exactCells });
    });
  }
  return { corner: `${labels[g.id] ?? g.id} (multiple regression, lm)`, columns, rows };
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
  if (g.unavailable === undefined && g.df !== undefined && g.df < 10 && g.coefficients.length > 2) out.push({ id: g.id, label, text: `Only ${g.df} residual degrees of freedom for ${g.coefficients.length - 1} predictors: the estimates are imprecise.` });
  return out;
}

export const multipleFootnote =
  'One variable is explained by the predictors chosen, by least squares (lm in R), on the rows where all of them have a value: Y = B0 + B1 X1 + B2 X2 + .... Each coefficient is the change of Y for one unit of its predictor with the other predictors held fixed; its P value is a t test against 0. The F test asks whether the predictors together explain any of Y. The variance inflation factor (VIF) of a predictor is 1 / (1 - R squared of it on the other predictors).';

/** The Interpretation: the fit, a line for each predictor, then the methods. */
export function multipleInterpretation(reply: MultipleReply, labels: Labels, heading: string, input: Pick<MultipleInput, 'averaged'>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const g = reply.results[0];
  const dependent = labels[reply.options.dependent] ?? reply.options.dependent;
  const items: Rich[] = [];
  if (!g || g.unavailable !== undefined || !g.fTest || !g.rSquared || g.df === undefined) items.push(r`${b(dependent)}: no fit, because ${g?.unavailable ?? 'R gave no fit'}.`);
  else {
    const f = g.fTest;
    items.push(r`The predictors together ${f.p.value <= ALPHA ? 'explained a statistically significant part' : 'did not explain a statistically significant part'} of ${b(dependent)} (F(${f.df1}, ${f.df2}) = ${F(f.statistic.value)}, ${pText(f.p.value)}): R² = ${F(g.rSquared.value)}, adjusted R² = ${F(g.adjustedRSquared?.value ?? NaN)}, Sy.x = ${F(g.sigma?.value ?? NaN)}; ${g.n} complete rows.`);
    for (const c of g.coefficients.slice(1)) {
      const name = termName(c, labels);
      const significant = c.p.value <= ALPHA;
      items.push(r`${b(name)}: ${significant ? 'statistically significant' : 'not statistically significant'} with the other predictors held fixed (B = ${F(c.estimate.value)}, ${level} CI [${F(c.interval[0].value)}, ${F(c.interval[1].value)}], t(${g.df}) = ${F(c.statistic.value)}, ${pText(c.p.value)}${c.vif ? `; VIF = ${F(c.vif.value)}` : ''}).`);
    }
  }
  const predictors = reply.options.predictors.map((id) => labels[id] ?? id);
  const methods: Rich[] = [
    r`A ${b('multiple linear regression')} of ${dependent} on ${predictors.join(', ')} was fitted by least squares with ${b('lm')}, on the rows where every one of these variables had a value${input.averaged ? ' (the replicates of a series were averaged, for one value in each row)' : ''}.`,
    r`The ${b('coefficients')} are given with their standard errors, ${level} confidence intervals and t tests against 0; each is the change of ${dependent} for one unit of its predictor with the other predictors held fixed. The ${b('F test')} compares the model with the one with no predictor. The ${b('variance inflation factor')} of a predictor is 1 / (1 - R²) of it regressed on the other predictors.`,
    r`The tests assume that the rows are independent, that ${dependent} depends linearly on the predictors, and that the residuals are roughly normal with the same spread throughout.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
