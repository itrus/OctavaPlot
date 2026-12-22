import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, span, spanExact, type ResultNote } from '../report';
import type { MultipleInput } from './multiple';
import type { MultinomialCoefficient, MultinomialReply, MultinomialResult } from './multinomialReply';

/** The results of a multinomial regression as R sent them, as sheets and as a report to read. */

type Labels = Record<Id, string>;

const termName = (c: Pick<MultinomialCoefficient, 'name'>, labels: Labels) => (c.name === 'Intercept' ? 'Intercept' : labels[c.name] ?? c.name);
/** A category is named by its value. */
const cat = (v: number) => String(v);

/** A variance inflation factor this large says the predictor is largely a combination of the others (a common rule of thumb). */
const VIF_HIGH = 10;
/** Fewer rows than this in the smallest category for each predictor: the estimates are unreliable (a common rule of thumb). */
const PER_PREDICTOR_LOW = 10;

export function multinomialSheet(reply: MultinomialReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  const level = pct(reply.options.level);
  const columns = [
    { id: 'value', label: 'B' },
    { id: 'se', label: 'Std. error' },
    { id: 'ci', label: `${level} CI` },
    { id: 'z', label: 'z (Wald)' },
    { id: 'p', label: 'P value (Wald)' },
    ...(convention !== 'none' ? [{ id: 'stars', label: 'Summary' }] : []),
    { id: 'rrr', label: 'Relative risk ratio' },
    { id: 'rrrci', label: `RRR ${level} CI` },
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
  const corner = 'Multinomial regression (nnet::multinom)';
  if (!g) return { corner, columns, rows };
  rows.push(line('n', 'Complete rows used', String(g.n)));
  if (g.incomplete > 0) rows.push(line('incomplete', 'Rows left out (a value missing)', String(g.incomplete)));
  for (const c of g.categories) rows.push(line(`k${c.value}`, `Category ${cat(c.value)}${c.value === g.reference ? ' (reference)' : ''}: rows`, String(c.n)));
  if (g.unavailable === undefined) {
    if (g.likelihoodRatio) rows.push(line('lr', `Likelihood-ratio test of the model (chi-squared, df ${g.likelihoodRatio.df})`, n(g.likelihoodRatio.statistic, precision), exact(g.likelihoodRatio.statistic), g.likelihoodRatio.p));
    if (g.mcFadden) rows.push(line('mcf', "McFadden's R squared", n(g.mcFadden, precision), exact(g.mcFadden)));
    if (g.aic) rows.push(line('aic', 'AIC', n(g.aic, precision), exact(g.aic)));
    if (g.classification) rows.push(line('acc', 'Classified correctly (the commonest category alone: ' + fmt(100 * g.classification.commonest.value, 3) + '%)', `${fmt(100 * g.classification.accuracy.value, 3)}%`, exact(g.classification.accuracy)));
    g.models.forEach((m, mi) => {
      rows.push(gap(`g${mi}`));
      m.coefficients.forEach((c, i) => {
        const cells = [...blank];
        const ex = [...blank];
        const put = (id: string, cell: string, full = cell) => { cells[at(id)] = cell; ex[at(id)] = full; };
        put('value', n(c.estimate, precision), exact(c.estimate));
        put('se', n(c.se, precision), exact(c.se));
        put('ci', span(c.interval, precision), spanExact(c.interval));
        put('z', n(c.statistic, precision), exact(c.statistic));
        put('p', pCell(c.p.value), exact(c.p));
        if (convention !== 'none') put('stars', stars(c.p.value, convention), '');
        if (c.relativeRisk) {
          put('rrr', n(c.relativeRisk.value, precision), exact(c.relativeRisk.value));
          put('rrrci', span(c.relativeRisk.interval, precision), spanExact(c.relativeRisk.interval));
        }
        rows.push({ key: `m${mi}c${i}`, label: `${cat(m.value)} against ${cat(g.reference ?? 0)}: ${termName(c, labels)}`, cells, exact: ex });
      });
    });
  }
  return { corner: `${labels[g.id] ?? g.id} (${corner.toLowerCase()})`, columns, rows };
}

/** The tests of the predictors and the classification table, each a tab after the Results. */
export function multinomialTables(reply: MultinomialReply, labels: Labels, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const g = reply.results[0];
  if (!g || g.unavailable !== undefined || g.predictors.length === 0) return [];
  const tests: Sheet = {
    corner: `Tests of the predictors of ${labels[g.id] ?? g.id} (all categories together)`,
    columns: [{ id: 'chi', label: 'LR chi-squared' }, { id: 'df', label: 'df' }, { id: 'p', label: 'P value (LR)' }, { id: 'vif', label: 'VIF' }],
    rows: g.predictors.map((p, i) => ({
      key: `p${i}`,
      label: labels[p.name] ?? p.name,
      cells: [n(p.lrTest.statistic, precision), String(p.lrTest.df), pCell(p.lrTest.p.value), p.vif ? n(p.vif, precision) : ''],
      exact: [exact(p.lrTest.statistic), String(p.lrTest.df), exact(p.lrTest.p), p.vif ? exact(p.vif) : ''],
    })),
  };
  const out = [{ label: 'Predictors', sheet: tests, note: 'Each test compares the model with the model without that predictor in every category at once (twice the difference of the log-likelihoods, on categories − 1 df). The coefficients of a category are tested one by one in the Results tab.' }];
  const c = g.classification;
  if (c) {
    const sheet: Sheet = {
      corner: `Classification of ${labels[g.id] ?? g.id} (rows observed, columns predicted)`,
      columns: [...c.categories.map((v) => ({ id: `c${v}`, label: `Predicted ${cat(v)}` })), { id: 'total', label: 'Rows' }],
      rows: c.categories.map((v, i) => ({ key: `o${v}`, label: `Observed ${cat(v)}`, cells: [...c.counts[i].map(String), String(c.counts[i].reduce((a, x) => a + x, 0))] })),
    };
    out.push({ label: 'Classification', sheet, note: `Each row is put in the category the model finds most probable: ${fmt(100 * c.accuracy.value, 3)}% are right, against ${fmt(100 * c.commonest.value, 3)}% if every row were put in the commonest category. The same rows were used to fit and to classify, so the accuracy is optimistic.` });
  }
  return out;
}

export function multinomialNotes(g: MultinomialResult, labels: Labels): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) {
    const named = g.aliased.length > 0 ? ` (${g.aliased.map((a) => labels[a] ?? a).join(', ')}: leave ${g.aliased.length === 1 ? 'it' : 'them'} out in Options)` : '';
    out.push({ id: g.id, label, text: `No fit: ${g.unavailable}${named}.` });
  }
  if (g.incomplete > 0) out.push({ id: g.id, label, text: `${g.incomplete} ${g.incomplete === 1 ? 'row was' : 'rows were'} left out because a variable used had no value there.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  if (g.unavailable === undefined && g.categories.length > 0 && g.predictors.length > 0) {
    const smallest = Math.min(...g.categories.map((c) => c.n));
    if (smallest / g.predictors.length < PER_PREDICTOR_LOW) out.push({ id: g.id, label, text: `The smallest category has ${smallest} rows, fewer than ${PER_PREDICTOR_LOW} for each of the ${g.predictors.length} predictor${g.predictors.length === 1 ? '' : 's'}: the estimates and intervals for it are unreliable.` });
  }
  const high = g.predictors.filter((p) => p.vif && p.vif.value >= VIF_HIGH);
  if (high.length > 0) out.push({ id: g.id, label, text: `${high.map((p) => labels[p.name] ?? p.name).join(', ')} ${high.length === 1 ? 'has' : 'have'} a variance inflation factor of ${VIF_HIGH} or more: ${high.length === 1 ? 'it is' : 'they are'} largely explained by the other predictors, so its ratios are imprecise.` });
  return out;
}

export function multinomialInterpretation(reply: MultinomialReply, labels: Labels, heading: string, input: Pick<MultipleInput, 'averaged'>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const g = reply.results[0];
  const dependent = labels[reply.options.dependent] ?? reply.options.dependent;
  const items: Rich[] = [];
  if (!g || g.unavailable !== undefined || !g.likelihoodRatio) items.push(r`${b(dependent)}: no fit, because ${g?.unavailable ?? 'R gave no fit'}.`);
  else {
    const lr = g.likelihoodRatio;
    const ref = cat(g.reference ?? 0);
    items.push(r`The predictors together ${lr.p.value <= ALPHA ? 'were statistically significantly related' : 'were not statistically significantly related'} to the category of ${dependent} (likelihood-ratio chi-squared(${lr.df}) = ${F(lr.statistic.value)}, ${pText(lr.p.value)}; ${g.n} rows in ${g.categories.length} categories, category ${ref} the reference).`);
    g.predictors.forEach((p) => {
      const significant = p.lrTest.p.value <= ALPHA;
      const ratios = g.models.map((m) => {
        const c = m.coefficients.find((x) => x.name === p.name);
        return c?.relativeRisk ? `category ${cat(m.value)} against ${ref}: ${F(c.relativeRisk.value.value)} [${F(c.relativeRisk.interval[0].value)}, ${F(c.relativeRisk.interval[1].value)}]` : '';
      }).filter((t) => t !== '');
      items.push(r`${b(labels[p.name] ?? p.name)}: ${significant ? 'statistically significant' : 'not statistically significant'} across the categories with the other predictors held fixed (likelihood-ratio chi-squared(${p.lrTest.df}) = ${F(p.lrTest.statistic.value)}, ${pText(p.lrTest.p.value)}). Relative risk ratios for one unit, ${level} CI: ${ratios.join('; ')}.`);
    });
    if (g.classification) items.push(r`The model put ${F(100 * g.classification.accuracy.value)}% of the rows in their observed category, against ${F(100 * g.classification.commonest.value)}% for always naming the commonest category (the same rows were used to fit and to classify).`);
  }
  const predictors = reply.options.predictors.map((id) => labels[id] ?? id);
  const methods: Rich[] = [
    r`A ${b('multinomial (polytomous logistic) regression')} of the category of ${dependent} on ${predictors.join(', ')} was fitted by maximum likelihood with ${b('multinom')} (nnet; a neural network without hidden units, the baseline-category logit model), on the rows where every one of these variables had a value${input.averaged ? ' (the replicates of a series were averaged first)' : ''}. One category is the reference; each other category has its own intercept and coefficients, the log of the odds of that category against the reference.`,
    r`The ${b('coefficients')} have Wald z tests and ${level} Wald intervals. The ${b('relative risk ratio')} of a predictor is e^B: the factor by which one unit of it multiplies the odds of the category against the reference with the other predictors held fixed. The ${b('likelihood-ratio test')} of a predictor refits the model without it and tests all its coefficients together, on the number of categories minus 1 degrees of freedom; the test of the model is against the intercepts alone.`,
    r`The tests assume that the rows are independent, that the log odds against the reference are linear in the predictors, and that adding or removing a category would not change the odds between the others (independence of irrelevant alternatives). ${b('McFadden R squared')} is 1 minus the ratio of the log-likelihoods of the model and of the intercepts alone.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
