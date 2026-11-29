import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import type { ContingencyInput } from './contingency';
import type { ContingencyReply, RateResult } from './contingencyReply';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { exact, fmt, n, PRECISION_DEFAULT, pct, sheetRows, span, spanExact } from '../report';
import type { RNum } from '../rReply';

/** The results of a contingency analysis as R sent them, as a sheet and as a report to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;

/** A proportion as a percentage with the digits of the precision. */
const percent = (x: RNum | undefined, digits: number): string => (x ? `${fmt(x.value * 100, digits)}` : '');
const percentSpan = (i: RateResult['estimate'], digits: number): string => (i ? `${fmt(i.interval[0].value * 100, digits)} to ${fmt(i.interval[1].value * 100, digits)}` : '');

/** The results sheet: a column for each group with its counts, its response rate and the interval. */
export function contingencySheet(reply: ContingencyReply, labels: Labels, response: string, precision = PRECISION_DEFAULT): Sheet {
  const results = reply.results;
  const { row, gap } = sheetRows(results);
  const level = reply.options.level;
  const rows = [
    row('response', 'Outcome counted as the response', () => response),
    gap('g0'),
    row('n', 'Number of subjects', (g) => String(g.n)),
    row('events', 'With the outcome', (g) => String(g.events)),
    row('others', 'Without it', (g) => String(g.n - g.events)),
    gap('g1'),
    row('rate', 'Response rate', (g) => n(g.estimate?.value, precision), (g) => exact(g.estimate?.value)),
    row('ratepct', 'Response rate, %', (g) => percent(g.estimate?.value, precision), (g) => (g.estimate ? exact({ value: g.estimate.value.value * 100 }) : '')),
    row('ci', `${pct(level)} CI`, (g) => span(g.estimate?.interval, precision), (g) => spanExact(g.estimate?.interval)),
    row('cipct', `${pct(level)} CI, %`, (g) => percentSpan(g.estimate, precision), (g) => (g.estimate ? `${exact({ value: g.estimate.interval[0].value * 100 })} to ${exact({ value: g.estimate.interval[1].value * 100 })}` : '')),
    row('method', 'Interval', (g) => g.method),
  ];
  return { corner: 'Response rate', columns: results.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })), rows };
}

/** What R said besides its numbers, and what the browser left out or assumed, one line each. */
export function contingencyNotes(reply: ContingencyReply, labels: Labels, input: Pick<ContingencyInput, 'empty' | 'notes'>): Array<{ id: string; label: string; text: string }> {
  const out: Array<{ id: string; label: string; text: string }> = [];
  const general = (text: string) => out.push({ id: 'general', label: 'Table', text });
  if (input.empty.length > 0) general(`Not analysed: ${input.empty.length === 1 ? 'the column' : 'the columns'} ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no subject.`);
  for (const text of input.notes) general(text);
  for (const g of reply.results) {
    const label = labels[g.id] ?? g.id;
    if (g.unavailable) out.push({ id: g.id, label, text: `No interval: ${g.unavailable}.` });
    for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w}.` });
  }
  return out;
}

const METHOD_TEXT = {
  clopper_pearson: (level: string) => r`The ${level} confidence interval of each response rate is the ${b('Clopper-Pearson')} (exact) interval, from the binomial distribution; it is conservative, so its coverage is at least the level.`,
  wilson: (level: string) => r`The ${level} confidence interval of each response rate is the ${b('Wilson score')} interval, without a continuity correction.`,
  agresti_coull: (level: string) => r`The ${level} confidence interval of each response rate is the ${b('Agresti-Coull')} interval: a Wald interval around the proportion adjusted by adding z squared / 2 successes and z squared / 2 failures, cut to 0 and 1.`,
} as const;

/**
 * The Interpretation of a response rate analysis: for each group, the subjects with the outcome out of its subjects, the rate as a
 * percentage with its interval, in the style of a report with the names of the columns in bold; the methods (the interval in bold,
 * what counts as the response, the software).
 */
export function contingencyInterpretation(reply: ContingencyReply, labels: Labels, response: string, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const { level, interval } = reply.options;
  const items: Rich[] = reply.results.map((g) => {
    const name = b(labels[g.id] ?? g.id);
    if (!g.estimate) return r`${name} (n = ${g.n}): no interval, because ${g.unavailable ?? 'R gave no result'}.`;
    const [lo, hi] = g.estimate.interval;
    return r`${name} (n = ${g.n}): ${g.events} of ${g.n} had the outcome, ${fmt(g.estimate.value.value * 100, precision)}% (${pct(level)} CI [${fmt(lo.value * 100, precision)}%, ${fmt(hi.value * 100, precision)}%]).`;
  });
  const methods: Rich[] = [
    r`The response was the outcome ${b(response)}; the response rate of a group is the number of its subjects with that outcome over all its subjects (the whole of its column).`,
    METHOD_TEXT[interval](pct(level)),
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
