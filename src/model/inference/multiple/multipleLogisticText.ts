import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, span, spanExact, type ResultNote } from '../report';
import type { MultipleInput } from './multiple';
import type { Calibration, LogisticCoefficient, MultipleLogisticReply, MultipleLogisticResult } from './multipleLogisticReply';

/** The results of a multiple logistic regression as R sent them, as a sheet and as a report to read. */

type Labels = Record<Id, string>;

const termName = (c: Pick<LogisticCoefficient, 'name'>, labels: Labels) => (c.name === 'Intercept' ? 'Intercept' : labels[c.name] ?? c.name);
const predictorTerms = (g: MultipleLogisticResult) => g.coefficients.filter((c) => c.name !== 'Intercept');

/** A variance inflation factor this large says the predictor is largely a combination of the others (a common rule of thumb). */
const VIF_HIGH = 10;
/** Fewer events (or non-events) than this for each predictor: the estimates are unreliable (a common rule of thumb). */
const EPV_LOW = 10;

/** The sheet: the fit as a whole, then a row for each term with its coefficient, odds ratio and tests. */
export function multipleLogisticSheet(reply: MultipleLogisticReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  const level = pct(reply.options.level);
  const columns = [
    { id: 'value', label: 'B' },
    { id: 'se', label: 'Std. error' },
    { id: 'ci', label: `${level} CI` },
    { id: 'z', label: 'z (Wald)' },
    { id: 'p', label: 'P value (Wald)' },
    ...(convention !== 'none' ? [{ id: 'stars', label: 'Summary' }] : []),
    { id: 'or', label: 'Odds ratio' },
    { id: 'orci', label: `OR ${level} CI` },
    { id: 'lr', label: 'LR chi-squared' },
    { id: 'lrp', label: 'P value (LR)' },
    { id: 'vif', label: 'VIF' },
  ];
  const at = (id: string) => columns.findIndex((c) => c.id === id);
  const blank = columns.map(() => '');
  const line = (key: string, label: string, value: string, full = value, p?: { value: number }): SheetRow => {
    const cells = [...blank];
    const exactCells = [...blank];
    cells[0] = value;
    exactCells[0] = full;
    if (p) {
      cells[at('p')] = pCell(p.value);
      exactCells[at('p')] = String(p.value);
      if (convention !== 'none') cells[at('stars')] = stars(p.value, convention);
    }
    return { key, label, cells, exact: exactCells };
  };
  const gap = (key: string): SheetRow => ({ key, label: '', cells: [...blank], blank: true });
  const rows: SheetRow[] = [];
  const corner = 'Multiple logistic regression (glm)';
  if (!g) return { corner, columns, rows };
  rows.push(line('n', 'Complete rows used', String(g.n)));
  if (g.incomplete > 0) rows.push(line('incomplete', 'Rows left out (a value missing)', String(g.incomplete)));
  if (g.events !== undefined && g.nonEvents !== undefined) {
    rows.push(line('events', 'Events (Y = 1)', String(g.events)));
    rows.push(line('none', 'Non-events (Y = 0)', String(g.nonEvents)));
  }
  if (g.unavailable === undefined) {
    if (g.likelihoodRatio) rows.push(line('lr', `Likelihood-ratio test of the model (chi-squared, df ${g.likelihoodRatio.df})`, n(g.likelihoodRatio.statistic, precision), exact(g.likelihoodRatio.statistic), g.likelihoodRatio.p));
    const hl = g.calibration?.test;
    if (hl) rows.push(line('hl', `Hosmer-Lemeshow test (chi-squared, df ${hl.df})`, n(hl.statistic, precision), exact(hl.statistic), hl.p));
    rows.push(line('tjur', "Tjur's R squared", n(g.tjur, precision), exact(g.tjur)));
    rows.push(line('mcf', "McFadden's R squared", n(g.mcFadden, precision), exact(g.mcFadden)));
    rows.push(line('aic', 'AIC', n(g.aic, precision), exact(g.aic)));
    rows.push(gap('g-coefficients'));
    g.coefficients.forEach((c, i) => {
      const cells = [...blank];
      const ex = [...blank];
      const put = (id: string, cell: string, full = cell) => { cells[at(id)] = cell; ex[at(id)] = full; };
      put('value', n(c.estimate, precision), exact(c.estimate));
      put('se', n(c.se, precision), exact(c.se));
      put('ci', span(c.interval, precision), spanExact(c.interval));
      put('z', n(c.statistic, precision), exact(c.statistic));
      put('p', pCell(c.p.value), exact(c.p));
      if (convention !== 'none') put('stars', stars(c.p.value, convention), '');
      if (c.oddsRatio) {
        put('or', n(c.oddsRatio.value, precision), exact(c.oddsRatio.value));
        put('orci', span(c.oddsRatio.interval, precision), spanExact(c.oddsRatio.interval));
      }
      if (c.lrTest) {
        put('lr', n(c.lrTest.statistic, precision), exact(c.lrTest.statistic));
        put('lrp', pCell(c.lrTest.p.value), exact(c.lrTest.p));
      }
      if (c.vif) put('vif', n(c.vif, precision), exact(c.vif));
      rows.push({ key: `c${i}`, label: termName(c, labels), cells, exact: ex });
    });
  }
  return { corner: `${labels[g.id] ?? g.id} (${corner.toLowerCase()})`, columns, rows };
}

