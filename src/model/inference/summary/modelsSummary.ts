/** The summaries of correlation, survival (log-rank), repeated measures and the two-way ANOVA (see summary.ts). */
import type { Id } from '../../types';
import { CORRELATION_INFO } from '../correlation';
import type { CorrelationReply } from '../correlationReply';
import type { RepeatedReply } from '../repeated/repeatedReply';
import { ALPHA, fmt, pct, pText, pUsed } from '../report';
import type { LogRankReply } from '../survival/logrankReply';
import type { TwoWayReply } from '../twoway/twowayReply';
import { severalConclusion } from './groupsSummary';
import { contrastConclusion, listWords, normalityCheck, pWords, rangeWords, type Check, type Conclusion, type ResultSummary } from './summary';

type Labels = Record<Id, string>;

export function correlationSummary(reply: CorrelationReply, labels: Labels, xLabel: string, digits = 4): ResultSummary {
  const { method, sides, design } = reply.options;
  const info = CORRELATION_INFO[method];
  const name = (id: string | undefined) => (id === undefined ? '' : labels[id] ?? id);
  const pairOf = (g: CorrelationReply['results'][number]): [string, string] => (design === 'matrix' ? [name(g.a), name(g.b)] : [xLabel || 'X', name(g.id)]);
  const one = (g: CorrelationReply['results'][number], label?: string): Conclusion => {
    const [X, Y] = pairOf(g);
    if (g.unavailable || !g.p) return { ...(label ? { label } : {}), text: `No conclusion: there is no test, because ${g.unavailable ?? 'R gave no result'}.` };
    // Kendall's tau has no interval (R gives NA): the estimate is said without one.
    const interval = g.estimate ? { value: g.estimate.value, interval: g.estimate.interval, level: g.estimate.level } : undefined;
    return {
      ...(label ? { label } : {}),
      text: contrastConclusion({
        difference: `a correlation between ${X} and ${Y}`,
        greater: `${X} and ${Y} are positively correlated`,
        less: `${X} and ${Y} are negatively correlated`,
        quantity: info.coefficient,
        ...(interval ? { estimate: interval } : {}),
        direction: { none: 0, above: 'it is positive', below: 'it is negative' },
        p: g.p,
        sides,
        digits,
      }),
    };
  };
  const gs = reply.results;
  let conclusions: Conclusion[];
  if (gs.length <= 6) conclusions = gs.map((g) => one(g, gs.length > 1 ? pairOf(g).join(' vs ') : undefined));
  else {
    // Many pairs (a matrix): which correlate, not a sentence for each.
    const tested = gs.filter((g) => !g.unavailable && g.p);
    const found = tested.filter((g) => pUsed(g) <= ALPHA);
    const untested = gs.length > tested.length ? ` ${gs.length - tested.length} of the ${gs.length} pairs could not be tested (the notes say why).` : '';
    const shown = found.slice(0, 5).map((g) => `${pairOf(g).join(' and ')} (${info.symbol} = ${fmt(g.estimate?.value.value ?? NaN, digits)}, ${pWords(g.p as NonNullable<typeof g.p>)})`);
    conclusions = [{
      text: found.length === 0
        ? `The data don't show a correlation in any of the ${tested.length} pairs tested. That doesn't prove there is none.${untested}`
        : `The data show a correlation in ${found.length} of the ${tested.length} pairs tested: ${listWords(shown)}${found.length > 5 ? `, and ${found.length - 5} more` : ''}. The others don't show one, which doesn't prove there is none.${untested}`,
    }];
  }
  const analysed = design === 'matrix'
    ? `Every pair of ${listWords([...new Set(gs.flatMap((g) => [name(g.a), name(g.b)]))])} (${gs.length} pairs); ${info.coefficient}.`
    : `${listWords(gs.map((g) => `${name(g.id)} (${g.n} pairs)`))} against ${xLabel || 'X'}; ${info.coefficient}.`;
  return { analysed, conclusions, checks: [] };
}

