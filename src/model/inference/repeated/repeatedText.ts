import type { Sheet } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import type { RepeatedInput } from './repeated';
import type { RepeatedGroup, RepeatedReply } from './repeatedReply';
import type { RepeatedResult } from './repeatedReply';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { pairCell, pairExact, pairItems, pairLabel, pairNotes } from '../pvalues/pairwise';
import { ALPHA, exact, fmt, n, pCell, PRECISION_DEFAULT, pText, sheetRows, type ResultNote } from '../report';

/** The results of a repeated-measures analysis as R sent them, as a sheet and as a report to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;
type Col = { id: string; label: string; group: RepeatedGroup | undefined };

export function repeatedSheet(reply: RepeatedReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const corner = reply.procedure === 'friedman' ? 'Friedman test' : 'Repeated-measures ANOVA';
  const g = reply.results[0];
  if (!g) return { corner, columns: [], rows: [] };
  const cols: Col[] = [...g.groups.map((x) => ({ id: x.id, label: labels[x.id] ?? x.id, group: x })), { id: g.id, label: 'Comparison', group: undefined }];
  const { row, gap } = sheetRows(cols);
  const only = (f: () => string) => (c: Col) => (c.group ? '' : f());
  const by = (f: (x: RepeatedGroup) => string) => (c: Col) => (c.group ? f(c.group) : '');
  const t = g.test.unavailable === undefined ? g.test : undefined;
  const e = g.effect;
  const sph = g.sphericity && g.sphericity.unavailable === undefined ? g.sphericity : undefined;
  const gg = g.greenhouseGeisser && g.greenhouseGeisser.unavailable === undefined ? g.greenhouseGeisser : undefined;
  const hf = g.huynhFeldt && g.huynhFeldt.unavailable === undefined ? g.huynhFeldt : undefined;
  const friedman = reply.procedure === 'friedman';
  return {
    corner,
    columns: cols.map((c) => ({ id: c.id, label: c.label })),
    rows: [
      row('n', 'Number of subjects', by((x) => String(x.n)), only(() => String(g.n))),
      row('mean', 'Mean', by((x) => n(x.mean, precision)), by((x) => exact(x.mean))),
      row('sd', 'SD', by((x) => n(x.sd, precision)), by((x) => exact(x.sd))),
      row('median', 'Median', by((x) => n(x.median, precision)), by((x) => exact(x.median))),
      ...(friedman ? [row('rank', 'Mean rank', by((x) => n(x.meanRank, precision)), by((x) => exact(x.meanRank)))] : []),
      gap('g1'),
      row('test', 'Test', only(() => t?.name ?? '')),
      ...(t?.statistic
        ? [
            row('stat', t.statistic.name, only(() => n(t.statistic?.value, precision)), only(() => exact(t.statistic?.value))),
            row('df', t.statistic.df.length > 1 ? 'df (conditions)' : 'df', only(() => n(t.statistic?.df[0], precision))),
            ...(t.statistic.df.length > 1 ? [row('df2', 'df (error)', only(() => n(t.statistic?.df[1], precision)))] : []),
          ]
        : []),
      row('p', 'P value', only(() => (t ? pCell(t.p.value) : '')), only(() => (t ? exact(t.p) : ''))),
      ...(convention === 'none' ? [] : [row('stars', 'P value summary', only(() => (t ? stars(t.p.value, convention) : '')))]),
      ...(e?.generalizedEtaSquared ? [gap('g2'), row('ges', 'Generalized eta squared', only(() => n(e.generalizedEtaSquared, precision)), only(() => exact(e.generalizedEtaSquared))), row('peta', 'Partial eta squared', only(() => n(e.partialEtaSquared, precision)), only(() => exact(e.partialEtaSquared)))] : []),
      ...(e?.kendallW ? [gap('g2'), row('w', "Kendall's W", only(() => n(e.kendallW, precision)), only(() => exact(e.kendallW)))] : []),
      ...(sph || gg || hf
        ? [
            gap('g3'),
            ...(sph ? [row('mauchly', "Mauchly's W", only(() => n(sph.W, precision)), only(() => exact(sph.W))), row('mauchlyp', "Mauchly's test, P value", only(() => pCell(sph.p.value)), only(() => exact(sph.p)))] : []),
            ...(gg ? [row('gge', 'Greenhouse-Geisser epsilon', only(() => n(gg.epsilon, precision)), only(() => exact(gg.epsilon))), row('ggp', 'P value, Greenhouse-Geisser', only(() => pCell(gg.p.value)), only(() => exact(gg.p)))] : []),
            ...(hf ? [row('hfe', 'Huynh-Feldt epsilon', only(() => n(hf.epsilon, precision)), only(() => exact(hf.epsilon))), row('hfp', 'P value, Huynh-Feldt', only(() => pCell(hf.p.value)), only(() => exact(hf.p)))] : []),
          ]
        : []),
      ...(g.pairwise && g.pairwise.length > 0 ? [gap('g4'), ...g.pairwise.map((p, i) => row(`pair${i}`, pairLabel(p, labels), only(() => pairCell(p)), only(() => pairExact(p))))] : []),
    ],
  };
}

/** What R said besides its numbers, and what the browser left out, one line each. */
export function repeatedNotes(g: RepeatedResult | undefined, input: Pick<RepeatedInput, 'notes'>, labels: Labels = {}): ResultNote[] {
  const out: ResultNote[] = input.notes.map((text) => ({ id: 'general', label: 'Table', text }));
  if (!g) return out;
  if (g.test.unavailable) out.push({ id: g.id, label: 'Test', text: `No test: ${g.test.unavailable}.` });
  if (g.sphericity?.unavailable) out.push({ id: g.id, label: 'Sphericity', text: `No test of sphericity: ${g.sphericity.unavailable}.` });
  out.push(...pairNotes(g.id, g.pairwise, labels));
  for (const w of g.warnings) out.push({ id: g.id, label: 'Test', text: `R: ${w.replace(/\s+/g, ' ')}.` });
  return out;
}