/** The groups of the calibration, as a table (Observed and Expected events, the mean fitted probability and the observed rate with its interval) and a note. */
export function calibrationTables(reply: MultipleLogisticReply, labels: Labels, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const g = reply.results[0];
  const c = g?.calibration;
  if (!g || !c || c.unavailable !== undefined || c.table.length === 0) return [];
  const level = pct(reply.options.level);
  const columns = c.table.map((_, i) => ({ id: `g${i}`, label: `Group ${i + 1}` }));
  const row = (key: string, label: string, f: (r: Calibration['table'][number]) => string, e: (r: Calibration['table'][number]) => string = f) => ({ key, label, cells: c.table.map(f), exact: c.table.map(e) });
  const sheet: Sheet = {
    corner: `Calibration of ${labels[g.id] ?? g.id} (groups of rows by fitted probability)`,
    columns,
    rows: [
      row('n', 'Rows', (r) => String(r.n)),
      row('o', 'Events observed', (r) => String(r.observed)),
      row('e', 'Events expected', (r) => n(r.expected, precision), (r) => exact(r.expected)),
      row('pb', 'Mean fitted probability', (r) => n(r.meanPredicted, precision), (r) => exact(r.meanPredicted)),
      row('rate', 'Observed rate', (r) => n(r.observedRate, precision), (r) => exact(r.observedRate)),
      row('ci', `Observed rate: ${level} CI (exact)`, (r) => span(r.interval, precision), (r) => spanExact(r.interval)),
    ],
  };
  const hl = c.test;
  const note = [
    hl ? `Hosmer-Lemeshow chi-squared = ${fmt(hl.statistic.value, precision)} on ${hl.df} df, ${pText(hl.p.value)}: a small P says the fitted probabilities do not match the observed rates; a large one is no proof that they do (the test is weak with few rows and depends on the grouping).` : '',
    'The rows are ordered by fitted probability and cut at its quantiles (at most ten groups, one for each 5 rows); the interval of an observed rate is exact (Clopper-Pearson).',
    c.lowExpected ? `${c.lowExpected} of ${c.groups} groups have fewer than 5 expected events or non-events: the chi-squared approximation is then poor.` : '',
  ].filter((t) => t !== '').join(' ');
  return [{ label: 'Calibration', sheet, note }];
}

/** What the calibration plot is drawn from (chart/export/calibrationPlot.ts). */
export interface CalibrationPlotFit {
  label: string;
  level: number;
  groups: Array<{ n: number; events: number; predicted: number; observed: number; lower: number; upper: number }>;
}

export function calibrationPlotFits(reply: MultipleLogisticReply, labels: Labels): CalibrationPlotFit[] {
  const g = reply.results[0];
  const c = g?.calibration;
  if (!g || !c || c.unavailable !== undefined || c.table.length === 0) return [];
  return [{ label: labels[g.id] ?? g.id, level: reply.options.level, groups: c.table.map((r) => ({ n: r.n, events: r.observed, predicted: r.meanPredicted.value, observed: r.observedRate.value, lower: r.interval[0].value, upper: r.interval[1].value })) }];
}

