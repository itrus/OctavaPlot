import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, LogRankWeights, StarsConvention } from '../../types';
import type { LogRankInput } from './logrank';
import type { LogRankGroupResult, LogRankReply, LogRankResult } from './logrankReply';
import { stars } from '../display';
import type { RNum } from '../rReply';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, PRECISION_DEFAULT, pct, pText, sheetRows, statText, span, spanExact, type ResultNote } from '../report';
import { pairCell, pairExact, pairItems, pairLabel, pairNotes } from '../pvalues/pairwise';
import { parametricFit, parametricItems, parametricMethods, parametricRows } from './parametric';

/** The results of a log-rank test as R sent them, as a sheet and as a report to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;

/** The columns of the sheet: a column for each group and one for the comparison. */
type Col = { id: string; label: string; group: LogRankGroupResult | undefined };

/** The median survival with its interval, in words: "not reached" where the curve stays above one half. */
const medianText = (x: LogRankGroupResult, precision: number): string => (Number.isFinite(x.median.value.value) ? fmt(x.median.value.value, precision) : 'not reached');

/** The reference group of the hazard ratios and the RMST differences: the one chosen, or the first. */
const referenceOf = (g: LogRankResult, reply: LogRankReply): string => g.groups.find((x) => x.id === reply.options.reference)?.id ?? g.groups[0]?.id ?? '';

export function logRankSheet(reply: LogRankReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  if (!g) return { corner: 'Log-rank test', columns: [], rows: [] };
  const cols: Col[] = [...g.groups.map((x) => ({ id: x.id, label: labels[x.id] ?? x.id, group: x })), { id: g.id, label: 'Comparison', group: undefined }];
  const { row, gap } = sheetRows(cols);
  const only = (f: () => string) => (c: Col) => (c.group ? '' : f());
  const by = (f: (x: LogRankGroupResult) => string) => (c: Col) => (c.group ? f(c.group) : '');
  const t = g.test.unavailable === undefined ? g.test : undefined;
  const hr = g.hazardRatio && g.hazardRatio.unavailable === undefined ? g.hazardRatio : undefined;
  const mh = g.mantelHaenszel && g.mantelHaenszel.unavailable === undefined ? g.mantelHaenszel : undefined;
  const ref = referenceOf(g, reply);
  const other = g.groups.find((x) => x.id !== ref)?.id ?? '';
  const over = `${labels[other] ?? other} over ${labels[ref] ?? ref}`;
  const lo = (x: LogRankGroupResult) => (Number.isFinite(x.median.interval[0].value) ? fmt(x.median.interval[0].value, precision) : 'not reached');
  const hi = (x: LogRankGroupResult) => (Number.isFinite(x.median.interval[1].value) ? fmt(x.median.interval[1].value, precision) : 'not reached');
  return {
    corner: 'Log-rank test',
    columns: cols.map((c) => ({ id: c.id, label: c.label })),
    rows: [
      row('n', 'Number of subjects', by((x) => String(x.n)), only(() => String(g.n))),
      row('events', 'Events', by((x) => String(x.events)), only(() => String(g.events))),
      row('censored', 'Censored', by((x) => String(x.censored))),
      row('expected', 'Expected events', by((x) => (Number.isFinite(x.expected.value) ? n(x.expected, precision) : '')), by((x) => (Number.isFinite(x.expected.value) ? exact(x.expected) : ''))),
      gap('g1'),
      row('median', 'Median survival', by((x) => medianText(x, precision)), by((x) => (Number.isFinite(x.median.value.value) ? exact(x.median.value) : 'not reached'))),
      row('medianci', `${pct(reply.options.level)} CI of the median`, by((x) => `${lo(x)} to ${hi(x)}`), by((x) => `${Number.isFinite(x.median.interval[0].value) ? exact(x.median.interval[0]) : 'not reached'} to ${Number.isFinite(x.median.interval[1].value) ? exact(x.median.interval[1]) : 'not reached'}`)),
      gap('g2'),
      row('test', 'Test', only(() => t?.name ?? '')),
      ...(t?.statistic ? [row('stat', t.statistic.name, only(() => n(t.statistic?.value, precision)), only(() => exact(t.statistic?.value))), row('df', 'df', only(() => n(t.statistic?.df[0], precision)))] : []),
      row('p', 'P value', only(() => (t ? pCell(t.p.value) : '')), only(() => (t ? exact(t.p) : ''))),
      ...(convention === 'none' ? [] : [row('stars', 'P value summary', only(() => (t ? stars(t.p.value, convention) : '')))]),
      ...(hr
        ? [
            gap('g3'),
            row('hr', `Hazard ratio, Cox (${over})`, only(() => n(hr.value, precision)), only(() => exact(hr.value))),
            row('hrci', `${pct(hr.level)} CI of the hazard ratio`, only(() => span(hr.interval, precision)), only(() => spanExact(hr.interval))),
          ]
        : []),
      ...(mh
        ? [
            row('mh', `Hazard ratio, Mantel-Haenszel (${over})`, only(() => n(mh.value, precision)), only(() => exact(mh.value))),
            row('mhci', `${pct(mh.level)} CI of the Mantel-Haenszel hazard ratio`, only(() => span(mh.interval, precision)), only(() => spanExact(mh.interval))),
          ]
        : []),
      ...coxRows(g, ref, labels, row, gap, only, precision, convention),
      ...rmstRows(g, ref, labels, row, gap, only, precision),
      ...(parametricFit(g.parametric) ? parametricRows(parametricFit(g.parametric) as NonNullable<ReturnType<typeof parametricFit>>, ref, labels, reply.options.level, row, gap, only, precision) : []),
      ...(g.pairwise && g.pairwise.length > 0
        ? [gap('g4'), ...g.pairwise.map((p, i) => row(`pair${i}`, pairLabel(p, labels), only(() => pairCell(p)), only(() => pairExact(p))))]
        : []),
    ],
  };
}

