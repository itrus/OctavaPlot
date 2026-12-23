import type { Sheet, SheetRow } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, span, spanExact, type ResultNote } from '../report';
import type { CoxCoefficient, CoxReply, CoxResult } from './coxReply';
import type { MultipleInput } from './multiple';

/** The results of a Cox regression with several predictors as R sent them, as sheets and as a report to read. */

type Labels = Record<Id, string>;

const termName = (c: Pick<CoxCoefficient, 'name'>, labels: Labels) => labels[c.name] ?? c.name;

/** A variance inflation factor this large says the predictor is largely a combination of the others (a common rule of thumb). */
const VIF_HIGH = 10;
/** Fewer events than this for each predictor: the estimates are unreliable (a common rule of thumb). */
const EVENTS_PER_PREDICTOR_LOW = 10;

const zphOf = (g: CoxResult) => (g.proportionalHazards && 'all' in g.proportionalHazards ? g.proportionalHazards : undefined);

export function coxSheet(reply: CoxReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  const level = pct(reply.options.level);
  const columns = [
    { id: 'value', label: 'B (log hazard ratio)' },
    { id: 'se', label: 'Std. error' },
    { id: 'ci', label: `${level} CI` },
    { id: 'z', label: 'z (Wald)' },
    { id: 'p', label: 'P value (Wald)' },
    ...(convention !== 'none' ? [{ id: 'stars', label: 'Summary' }] : []),
    { id: 'hr', label: 'Hazard ratio' },
    { id: 'hrci', label: `HR ${level} CI` },
    { id: 'lr', label: 'LR chi-squared' },
    { id: 'lrp', label: 'P value (LR)' },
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
  const rows: SheetRow[] = [];
  const corner = 'Cox regression (survival::coxph, Efron ties)';
  if (!g) return { corner, columns, rows };
  rows.push(line('n', 'Subjects used', String(g.n)));
  if (g.incomplete > 0) rows.push(line('incomplete', 'Rows left out (a value missing)', String(g.incomplete)));
  rows.push(line('events', 'Events', String(g.events)));
  rows.push(line('censored', 'Censored', String(g.censored)));
  if (g.unavailable === undefined) {
    for (const t of g.tests) rows.push(line(`t-${t.name}`, `${t.name} (chi-squared, df ${t.df})`, n(t.statistic, precision), exact(t.statistic), t.p));
    const zph = zphOf(g);
    if (zph) rows.push(line('zph', `Test of proportional hazards (chi-squared, df ${zph.all.df})`, n(zph.all.statistic, precision), exact(zph.all.statistic), zph.all.p));
    if (g.concordance) rows.push(line('conc', `Concordance (SE ${n(g.concordance.se, precision)})`, n(g.concordance.value, precision), exact(g.concordance.value)));
    if (g.aic) rows.push(line('aic', 'AIC', n(g.aic, precision), exact(g.aic)));
    rows.push({ key: 'g-coefficients', label: '', cells: [...blank], blank: true });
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
      if (c.hazardRatio) {
        put('hr', n(c.hazardRatio.value, precision), exact(c.hazardRatio.value));
        put('hrci', span(c.hazardRatio.interval, precision), spanExact(c.hazardRatio.interval));
      }
      if (c.lrTest) {
        put('lr', n(c.lrTest.statistic, precision), exact(c.lrTest.statistic));
        put('lrp', pCell(c.lrTest.p.value), exact(c.lrTest.p));
      }
      if (c.vif) put('vif', n(c.vif, precision), exact(c.vif));
      rows.push({ key: `c${i}`, label: termName(c, labels), cells, exact: ex });
    });
  }
  return { corner: `${labels[g.id] ?? g.id} (${corner.toLowerCase()})`, columns, rows };
}

/** The test of proportional hazards for each predictor, a tab after the Results. */
export function coxTables(reply: CoxReply, labels: Labels, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const g = reply.results[0];
  const zph = g && g.unavailable === undefined ? zphOf(g) : undefined;
  if (!g || !zph) return [];
  const sheet: Sheet = {
    corner: `Test of proportional hazards for ${labels[g.id] ?? g.id}`,
    columns: [{ id: 'chi', label: 'Chi-squared' }, { id: 'df', label: 'df' }, { id: 'p', label: 'P value' }],
    rows: [
      ...zph.byPredictor.map((t, i) => ({ key: `z${i}`, label: labels[t.name] ?? t.name, cells: [n(t.statistic, precision), String(t.df), pCell(t.p.value)], exact: [exact(t.statistic), String(t.df), exact(t.p)] })),
      { key: 'all', label: 'All predictors together', cells: [n(zph.all.statistic, precision), String(zph.all.df), pCell(zph.all.p.value)], exact: [exact(zph.all.statistic), String(zph.all.df), exact(zph.all.p)] },
    ],
  };
  return [{ label: 'Proportional hazards', sheet, note: 'Each test asks whether the scaled Schoenfeld residuals of a predictor are related to time (cox.zph, with the Kaplan-Meier transform of time). A small P says the hazard ratio of that predictor changes over the follow-up, so one hazard ratio does not describe it well; a large P is no proof that it is constant.' }];
}

