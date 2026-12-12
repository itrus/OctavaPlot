import type { Sheet } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import type { LogRankInput } from './logrank';
import type { LogRankGroupResult, LogRankReply, LogRankResult } from './logrankReply';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, PRECISION_DEFAULT, pct, pText, sheetRows, span, spanExact, type ResultNote } from '../report';
import { pairCell, pairExact, pairItems, pairLabel, pairNotes } from '../pvalues/pairwise';

/** The results of a log-rank test as R sent them, as a sheet and as a report to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;

/** The columns of the sheet: a column for each group and one for the comparison. */
type Col = { id: string; label: string; group: LogRankGroupResult | undefined };

/** The median survival with its interval, in words: "not reached" where the curve stays above one half. */
const medianText = (x: LogRankGroupResult, precision: number): string => (Number.isFinite(x.median.value.value) ? fmt(x.median.value.value, precision) : 'not reached');

export function logRankSheet(reply: LogRankReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  if (!g) return { corner: 'Log-rank test', columns: [], rows: [] };
  const cols: Col[] = [...g.groups.map((x) => ({ id: x.id, label: labels[x.id] ?? x.id, group: x })), { id: g.id, label: 'Comparison', group: undefined }];
  const { row, gap } = sheetRows(cols);
  const only = (f: () => string) => (c: Col) => (c.group ? '' : f());
  const by = (f: (x: LogRankGroupResult) => string) => (c: Col) => (c.group ? f(c.group) : '');
  const t = g.test.unavailable === undefined ? g.test : undefined;
  const hr = g.hazardRatio && g.hazardRatio.unavailable === undefined ? g.hazardRatio : undefined;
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
            row('hr', 'Hazard ratio (second over first)', only(() => n(hr.value, precision)), only(() => exact(hr.value))),
            row('hrci', `${pct(hr.level)} CI of the hazard ratio`, only(() => span(hr.interval, precision)), only(() => spanExact(hr.interval))),
          ]
        : []),
      ...(g.pairwise && g.pairwise.length > 0
        ? [gap('g4'), ...g.pairwise.map((p, i) => row(`pair${i}`, pairLabel(p, labels), only(() => pairCell(p)), only(() => pairExact(p))))]
        : []),
    ],
  };
}

/** What R said besides its numbers, and what the browser left out, one line each. */
export function logRankNotes(g: LogRankResult | undefined, input: Pick<LogRankInput, 'notes'>): ResultNote[] {
  const out: ResultNote[] = input.notes.map((text) => ({ id: 'general', label: 'Table', text }));
  if (!g) return out;
  if (g.test.unavailable) out.push({ id: g.id, label: 'Test', text: `No test: ${g.test.unavailable}.` });
  if (g.hazardRatio?.unavailable) out.push({ id: g.id, label: 'Hazard ratio', text: `No hazard ratio: ${g.hazardRatio.unavailable}.` });
  out.push(...pairNotes(g.id, g.pairwise, {}));
  for (const w of g.warnings) out.push({ id: g.id, label: 'Test', text: `R: ${w.replace(/\s+/g, ' ')}.` });
  return out;
}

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
      const stat = tt.statistic ? `${tt.statistic.name}(${tt.statistic.df.map((x) => F(x.value)).join(', ')}) = ${F(tt.statistic.value.value)}, ` : '';
      items.push([`The survival curves ${significant ? 'differed statistically significantly' : 'did not differ statistically significantly'} among the ${g.groups.length} groups (${tt.name}: ${stat}${pText(tt.p.value)}).`]);
    } else items.push([`No test, because ${g.test.unavailable}.`]);
    if (g.hazardRatio && g.hazardRatio.unavailable === undefined) {
      const h = g.hazardRatio;
      const second = g.groups[1]?.id ?? '';
      const first = g.groups[0]?.id ?? '';
      items.push(r`Hazard ratio, ${name(second)} over ${name(first)}: ${F(h.value.value)} (${pct(h.level)} CI [${F(h.interval[0].value)}, ${F(h.interval[1].value)}]).`);
    }
    items.push(...pairItems(g.pairwise ?? [], labels));
  }
  const methods: Rich[] = [
    r`Each subject had a time and either the event (1) or was censored (0). The survival curves of the groups were compared by the ${b(weights === 'peto' ? 'Peto-Peto test' : 'log-rank test')} (${b('survdiff')} of the survival package${weights === 'peto' ? ', rho = 1' : ''}), which compares, at each event time, the events observed in each group with those expected if the groups had the same hazard${weights === 'peto' ? '; events early in the follow-up are weighted more than late ones' : ''}. The statistic follows a chi-squared distribution with one degree of freedom fewer than the number of groups.`,
    r`The ${b('median survival')} of each group is read from its Kaplan-Meier curve (${b('survfit')}) with a ${pct(level)} log-log confidence interval; it is not reached when the curve stays above one half.`,
    ...(g?.hazardRatio ? [r`The ${b('hazard ratio')} of the second group over the first is from a Cox proportional hazards model with the group as its only covariate (${b('coxph')}), with a Wald interval; it assumes the hazards are in proportion over time.`] : []),
    ...(g?.pairwise ? [r`Every pair of groups was tested in the same way, and the p-values were adjusted by ${b("Holm's method")}.`] : []),
  ];
  return buildInterpretation({ heading, items, before: [{ heading: 'Groups', items: groupItems }], tested: [], methods, software: reply.provenance, usesRstatix: false, usesSurvival: true });
}
