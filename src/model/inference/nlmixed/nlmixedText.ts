import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, span, spanExact, type ResultNote } from '../report';
import { NONLINEAR_INFO } from '../nonlinear/nonlinear';
import type { NlMixedReply, NlMixedResult } from './nlmixedReply';
import type { NonlinearModel } from '../../types';

/** The results of a nonlinear mixed-effects model as R sent them, as sheets and as a report to read. */

type Labels = Record<Id, string>;

/** Fewer subjects than this: the SD between subjects rests on very few curves (a common rule of thumb). */
const FEW_SUBJECTS = 5;

const columns = (convention: StarsConvention, level: number) => [
  { id: 'value', label: 'Estimate' },
  { id: 'se', label: 'Std. error' },
  { id: 'df', label: 'DF' },
  { id: 't', label: 't' },
  { id: 'p', label: 'P value' },
  ...(convention !== 'none' ? [{ id: 'stars', label: 'Summary' }] : []),
  { id: 'ci', label: `${pct(level)} CI` },
];

export function nlMixedSheet(reply: NlMixedReply, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  const cols = columns(convention, reply.options.level);
  const at = (id: string) => cols.findIndex((c) => c.id === id);
  const blank = cols.map(() => '');
  const corner = 'Nonlinear mixed-effects model (nlme, maximum likelihood)';
  const rows: SheetRow[] = [];
  const line = (key: string, label: string, value: string, full = value, p?: { value: number }): SheetRow => {
    const cells = [...blank];
    const ex = [...blank];
    cells[0] = value;
    ex[0] = full;
    if (p) {
      cells[at('p')] = pCell(p.value);
      ex[at('p')] = String(p.value);
      if (convention !== 'none') cells[at('stars')] = stars(p.value, convention);
    }
    return { key, label, cells, exact: ex };
  };
  const gap = (key: string): SheetRow => ({ key, label: '', cells: [...blank], blank: true });
  if (!g) return { corner, columns: cols, rows };
  rows.push(line('n', 'Points used', String(g.n)));
  rows.push(line('subjects', 'Subjects (series)', String(g.subjects)));
  if (g.dropped > 0) rows.push(line('dropped', 'Points left out (an X the curve cannot take)', String(g.dropped)));
  if (g.unavailable === undefined) {
    rows.push(gap('g-fixed'));
    g.fixed.forEach((f, i) => {
      const cells = [...blank];
      const ex = [...blank];
      const put = (id: string, cell: string, full = cell) => { cells[at(id)] = cell; ex[at(id)] = full; };
      put('value', n(f.estimate, precision), exact(f.estimate));
      put('se', n(f.se, precision), exact(f.se));
      put('df', n(f.df, precision));
      put('t', n(f.statistic, precision), exact(f.statistic));
      put('p', pCell(f.p.value), exact(f.p));
      if (convention !== 'none') put('stars', stars(f.p.value, convention), '');
      put('ci', span(f.interval, precision), spanExact(f.interval));
      rows.push({ key: `f${i}`, label: `${f.name} (average)`, cells, exact: ex });
    });
    rows.push(gap('g-random'));
    g.random.forEach((x, i) => {
      const cells = [...blank];
      const ex = [...blank];
      cells[0] = n(x.sd, precision); ex[0] = exact(x.sd);
      if (Number.isFinite(x.interval[0].value)) { cells[at('ci')] = span(x.interval, precision); ex[at('ci')] = spanExact(x.interval); }
      rows.push({ key: `r${i}`, label: `SD of ${x.name} between subjects`, cells, exact: ex });
    });
    if (g.sigma) rows.push(line('sigma', 'SD of the residual', n(g.sigma, precision), exact(g.sigma)));
    rows.push(gap('g-fit'));
    if (g.logLik) rows.push(line('ll', 'Log-likelihood', n(g.logLik, precision), exact(g.logLik)));
    if (g.aic) rows.push(line('aic', 'AIC', n(g.aic, precision), exact(g.aic)));
    if (g.bic) rows.push(line('bic', 'BIC', n(g.bic, precision), exact(g.bic)));
    if (g.pooled) {
      rows.push(line('aic0', 'AIC, one curve for all the points (no subject effect)', n(g.pooled.aic, precision), exact(g.pooled.aic)));
      rows.push(line('lrt', `Likelihood-ratio test of the random effects (chi-squared, df ${g.pooled.test.df})`, n(g.pooled.test.statistic, precision), exact(g.pooled.test.statistic), g.pooled.test.p));
    }
  }
  return { corner, columns: cols, rows };
}

/** The parameters of each subject, a tab after the Results. */
export function nlMixedTables(reply: NlMixedReply, labels: Labels, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const g = reply.results[0];
  if (!g || g.unavailable !== undefined || g.subjectEstimates.length === 0) return [];
  const keys = g.fixed.map((f) => ({ key: f.key, name: f.name }));
  const varying = new Set(g.random.map((x) => x.key));
  const sheet: Sheet = {
    corner: 'Parameters of each subject',
    columns: [{ id: 'n', label: 'Points' }, ...keys.map((k) => ({ id: k.key, label: varying.has(k.key) ? `${k.name} (varies)` : k.name }))],
    rows: g.subjectEstimates.map((s, i) => ({ key: `s${i}`, label: labels[s.id] ?? s.id, cells: [String(s.n), ...keys.map((k) => (s.estimates[k.key] ? n(s.estimates[k.key], precision) : ''))], exact: ['', ...keys.map((k) => (s.estimates[k.key] ? exact(s.estimates[k.key]) : ''))] })),
  };
  return [{ label: 'Subjects', sheet, note: 'Each subject\'s own curve: the average parameters plus the deviation predicted for that subject (the empirical Bayes estimate). It is pulled towards the average, more so for a subject with few or scattered points, so it is less extreme than the curve fitted to that subject alone. A parameter that is not random is the same for every subject.' }];
}

