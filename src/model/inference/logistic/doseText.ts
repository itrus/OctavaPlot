import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { byStatistic, ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, ratePct, sheetRows, span, spanExact, type ResultNote } from '../report';
import type { DoseReply, DoseResult } from './doseReply';

/** The results of a dose-response of proportions as R sent them, as a sheet, a table of the doses, a plot and a report to read. */

type Labels = Record<Id, string>;

const COEFFICIENT_NAMES: Record<string, string> = { Intercept: 'B0 (intercept)', Slope: 'B1 (slope on the dose)' };
const LINK_NAMES = { logit: 'logit', probit: 'probit', cloglog: 'complementary log-log' } as const;
/** A dose-response in the usual terms: "ED50", the dose at a response of 50%. */
const edName = (p: number) => `ED${Number((p * 100).toPrecision(4))}`;
/** An interval with both ends finite (the Fieller interval of a dose is unbounded when the slope is uncertain). */
const finiteBoth = (i: [{ value: number }, { value: number }]) => Number.isFinite(i[0].value) && Number.isFinite(i[1].value);

/** The sheet: the counts, the two coefficients, the dose at each response (ED50 and the extra one), and the tests and the measures of the fit. */
export function doseSheet(reply: DoseReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const items = reply.results;
  const { row, gap } = sheetRows(items);
  const level = pct(reply.options.level);
  const ok = (f: (g: DoseResult) => string) => (g: DoseResult) => (g.unavailable === undefined ? f(g) : '');
  const rows = [
    row('n', 'Doses', (g) => String(g.n)),
    row('resp', 'Responders (all doses)', (g) => (g.responders === undefined ? '' : String(g.responders))),
    row('total', 'Total (all doses)', (g) => (g.total === undefined ? '' : String(g.total))),
  ];
  const names = items.find((g) => g.coefficients.length > 0)?.coefficients.map((c) => c.name) ?? ['Intercept', 'Slope'];
  const blocks: SheetRow[][] = [];
  names.forEach((name, i) => {
    const of = (g: DoseResult) => g.coefficients[i];
    const block: SheetRow[] = [];
    block.push(row(`c${i}`, COEFFICIENT_NAMES[name] ?? name, ok((g) => n(of(g)?.estimate, precision)), ok((g) => exact(of(g)?.estimate))));
    block.push(row(`c${i}se`, 'Std. error', ok((g) => n(of(g)?.se, precision)), ok((g) => exact(of(g)?.se)), { indent: true }));
    block.push(row(`c${i}ci`, `${level} CI`, ok((g) => (of(g) ? span(of(g).interval, precision) : '')), ok((g) => (of(g) ? spanExact(of(g).interval) : '')), { indent: true }));
    block.push(row(`c${i}z`, reply.options.quasi ? 't (df ' + String(items.find((g) => g.df !== undefined)?.df ?? '') + ')' : 'z (Wald)', ok((g) => n(of(g)?.statistic, precision)), ok((g) => exact(of(g)?.statistic)), { indent: true }));
    block.push(row(`c${i}p`, 'P value', ok((g) => (of(g) ? pCell(of(g).p.value) : '')), ok((g) => exact(of(g)?.p)), { indent: true }));
    if (convention !== 'none') block.push(row(`c${i}s`, 'P value summary', ok((g) => (of(g) ? stars(of(g).p.value, convention) : '')), undefined, { indent: true }));
    blocks.push(block);
  });
  rows.push(...byStatistic(blocks, items.length));
  if (reply.options.link === 'logit') {
    const slope = (g: DoseResult) => g.coefficients[1];
    rows.push(gap('g-or'));
    rows.push(row('or', 'Odds ratio (one unit of dose)', ok((g) => (slope(g) ? fmt(Math.exp(slope(g).estimate.value), precision) : '')), ok((g) => (slope(g) ? String(Math.exp(slope(g).estimate.value)) : ''))));
    rows.push(row('orci', `${level} CI`, ok((g) => (slope(g) ? `${fmt(Math.exp(slope(g).interval[0].value), precision)} to ${fmt(Math.exp(slope(g).interval[1].value), precision)}` : '')), undefined, { indent: true }));
  }
  const probs = items.find((g) => g.ed.length > 0)?.ed.map((x) => x.probability) ?? [];
  probs.forEach((p, i) => {
    const of = (g: DoseResult) => g.ed[i];
    rows.push(gap(`g-ed${i}`));
    rows.push(row(`ed${i}`, `${edName(p)} (dose at a response of ${ratePct(p)})`, ok((g) => n(of(g)?.value, precision)), ok((g) => exact(of(g)?.value))));
    rows.push(row(`ed${i}se`, 'Std. error (delta method)', ok((g) => n(of(g)?.se, precision)), ok((g) => exact(of(g)?.se)), { indent: true }));
    rows.push(row(`ed${i}ci`, `${level} CI (Fieller)`, ok((g) => (of(g) ? (finiteBoth(of(g).interval) ? span(of(g).interval, precision) : 'unbounded') : '')), ok((g) => (of(g) && finiteBoth(of(g).interval) ? spanExact(of(g).interval) : '')), { indent: true }));
    rows.push(row(`ed${i}cd`, `${level} CI (delta method)`, ok((g) => (of(g) ? span(of(g).intervalDelta, precision) : '')), ok((g) => (of(g) ? spanExact(of(g).intervalDelta) : '')), { indent: true }));
  });
  rows.push(gap('g-fit'));
  const lrText = (g: DoseResult) => (g.likelihoodRatio ? `${n(g.likelihoodRatio.statistic, precision)} (${g.likelihoodRatio.df}${g.likelihoodRatio.df2 !== undefined ? `, ${g.likelihoodRatio.df2}` : ''})` : '');
  rows.push(row('lr', reply.options.quasi ? 'F test of the slope: F (df)' : 'Likelihood-ratio test of the slope: chi-squared (df)', ok(lrText), ok((g) => exact(g.likelihoodRatio?.statistic))));
  rows.push(row('lrp', 'P value', ok((g) => (g.likelihoodRatio ? pCell(g.likelihoodRatio.p.value) : '')), ok((g) => exact(g.likelihoodRatio?.p)), { indent: true }));
  if (convention !== 'none') rows.push(row('lrs', 'P value summary', ok((g) => (g.likelihoodRatio ? stars(g.likelihoodRatio.p.value, convention) : '')), undefined, { indent: true }));
  rows.push(row('gof', 'Goodness of fit, residual deviance: chi-squared (df)', ok((g) => (g.goodnessOfFit ? `${n(g.goodnessOfFit.statistic, precision)} (${g.goodnessOfFit.df})` : '')), ok((g) => exact(g.goodnessOfFit?.statistic))));
  rows.push(row('gofp', 'P value (a small P: the curve does not fit)', ok((g) => (g.goodnessOfFit ? pCell(g.goodnessOfFit.p.value) : '')), ok((g) => exact(g.goodnessOfFit?.p)), { indent: true }));
  rows.push(row('pe', 'Pearson chi-squared (df)', ok((g) => (g.pearson ? `${n(g.pearson.statistic, precision)} (${g.pearson.df})` : '')), ok((g) => exact(g.pearson?.statistic)), { indent: true }));
  rows.push(row('pep', 'P value', ok((g) => (g.pearson ? pCell(g.pearson.p.value) : '')), ok((g) => exact(g.pearson?.p)), { indent: true }));
  rows.push(row('disp', reply.options.quasi ? 'Dispersion (estimated; the standard errors are scaled by its square root)' : 'Dispersion (Pearson chi-squared / df)', ok((g) => n(g.dispersion, precision)), ok((g) => exact(g.dispersion))));
  rows.push(row('dev', 'Deviance explained', ok((g) => n(g.devianceExplained, precision)), ok((g) => exact(g.devianceExplained))));
  if (!reply.options.quasi) rows.push(row('aic', 'AIC', ok((g) => n(g.aic, precision)), ok((g) => exact(g.aic))));
  return { corner: `Dose-response of proportions (glm, ${reply.options.quasi ? 'quasi-binomial' : 'binomial'}, ${LINK_NAMES[reply.options.link]} link)`, columns: items.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })), rows };
}

