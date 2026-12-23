import type { Sheet } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import type { TwoWayInput } from '../twoway/twoway';
import type { NestedReply, NestedResult } from './nestedReply';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { pairCell, pairExact, pairLabel, pairNotes } from '../pvalues/pairwise';
import { ALPHA, ciText, decidingP, exact, fmt, n, pCell, pct, PRECISION_DEFAULT, pText, sheetRows, span, type ResultNote } from '../report';
import type { Check, ResultSummary } from '../summary/summary';
import { listWords } from '../summary/summary';
import { severalConclusion } from '../summary/groupsSummary';

/** The results of the nested-replicates model (contract 89) as R sent them, as a sheet and as a report to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;
type Col = { id: string; label: string; group: NestedResult['groups'][number] | undefined };

const LEVEL_NAME = { experiment: 'experiments', plate: 'plates within experiments', well: 'wells within plates' } as const;

export function nestedSheet(reply: NestedReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  const corner = 'Nested replicates (mixed-effects model)';
  if (!g) return { corner, columns: [], rows: [] };
  const cols: Col[] = [...g.groups.map((x) => ({ id: x.id, label: labels[x.id] ?? x.id, group: x })), { id: g.id, label: 'Comparison', group: undefined }];
  const { row, gap } = sheetRows(cols);
  const only = (f: () => string) => (c: Col) => (c.group ? '' : f());
  const by = (f: (x: NestedResult['groups'][number]) => string) => (c: Col) => (c.group ? f(c.group) : '');
  const t = g.test.unavailable === undefined ? g.test : undefined;
  const level = reply.options.level;
  const pairs = g.pairwise ?? [];
  return {
    corner,
    columns: cols.map((c) => ({ id: c.id, label: c.label })),
    rows: [
      row('n', 'Wells', (c) => String(c.group ? c.group.n : g.n)),
      row('plates', 'Plates', (c) => String(c.group ? c.group.plates : g.plates)),
      row('exps', 'Experiments', only(() => String(g.experiments))),
      row('mean', 'Mean of the wells', by((x) => n(x.mean, precision)), by((x) => exact(x.mean))),
      row('sd', 'SD of the wells', by((x) => n(x.sd, precision)), by((x) => exact(x.sd))),
      gap('gm'),
      row('mm', 'Model mean', by((x) => n(x.modelMean?.value, precision)), by((x) => exact(x.modelMean?.value))),
      row('mmse', 'SE of the model mean (Kenward-Roger)', by((x) => n(x.modelMean?.se, precision)), by((x) => exact(x.modelMean?.se))),
      row('mmci', `${pct(level)} CI of the model mean`, by((x) => span(x.modelMean?.interval, precision))),
      row('naive', 'SE if every well were independent (SD / √n)', by((x) => n(x.naiveSe, precision)), by((x) => exact(x.naiveSe))),
      gap('g1'),
      row('test', 'Test', only(() => t?.name ?? '')),
      ...(t?.statistic
        ? [
            row('stat', t.statistic.name, only(() => n(t.statistic?.value, precision)), only(() => exact(t.statistic?.value))),
            row('df', 'df (groups)', only(() => n(t.statistic?.df[0], precision))),
            ...(t.statistic.df.length > 1 ? [row('df2', 'df (error)', only(() => n(t.statistic?.df[1], precision)))] : []),
          ]
        : []),
      row('p', 'P value', only(() => (t ? pCell(t.p.value) : '')), only(() => (t ? exact(t.p) : ''))),
      ...(convention === 'none' ? [] : [row('stars', 'P value summary', only(() => (t ? stars(t.p.value, convention) : '')))]),
      gap('gv'),
      ...g.components.flatMap((c) => [
        row(`sd-${c.level}`, `SD between ${LEVEL_NAME[c.level]}`, only(() => n(c.sd, precision)), only(() => exact(c.sd))),
        row(`share-${c.level}`, `Share of the variance, ${c.level === 'well' ? 'wells' : `${c.level}s`} (%)`, only(() => fmt(100 * c.share.value, precision)), only(() => String(100 * c.share.value)), { indent: true }),
      ]),
      ...(pairs.length > 0
        ? [
            gap('g4'),
            ...pairs.flatMap((p, i) => [
              ...(p.estimate ? [row(`pairD${i}`, `${labels[p.b] ?? p.b} − ${labels[p.a] ?? p.a}: difference (${pct(level)} CI)`, only(() => `${n(p.estimate, precision)}${p.interval ? ` (${span(p.interval, precision)})` : ''}`), only(() => exact(p.estimate)))] : []),
              row(`pair${i}`, pairLabel(p, labels), only(() => pairCell(p)), only(() => pairExact(p))),
            ]),
          ]
        : []),
    ],
  };
}

/** What R said besides its numbers, and what the browser left out, one line each. */
export function nestedNotes(g: NestedResult | undefined, input: Pick<TwoWayInput, 'notes'>, labels: Labels = {}): ResultNote[] {
  const out: ResultNote[] = input.notes.map((text) => ({ id: 'general', label: 'Table', text }));
  if (!g) return out;
  if (g.test.unavailable) out.push({ id: g.id, label: 'Test', text: `No test: ${g.test.unavailable}.` });
  out.push(...pairNotes(g.id, g.pairwise, labels));
  for (const w of g.warnings) out.push({ id: g.id, label: 'Test', text: `R: ${w.replace(/\s+/g, ' ')}.` });
  return out;
}

/** Few experiments give a poor estimate of the variance between them: the number below which the Summary says so. */
const FEW_EXPERIMENTS = 5;