export function coxNotes(g: CoxResult, labels: Labels): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) {
    const named = g.aliased.length > 0 ? ` (${g.aliased.map((a) => labels[a] ?? a).join(', ')}: leave ${g.aliased.length === 1 ? 'it' : 'them'} out in Options)` : '';
    out.push({ id: g.id, label, text: `No fit: ${g.unavailable}${named}.` });
  }
  if (g.incomplete > 0) out.push({ id: g.id, label, text: `${g.incomplete} ${g.incomplete === 1 ? 'row was' : 'rows were'} left out because a variable used had no value there.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  if (g.unavailable === undefined) {
    const zph = zphOf(g);
    if (zph && zph.all.p.value <= ALPHA) {
      const which = zph.byPredictor.filter((t) => t.p.value <= ALPHA).map((t) => labels[t.name] ?? t.name);
      out.push({ id: g.id, label, text: `The test of proportional hazards is statistically significant (${pText(zph.all.p.value)}${which.length > 0 ? `; ${which.join(', ')}` : ''}): the effect of a predictor seems to change with time, so a single hazard ratio is an average that hides this.` });
    }
    if (g.proportionalHazards && 'unavailable' in g.proportionalHazards) out.push({ id: g.id, label, text: `The test of proportional hazards was not made: ${g.proportionalHazards.unavailable}.` });
    if (g.coefficients.length > 0 && g.events / g.coefficients.length < EVENTS_PER_PREDICTOR_LOW) out.push({ id: g.id, label, text: `${g.events} ${g.events === 1 ? 'event' : 'events'} for ${g.coefficients.length} predictor${g.coefficients.length === 1 ? '' : 's'}: fewer than ${EVENTS_PER_PREDICTOR_LOW} events for each predictor, so the estimates are unreliable (a common rule of thumb).` });
  }
  const high = g.coefficients.filter((c) => c.vif && c.vif.value >= VIF_HIGH);
  if (high.length > 0) out.push({ id: g.id, label, text: `${high.map((c) => termName(c, labels)).join(', ')} ${high.length === 1 ? 'has' : 'have'} a variance inflation factor of ${VIF_HIGH} or more: ${high.length === 1 ? 'it is' : 'they are'} largely explained by the other predictors, so its hazard ratio is imprecise.` });
  return out;
}

export function coxInterpretation(reply: CoxReply, labels: Labels, heading: string, input: Pick<MultipleInput, 'averaged'>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const g = reply.results[0];
  const time = labels[reply.options.dependent] ?? reply.options.dependent;
  const items: Rich[] = [];
  const lr = g?.tests.find((t) => t.name === 'Likelihood ratio test');
  if (!g || g.unavailable !== undefined || !lr) items.push(r`${b(time)}: no fit, because ${g?.unavailable ?? 'R gave no fit'}.`);
  else {
    items.push(r`The predictors together ${lr.p.value <= ALPHA ? 'were statistically significantly related' : 'were not statistically significantly related'} to the hazard of the event (likelihood-ratio chi-squared(${lr.df}) = ${F(lr.statistic.value)}, ${pText(lr.p.value)}; ${g.n} subjects, ${g.events} events).`);
    for (const c of g.coefficients) {
      if (!c.hazardRatio || !c.lrTest) continue;
      const significant = c.lrTest.p.value <= ALPHA;
      items.push(r`${b(termName(c, labels))}: ${significant ? 'statistically significant' : 'not statistically significant'} with the other predictors held fixed (hazard ratio ${F(c.hazardRatio.value.value)}, ${level} CI [${F(c.hazardRatio.interval[0].value)}, ${F(c.hazardRatio.interval[1].value)}]; likelihood-ratio chi-squared(1) = ${F(c.lrTest.statistic.value)}, ${pText(c.lrTest.p.value)}). Each unit multiplies the hazard by ${F(c.hazardRatio.value.value)}${c.hazardRatio.value.value >= 1 ? '' : ' (it lowers it)'}, at every time.`);
    }
    const zph = zphOf(g);
    if (zph) items.push(r`Test of proportional hazards: chi-squared(${zph.all.df}) = ${F(zph.all.statistic.value)}, ${pText(zph.all.p.value)}; ${zph.all.p.value <= ALPHA ? 'the assumption of constant hazard ratios is doubtful.' : 'no evidence against constant hazard ratios.'}`);
    if (g.concordance) items.push(r`The concordance of the model is ${F(g.concordance.value.value)} (0.5 is chance, 1 is perfect ordering of the survival times).`);
  }
  const predictors = reply.options.predictors.map((id) => labels[id] ?? id);
  const event = labels[reply.options.event] ?? reply.options.event;
  const methods: Rich[] = [
    r`A ${b('Cox proportional-hazards regression')} of the time ${time} (the event being marked by ${event}) on ${predictors.join(', ')} was fitted by maximum partial likelihood with ${b('coxph')}, with Efron's method for tied times, on the rows where every one of these variables had a value${input.averaged ? ' (the replicates of a series were averaged first)' : ''}. The hazard of a subject is a common baseline hazard times e to the power of a linear combination of the predictors.`,
    r`The ${b('coefficients')} are log hazard ratios with Wald z tests and ${level} Wald intervals. The ${b('hazard ratio')} of a predictor is e^B: the factor by which one unit of it multiplies the hazard, with the other predictors held fixed, at every time. The ${b('likelihood-ratio test')} of a predictor refits the model without it; the tests of the model are the likelihood-ratio, Wald and score tests against no predictors.`,
    r`The ${b('test of proportional hazards')} relates the scaled Schoenfeld residuals of each predictor to time (cox.zph). The tests assume that censoring is independent of the outcome, that the rows are independent, and that the log hazard is linear in each predictor. ${b('Concordance')} is the share of comparable pairs of subjects whose survival times the model orders correctly.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false, usesSurvival: true });
}
