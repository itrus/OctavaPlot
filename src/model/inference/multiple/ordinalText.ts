import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, span, spanExact, type ResultNote } from '../report';
import type { MultipleInput } from './multiple';
import type { OrdinalCoefficient, OrdinalReply, OrdinalResult } from './ordinalReply';

/** The results of an ordinal regression as R sent them, as sheets and as a report to read. */

type Labels = Record<Id, string>;

const termName = (c: Pick<OrdinalCoefficient, 'name'>, labels: Labels) => labels[c.name] ?? c.name;

/** A variance inflation factor this large says the predictor is largely a combination of the others (a common rule of thumb). */
const VIF_HIGH = 10;
/** Fewer rows than this in the smallest category for each predictor: the estimates are unreliable (a common rule of thumb). */
const PER_PREDICTOR_LOW = 10;

const brantOf = (g: OrdinalResult) => (g.proportionalOdds && 'all' in g.proportionalOdds ? g.proportionalOdds : undefined);

export function ordinalSheet(reply: OrdinalReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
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
  const corner = 'Ordinal regression (MASS::polr, proportional odds)';
  if (!g) return { corner, columns, rows };
  rows.push(line('n', 'Complete rows used', String(g.n)));
  if (g.incomplete > 0) rows.push(line('incomplete', 'Rows left out (a value missing)', String(g.incomplete)));
  for (const c of g.categories) rows.push(line(`k${c.value}`, `Category ${c.value}: rows`, String(c.n)));
  if (g.unavailable === undefined) {
    if (g.likelihoodRatio) rows.push(line('lr', `Likelihood-ratio test of the model (chi-squared, df ${g.likelihoodRatio.df})`, n(g.likelihoodRatio.statistic, precision), exact(g.likelihoodRatio.statistic), g.likelihoodRatio.p));
    const brant = brantOf(g);
    if (brant) rows.push(line('brant', `Brant test of proportional odds (chi-squared, df ${brant.all.df})`, n(brant.all.statistic, precision), exact(brant.all.statistic), brant.all.p));
    if (g.mcFadden) rows.push(line('mcf', "McFadden's R squared", n(g.mcFadden, precision), exact(g.mcFadden)));
    if (g.aic) rows.push(line('aic', 'AIC', n(g.aic, precision), exact(g.aic)));
    if (g.classification) rows.push(line('acc', `Classified correctly (the commonest category alone: ${fmt(100 * g.classification.commonest.value, 3)}%)`, `${fmt(100 * g.classification.accuracy.value, 3)}%`, exact(g.classification.accuracy)));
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
    rows.push(gap('g-thresholds'));
    g.thresholds.forEach((t, i) => {
      const cells = [...blank];
      const ex = [...blank];
      cells[0] = n(t.estimate, precision); ex[0] = exact(t.estimate);
      cells[1] = n(t.se, precision); ex[1] = exact(t.se);
      rows.push({ key: `t${i}`, label: `Threshold ${t.name}`, cells, exact: ex });
    });
  }
  return { corner: `${labels[g.id] ?? g.id} (${corner.toLowerCase()})`, columns, rows };
}

/** The test of proportional odds for each predictor, and the classification table, each a tab after the Results. */
export function ordinalTables(reply: OrdinalReply, labels: Labels, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const g = reply.results[0];
  if (!g || g.unavailable !== undefined) return [];
  const out: Array<{ label: string; sheet: Sheet; note: string }> = [];
  const brant = brantOf(g);
  if (brant) {
    const sheet: Sheet = {
      corner: `Brant test of proportional odds for ${labels[g.id] ?? g.id}`,
      columns: [{ id: 'chi', label: 'Chi-squared' }, { id: 'df', label: 'df' }, { id: 'p', label: 'P value' }],
      rows: [
        ...brant.byPredictor.map((t, i) => ({ key: `b${i}`, label: labels[t.name] ?? t.name, cells: [n(t.statistic, precision), String(t.df), pCell(t.p.value)], exact: [exact(t.statistic), String(t.df), exact(t.p)] })),
        { key: 'all', label: 'All predictors together', cells: [n(brant.all.statistic, precision), String(brant.all.df), pCell(brant.all.p.value)], exact: [exact(brant.all.statistic), String(brant.all.df), exact(brant.all.p)] },
      ],
    };
    out.push({ label: 'Proportional odds', sheet, note: 'Each test asks whether the coefficient of a predictor is the same at every cut between neighbouring categories (Wald test on the separate binary logistic regressions of y above each cut). A small P says the odds ratio differs between cuts, so one common odds ratio does not describe the data well; a large P is no proof that it does.' });
  }
  const c = g.classification;
  if (c) {
    const sheet: Sheet = {
      corner: `Classification of ${labels[g.id] ?? g.id} (rows observed, columns predicted)`,
      columns: [...c.categories.map((v) => ({ id: `c${v}`, label: `Predicted ${v}` })), { id: 'total', label: 'Rows' }],
      rows: c.categories.map((v, i) => ({ key: `o${v}`, label: `Observed ${v}`, cells: [...c.counts[i].map(String), String(c.counts[i].reduce((a, x) => a + x, 0))] })),
    };
    out.push({ label: 'Classification', sheet, note: `Each row is put in the category the model finds most probable: ${fmt(100 * c.accuracy.value, 3)}% are right, against ${fmt(100 * c.commonest.value, 3)}% if every row were put in the commonest category. The same rows were used to fit and to classify, so the accuracy is optimistic.` });
  }
  return out;
}

