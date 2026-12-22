import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, span, spanExact, type ResultNote } from '../report';
import type { MultipleInput } from './multiple';
import type { MultiplePoissonReply, MultiplePoissonResult, PoissonCoefficient } from './multiplePoissonReply';

/** The results of a Poisson regression as R sent them, as a sheet and as a report to read. */

type Labels = Record<Id, string>;

const termName = (c: Pick<PoissonCoefficient, 'name'>, labels: Labels) => (c.name === 'Intercept' ? 'Intercept' : labels[c.name] ?? c.name);

/** A variance inflation factor this large says the predictor is largely a combination of the others (a common rule of thumb). */
const VIF_HIGH = 10;
/** A dispersion above this says the counts vary more than Poisson allows, so the P values and intervals are too small. */
const DISPERSION_HIGH = 1.5;

export function multiplePoissonSheet(reply: MultiplePoissonReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  const level = pct(reply.options.level);
  const gamma = reply.options.family === 'gamma';
  const quasi = reply.options.family === 'quasipoisson' || gamma;
  const columns = [
    { id: 'value', label: 'B' },
    { id: 'se', label: 'Std. error' },
    { id: 'ci', label: `${level} CI` },
    { id: 'z', label: quasi ? 't' : 'z (Wald)' },
    { id: 'p', label: quasi ? 'P value (t)' : 'P value (Wald)' },
    ...(convention !== 'none' ? [{ id: 'stars', label: 'Summary' }] : []),
    { id: 'rr', label: gamma ? 'Ratio of means' : 'Rate ratio' },
    { id: 'rrci', label: gamma ? `Ratio ${level} CI` : `RR ${level} CI` },
    { id: 'lr', label: quasi ? 'F' : 'LR chi-squared' },
    { id: 'lrp', label: quasi ? 'P value (F)' : 'P value (LR)' },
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
  const corner = { gamma: 'Gamma regression (glm, log link)', poisson: 'Poisson regression (glm)', quasipoisson: 'Quasi-Poisson regression (glm)', negbin: 'Negative binomial regression (glm.nb)' }[reply.options.family];
  if (!g) return { corner, columns, rows };
  rows.push(line('n', 'Complete rows used', String(g.n)));
  if (g.incomplete > 0) rows.push(line('incomplete', 'Rows left out (a value missing)', String(g.incomplete)));
  if (g.total !== undefined) rows.push(line('total', 'Total count', String(g.total)));
  if (g.meanCount) rows.push(line('mean', gamma ? 'Mean' : 'Mean count', n(g.meanCount, precision), exact(g.meanCount)));
  if (g.unavailable === undefined) {
    if (g.likelihoodRatio) rows.push(line('lr', g.likelihoodRatio.test === 'F' ? `F test of the model (df ${g.likelihoodRatio.df}, ${g.likelihoodRatio.dfResidual ?? g.df ?? '?'})` : `Likelihood-ratio test of the model (chi-squared, df ${g.likelihoodRatio.df})`, n(g.likelihoodRatio.statistic, precision), exact(g.likelihoodRatio.statistic), g.likelihoodRatio.p));
    if (g.goodnessOfFit) rows.push(line('gof', `Goodness of fit: residual deviance (df ${g.goodnessOfFit.df})`, n(g.goodnessOfFit.statistic, precision), exact(g.goodnessOfFit.statistic), g.goodnessOfFit.p));
    rows.push(line('disp', quasi ? 'Dispersion (estimated: Pearson chi-squared / df)' : 'Dispersion (Pearson chi-squared / df)', n(g.dispersion, precision), exact(g.dispersion)));
    if (g.dispersionTest) rows.push(line('dtest', `Test of overdispersion in the Poisson fit (Cameron-Trivedi: alpha ${n(g.dispersionTest.alpha, precision)}, t on ${g.dispersionTest.df} df, one-sided)`, n(g.dispersionTest.statistic, precision), exact(g.dispersionTest.statistic), g.dispersionTest.p));
    if (g.theta) rows.push(line('theta', `Theta of the negative binomial (SE ${g.thetaSe ? n(g.thetaSe, precision) : '?'})`, n(g.theta, precision), exact(g.theta)));
    if (g.poissonVsNegbin) rows.push(line('pvn', 'Negative binomial against Poisson (chi-squared, df 1)', n(g.poissonVsNegbin.statistic, precision), exact(g.poissonVsNegbin.statistic), g.poissonVsNegbin.p));
    if (g.devianceExplained) rows.push(line('dexp', 'Deviance explained (1 - deviance / null deviance)', n(g.devianceExplained, precision), exact(g.devianceExplained)));
    if (g.mcFadden) rows.push(line('mcf', "McFadden's R squared", n(g.mcFadden, precision), exact(g.mcFadden)));
    if (g.aic) rows.push(line('aic', 'AIC', n(g.aic, precision), exact(g.aic)));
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
      if (c.rateRatio) {
        put('rr', n(c.rateRatio.value, precision), exact(c.rateRatio.value));
        put('rrci', span(c.rateRatio.interval, precision), spanExact(c.rateRatio.interval));
      }
      if (c.lrTest) {
        put('lr', n(c.lrTest.statistic, precision), exact(c.lrTest.statistic));
        put('lrp', pCell(c.lrTest.p.value), exact(c.lrTest.p));
      }
      if (c.vif) put('vif', n(c.vif, precision), exact(c.vif));
      rows.push({ key: `c${i}`, label: termName(c, labels), cells, exact: ex });
    });
  }
  return { corner: `${labels[g.id] ?? g.id} (${corner.toLowerCase()}${reply.options.offset ? `, rate per ${labels[reply.options.offset] ?? reply.options.offset}` : ''})`, columns, rows };
}

