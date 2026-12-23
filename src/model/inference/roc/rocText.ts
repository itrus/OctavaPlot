import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import type { RegressionInput } from '../regression';
import { ALPHA, exact, fmt, n, pCell, pText, PRECISION_DEFAULT, pct, sheetRows, span, spanExact, type ResultNote } from '../report';
import type { PartialAuc, RocMeasures, RocProportion, RocReply, RocResult } from './rocReply';

/** The results of a ROC curve as R sent them, as a sheet and as a report to read: the same formatting as the other analyses. */

type Labels = Record<Id, string>;

const proportion = (p: RocProportion | undefined, precision: number): string => (p && Number.isFinite(p.value.value) ? `${fmt(p.value.value, precision)} (${span(p.interval, precision)})` : '');
const proportionExact = (p: RocProportion | undefined): string => (p && Number.isFinite(p.value.value) ? `${exact(p.value)} (${spanExact(p.interval)})` : '');

/** The sheet: a column for each series with the AUC and its test, then the measures at the best cutoff by Youden's J and at the cutoff asked for. */
export function rocSheet(reply: RocReply, labels: Labels, precision = PRECISION_DEFAULT): Sheet {
  const items = reply.results;
  const { row, gap } = sheetRows(items);
  const level = pct(reply.options.level);
  const ok = (f: (g: RocResult) => string) => (g: RocResult) => (g.unavailable === undefined ? f(g) : '');
  const finite = (v: { value: number } | undefined) => v !== undefined && Number.isFinite(v.value);
  const measures = (key: string, title: string, pick: (g: RocResult) => RocMeasures | undefined) => [
    gap(`g-${key}`),
    row(`${key}`, title, () => ''),
    row(`${key}-cut`, 'Cutoff', ok((g) => n(pick(g)?.cutoff, precision)), ok((g) => exact(pick(g)?.cutoff)), { indent: true }),
    row(`${key}-sens`, `Sensitivity (${level} CI)`, ok((g) => proportion(pick(g)?.sensitivity, precision)), ok((g) => proportionExact(pick(g)?.sensitivity)), { indent: true }),
    row(`${key}-spec`, `Specificity (${level} CI)`, ok((g) => proportion(pick(g)?.specificity, precision)), ok((g) => proportionExact(pick(g)?.specificity)), { indent: true }),
    row(`${key}-ppv`, `Positive predictive value (${level} CI)`, ok((g) => proportion(pick(g)?.ppv, precision)), ok((g) => proportionExact(pick(g)?.ppv)), { indent: true }),
    row(`${key}-npv`, `Negative predictive value (${level} CI)`, ok((g) => proportion(pick(g)?.npv, precision)), ok((g) => proportionExact(pick(g)?.npv)), { indent: true }),
    row(`${key}-acc`, `Accuracy (${level} CI)`, ok((g) => proportion(pick(g)?.accuracy, precision)), ok((g) => proportionExact(pick(g)?.accuracy)), { indent: true }),
    row(`${key}-plr`, 'Positive likelihood ratio', ok((g) => n(pick(g)?.positiveLikelihoodRatio, precision)), ok((g) => exact(pick(g)?.positiveLikelihoodRatio)), { indent: true }),
    row(`${key}-nlr`, 'Negative likelihood ratio', ok((g) => n(pick(g)?.negativeLikelihoodRatio, precision)), ok((g) => exact(pick(g)?.negativeLikelihoodRatio)), { indent: true }),
    row(`${key}-j`, "Youden's J (sensitivity + specificity - 1)", ok((g) => n(pick(g)?.youdenJ, precision)), ok((g) => exact(pick(g)?.youdenJ)), { indent: true }),
    row(`${key}-counts`, 'True positives, false positives, true negatives, false negatives', ok((g) => { const m = pick(g); return m ? `${m.tp}, ${m.fp}, ${m.tn}, ${m.fn}` : ''; }), undefined, { indent: true }),
  ];
  const partialRows = (pa: { from: number; to: number }) => {
    const iv = (v: (g: RocResult) => PartialAuc['areaInterval'] | undefined, ex: boolean) => ok((g) => { const i = v(g); return i && Number.isFinite(i[0].value) ? (ex ? spanExact(i) : span(i, precision)) : ''; });
    return [
      gap('g-pauc'),
      row('pauc', `Partial AUC, false positive rate ${fmt(pa.from, precision)} to ${fmt(pa.to, precision)}`, ok((g) => n(g.partialAuc?.area, precision)), ok((g) => exact(g.partialAuc?.area))),
      row('pauc-ci', `${level} bootstrap CI`, iv((g) => g.partialAuc?.areaInterval, false), iv((g) => g.partialAuc?.areaInterval, true), { indent: true }),
      row('pauc-std', 'Standardised partial AUC (McClish; 0.5 = chance, 1 = perfect)', ok((g) => n(g.partialAuc?.standardised, precision)), ok((g) => exact(g.partialAuc?.standardised)), { indent: true }),
      row('pauc-std-ci', `${level} bootstrap CI`, iv((g) => g.partialAuc?.standardisedInterval, false), iv((g) => g.partialAuc?.standardisedInterval, true), { indent: true }),
    ];
  };
  const rows = [
    row('n', 'Number of points', (g) => String(g.n)),
    row('pos', 'Events (Y = 1)', (g) => (g.positives === undefined ? '' : String(g.positives))),
    row('neg', 'Non-events (Y = 0)', (g) => (g.negatives === undefined ? '' : String(g.negatives))),
    gap('g-auc'),
    row('auc', 'Area under the curve (AUC)', ok((g) => n(g.auc, precision)), ok((g) => exact(g.auc))),
    row('se', 'Std. error (DeLong)', ok((g) => (finite(g.se) ? n(g.se, precision) : '')), ok((g) => (finite(g.se) ? exact(g.se) : '')), { indent: true }),
    row('ci', `${level} CI`, ok((g) => (g.interval && Number.isFinite(g.interval[0].value) ? span(g.interval, precision) : '')), ok((g) => (g.interval && Number.isFinite(g.interval[0].value) ? spanExact(g.interval) : '')), { indent: true }),
    row('z', 'z (AUC = 0.5)', ok((g) => (finite(g.z) ? n(g.z, precision) : '')), ok((g) => (finite(g.z) ? exact(g.z) : '')), { indent: true }),
    row('p', 'P value (AUC = 0.5)', ok((g) => (g.p && finite(g.p) ? pCell(g.p.value) : '')), ok((g) => (g.p && finite(g.p) ? exact(g.p) : '')), { indent: true }),
    row('u', 'Mann-Whitney U', ok((g) => n(g.u, precision)), ok((g) => exact(g.u)), { indent: true }),
    ...(reply.options.partialAuc ? partialRows(reply.options.partialAuc) : []),
    ...measures('best', "Best cutoff by Youden's J", (g) => g.youden),
    ...(reply.options.cutoff !== undefined ? measures('at', `At the cutoff ${fmt(reply.options.cutoff, precision)}`, (g) => g.atCutoff) : []),
  ];
  return { corner: `ROC curve (a ${reply.options.direction} score goes with the event)`, columns: items.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })), rows };
}

