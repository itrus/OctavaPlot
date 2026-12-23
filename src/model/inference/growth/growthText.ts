import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, span, spanExact, type ResultNote } from '../report';
import { pairNotes } from '../pvalues/pairwise';
import type { GrowthEstimate, GrowthReply, GrowthResult } from './growthReply';

/** The results of growth curves with random slopes as R sent them, as sheets and as a report to read. */

type Labels = Record<Id, string>;

/** Fewer subjects in a group than this: the variance of the slopes rests on very few lines (a common rule of thumb). */
const FEW_SUBJECTS = 5;

const columns = (convention: StarsConvention, level: number) => [
  { id: 'value', label: 'Estimate' },
  { id: 'se', label: 'Std. error' },
  { id: 'df', label: 'DF (Kenward-Roger)' },
  { id: 't', label: 't' },
  { id: 'p', label: 'P value' },
  ...(convention !== 'none' ? [{ id: 'stars', label: 'Summary' }] : []),
  { id: 'ci', label: `${pct(level)} CI` },
];

export function growthSheet(reply: GrowthReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  const cols = columns(convention, reply.options.level);
  const at = (id: string) => cols.findIndex((c) => c.id === id);
  const blank = cols.map(() => '');
  const slope = reply.options.random === 'slope';
  const corner = `Growth curves: mixed-effects model, ${slope ? 'a random intercept and slope' : 'a random intercept'} for each subject (REML)`;
  const rows: SheetRow[] = [];
  const line = (key: string, label: string, value: string, full = value): SheetRow => {
    const cells = [...blank];
    const ex = [...blank];
    cells[0] = value;
    ex[0] = full;
    return { key, label, cells, exact: ex };
  };
  const gap = (key: string): SheetRow => ({ key, label: '', cells: [...blank], blank: true });
  const name = (id: string) => labels[id] ?? id;
  const estimate = (key: string, label: string, e: { estimate: GrowthEstimate['estimate']; se: GrowthEstimate['se']; df: GrowthEstimate['df']; statistic: GrowthEstimate['statistic']; p: number; pFull: string; interval: GrowthEstimate['interval'] }): SheetRow => {
    const cells = [...blank];
    const ex = [...blank];
    const put = (id: string, cell: string, full = cell) => { cells[at(id)] = cell; ex[at(id)] = full; };
    put('value', n(e.estimate, precision), exact(e.estimate));
    put('se', n(e.se, precision), exact(e.se));
    put('df', n(e.df, precision));
    put('t', n(e.statistic, precision), exact(e.statistic));
    put('p', pCell(e.p), e.pFull);
    if (convention !== 'none') put('stars', stars(e.p, convention), '');
    put('ci', span(e.interval, precision), spanExact(e.interval));
    return { key, label, cells, exact: ex };
  };
  if (!g) return { corner, columns: cols, rows };
  rows.push(line('n', 'Values used', String(g.n)));
  rows.push(line('subjects', 'Subjects', String(g.subjects)));
  if (g.unavailable === undefined) {
    rows.push(gap('g-slopes'));
    g.slopes.forEach((e, i) => rows.push(estimate(`s${i}`, `${name(e.id)}: slope (change per unit of X)`, { ...e, p: e.p.value, pFull: exact(e.p) })));
    rows.push(gap('g-int'));
    g.intercepts.forEach((e, i) => rows.push(estimate(`i${i}`, `${name(e.id)}: value at X = 0`, { ...e, p: e.p.value, pFull: exact(e.p) })));
    if (g.differences && g.differences.length > 0) {
      rows.push(gap('g-diff'));
      g.differences.forEach((d, i) => {
        const label = `Slope of ${name(d.b)} minus ${name(d.a)}${g.differences!.length > 1 ? ' (P Holm)' : ''}`;
        if (d.p && d.estimate && d.se && d.df && d.statistic && d.interval) rows.push(estimate(`d${i}`, label, { estimate: d.estimate, se: d.se, df: d.df, statistic: d.statistic, p: (d.p.adjusted ?? d.p.raw).value, pFull: exact(d.p.adjusted ?? d.p.raw), interval: d.interval }));
        else rows.push(line(`d${i}`, label, 'NA'));
      });
    }
    if (g.test) {
      const cells = [...blank];
      cells[0] = n(g.test.statistic, precision);
      cells[at('p')] = pCell(g.test.p.value);
      if (convention !== 'none') cells[at('stars')] = stars(g.test.p.value, convention);
      const ex = [...blank];
      ex[0] = exact(g.test.statistic); ex[at('p')] = exact(g.test.p);
      rows.push({ key: 'ftest', label: `Slopes equal in every group (F, df ${n(g.test.df[0], precision)}, ${n(g.test.df[1], precision)})`, cells, exact: ex });
    }
    const rd = g.random;
    if (rd) {
      rows.push(gap('g-random'));
      rows.push(line('sd0', 'SD of the intercept between subjects', n(rd.sdIntercept, precision), exact(rd.sdIntercept)));
      if (rd.sdSlope) rows.push(line('sd1', 'SD of the slope between subjects', n(rd.sdSlope, precision), exact(rd.sdSlope)));
      if (rd.correlation) rows.push(line('cor', 'Correlation of intercept and slope', n(rd.correlation, precision), exact(rd.correlation)));
      rows.push(line('sde', 'SD of the residual', n(rd.sdResidual, precision), exact(rd.sdResidual)));
      if (rd.slopeTest && 'statistic' in rd.slopeTest) {
        const row = line('lrt', `Random slope against a random intercept only (chi-squared, df ${rd.slopeTest.df})`, n(rd.slopeTest.statistic, precision), exact(rd.slopeTest.statistic));
        row.cells[at('p')] = pCell(rd.slopeTest.p.value); row.exact![at('p')] = exact(rd.slopeTest.p);
        if (convention !== 'none') row.cells[at('stars')] = stars(rd.slopeTest.p.value, convention);
        rows.push(row);
      }
    }
  }
  return { corner, columns: cols, rows };
}