export function logRankSummary(reply: LogRankReply, labels: Labels, digits = 4): ResultSummary {
  const g = reply.results[0];
  if (!g) return { analysed: 'Nothing.', conclusions: [], checks: [] };
  const name = (id: string) => labels[id] ?? id;
  const ref = g.groups.find((x) => x.id === reply.options.reference)?.id ?? g.groups[0]?.id ?? '';
  const other = g.groups.find((x) => x.id !== ref)?.id ?? '';
  const names = g.groups.map((x) => name(x.id));
  const conclusions: Conclusion[] = [];
  if (g.test.unavailable !== undefined) conclusions.push({ text: `No conclusion: there is no test, because ${g.test.unavailable}.` });
  else if (g.groups.length === 2) {
    const hr = g.hazardRatio && g.hazardRatio.unavailable === undefined ? g.hazardRatio : undefined;
    conclusions.push({
      text: contrastConclusion({
        difference: `a difference between the survival of ${listWords(names)}`,
        greater: '',
        less: '',
        quantity: `the hazard ratio (${name(other)} over ${name(ref)})`,
        ...(hr ? { estimate: { value: hr.value, interval: hr.interval, level: hr.level } } : {}),
        direction: { none: 1, above: `events come sooner in ${name(other)}`, below: `events come later in ${name(other)}` },
        p: { raw: g.test.p },
        sides: 'two',
        digits,
      }),
    });
  } else {
    conclusions.push(severalConclusion({
      what: 'the survival curves',
      names,
      p: { raw: g.test.p },
      pairs: (g.pairwise ?? []).flatMap((x) => (x.p ? [{ a: x.a, b: x.b, p: pUsed(x) }] : [])),
      postHoc: g.pairwise && g.pairwise.length > 0 ? 'the pairwise log-rank test' : undefined,
      name,
      digits,
    }));
  }
  const rmst = g.rmst && g.rmst.unavailable === undefined ? g.rmst : undefined;
  if (rmst && g.test.unavailable === undefined) {
    for (const d of rmst.differences) {
      const range = rangeWords(d.interval, digits);
      if (!Number.isFinite(d.value.value)) continue;
      conclusions.push({ label: `Restricted mean survival up to ${fmt(rmst.tau.value, digits)}`, text: `${name(d.id)} − ${name(ref)} = ${fmt(d.value.value, digits)} (${pText(d.p.value)})${range ? `; it could be ${range} (${pct(rmst.level)} CI)` : ''}.` });
    }
  }
  const checks: Check[] = [];
  const cox = g.cox && g.cox.unavailable === undefined ? g.cox : undefined;
  const ph = cox && cox.proportionalHazards.unavailable === undefined ? cox.proportionalHazards : undefined;
  if (ph && Number.isFinite(ph.p.value)) {
    const label = 'Proportional hazards (Schoenfeld residuals)';
    checks.push(ph.p.value > ALPHA
      ? { ok: true, label, text: `Nothing suggests that the hazard ratio changes with time (${pText(ph.p.value)}).` }
      : { ok: false, label, text: `The hazard ratio may change with time (${pText(ph.p.value)}), so the log-rank test loses power and one hazard ratio summarises the groups badly. The restricted mean survival time (RMST, in the results) doesn't assume it.` });
  }
  return {
    analysed: `${listWords(g.groups.map((x) => `${name(x.id)} (n = ${x.n}, ${x.events} events)`))}; ${g.n} subjects, ${g.events} events in all.`,
    conclusions,
    checks,
  };
}

export function repeatedSummary(reply: RepeatedReply, labels: Labels, digits = 4): ResultSummary {
  const g = reply.results[0];
  if (!g) return { analysed: 'Nothing.', conclusions: [], checks: [] };
  const name = (id: string) => labels[id] ?? id;
  const mixed = reply.procedure === 'rm_mixed';
  const friedman = reply.procedure === 'friedman';
  const conclusion = severalConclusion({
    what: friedman ? 'the conditions' : 'the means',
    names: g.groups.map((x) => name(x.id)),
    p: g.test.unavailable === undefined ? { raw: g.test.p } : undefined,
    why: g.test.unavailable,
    pairs: (g.pairwise ?? []).flatMap((x) => (x.p ? [{ a: x.a, b: x.b, p: pUsed(x), ...(x.interval ? { interval: x.interval } : {}) }] : [])),
    postHoc: g.pairwise && g.pairwise.length > 0 ? 'the pairwise post-test' : undefined,
    name,
    digits,
  });
  const checks: Check[] = [];
  const s = g.sphericity && g.sphericity.unavailable === undefined ? g.sphericity : undefined;
  if (reply.procedure === 'rm_anova' && s && Number.isFinite(s.p.value)) {
    const label = "Sphericity (Mauchly's test)";
    checks.push(s.p.value > ALPHA
      ? { ok: true, label, text: `Nothing suggests that the differences between the conditions vary more for some pairs than for others (${pText(s.p.value)}).` }
      : { ok: false, label, text: `The differences between some conditions may vary more than between others (${pText(s.p.value)}). The Greenhouse-Geisser p-value in the results doesn't assume sphericity, nor does the mixed-effects model.` });
  }
  if (mixed && g.glmm?.singular) checks.push({ ok: false, label: 'Variation between subjects (mixed model)', text: 'The SD between subjects was estimated as 0 (a singular fit): the subjects do not differ beyond chance, so the model is an ordinary one without a subject effect.' });
  if (mixed && g.model?.singular) checks.push({ ok: false, label: 'Variation between subjects (mixed model)', text: 'The SD between subjects was estimated as 0 (a singular fit): the subjects differ no more than the noise. The test still holds, but the model then treats the values as if they were not paired.' });
  const values = mixed && g.values !== undefined ? `; ${g.values} values${g.missing ? `, ${g.missing} missing` : ''}` : '';
  return {
    analysed: `${g.n} subjects, each under ${listWords(g.groups.map((x) => name(x.id)))}${values}; ${friedman ? 'the Friedman test' : mixed ? (reply.options.family ? `a mixed-effects ${reply.options.family === 'binomial' ? 'logistic' : 'Poisson'} model` : reply.options.correlation === 'ar1' ? 'a mixed-effects model with AR(1) errors' : 'a mixed-effects model') : 'the repeated-measures ANOVA'}.`,
    conclusions: [conclusion],
    checks,
  };
}