export function ordinalNotes(g: OrdinalResult, labels: Labels): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) {
    const named = g.aliased.length > 0 ? ` (${g.aliased.map((a) => labels[a] ?? a).join(', ')}: leave ${g.aliased.length === 1 ? 'it' : 'them'} out in Options)` : '';
    out.push({ id: g.id, label, text: `No fit: ${g.unavailable}${named}.` });
  }
  if (g.incomplete > 0) out.push({ id: g.id, label, text: `${g.incomplete} ${g.incomplete === 1 ? 'row was' : 'rows were'} left out because a variable used had no value there.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  if (g.unavailable === undefined) {
    const brant = brantOf(g);
    if (brant && brant.all.p.value <= ALPHA) {
      const which = brant.byPredictor.filter((t) => t.p.value <= ALPHA).map((t) => labels[t.name] ?? t.name);
      out.push({ id: g.id, label, text: `The test of proportional odds is statistically significant (${pText(brant.all.p.value)}${which.length > 0 ? `; ${which.join(', ')}` : ''}): the effect of a predictor differs between the cuts, so a single odds ratio is a summary that hides this. A multinomial regression does not assume it.` });
    }
    if (g.proportionalOdds && 'unavailable' in g.proportionalOdds) out.push({ id: g.id, label, text: `The test of proportional odds was not made: ${g.proportionalOdds.unavailable}.` });
    if (g.categories.length > 0 && g.coefficients.length > 0) {
      const smallest = Math.min(...g.categories.map((c) => c.n));
      if (smallest / g.coefficients.length < PER_PREDICTOR_LOW) out.push({ id: g.id, label, text: `The smallest category has ${smallest} rows, fewer than ${PER_PREDICTOR_LOW} for each of the ${g.coefficients.length} predictor${g.coefficients.length === 1 ? '' : 's'}: the estimates are unreliable.` });
    }
  }
  const high = g.coefficients.filter((c) => c.vif && c.vif.value >= VIF_HIGH);
  if (high.length > 0) out.push({ id: g.id, label, text: `${high.map((c) => termName(c, labels)).join(', ')} ${high.length === 1 ? 'has' : 'have'} a variance inflation factor of ${VIF_HIGH} or more: ${high.length === 1 ? 'it is' : 'they are'} largely explained by the other predictors, so its odds ratio is imprecise.` });
  return out;
}

export function ordinalInterpretation(reply: OrdinalReply, labels: Labels, heading: string, input: Pick<MultipleInput, 'averaged'>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const g = reply.results[0];
  const dependent = labels[reply.options.dependent] ?? reply.options.dependent;
  const items: Rich[] = [];
  if (!g || g.unavailable !== undefined || !g.likelihoodRatio) items.push(r`${b(dependent)}: no fit, because ${g?.unavailable ?? 'R gave no fit'}.`);
  else {
    const lr = g.likelihoodRatio;
    items.push(r`The predictors together ${lr.p.value <= ALPHA ? 'were statistically significantly related' : 'were not statistically significantly related'} to the order of the categories of ${dependent} (likelihood-ratio chi-squared(${lr.df}) = ${F(lr.statistic.value)}, ${pText(lr.p.value)}; ${g.n} rows in ${g.categories.length} categories).`);
    for (const c of g.coefficients) {
      if (!c.oddsRatio || !c.lrTest) continue;
      const significant = c.lrTest.p.value <= ALPHA;
      items.push(r`${b(termName(c, labels))}: ${significant ? 'statistically significant' : 'not statistically significant'} with the other predictors held fixed (odds ratio ${F(c.oddsRatio.value.value)}, ${level} CI [${F(c.oddsRatio.interval[0].value)}, ${F(c.oddsRatio.interval[1].value)}]; likelihood-ratio chi-squared(1) = ${F(c.lrTest.statistic.value)}, ${pText(c.lrTest.p.value)}). Each unit multiplies the odds of being in a higher category rather than a lower one by ${F(c.oddsRatio.value.value)}, at every cut.`);
    }
    const brant = brantOf(g);
    if (brant) items.push(r`Brant test of proportional odds: chi-squared(${brant.all.df}) = ${F(brant.all.statistic.value)}, ${pText(brant.all.p.value)}; ${brant.all.p.value <= ALPHA ? 'the assumption of one odds ratio for every cut is doubtful.' : 'no evidence against one odds ratio for every cut.'}`);
    if (g.classification) items.push(r`The model put ${F(100 * g.classification.accuracy.value)}% of the rows in their observed category, against ${F(100 * g.classification.commonest.value)}% for always naming the commonest category (the same rows were used to fit and to classify).`);
  }
  const predictors = reply.options.predictors.map((id) => labels[id] ?? id);
  const methods: Rich[] = [
    r`An ${b('ordinal (proportional-odds) logistic regression')} of the category of ${dependent} on ${predictors.join(', ')} was fitted by maximum likelihood with ${b('polr')} (MASS), the categories being ordered by their value, on the rows where every one of these variables had a value${input.averaged ? ' (the replicates of a series were averaged first)' : ''}. The log odds of being in a category at or below a cut is a threshold minus a linear combination of the predictors, with one set of coefficients for all cuts.`,
    r`The ${b('coefficients')} have Wald z tests and ${level} ${b('profile-likelihood intervals')} (Wald intervals where R could not make them). The ${b('odds ratio')} of a predictor is e^B: the factor by which one unit of it multiplies the odds of a higher category rather than a lower one, the same at every cut, with the other predictors held fixed. The ${b('likelihood-ratio test')} of a predictor refits the model without it; the test of the model is against the thresholds alone.`,
    r`The ${b('Brant test')} compares the slopes of the separate binary logistic regressions of the category being above each cut: a Wald test, with their joint covariance, that neighbouring cuts have the same slopes. The tests assume that the rows are independent and that the log odds are linear in the predictors. ${b('McFadden R squared')} is 1 minus the ratio of the log-likelihoods of the model and of the thresholds alone.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