/** The observed groups, a column for each dose: the counts, the rate and its exact interval. */
export function doseTables(reply: DoseReply, labels: Labels, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const level = pct(reply.options.level);
  return reply.results.filter((g) => g.unavailable === undefined && g.groups.length > 0).map((g) => {
    const label = labels[g.id] ?? g.id;
    const groups = g.groups;
    const row = (key: string, text: string, f: (x: DoseResult['groups'][number]) => string, e: (x: DoseResult['groups'][number]) => string = f) => ({ key, label: text, cells: groups.map(f), exact: groups.map(e) });
    return {
      label,
      sheet: {
        corner: `Doses of ${label}`,
        columns: groups.map((x, i) => ({ id: `d${i}`, label: fmt(x.x, precision) })),
        rows: [
          row('n', 'Group size', (x) => String(x.n)),
          row('r', 'Responders', (x) => String(x.responders)),
          row('rate', 'Observed rate', (x) => fmt(x.rate, precision), (x) => String(x.rate)),
          row('ci', `Observed rate: ${level} CI (exact)`, (x) => `${fmt(x.interval[0], precision)} to ${fmt(x.interval[1], precision)}`, (x) => `${x.interval[0]} to ${x.interval[1]}`),
        ],
      },
      note: 'The doses as they were entered, in increasing order. The interval of an observed rate is exact (Clopper-Pearson) and does not depend on the fitted curve.',
    };
  });
}