type RowMaker = ReturnType<typeof sheetRows<Col>>['row'];
type GapMaker = ReturnType<typeof sheetRows<Col>>['gap'];

/** The rows of the Cox model of all the groups: each group's hazard ratio over the first (three or more groups; two have it above), the tests of the model and of proportional hazards. */
function coxRows(g: LogRankResult, ref: string, labels: Labels, row: RowMaker, gap: GapMaker, only: (f: () => string) => (c: Col) => string, precision: number, convention: StarsConvention): SheetRow[] {
  const cox = g.cox;
  if (!cox || cox.unavailable !== undefined) return [];
  const level = pct(cox.level);
  const of = (c: Col) => (c.group ? cox.groups.find((x) => x.id === c.group?.id) : undefined);
  const first = (c: Col) => c.group !== undefined && c.group.id === ref;
  const many = g.groups.length > 2;
  const lr = cox.tests[0];
  const wald = cox.tests[1];
  const score = cox.tests[2];
  const pc = (t: { p: RNum } | undefined) => only(() => (t ? pCell(t.p.value) : ''));
  const px = (t: { p: RNum } | undefined) => only(() => (t ? exact(t.p) : ''));
  return [
    gap('gcox'),
    ...(many
      ? [
          row('coxhr', `Cox model: hazard ratio (against ${labels[ref] ?? ref})`, (c) => (first(c) ? '1 (reference)' : of(c) ? n(of(c)?.hazardRatio, precision) : ''), (c) => (of(c) ? exact(of(c)?.hazardRatio) : '')),
          row('coxci', `${level} CI of the hazard ratio`, (c) => (of(c) ? span(of(c)?.interval, precision) : ''), (c) => (of(c) ? spanExact(of(c)?.interval) : '')),
        ]
      : []),
    row('coxp', 'Cox model: Wald test of the group (P value)', (c) => (of(c) ? pCell(of(c)?.p.value ?? NaN) : ''), (c) => (of(c) ? exact(of(c)?.p) : '')),
    ...(lr ? [row('coxlr', 'Likelihood ratio test of the model (chi-squared, df)', only(() => `${n(lr.statistic, precision)}, ${n(lr.df, precision)}`), only(() => exact(lr.statistic))), row('coxlrp', 'Likelihood ratio test: P value', pc(lr), px(lr))] : []),
    ...(wald ? [row('coxwp', 'Wald test of the model: P value', pc(wald), px(wald))] : []),
    ...(score ? [row('coxsp', 'Score (log-rank) test of the model: P value', pc(score), px(score))] : []),
    ...(lr && convention !== 'none' ? [row('coxstars', 'Likelihood ratio test: P value summary', only(() => stars(lr.p.value, convention)))] : []),
    row('coxc', 'Concordance', only(() => n(cox.concordance, precision)), only(() => exact(cox.concordance))),
    ...(cox.proportionalHazards.unavailable === undefined
      ? [row('coxph', 'Test of proportional hazards (chi-squared, df)', only(() => { const h = cox.proportionalHazards; return h.unavailable === undefined ? `${n(h.statistic, precision)}, ${n(h.df, precision)}` : ''; })), row('coxphp', 'Test of proportional hazards: P value', only(() => { const h = cox.proportionalHazards; return h.unavailable === undefined ? pCell(h.p.value) : ''; }), only(() => { const h = cox.proportionalHazards; return h.unavailable === undefined ? exact(h.p) : ''; }))]
      : []),
  ];
}