export function multiplePoissonNotes(g: MultiplePoissonResult, labels: Labels): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) {
    const named = g.aliased.length > 0 ? ` (${g.aliased.map((a) => labels[a] ?? a).join(', ')}: leave ${g.aliased.length === 1 ? 'it' : 'them'} out in Options)` : '';
    out.push({ id: g.id, label, text: `No fit: ${g.unavailable}${named}.` });
  }
  if (g.incomplete > 0) out.push({ id: g.id, label, text: `${g.incomplete} ${g.incomplete === 1 ? 'row was' : 'rows were'} left out because a variable used had no value there.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  const high = g.coefficients.filter((c) => c.vif && c.vif.value >= VIF_HIGH);
  if (high.length > 0) out.push({ id: g.id, label, text: `${high.map((c) => termName(c, labels)).join(', ')} ${high.length === 1 ? 'has' : 'have'} a variance inflation factor of ${VIF_HIGH} or more: ${high.length === 1 ? 'it is' : 'they are'} largely explained by the other predictors, so its ratio is imprecise.` });
  if (g.unavailable === undefined && g.family === 'poisson' && g.dispersion && (g.dispersion.value > DISPERSION_HIGH || (g.dispersionTest && g.dispersionTest.p.value <= ALPHA))) {
    out.push({ id: g.id, label, text: `The dispersion is ${fmt(g.dispersion.value, 3)}${g.dispersionTest ? ` (test of overdispersion: ${pText(g.dispersionTest.p.value)})` : ''}: the counts vary more than a Poisson model allows (overdispersion), so the standard errors are too small and the P values and intervals too optimistic. Choose quasi-Poisson or the negative binomial in Options.` });
  }
  if (g.unavailable === undefined && g.family === 'quasipoisson' && g.dispersion && g.dispersion.value < 1) {
    out.push({ id: g.id, label, text: `The estimated dispersion is ${fmt(g.dispersion.value, 3)}, below 1: the counts vary less than Poisson, and quasi-Poisson makes the intervals narrower than Poisson would. Poisson may be the better choice.` });
  }
  if (g.unavailable === undefined && g.family === 'negbin' && g.poissonVsNegbin && g.poissonVsNegbin.p.value > ALPHA) {
    out.push({ id: g.id, label, text: `The negative binomial is not statistically significantly better than Poisson (${pText(g.poissonVsNegbin.p.value)}): there is no evidence of overdispersion, and theta is poorly determined.` });
  }
  return out;
}

export function multiplePoissonInterpretation(reply: MultiplePoissonReply, labels: Labels, heading: string, input: Pick<MultipleInput, 'averaged'>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const g = reply.results[0];
  const dependent = labels[reply.options.dependent] ?? reply.options.dependent;
  const exposure = reply.options.offset ? labels[reply.options.offset] ?? reply.options.offset : undefined;
  const family = reply.options.family;
  const gamma = family === 'gamma';
  const quasi = family === 'quasipoisson' || gamma;
  const mean = gamma ? 'mean' : exposure ? 'rate' : 'expected count';
  const test = (t: { statistic: { value: number }; df: number; dfResidual?: number; p: { value: number }; test: 'chisq' | 'F' }) => (t.test === 'F' ? `F(${t.df}, ${t.dfResidual ?? g?.df ?? '?'}) = ${F(t.statistic.value)}, ${pText(t.p.value)}` : `likelihood-ratio chi-squared(${t.df}) = ${F(t.statistic.value)}, ${pText(t.p.value)}`);
  const items: Rich[] = [];
  if (!g || g.unavailable !== undefined || !g.likelihoodRatio) items.push(r`${b(dependent)}: no fit, because ${g?.unavailable ?? 'R gave no fit'}.`);
  else {
    const lr = g.likelihoodRatio;
    items.push(r`The predictors together ${lr.p.value <= ALPHA ? 'were statistically significantly related' : 'were not statistically significantly related'} to the ${gamma ? dependent : exposure ? `rate of ${dependent} per ${exposure}` : `count ${dependent}`} (${test(lr)}; ${gamma ? '' : `${g.total ?? 0} in all over `}${g.n} rows).`);
    for (const c of g.coefficients) {
      if (!c.rateRatio || !c.lrTest) continue;
      const significant = c.lrTest.p.value <= ALPHA;
      items.push(r`${b(termName(c, labels))}: ${significant ? 'statistically significant' : 'not statistically significant'} with the other predictors held fixed (${gamma ? 'ratio of means' : 'rate ratio'} ${F(c.rateRatio.value.value)}, ${level} CI [${F(c.rateRatio.interval[0].value)}, ${F(c.rateRatio.interval[1].value)}]; ${test({ ...c.lrTest, df: 1 })}). Each unit multiplies the ${mean} of ${dependent} by ${F(c.rateRatio.value.value)}.`);
    }
    if (family === 'poisson' && g.dispersion && (g.dispersion.value > DISPERSION_HIGH || (g.dispersionTest && g.dispersionTest.p.value <= ALPHA))) {
      items.push(r`Dispersion ${F(g.dispersion.value)}${g.dispersionTest ? `, test of overdispersion t(${g.dispersionTest.df}) = ${F(g.dispersionTest.statistic.value)}, ${pText(g.dispersionTest.p.value)}` : ''}: the counts vary more than a Poisson model allows, so the intervals and P values above are too optimistic; quasi-Poisson or the negative binomial allows for it.`);
    }
    if (family === 'quasipoisson' && g.dispersion) items.push(r`The estimated dispersion is ${F(g.dispersion.value)}: the standard errors are those of Poisson multiplied by its square root.`);
    if (gamma && g.dispersion) items.push(r`The estimated dispersion is ${F(g.dispersion.value)}, so the standard deviation of ${dependent} is about ${F(Math.sqrt(g.dispersion.value))} times its mean at any level of the predictors; the model explains ${g.devianceExplained ? F(100 * g.devianceExplained.value) : '?'}% of the deviance.`);
    if (family === 'negbin' && g.theta) items.push(r`Theta of the negative binomial is ${F(g.theta.value)}${g.thetaSe ? ` (SE ${F(g.thetaSe.value)})` : ''}${g.poissonVsNegbin ? `; it fits ${g.poissonVsNegbin.p.value <= ALPHA ? 'statistically significantly better' : 'no better'} than Poisson (likelihood-ratio chi-squared(1) = ${F(g.poissonVsNegbin.statistic.value)}, ${pText(g.poissonVsNegbin.p.value)})` : ''}.`);
  }
  const predictors = reply.options.predictors.map((id) => labels[id] ?? id);
  const wald = g?.intervalMethod === 'wald';
  const offsetText = exposure ? `, with the logarithm of ${exposure} as an offset, so that the model compares rates (events per ${exposure}), not raw counts` : '';
  const rows = `on the rows where every one of these variables had a value${input.averaged ? ' (the replicates of a series were averaged first)' : ''}`;
  const methods: Rich[] = gamma ? [
    r`A ${b('Gamma regression')} of ${dependent} on ${predictors.join(', ')} was fitted by maximum likelihood with ${b('glm')} (Gamma family, log link), ${rows}. The mean of ${dependent} is exp(B0 + B1 X1 + ...), and its variance is the dispersion times the square of the mean, so its standard deviation is a constant fraction of its mean: the model is for positive, right-skewed values (concentrations, times, sizes) on their own scale, without log-transforming them.`,
    r`The ${b('coefficients')} are on the log scale, with t tests on the residual degrees of freedom (the dispersion is estimated as the Pearson chi-squared over the residual degrees of freedom) and ${level} ${b('profile-likelihood intervals')} (Wald intervals where R could not make them). The ${b('ratio of means')} of a predictor is e^B: the factor by which one unit of it multiplies the mean of ${dependent} with the other predictors held fixed. The ${b('F test')} of each predictor compares the model with the model without it (R's drop1), and the F test of the model compares it with the intercept alone. The ${b('deviance explained')} is 1 minus the residual deviance over the null deviance.`,
    r`The tests assume that the rows are independent, that the mean depends on the predictors as written (log-linearly), and that the standard deviation grows in proportion to the mean.`,
  ] : [
    family === 'poisson'
      ? r`A ${b('Poisson regression')} of the count ${dependent} on ${predictors.join(', ')} was fitted by maximum likelihood with ${b('glm')} (Poisson family, log link)${offsetText}, ${rows}.`
      : quasi
        ? r`A ${b('quasi-Poisson regression')} of the count ${dependent} on ${predictors.join(', ')} was fitted with ${b('glm')} (quasi-Poisson family, log link)${offsetText}, ${rows}. The coefficients are those of the Poisson model; the dispersion is estimated (Pearson chi-squared over the residual degrees of freedom) and the standard errors are multiplied by its square root.`
        : r`A ${b('negative binomial regression')} of the count ${dependent} on ${predictors.join(', ')} was fitted by maximum likelihood with ${b('glm.nb')} (MASS; log link, theta estimated)${offsetText}, ${rows}. The variance of a count is its mean plus the square of the mean over theta, so it allows more variation than Poisson.`,
    quasi
      ? r`The ${b('coefficients')} are on the log scale, with t tests on the residual degrees of freedom and ${level} ${b('profile-likelihood intervals')} (Wald intervals where R could not make them). The ${b('rate ratio')} of a predictor is e^B: the factor by which one unit of it multiplies the ${exposure ? 'rate' : 'expected count'} with the other predictors held fixed. The ${b('F test')} of each predictor compares the model with the model without it, with the estimated dispersion (R's drop1).`
      : r`The ${b('coefficients')} are on the log scale, with Wald z tests and ${level} ${b(wald ? 'profile-likelihood intervals (Wald intervals where R could not make them)' : 'profile-likelihood intervals')}. The ${b('rate ratio')} of a predictor is e^B: the factor by which one unit of it multiplies the ${exposure ? 'rate' : 'expected count'} with the other predictors held fixed. The ${b('likelihood-ratio test')} of each predictor compares the model with the model without it (R's drop1).`,
    r`The ${b('dispersion')} is the Pearson chi-squared over the residual degrees of freedom: about 1 for counts that are Poisson, above 1 for overdispersed counts, for which the standard errors of a Poisson model are too small. The ${b('test of overdispersion')} is the regression test of Cameron and Trivedi on the Poisson fit: the slope alpha of ((y - mean)^2 - y) / mean on the mean, through the origin, is 0 for Poisson counts and above 0 when the variance is mean + alpha mean^2; its one-sided t test is shown. ${quasi ? 'There is no likelihood, so no AIC, McFadden R squared or goodness of fit.' : 'The goodness of fit compares the residual deviance with chi-squared on the residual degrees of freedom.'}${family === 'negbin' ? ' The negative binomial is compared with Poisson by twice the difference of their log-likelihoods, with the P value halved because theta = infinity (Poisson) is on the edge of its range.' : ''}`,
    r`The tests assume that the rows are independent, that the mean depends on the predictors as written (log-linearly), and that the exposure is known without error${family === 'poisson' ? ', and that the counts are Poisson' : ''}.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