/** What the plot of a dose-response draws. */
export interface DosePlotFit {
  label: string;
  xLabel: string;
  level: number;
  link: string;
  groups: Array<{ x: number; n: number; responders: number; rate: number; lower: number; upper: number }>;
  curve: Array<{ x: number; p: number; lower: number; upper: number }>;
  /** The doses at a response, with the Fieller interval (NaN where it is unbounded). */
  ed: Array<{ probability: number; value: number; lower: number; upper: number }>;
}

export function dosePlotFits(reply: DoseReply, labels: Labels, xLabel: string): DosePlotFit[] {
  return reply.results.filter((g) => g.unavailable === undefined && g.curve && g.groups.length > 0).map((g) => {
    const c = g.curve!;
    return {
      label: labels[g.id] ?? g.id,
      xLabel,
      level: reply.options.level,
      link: LINK_NAMES[g.link],
      groups: g.groups.map((x) => ({ x: x.x, n: x.n, responders: x.responders, rate: x.rate, lower: x.interval[0], upper: x.interval[1] })),
      curve: c.x.map((x, i) => ({ x, p: c.p[i], lower: c.lower[i], upper: c.upper[i] })),
      ed: g.ed.map((e) => ({ probability: e.probability, value: e.value.value, lower: e.interval[0].value, upper: e.interval[1].value })),
    };
  });
}