export function nlMixedNotes(g: NlMixedResult | undefined): ResultNote[] {
  const out: ResultNote[] = [];
  if (!g) return out;
  const label = 'Mixed model';
  if (g.unavailable) out.push({ id: 'nlmixed', label, text: `No fit: ${g.unavailable}.` });
  if (g.dropped > 0) out.push({ id: 'nlmixed', label, text: `${g.dropped} ${g.dropped === 1 ? 'point was' : 'points were'} left out because the curve cannot take that X.` });
  for (const w of g.warnings) out.push({ id: 'nlmixed', label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  if (g.unavailable === undefined) {
    if (g.subjects < FEW_SUBJECTS) out.push({ id: 'nlmixed', label, text: `Only ${g.subjects} subjects: the SD between subjects rests on very few curves, and the intervals of the average parameters are approximate.` });
    const flat = g.random.filter((x) => { const f = g.fixed.find((y) => y.key === x.key); return f !== undefined && x.sd.value <= 1e-3 * Math.max(Math.abs(f.estimate.value), 1e-12); });
    if (flat.length > 0) out.push({ id: 'nlmixed', label, text: `${flat.map((x) => x.name).join(', ')} ${flat.length === 1 ? 'has' : 'have'} an SD between subjects of about 0: ${flat.length === 1 ? 'it does' : 'they do'} not vary measurably between subjects, so a random effect on ${flat.length === 1 ? 'it' : 'them'} is not needed (leave ${flat.length === 1 ? 'it' : 'them'} out in Options).` });
    if (g.pooled && g.pooled.test.p.value > ALPHA) out.push({ id: 'nlmixed', label, text: `The likelihood-ratio test does not show that the random effects are needed (${pText(g.pooled.test.p.value)}): one curve for all the subjects may do.` });
  }
  return out;
}

export function nlMixedInterpretation(reply: NlMixedReply, _labels: Labels, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const g = reply.results[0];
  const model = (reply.options.model in NONLINEAR_INFO ? NONLINEAR_INFO[reply.options.model as NonlinearModel].label : reply.options.model).toLowerCase();
  const items: Rich[] = [];
  if (!g || g.unavailable !== undefined || g.fixed.length === 0) items.push(r`No fit, because ${g?.unavailable ?? 'R gave no fit'}.`);
  else {
    items.push(r`${b('Average curve')} (${model}, ${g.subjects} subjects, ${g.n} points): ${g.fixed.map((f) => `${f.name} ${F(f.estimate.value)} (${level} CI ${F(f.interval[0].value)} to ${F(f.interval[1].value)})`).join('; ')}.`);
    for (const x of g.random) {
      const f = g.fixed.find((y) => y.key === x.key);
      items.push(r`${b(x.name)} varies between subjects with an SD of ${F(x.sd.value)}${f && f.estimate.value !== 0 ? ` (${F(100 * x.sd.value / Math.abs(f.estimate.value))}% of its average)` : ''}${Number.isFinite(x.interval[0].value) ? `, approximate ${level} CI ${F(x.interval[0].value)} to ${F(x.interval[1].value)}` : ''}.`);
    }
    if (g.sigma) items.push(r`The SD of the residual (the scatter of the points about their subject's curve) is ${F(g.sigma.value)}.`);
    if (g.pooled) items.push(r`A single curve for all the points, with no subject effect, has an AIC of ${F(g.pooled.aic.value)} against ${F(g.aic?.value ?? NaN)} for the mixed model; the likelihood-ratio test of the random effects gives chi-squared(${g.pooled.test.df}) = ${F(g.pooled.test.statistic.value)}, ${pText(g.pooled.test.p.value)} (conservative: an SD is 0 on the boundary under the null).`);
  }
  const random = reply.options.random.map((k) => g?.random.find((x) => x.key === k)?.name ?? k);
  const methods: Rich[] = [
    r`The curves of the ${g?.subjects ?? 0} series (subjects) were fitted together by a ${b('nonlinear mixed-effects model')} (${b('nlme::nlme')}): every subject has the same ${model}, whose average parameters are shared and whose ${random.join(', ')} ${random.length === 1 ? 'is' : 'are'} shifted by a random, normally distributed, independent deviation for each subject; the points scatter about their subject's curve with one residual SD.`,
    r`The model was fitted by ${b('maximum likelihood')}, started from the least-squares fit to all the points together; nlme linearises the model about the current estimates, so the likelihood and the standard errors are approximations. The ${b('average parameters')} have t intervals on the residual degrees of freedom of nlme; the intervals of the SDs between subjects are approximate. The ${b('likelihood-ratio test')} compares the model with that single curve; its chi-squared distribution is conservative because the SDs are 0 on the boundary under the null.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false, usesNlme: true });
}