/** The Interpretation: each group, what each level adds, the standard errors, the test and the pairs, then the methods. */
export function nestedInterpretation(reply: NestedReply, labels: Labels, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const g = reply.results[0];
  const level = reply.options.level;
  const F = (v: number) => fmt(v, precision);
  const name = (id: string) => b(labels[id] ?? id);
  const groupItems: Rich[] = (g?.groups ?? []).map((x): Rich =>
    x.modelMean
      ? r`${name(x.id)}: model mean ${F(x.modelMean.value.value)} (${ciText(level, x.modelMean.interval, precision)}), SE ${F(x.modelMean.se.value)}; ${x.n} wells in ${x.plates} plates, mean ${F(x.mean.value)}.`
      : r`${name(x.id)}: ${x.n} wells in ${x.plates} plates, mean ${F(x.mean.value)}.`,
  );
  const items: Rich[] = [];
  if (g) {
    if (g.test.unavailable === undefined) {
      const t = g.test;
      const stat = t.statistic ? `${t.statistic.name}(${t.statistic.df.map((x) => F(x.value)).join(', ')}) = ${F(t.statistic.value.value)}, ` : '';
      items.push([`The model means ${t.p.value <= ALPHA ? 'differed statistically significantly' : 'did not differ statistically significantly'} among the ${g.groups.length} groups (${t.name}: ${stat}${pText(t.p.value)}; ${g.n} wells in ${g.plates} plates from ${g.experiments} experiments).`]);
    } else items.push([`No test, because ${g.test.unavailable}.`]);
    if (g.components.length === 3) {
      const share = (l: 'experiment' | 'plate' | 'well') => g.components.find((c) => c.level === l);
      const top = g.components.reduce((a, c) => (c.share.value > a.share.value ? c : a));
      items.push([`The variation splits into ${g.components.map((c) => `${F(100 * c.share.value)}% between ${LEVEL_NAME[c.level]} (SD ${F(c.sd.value)})`).join(', ')}; most of it (${F(100 * top.share.value)}%) lies between ${LEVEL_NAME[top.level]}.`]);
      const w = share('well');
      if (w) items.push([`Wells are not independent samples: the ${g.n} wells carry the information of far fewer independent units. The standard error of each group mean (${g.groups.filter((x) => x.modelMean).map((x) => `${labels[x.id] ?? x.id} ${F(x.modelMean?.se.value ?? NaN)} against ${F(x.naiveSe.value)} had every well been counted as independent`).join('; ')}) is the one that allows for it.`]);
    }
    for (const p of g.pairwise ?? []) {
      const pv = decidingP(p.p);
      const x = name(p.b);
      const y = name(p.a);
      items.push(pv && p.estimate
        ? r`${x} minus ${y}: ${F(p.estimate.value)}${p.interval ? ` (${ciText(level, p.interval, precision)})` : ''}, t(${F(p.df?.value ?? NaN)}) = ${F(p.statistic?.value ?? NaN)}, ${pText(pv.value)}${(g.pairwise?.length ?? 0) > 1 ? ' (Holm-adjusted)' : ''}.`
        : r`${x} against ${y}: no test, because ${p.unavailable ?? 'R gave no result'}.`);
    }
  }
  const methods: Rich[] = [
    r`The ${g?.n ?? 0} wells were analysed by a ${b('nested mixed-effects model')} (${b('lme4::lmer')}, ${b('REML')}): each value is the mean of its group plus a random level of its ${b('experiment')}, plus a random level of its ${b('plate')} (one plate for each group in each experiment) plus the error of the well. The variance of each level is its share of what the wells vary by, so technical replicates are not counted as independent samples.`,
    r`The F test of the groups, and the standard errors and degrees of freedom of the model means, use the ${b('Kenward-Roger')} small-sample correction (${b('pbkrtest')}), with ${b(pct(level))} t intervals.${(g?.pairwise?.length ?? 0) > 0 ? ' Each pair of groups was compared by a Kenward-Roger t test of the difference of the model means, with the p-values adjusted by Holm\'s method over the pairs (the intervals are not adjusted).' : ''}`,
  ];
  return buildInterpretation({ heading, items, before: [{ heading: 'Groups', items: groupItems }], tested: [], methods, software: reply.provenance, usesRstatix: false, usesMixed: true });
}

export function nestedSummary(reply: NestedReply, labels: Labels, digits = 4): ResultSummary {
  const g = reply.results[0];
  if (!g) return { analysed: 'Nothing.', conclusions: [], checks: [] };
  const name = (id: string) => labels[id] ?? id;
  const conclusion = severalConclusion({
    what: 'the means',
    names: g.groups.map((x) => name(x.id)),
    p: g.test.unavailable === undefined ? { raw: g.test.p } : undefined,
    why: g.test.unavailable,
    pairs: (g.pairwise ?? []).flatMap((x) => (x.p ? [{ a: x.a, b: x.b, p: (decidingP(x.p) ?? x.p.raw).value, ...(x.interval ? { interval: x.interval } : {}) }] : [])),
    postHoc: g.pairwise && g.pairwise.length > 1 ? 'the pairwise post-test' : undefined,
    name,
    digits,
  });
  const checks: Check[] = [];
  if (g.experiments < FEW_EXPERIMENTS) checks.push({ ok: false, label: 'Number of experiments', text: `The variances rest on ${g.experiments} experiments; with so few the variance between experiments, and so the standard errors of the means, are imprecise.` });
  if (g.singular) checks.push({ ok: false, label: 'Variation between levels (mixed model)', text: 'A variance was estimated as 0 (a singular fit): that level adds no variation of its own to the data. The test still holds, but its degrees of freedom are those of a simpler model.' });
  return {
    analysed: `${g.n} wells in ${g.plates} plates from ${g.experiments} experiments, in ${listWords(g.groups.map((x) => name(x.id)))}; a nested mixed-effects model.`,
    conclusions: [conclusion],
    checks,
  };
}