/** The Interpretation: each condition, the test with its effect size and sphericity, the pairs, then the methods. */
export function repeatedInterpretation(reply: RepeatedReply, labels: Labels, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const g = reply.results[0];
  const friedman = reply.procedure === 'friedman';
  const F = (v: number) => fmt(v, precision);
  const name = (id: string) => b(labels[id] ?? id);
  const groupItems: Rich[] = (g?.groups ?? []).map((x): Rich => (friedman ? r`${name(x.id)}: median ${F(x.median.value)}, mean rank ${F(x.meanRank?.value ?? NaN)}.` : r`${name(x.id)}: mean ${F(x.mean.value)} (SD ${F(x.sd.value)}).`));
  const items: Rich[] = [];
  if (g) {
    if (g.test.unavailable === undefined) {
      const t = g.test;
      const significant = t.p.value <= ALPHA;
      const stat = t.statistic ? `${t.statistic.name}(${t.statistic.df.map((x) => F(x.value)).join(', ')}) = ${F(t.statistic.value.value)}, ` : '';
      items.push([`The ${friedman ? 'ranks' : 'means'} ${significant ? 'differed statistically significantly' : 'did not differ statistically significantly'} among the ${g.groups.length} conditions (${t.name}: ${stat}${pText(t.p.value)}; ${g.n} subjects).`]);
      if (g.effect?.generalizedEtaSquared) items.push([`Generalized eta squared = ${F(g.effect.generalizedEtaSquared.value)}, partial eta squared = ${F(g.effect.partialEtaSquared?.value ?? NaN)}.`]);
      if (g.effect?.kendallW) items.push([`Kendall's W = ${F(g.effect.kendallW.value)}.`]);
      const sph = g.sphericity;
      if (sph && sph.unavailable === undefined) {
        const violated = sph.p.value <= ALPHA;
        const gg = g.greenhouseGeisser && g.greenhouseGeisser.unavailable === undefined ? g.greenhouseGeisser : undefined;
        items.push([`Mauchly's test ${violated ? 'rejected' : 'did not reject'} sphericity (W = ${F(sph.W.value)}, ${pText(sph.p.value)})${gg ? `; with the Greenhouse-Geisser correction (epsilon = ${F(gg.epsilon.value)}) ${pText(gg.p.value)}` : ''}.`]);
      }
    } else items.push([`No test, because ${g.test.unavailable}.`]);
    items.push(...pairItems(g.pairwise ?? [], labels));
  }
  const methods: Rich[] = friedman
    ? [
        r`Each of ${g?.n ?? 0} subjects had a value under each of ${g?.groups.length ?? 0} conditions; subjects with a value missing under any were left out. The conditions were compared by the ${b('Friedman test')} (${b('friedman.test')}), which ranks the conditions within each subject; ${b("Kendall's W")} = chi-squared / (n (k − 1)) is its effect size.`,
        ...(g?.pairwise ? [r`Every pair of conditions was then compared by a ${b('paired Wilcoxon signed-rank test')}, with the p-values adjusted by ${b("Holm's method")} over the pairs.`] : []),
      ]
    : [
        r`Each of ${g?.n ?? 0} subjects had a value under each of ${g?.groups.length ?? 0} conditions; subjects with a value missing under any were left out. The conditions were compared by a ${b('one-way repeated-measures ANOVA')}: F = (SS of the conditions / df) / (SS of the error / df), with the variation between subjects taken out of the error.`,
        r`The ${b('generalized eta squared')} is SS(conditions) / (SS(conditions) + SS(subjects) + SS(error)) and the ${b('partial eta squared')} SS(conditions) / (SS(conditions) + SS(error)). ${b("Mauchly's test")} (${b('mauchly.test')}) tests sphericity, the equality of the variances of the differences between conditions; when it does not hold the degrees of freedom are multiplied by the ${b('Greenhouse-Geisser')} or ${b('Huynh-Feldt')} epsilon.`,
        ...(g?.pairwise ? [r`Every pair of conditions was then compared by a ${b('paired t test')}, with the p-values adjusted by ${b("Holm's method")} over the pairs.`] : []),
      ];
  return buildInterpretation({ heading, items, before: [{ heading: 'Conditions', items: groupItems }], tested: [], methods, software: reply.provenance, usesRstatix: false });
}