/** The line of each subject, a tab after the Results. */
export function growthTables(reply: GrowthReply, labels: Labels, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const g = reply.results[0];
  if (!g || g.unavailable !== undefined || g.subjectSlopes.length === 0) return [];
  const sheet: Sheet = {
    corner: 'Line of each subject',
    columns: [{ id: 'g', label: 'Group' }, { id: 'n', label: 'Values' }, { id: 'a', label: 'Value at X = 0' }, { id: 'b', label: 'Slope' }],
    rows: g.subjectSlopes.map((s, i) => ({ key: `s${i}`, label: `${labels[s.group] ?? s.group}, subject ${s.id}`, cells: [labels[s.group] ?? s.group, String(s.n), n(s.intercept, precision), n(s.slope, precision)], exact: ['', '', String(s.intercept.value), String(s.slope.value)] })),
  };
  return [{ label: 'Subjects', sheet, note: 'Each subject\'s own line: its group\'s coefficients plus the deviation predicted for that subject (the best linear unbiased prediction). With a random slope these are pulled towards the group\'s line, most for subjects with few values.' }];
}

export function growthNotes(g: GrowthResult | undefined, labels: Labels = {}): ResultNote[] {
  const out: ResultNote[] = [];
  if (!g) return out;
  const label = 'Growth curves';
  if (g.unavailable) out.push({ id: 'growth', label, text: `No fit: ${g.unavailable}.` });
  for (const w of g.warnings) out.push({ id: 'growth', label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  if (g.unavailable === undefined) {
    const few = g.groups.filter((x) => x.subjects < FEW_SUBJECTS);
    if (few.length > 0) out.push({ id: 'growth', label, text: `${few.map((x) => `${labels[x.id] ?? x.id} has ${x.subjects}`).join(', ')} subjects: the variance of the slopes between subjects rests on very few lines, and the tests of the slopes are only as good as that estimate.` });
    if (g.random?.slopeTest && 'statistic' in g.random.slopeTest && g.random.slopeTest.p.value > ALPHA) out.push({ id: 'growth', label, text: `The likelihood-ratio test does not show that the subjects' slopes differ (${pText(g.random.slopeTest.p.value)}): a random intercept alone may do (Options).` });
    if (g.random?.correlation && Math.abs(g.random.correlation.value) > 0.999) out.push({ id: 'growth', label, text: 'The intercept and slope of the subjects are correlated almost perfectly: too many random effects for these data (a singular fit).' });
    if (g.differences) out.push(...pairNotes('growth', g.differences, labels));
  }
  return out;
}

export function growthInterpretation(reply: GrowthReply, labels: Labels, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const g = reply.results[0];
  const name = (id: string) => labels[id] ?? id;
  const slope = reply.options.random === 'slope';
  const items: Rich[] = [];
  if (!g || g.unavailable !== undefined || g.slopes.length === 0) items.push(r`No fit, because ${g?.unavailable ?? 'R gave no fit'}.`);
  else {
    items.push(r`${b('Growth')} (${g.subjects} subjects, ${g.n} values): ${g.slopes.map((e) => `${name(e.id)} changes by ${F(e.estimate.value)} per unit of X (${level} CI ${F(e.interval[0].value)} to ${F(e.interval[1].value)}; ${pText(e.p.value)} against no change)`).join('; ')}.`);
    if (g.test) items.push(r`${b('The slopes')} ${g.test.p.value < ALPHA ? 'differ between the groups' : 'do not differ measurably between the groups'}: F(${F(g.test.df[0].value)}, ${F(g.test.df[1].value)}) = ${F(g.test.statistic.value)}, ${pText(g.test.p.value)}.`);
    for (const d of g.differences ?? []) {
      if (d.estimate && d.interval && d.p) items.push(r`${b(name(d.b))} against ${b(name(d.a))}: the slope differs by ${F(d.estimate.value)} (${level} CI ${F(d.interval[0].value)} to ${F(d.interval[1].value)}), ${pText((d.p.adjusted ?? d.p.raw).value)}${g.differences!.length > 1 ? ' (Holm-adjusted)' : ''}.`);
    }
    const rd = g.random;
    if (rd) {
      items.push(r`${b('Between subjects')}: the SD of the intercept is ${F(rd.sdIntercept.value)}${rd.sdSlope ? `, that of the slope ${F(rd.sdSlope.value)}${rd.correlation && Number.isFinite(rd.correlation.value) ? ` and their correlation ${F(rd.correlation.value)}` : ''}` : ''}; the SD of the residual is ${F(rd.sdResidual.value)}.`);
      if (rd.slopeTest && 'statistic' in rd.slopeTest) items.push(r`A random slope ${rd.slopeTest.p.value < ALPHA ? 'is needed' : 'is not clearly needed'}: chi-squared(${rd.slopeTest.df}) = ${F(rd.slopeTest.statistic.value)}, ${pText(rd.slopeTest.p.value)} (conservative).`);
    }
  }
  const methods: Rich[] = [
    r`Each subject (a replicate column of a series) was followed over time, and the values of all the subjects were analysed together by a ${b('linear mixed-effects model')} (${b('lme4::lmer')}, restricted maximum likelihood): ${slope ? 'every subject has its own intercept and slope, normally distributed and correlated with each other' : 'every subject has its own intercept, normally distributed'}, and each group has its own average slope. Visits may differ between subjects and a missed visit costs only its own value.`,
    r`The standard errors, degrees of freedom and tests of the slopes use the ${b('Kenward-Roger')} approximation (pbkrtest); the slopes of the groups are compared by a t test of their difference${(g?.groups.length ?? 0) > 2 ? ' (Holm-adjusted over the pairs)' : ''}${g?.test ? ' and, together, by an F test of the time-by-group interaction' : ''}. The intercept is the value at X = 0.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false, usesMixed: true });
}