/** What R said besides its numbers, and what the numbers suggest about them, one line each. */
export function doseNotes(g: DoseResult, labels: Labels, level: number): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) out.push({ id: g.id, label, text: `No curve: ${g.unavailable}.` });
  if (g.incomplete > 0) out.push({ id: g.id, label, text: `${g.incomplete} ${g.incomplete === 1 ? 'dose was' : 'doses were'} left out because the dose, the responders or the group size had no value there.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  if (g.unavailable !== undefined) return out;
  if (g.n < 5) out.push({ id: g.id, label, text: `Only ${g.n} doses: a curve with two parameters is weakly checked by so few, and the goodness-of-fit test has little power.` });
  if (g.quasi && g.dispersion && g.dispersion.value < 1) out.push({ id: g.id, label, text: `The estimated dispersion is ${fmt(g.dispersion.value, 3)}, below 1: the groups vary less than binomial chance, and the quasi-binomial fit narrows the intervals accordingly. With few groups that is often chance; the binomial fit (no narrowing) is the usual choice then.` });
  if (g.quasi && g.dispersion && g.dispersion.value >= 1) out.push({ id: g.id, label, text: `Quasi-binomial fit: the standard errors are scaled up by ${fmt(Math.sqrt(g.dispersion.value), 3)} (the square root of the dispersion ${fmt(g.dispersion.value, 3)}), and the tests use t and F on ${g.df ?? '?'} df.` });
  if (g.goodnessOfFit && g.goodnessOfFit.p.value < ALPHA) {
    out.push({ id: g.id, label, text: `The goodness of fit is poor (residual deviance ${fmt(g.goodnessOfFit.statistic.value, 3)} on ${g.goodnessOfFit.df} df, ${pText(g.goodnessOfFit.p.value)}): the ${LINK_NAMES[g.link]} curve does not describe these proportions well, or they vary more between groups than binomial chance. Try another link; the intervals assume binomial variation and are then too narrow.` });
  } else if (g.dispersion && g.dispersion.value > 2) {
    out.push({ id: g.id, label, text: `The dispersion is ${fmt(g.dispersion.value, 3)}: the groups vary more than binomial chance, so the intervals of the coefficients and of the ED values are probably too narrow.` });
  }
  const xs = g.groups.map((x) => x.x);
  const lo = Math.min(...xs), hi = Math.max(...xs);
  const outside = g.ed.filter((e) => Number.isFinite(e.value.value) && (e.value.value < lo || e.value.value > hi));
  if (outside.length > 0) out.push({ id: g.id, label, text: `${outside.map((e) => edName(e.probability)).join(', ')} lies outside the doses tested (${fmt(lo, 3)} to ${fmt(hi, 3)}): it is an extrapolation of the fitted curve.` });
  const open = g.ed.filter((e) => !finiteBoth(e.interval));
  if (open.length > 0) out.push({ id: g.id, label, text: `The ${pct(level)} Fieller interval of ${open.map((e) => edName(e.probability)).join(', ')} is unbounded: the slope is too uncertain to bound the dose. The delta-method interval is in the sheet but is then unreliable.` });
  return out;
}

/** The Interpretation: a paragraph for each series, then the methods. */
export function doseInterpretation(reply: DoseReply, labels: Labels, heading: string, xLabel: string, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const x = xLabel || 'the dose';
  const link = LINK_NAMES[reply.options.link];
  const ci = (i: [{ value: number }, { value: number }]) => (finiteBoth(i) ? `${level} Fieller CI [${F(i[0].value)}, ${F(i[1].value)}]` : `${level} Fieller interval unbounded`);
  const items: Rich[] = reply.results.map((g): Rich => {
    const name = b(labels[g.id] ?? g.id);
    const slope = g.coefficients[1];
    if (g.unavailable !== undefined || !slope || !g.likelihoodRatio || !g.goodnessOfFit) return r`${name}: no curve, because ${g.unavailable ?? 'R gave no fit'}.`;
    const lr = g.likelihoodRatio;
    const significant = lr.p.value <= ALPHA;
    const direction = slope.estimate.value >= 0 ? 'rose' : 'fell';
    const trend = significant ? `The proportion of responders ${direction} statistically significantly with ${x}` : `The proportion of responders did not change statistically significantly with ${x}`;
    const eds = g.ed.map((e) => `${edName(e.probability)} = ${F(e.value.value)} (${ci(e.interval)})`).join('; ');
    const fit = g.goodnessOfFit.p.value <= ALPHA ? `the fit was poor (residual deviance ${F(g.goodnessOfFit.statistic.value)} on ${g.goodnessOfFit.df} df, ${pText(g.goodnessOfFit.p.value)})` : `no lack of fit was found (residual deviance ${F(g.goodnessOfFit.statistic.value)} on ${g.goodnessOfFit.df} df, ${pText(g.goodnessOfFit.p.value)})`;
    return r`${name}: ${trend} (${g.quasi ? `F(${lr.df}, ${lr.df2 ?? '?'})` : `likelihood-ratio chi-squared(${lr.df})`} = ${F(lr.statistic.value)}, ${pText(lr.p.value)}; B1 = ${F(slope.estimate.value)}, ${g.quasi ? 't' : 'z'} = ${F(slope.statistic.value)}, ${pText(slope.p.value)}). The dose at a given response was ${eds}. In ${g.n} groups, ${g.responders ?? '?'} of ${g.total ?? '?'} responded; ${fit}.`;
  });
  const wald = reply.results.some((g) => g.intervalMethod === 'wald');
  const methods: Rich[] = [
    r`The responders out of the group size at each dose were fitted by a ${b('binomial regression')} (${b('glm')} in R, ${link} link) of the proportion of responders on ${x}, by maximum likelihood. Groups with a missing value were left out.`,
    r`The ${b('coefficients')} are given with Wald ${reply.options.quasi ? 't' : 'z'} tests and ${level} ${b(wald ? 'profile-likelihood intervals (Wald intervals where R could not make them)' : 'profile-likelihood intervals')}. The ${b('ED')} (effective dose) at a response p is the dose where the fitted proportion is p: (${link}(p) - B0) / B1. Its ${b('Fieller interval')} contains the doses at which the line of the linear predictor, B0 + B1 x - ${link}(p), is not significantly different from zero (it can be unbounded when the slope is uncertain); the delta-method standard error and interval are also given. The ${b('likelihood-ratio test')} compares the model with the one with no slope. The ${b('goodness of fit')} is the residual deviance, and the Pearson chi-squared and the dispersion check the binomial variation, against chi-squared with the residual degrees of freedom (an approximation that needs most expected counts of 5 or more). The interval of an observed rate is exact (Clopper-Pearson).`,
    ...(reply.options.quasi ? [r`The ${b('quasi-binomial')} fit keeps the coefficients of the binomial fit but estimates the ${b('dispersion')} (Pearson chi-squared / df) instead of fixing it at 1 and multiplies the standard errors by its square root; the coefficients are then tested with ${b('t')} on the residual df, the slope with an ${b('F test')} ((null deviance − deviance) / dispersion on 1 and df), and the intervals of the coefficients are Wald intervals with the t quantile (no profile). The Fieller and delta-method intervals of the ED and the band of the curve use the scaled covariance and the same t quantile. There is no likelihood, so no AIC. The dispersion is estimated from the groups, so it is itself uncertain with few of them.`] : []),
    r`The test assumes that the animals or units are independent within and between the groups and that the ${link} of the proportion changes linearly with ${x}; the intervals assume binomial variation.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