/** The rows of the restricted mean survival time: tau, the time of each group with its interval, and the difference of each from the first. */
function rmstRows(g: LogRankResult, ref: string, labels: Labels, row: RowMaker, gap: GapMaker, only: (f: () => string) => (c: Col) => string, precision: number): SheetRow[] {
  const m = g.rmst;
  if (!m || m.unavailable !== undefined) return [];
  const level = pct(m.level);
  const grp = (c: Col) => (c.group ? m.groups.find((x) => x.id === c.group?.id) : undefined);
  const dif = (c: Col) => (c.group ? m.differences.find((x) => x.id === c.group?.id) : undefined);
  const first = (c: Col) => c.group !== undefined && c.group.id === ref;
  return [
    gap('grmst'),
    row('tau', `Restricted mean survival time: up to tau${m.automatic ? ' (the shortest follow-up)' : ''}`, only(() => n(m.tau, precision)), only(() => exact(m.tau))),
    row('rmst', 'RMST', (c) => n(grp(c)?.value, precision), (c) => exact(grp(c)?.value)),
    row('rmstse', 'SE of the RMST', (c) => n(grp(c)?.se, precision), (c) => exact(grp(c)?.se)),
    row('rmstci', `${level} CI of the RMST`, (c) => span(grp(c)?.interval, precision), (c) => spanExact(grp(c)?.interval)),
    row('rmstd', `RMST difference (against ${labels[ref] ?? ref})`, (c) => (first(c) ? 'reference' : n(dif(c)?.value, precision)), (c) => exact(dif(c)?.value)),
    row('rmstdci', `${level} CI of the RMST difference`, (c) => span(dif(c)?.interval, precision), (c) => spanExact(dif(c)?.interval)),
    row('rmstdp', 'P value of the difference', (c) => (dif(c) ? pCell(dif(c)?.p.value ?? NaN) : ''), (c) => exact(dif(c)?.p)),
  ];
}

/** What R said besides its numbers, and what the browser left out, one line each. */
export function logRankNotes(g: LogRankResult | undefined, input: Pick<LogRankInput, 'notes'>): ResultNote[] {
  const out: ResultNote[] = input.notes.map((text) => ({ id: 'general', label: 'Table', text }));
  if (!g) return out;
  if (g.test.unavailable) out.push({ id: g.id, label: 'Test', text: `No test: ${g.test.unavailable}.` });
  if (g.mantelHaenszel?.unavailable) out.push({ id: g.id, label: 'Hazard ratio', text: `No Mantel-Haenszel hazard ratio: ${g.mantelHaenszel.unavailable}.` });
  if (g.warnings.some((w) => /converge|infinite/i.test(w))) out.push({ id: g.id, label: 'Cox model', text: 'The model did not converge: a group with no event, or whose events all come before those of another group, has no finite hazard ratio. Its ratio, interval and Wald test cannot be relied on.' });
  if (g.hazardRatio?.unavailable) out.push({ id: g.id, label: 'Hazard ratio', text: `No hazard ratio: ${g.hazardRatio.unavailable}.` });
  const cox = g.cox;
  if (cox?.unavailable !== undefined) out.push({ id: g.id, label: 'Cox model', text: `No Cox model: ${cox.unavailable}.` });
  else if (cox?.proportionalHazards.unavailable !== undefined) out.push({ id: g.id, label: 'Cox model', text: `No test of proportional hazards: ${cox.proportionalHazards.unavailable}.` });
  if (g.parametric && 'unavailable' in g.parametric) out.push({ id: g.id, label: 'Parametric model', text: `No parametric model: ${g.parametric.unavailable}.` });
  const m = g.rmst;
  if (m?.unavailable !== undefined) out.push({ id: g.id, label: 'RMST', text: `No restricted mean survival time: ${m.unavailable}.` });
  else if (m) {
    const late = m.groups.filter((x) => x.beyond);
    if (late.length > 0) out.push({ id: g.id, label: 'RMST', text: `tau is beyond the longest time of ${late.length === 1 ? 'a group' : 'some groups'}; its curve is carried on from its last value, so its RMST is an extrapolation.` });
  }
  out.push(...pairNotes(g.id, g.pairwise, {}));
  for (const w of g.warnings) out.push({ id: g.id, label: 'Test', text: `R: ${w.replace(/\s+/g, ' ')}.` });
  return out;
}