/** What R said besides its numbers, and what the browser left out, one line each. */
export function multipleLogisticNotes(g: MultipleLogisticResult, labels: Labels): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) {
    const named = g.aliased.length > 0 ? ` (${g.aliased.map((a) => labels[a] ?? a).join(', ')}: leave ${g.aliased.length === 1 ? 'it' : 'them'} out in Options)` : '';
    out.push({ id: g.id, label, text: `No fit: ${g.unavailable}${named}.` });
  }
  if (g.incomplete > 0) out.push({ id: g.id, label, text: `${g.incomplete} ${g.incomplete === 1 ? 'row was' : 'rows were'} left out because a variable used had no value there.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  const high = g.coefficients.filter((c) => c.vif && c.vif.value >= VIF_HIGH);
  if (high.length > 0) out.push({ id: g.id, label, text: `${high.map((c) => termName(c, labels)).join(', ')} ${high.length === 1 ? 'has' : 'have'} a variance inflation factor of ${VIF_HIGH} or more: ${high.length === 1 ? 'it is' : 'they are'} largely explained by the other predictors, so its odds ratio is imprecise.` });
  if (g.unavailable === undefined && g.calibration?.unavailable !== undefined) out.push({ id: g.id, label, text: `No calibration: ${g.calibration.unavailable}.` });
  if (g.unavailable === undefined && g.eventsPerPredictor && g.eventsPerPredictor.value < EPV_LOW) {
    out.push({ id: g.id, label, text: `${fmt(g.eventsPerPredictor.value, 3)} ${(g.events ?? 0) <= (g.nonEvents ?? 0) ? 'events' : 'non-events'} for each predictor (fewer than ${EPV_LOW}): the estimates of a logistic regression are unreliable with so few, and the intervals may be wide.` });
  }
  return out;
}

/** The Interpretation: the model, a line for each predictor, then the methods. */
export function multipleLogisticInterpretation(reply: MultipleLogisticReply, labels: Labels, heading: string, input: Pick<MultipleInput, 'averaged'>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const g = reply.results[0];
  const dependent = labels[reply.options.dependent] ?? reply.options.dependent;
  const items: Rich[] = [];
  if (!g || g.unavailable !== undefined || !g.likelihoodRatio) items.push(r`${b(dependent)}: no fit, because ${g?.unavailable ?? 'R gave no fit'}.`);
  else {
    const lr = g.likelihoodRatio;
    items.push(r`The predictors together ${lr.p.value <= ALPHA ? 'were statistically significantly related' : 'were not statistically significantly related'} to the probability that ${b(dependent)} is 1 (likelihood-ratio chi-squared(${lr.df}) = ${F(lr.statistic.value)}, ${pText(lr.p.value)}; Tjur's R² = ${F(g.tjur?.value ?? NaN)}; ${g.events ?? 0} events, ${g.nonEvents ?? 0} non-events).`);
    const hl = g.calibration?.test;
    if (hl) items.push(r`Calibration: ${hl.p.value <= ALPHA ? 'the fitted probabilities did not match the observed rates' : 'no evidence that the fitted probabilities did not match the observed rates'} (Hosmer-Lemeshow chi-squared(${hl.df}) = ${F(hl.statistic.value)}, ${pText(hl.p.value)}, ${g.calibration?.groups ?? 0} groups).`);
    for (const c of predictorTerms(g)) {
      if (!c.oddsRatio || !c.lrTest) continue;
      const significant = c.lrTest.p.value <= ALPHA;
      items.push(r`${b(termName(c, labels))}: ${significant ? 'statistically significant' : 'not statistically significant'} with the other predictors held fixed (adjusted odds ratio ${F(c.oddsRatio.value.value)}, ${level} CI [${F(c.oddsRatio.interval[0].value)}, ${F(c.oddsRatio.interval[1].value)}]; likelihood-ratio chi-squared(1) = ${F(c.lrTest.statistic.value)}, ${pText(c.lrTest.p.value)}). Each unit multiplies the odds of ${dependent} = 1 by ${F(c.oddsRatio.value.value)}.`);
    }
  }
  const predictors = reply.options.predictors.map((id) => labels[id] ?? id);
  const wald = g?.intervalMethod === 'wald';
  const methods: Rich[] = [
    r`A ${b('multiple logistic regression')} of the probability that ${dependent} is 1 (an event) rather than 0 on ${predictors.join(', ')} was fitted by maximum likelihood with ${b('glm')} (binomial family, logit link), on the rows where every one of these variables had a value${input.averaged ? ' (the replicates of a series were averaged first)' : ''}.`,
    r`The ${b('coefficients')} are on the log-odds scale, with Wald z tests and ${level} ${b(wald ? 'profile-likelihood intervals (Wald intervals where R could not make them)' : 'profile-likelihood intervals')}. The ${b('adjusted odds ratio')} of a predictor is e^B: the factor by which one unit of it multiplies the odds of an event with the other predictors held fixed. The ${b('likelihood-ratio test')} of each predictor compares the model with the model without it (R's drop1); it is more reliable than the Wald test, above all with few events.`,
    r`${b("Tjur's R²")} is the mean fitted probability of the events minus that of the non-events; ${b("McFadden's R²")} is 1 − deviance / null deviance. Neither is the proportion of variance explained that R² is in a linear regression.`,
    ...(g?.calibration?.test ? [r`The ${b('Hosmer-Lemeshow test')} orders the rows by fitted probability, cuts them into groups at its quantiles (at most ten, one for each 5 rows) and compares in each group the events observed with those expected (the sum of the fitted probabilities) by a chi-squared on the number of groups − 2 degrees of freedom; the calibration plot shows the same groups. It is approximate, depends on the grouping, and has little power with few rows.`] : []),
    r`The tests assume that the rows are independent and that the log-odds depend linearly on each predictor; with fewer than about ${EPV_LOW} events (or non-events) for each predictor the estimates and intervals are unreliable.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