/** What R said besides its numbers, and why there is no standard error, one line each. */
export function rocNotes(g: RocResult, labels: Labels): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) out.push({ id: g.id, label, text: `No ROC curve: ${g.unavailable}.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `${w.replace(/\s+/g, ' ')}.`.replace(/^./, (c) => c.toUpperCase()) });
  if (g.unavailable === undefined && g.se && !Number.isFinite(g.se.value) && g.se.reason) out.push({ id: g.id, label, text: `No standard error: ${g.se.reason}.` });
  return out;
}

const measuresSentence = (m: RocMeasures, level: string, F: (v: number) => string): string => {
  const p = (q: RocProportion) => (Number.isFinite(q.value.value) ? `${F(q.value.value)} [${F(q.interval[0].value)}, ${F(q.interval[1].value)}]` : 'not defined');
  return `sensitivity ${p(m.sensitivity)}, specificity ${p(m.specificity)}, positive predictive value ${p(m.ppv)}, negative predictive value ${p(m.npv)} and accuracy ${p(m.accuracy)} (${level} CIs; ${m.tp} true positives, ${m.fp} false positives, ${m.tn} true negatives, ${m.fn} false negatives)`;
};

/** The Interpretation: a line for each series (the AUC and what it says, the best cutoff, the chosen cutoff), then the methods. */
export function rocInterpretation(reply: RocReply, labels: Labels, heading: string, input: Pick<RegressionInput, 'xLabel'>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const x = input.xLabel || 'The score';
  const higher = reply.options.direction === 'higher';
  const items: Rich[] = reply.results.map((g): Rich => {
    const name = b(labels[g.id] ?? g.id);
    if (g.unavailable !== undefined || !g.auc || !g.youden) return r`${name}: no ROC curve, because ${g.unavailable ?? 'R gave none'}.`;
    const auc = g.auc.value;
    const grade = auc >= 0.9 ? 'excellent' : auc >= 0.8 ? 'good' : auc >= 0.7 ? 'fair' : auc >= 0.6 ? 'poor' : 'little better than chance';
    const ci = g.interval && Number.isFinite(g.interval[0].value) ? `, ${level} CI [${F(g.interval[0].value)}, ${F(g.interval[1].value)}]` : '';
    const test = g.p && Number.isFinite(g.p.value) ? `; against 0.5 (no discrimination) z = ${F(g.z?.value ?? NaN)}, ${pText(g.p.value)}, ${g.p.value <= ALPHA ? 'so the score separates the outcomes better than chance' : 'so the score was not shown to separate the outcomes'}` : '';
    const best = `The best cutoff by Youden's J (${F(g.youden.youdenJ.value)}) was ${F(g.youden.cutoff?.value ?? NaN)}: ${higher ? 'a score at or above it' : 'a score at or below it'} is called positive, with ${measuresSentence(g.youden, level, F)}.`;
    const chosen = g.atCutoff ? ` At the cutoff ${F(g.atCutoff.cutoff?.value ?? NaN)}: ${measuresSentence(g.atCutoff, level, F)}.` : '';
    const pa = g.partialAuc ? ` The partial AUC over false positive rates ${F(g.partialAuc.from)} to ${F(g.partialAuc.to)} was ${F(g.partialAuc.area.value)} [${F(g.partialAuc.areaInterval[0].value)}, ${F(g.partialAuc.areaInterval[1].value)}], standardised ${F(g.partialAuc.standardised.value)} [${F(g.partialAuc.standardisedInterval[0].value)}, ${F(g.partialAuc.standardisedInterval[1].value)}] (${level} bootstrap CIs).` : '';
    return r`${name}: ${x} separated ${g.positives ?? 0} events from ${g.negatives ?? 0} non-events with an area under the ROC curve of ${F(auc)}${ci} (${grade}${test}). ${best}${chosen}${pa}`;
  });
  const methods: Rich[] = [
    r`The ${b('ROC curve')} of each series plots the true positive rate (sensitivity) against the false positive rate (1 − specificity) at every cutoff of the score, where a score ${higher ? 'at or above' : 'at or below'} the cutoff is called positive; each distinct score is a cutoff. The ${b('area under the curve (AUC)')} is the probability that a randomly chosen event has a ${higher ? 'higher' : 'lower'} score than a randomly chosen non-event, ties counting half: it equals the ${b('Mann-Whitney')} statistic U divided by the product of the numbers of events and non-events. Its standard error and ${level} confidence interval (cut to 0 and 1) are ${b("DeLong's")}, from the placement values of each event and non-event, and the z test of an AUC of 0.5 uses that standard error; they need at least two events and two non-events.`,
    r`The ${b('best cutoff')} maximises ${b("Youden's")} J = sensitivity + specificity − 1 over the observed scores (the stricter of equal ones); it is chosen on the same data it is measured on, so its sensitivity and specificity are optimistic and need a second set to confirm. ${b('Sensitivity')}, ${b('specificity')}, the ${b('predictive values')} and the ${b('accuracy')} are proportions with exact ${b('Clopper-Pearson')} ${level} intervals. The predictive values depend on the share of events in these data, which is the study's and not the population's.`,
    ...(reply.options.partialAuc ? [r`The ${b('partial AUC')} is the area under the curve between two false positive rates (here ${F(reply.options.partialAuc.from)} to ${F(reply.options.partialAuc.to)}, that is a specificity of ${F(1 - reply.options.partialAuc.to)} to ${F(1 - reply.options.partialAuc.from)}), taken exactly on the polyline through the points of the curve. The ${b('standardised')} value of McClish (1989), 0.5 (1 + (area − min) / (max − min)) with min the area under the diagonal over the range and max its width, is 0.5 for a score no better than chance and 1 for a perfect one (formula from the literature, not verified here). The intervals are percentile ${b('bootstrap')} intervals of 2000 resamples of the events and of the non-events separately with a fixed seed; they are approximate, above all for few events.`] : []),
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