const TEST_WORDS: Record<LogRankWeights, string> = { logrank: 'log-rank test', peto: 'Peto-Peto test', gehan: 'Gehan-Breslow-Wilcoxon test', trend: 'log-rank test for trend' };
const METHOD: Record<LogRankWeights, string> = {
  logrank: 'It is survdiff of the survival package, which compares, at each event time, the events observed in each group with those expected if the groups had the same hazard.',
  peto: 'It is survdiff of the survival package with rho = 1: the comparison of observed and expected events at each event time is weighted by the survival estimate, so that events early in the follow-up count more than late ones.',
  gehan: 'It compares, at each event time, the events observed in each group with those expected if the groups had the same hazard, each event time weighted by the number of subjects still at risk, so that events early in the follow-up count most (survdiff has no such weights: the statistic and its variance are worked out in R).',
  trend: 'It takes the observed minus the expected events of the groups from survdiff, weights them by the place of the group in the table (1, 2, 3, ...), and tests whether they change steadily over the groups, which are taken as equally spaced and in a meaningful order.',
};

/** The Interpretation: each group, the test, the hazard ratio or the pairs, then the methods. */
export function logRankInterpretation(reply: LogRankReply, labels: Labels, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const g = reply.results[0];
  const F = (v: number) => fmt(v, precision);
  const { level, weights } = reply.options;
  const name = (id: string) => b(labels[id] ?? id);
  const groupItems: Rich[] = g
    ? g.groups.map((x): Rich => {
        const lim = (v: number) => (Number.isFinite(v) ? F(v) : 'not reached');
        const med = Number.isFinite(x.median.value.value) ? `median survival ${F(x.median.value.value)} (${pct(level)} CI ${lim(x.median.interval[0].value)} to ${lim(x.median.interval[1].value)})` : 'the median survival was not reached';
        return r`${name(x.id)}: ${x.events} events and ${x.censored} censored of ${x.n} subjects; ${med}.`;
      })
    : [];
  const items: Rich[] = [];
  if (g) {
    if (g.test.unavailable === undefined) {
      const tt = g.test;
      const significant = tt.p.value <= ALPHA;
      const stat = statText(tt.statistic, precision);
      items.push([weights === 'trend'
        ? `There ${significant ? 'was a statistically significant trend' : 'was no statistically significant trend'} in survival over the ${g.groups.length} groups in the order of the table (${tt.name}: ${stat}${pText(tt.p.value)}).`
        : `The survival curves ${significant ? 'differed statistically significantly' : 'did not differ statistically significantly'} among the ${g.groups.length} groups (${tt.name}: ${stat}${pText(tt.p.value)}).`]);
    } else items.push([`No test, because ${g.test.unavailable}.`]);
    if (g.hazardRatio && g.hazardRatio.unavailable === undefined) {
      const h = g.hazardRatio;
      const first = referenceOf(g, reply);
      const second = g.groups.find((x) => x.id !== first)?.id ?? '';
      items.push(r`Hazard ratio (Cox model), ${name(second)} over ${name(first)}: ${F(h.value.value)} (${pct(h.level)} CI [${F(h.interval[0].value)}, ${F(h.interval[1].value)}]).`);
    }
    if (g.mantelHaenszel && g.mantelHaenszel.unavailable === undefined) {
      const h = g.mantelHaenszel;
      const first = referenceOf(g, reply);
      const second = g.groups.find((x) => x.id !== first)?.id ?? '';
      items.push(r`Hazard ratio (Mantel-Haenszel, from the log-rank statistics), ${name(second)} over ${name(first)}: ${F(h.value.value)} (${pct(h.level)} CI [${F(h.interval[0].value)}, ${F(h.interval[1].value)}]).`);
    }
    items.push(...pairItems(g.pairwise ?? [], labels));
    const cox = g.cox;
    if (cox && cox.unavailable === undefined) {
      if (g.groups.length > 2) {
        const first = referenceOf(g, reply);
        for (const x of cox.groups) items.push(r`Cox model, hazard ratio of ${name(x.id)} over ${name(first)}: ${F(x.hazardRatio.value)} (${pct(cox.level)} CI [${F(x.interval[0].value)}, ${F(x.interval[1].value)}], ${pText(x.p.value)}).`);
      }
      const lr = cox.tests[0];
      if (lr) items.push([`The Cox model as a whole: likelihood ratio test chi-squared(${F(lr.df.value)}) = ${F(lr.statistic.value)}, ${pText(lr.p.value)}; concordance ${F(cox.concordance.value)}.`]);
      const h = cox.proportionalHazards;
      if (h.unavailable === undefined) items.push([`Proportional hazards: ${h.p.value <= ALPHA ? 'the test rejected proportional hazards' : 'the test did not reject proportional hazards'} (chi-squared(${F(h.df.value)}) = ${F(h.statistic.value)}, ${pText(h.p.value)})${h.p.value <= ALPHA ? '; the hazard ratio is then an average over the follow-up, and the restricted mean survival time may describe the difference better' : ''}.`]);
    }
    const par = parametricFit(g.parametric);
    if (par) items.push(...parametricItems(par, referenceOf(g, reply), labels, level, precision));
    const m = g.rmst;
    if (m && m.unavailable === undefined) {
      items.push(r`Restricted mean survival time up to ${F(m.tau.value)}: ${g.groups.map((x) => { const v = m.groups.find((y) => y.id === x.id); return v ? `${labels[x.id] ?? x.id} ${F(v.value.value)} (${pct(m.level)} CI ${F(v.interval[0].value)} to ${F(v.interval[1].value)})` : ''; }).filter((t) => t !== '').join('; ')}.`);
      const first = referenceOf(g, reply);
      for (const x of m.differences) items.push(r`RMST difference, ${name(x.id)} minus ${name(first)}: ${F(x.value.value)} (${pct(m.level)} CI [${F(x.interval[0].value)}, ${F(x.interval[1].value)}], ${pText(x.p.value)}).`);
    }
  }
  const methods: Rich[] = [
    r`Each subject had a time and either the event (1) or was censored (0). The survival curves of the groups were compared by the ${b(TEST_WORDS[weights])}. ${METHOD[weights]} The statistic follows a chi-squared distribution with ${weights === 'trend' ? 'one degree of freedom' : 'one degree of freedom fewer than the number of groups'}.`,
    r`The ${b('median survival')} of each group is read from its Kaplan-Meier curve (${b('survfit')}) with a ${pct(level)} log-log confidence interval; it is not reached when the curve stays above one half.`,
    ...(g?.hazardRatio ? [r`The ${b('hazard ratio')} of the other group over the reference group is from a Cox proportional hazards model with the group as its only covariate (${b('coxph')}), with a Wald interval; it assumes the hazards are in proportion over time.`] : []),
    ...(g?.cox ? [r`The ${b('Cox model')} of all the groups has the group as its only factor (${b('coxph')}, Efron's method for ties): the hazard ratio of each group over the first has a Wald interval and test; the model is tested by the likelihood ratio, Wald and score tests, and the assumption of proportional hazards by the test of scaled Schoenfeld residuals (${b('cox.zph')}).`] : []),
    ...(g?.rmst ? [r`The ${b('restricted mean survival time')} (RMST) is the area under the Kaplan-Meier curve up to the time ${b('tau')}: the mean time lived free of the event within that time. Its standard error is the one of ${b('survfit')}; the interval and the test of the difference between a group and the first (independent groups, standard errors added) use the normal distribution.`] : []),
    ...(parametricFit(g?.parametric) ? [parametricMethods(parametricFit(g?.parametric) as NonNullable<ReturnType<typeof parametricFit>>, level)] : []),
    ...(g?.mantelHaenszel ? [r`The ${b('Mantel-Haenszel hazard ratio')} is exp(-(O - E) / V) from the log-rank statistics of the two groups (O - E: the events of the reference group observed minus expected; V: its variance), with an interval from the square root of V; it is the estimate that Prism calls Mantel-Haenszel (not verified), a one-step estimate close to the Cox ratio when the groups are not far apart.`] : []),
    ...(g?.pairwise ? [r`Every pair of groups was tested in the same way (${weights === 'gehan' ? 'by the Gehan-Breslow-Wilcoxon test' : weights === 'peto' ? 'by the Peto-Peto test' : 'by the log-rank test'}), and the p-values were adjusted by ${b("Holm's method")}.`] : []),
  ];
  return buildInterpretation({ heading, items, before: [{ heading: 'Groups', items: groupItems }], tested: [], methods, software: reply.provenance, usesRstatix: false, usesSurvival: true });
}