export function twoWaySummary(reply: TwoWayReply, labels: Labels): ResultSummary {
  const g = reply.results[0];
  if (!g) return { analysed: 'Nothing.', conclusions: [], checks: [] };
  const name = (id: string) => labels[id] ?? id;
  const mixed = g.design === 'mixed';
  const rows = listWords(g.rows.map(name));
  const cols = listWords(g.columns.map(name));
  const conclusions: Conclusion[] = [];
  if (g.anova.unavailable !== undefined) conclusions.push({ text: `No conclusion: there is no ANOVA, because ${g.anova.unavailable}.` });
  else {
    const term = (t: 'row' | 'column' | 'interaction') => g.anova.unavailable === undefined ? g.anova.terms.find((x) => x.term === t) : undefined;
    const inter = term('interaction');
    if (inter) {
      conclusions.push({
        label: 'Interaction',
        text: inter.p.value <= ALPHA
          ? `The data show that the differences among the series are not the same in every category (${pText(inter.p.value)}). Read the effects of the categories and the series as averages over the other, and look at the cells.`
          : `The data don't show that the differences among the series change from category to category (${pText(inter.p.value)}). That doesn't prove they don't.`,
      });
    }
    const main = (t: 'row' | 'column', what: string, levels: string) => {
      const x = term(t);
      if (!x) return;
      conclusions.push({
        label: what,
        text: x.p.value <= ALPHA
          ? `The data show that the means of ${levels} are not all equal, averaged over the ${t === 'row' ? 'series' : 'categories'} (${pText(x.p.value)}).`
          : `The data don't show a difference among the means of ${levels} (${pText(x.p.value)}). That doesn't prove there is none.`,
      });
    };
    main('row', 'Categories', rows);
    main('column', 'Series', cols);
  }
  const checks: Check[] = [];
  const normal = normalityCheck([{ name: 'the residuals', normality: g.residualNormality }], 'A transformation of the values (the logarithm, for example)');
  if (normal) checks.push(normal);
  const lev = g.levene && g.levene.unavailable === undefined ? g.levene : undefined;
  if (lev && Number.isFinite(lev.p.value)) {
    const label = 'Equal SDs of the cells (Levene)';
    checks.push(lev.p.value > ALPHA
      ? { ok: true, label, text: `Nothing suggests that the SDs of the cells differ (${pText(lev.p.value)}).` }
      : { ok: false, label, text: `The SDs of the cells may differ (${pText(lev.p.value)}). The ANOVA assumes they are equal; with cells of about the same size it is fairly robust to this, and a transformation of the values (the logarithm, for example) often evens them out.` });
  }
  const s = g.sphericity && g.sphericity.unavailable === undefined ? g.sphericity : undefined;
  if (mixed && s && Number.isFinite(s.p.value)) {
    const label = "Sphericity (Mauchly's test)";
    checks.push(s.p.value > ALPHA
      ? { ok: true, label, text: `Nothing suggests that sphericity fails (${pText(s.p.value)}).` }
      : { ok: false, label, text: `Sphericity may not hold (${pText(s.p.value)}). The Greenhouse-Geisser p-values in the results don't assume it.` });
  }
  return {
    analysed: mixed
      ? `${g.n} subjects in the series ${cols}, each measured in the categories ${rows}; ${g.balanced ? 'balanced' : 'unbalanced'}.`
      : `${g.n} values in ${g.cells.length} cells: the categories ${rows} by the series ${cols}; ${g.balanced ? 'balanced' : 'unbalanced'}.`,
    conclusions,
    checks,
  };
}
