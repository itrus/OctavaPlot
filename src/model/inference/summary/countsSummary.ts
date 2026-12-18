/** The summaries of the analyses of counts: a contingency table (rates, 2 × 2, the whole table, the trend) and matched counts (see summary.ts). */
import type { Id } from '../../types';
import type { ComparisonReply, ContingencyReply, TableReply, TrendReply } from '../contingency/contingencyReply';
import type { CochranReply, McNemarReply } from '../matchedReply';
import { ALPHA, fmt, pct, ratePct } from '../report';
import { severalConclusion } from './groupsSummary';
import { contrastConclusion, listWords, pWords, rangeWords, type Check, type Conclusion, type ResultSummary } from './summary';

type Labels = Record<Id, string>;

/** "5 of 12 (41.7%)". */
const ofWords = (events: number, n: number) => `${events} of ${n}${n > 0 ? ` (${ratePct(events / n)})` : ''}`;

/**
 * The check of the expected counts of a chi-square test (Cochran's rule: none under 1 and no more than a fifth under 5); null
 * for Fisher's exact test, which needs no large counts, and when R gave no expected counts.
 */
export function expectedCheck(c: { chiSquare: boolean; min: number; below5: number; cells: number; digits: number }): Check | null {
  if (!c.chiSquare || !Number.isFinite(c.min)) return null;
  const label = 'Expected counts (chi-square)';
  const fails = c.min < 1 || c.below5 > c.cells / 5;
  if (!fails) return { ok: true, label, text: c.below5 === 0 ? `Every expected count is 5 or more (the smallest is ${fmt(c.min, c.digits)}).` : `${c.below5} of ${c.cells} expected counts ${c.below5 === 1 ? 'is' : 'are'} under 5, no more than a fifth, and none under 1 (the smallest is ${fmt(c.min, c.digits)}).` };
  return { ok: false, label, text: `${c.below5} of ${c.cells} expected counts ${c.below5 === 1 ? 'is' : 'are'} under 5 (the smallest is ${fmt(c.min, c.digits)}), so the chi-square p-value may be inaccurate. Fisher's exact test doesn't need large counts.` };
}

export function contingencySummary(reply: ContingencyReply, labels: Labels, response: string, digits = 4): ResultSummary {
  const name = (id: string) => labels[id] ?? id;
  const conclusions = reply.results.map((g): Conclusion => {
    const range = g.estimate ? rangeWords(g.estimate.interval, digits) : '';
    return {
      label: name(g.id),
      text: g.unavailable
        ? `No estimate, because ${g.unavailable}.`
        : `${ofWords(g.events, g.n)} had "${response}"${range ? `; the rate in the population sampled could be ${range} (${pct(g.estimate?.level ?? reply.options.level)} CI)` : ''}.`,
    };
  });
  return { analysed: `The rate of "${response}" in ${listWords(reply.results.map((g) => `${name(g.id)} (n = ${g.n})`))}, each on its own; no comparison.`, conclusions, checks: [] };
}

export function comparisonSummary(reply: ComparisonReply, labels: Labels, response: string, digits = 4): ResultSummary {
  const g = reply.results[0];
  if (!g) return { analysed: 'Nothing.', conclusions: [], checks: [] };
  const [A, B] = [labels[g.a.id] ?? g.a.id, labels[g.b.id] ?? g.b.id];
  const rd = g.riskDifference.unavailable === undefined ? g.riskDifference : undefined;
  const or = g.oddsRatio.unavailable === undefined ? g.oddsRatio : undefined;
  const conclusions: Conclusion[] = [];
  if (g.test.unavailable !== undefined) conclusions.push({ text: `No conclusion: there is no test, because ${g.test.unavailable}.` });
  else {
    conclusions.push({
      text: contrastConclusion({
        difference: `a difference between the proportions of "${response}" in ${A} and ${B}`,
        greater: '',
        less: '',
        quantity: `the risk difference (${A} − ${B})`,
        ...(rd ? { estimate: { value: rd.value, interval: rd.interval, level: rd.level } } : {}),
        direction: { none: 0, above: `it is more common in ${A}`, below: `it is more common in ${B}` },
        p: { raw: g.test.p },
        sides: 'two',
        digits,
      }),
    });
    if (or && Number.isFinite(or.value.value)) {
      const range = rangeWords(or.interval, digits);
      conclusions.push({ text: `The odds ratio (${A} over ${B}) is ${fmt(or.value.value, digits)}${range ? `, and could be ${range} (${pct(or.level)} CI)` : ''}; 1 means no difference.` });
    }
  }
  // The expected counts of the 2 × 2 table, from its margins.
  const N = g.a.n + g.b.n;
  const E = g.a.events + g.b.events;
  const expected = N > 0 ? [g.a.n * E, g.a.n * (N - E), g.b.n * E, g.b.n * (N - E)].map((x) => x / N) : [];
  const check = expected.length > 0 ? expectedCheck({ chiSquare: reply.options.test === 'chisq', min: Math.min(...expected), below5: expected.filter((x) => x < 5).length, cells: 4, digits }) : null;
  return {
    analysed: `"${response}" in ${A}: ${ofWords(g.a.events, g.a.n)}, against ${B}: ${ofWords(g.b.events, g.b.n)}; a 2 × 2 table of independent groups.`,
    conclusions,
    checks: check ? [check] : [],
  };
}

export function tableSummary(reply: TableReply, labels: Labels, outcomeTitles: Labels = {}, digits = 4): ResultSummary {
  const g = reply.results[0];
  if (!g) return { analysed: 'Nothing.', conclusions: [], checks: [] };
  const groups = listWords(g.groups.map((x) => `${labels[x.id] ?? x.id} (n = ${x.n})`));
  const outcomes = listWords(g.rows.map((x) => outcomeTitles[x] ?? x));
  let text: string;
  if (g.test.unavailable !== undefined) text = `No conclusion: there is no test, because ${g.test.unavailable}.`;
  else {
    const p = g.test.p.value;
    const effect = g.effect.unavailable === undefined && Number.isFinite(g.effect.value.value) ? ` ${g.effect.name} = ${fmt(g.effect.value.value, digits)} (0 for no association, 1 for complete).` : '';
    text = p <= ALPHA
      ? `The data show that the outcomes are not spread the same way in every group (${pWords({ raw: g.test.p })}).${effect}`
      : `The data don't show a difference among the groups in how the outcomes are spread (${pWords({ raw: g.test.p })}). That doesn't prove there is none.${effect}`;
  }
  const e = g.expected.unavailable === undefined ? g.expected : undefined;
  const check = e ? expectedCheck({ chiSquare: reply.options.test === 'chisq', min: e.min.value, below5: e.below5, cells: e.cells, digits }) : null;
  return { analysed: `The outcomes ${outcomes} in ${groups}, ${g.n} in all.`, conclusions: [{ text }], checks: check ? [check] : [] };
}

export function trendSummary(reply: TrendReply, labels: Labels, response: string): ResultSummary {
  const g = reply.results[0];
  if (!g) return { analysed: 'Nothing.', conclusions: [], checks: [] };
  const groups = listWords(g.groups.map((x) => `${labels[x.id] ?? x.id} (${ofWords(x.events, x.n)})`));
  let text: string;
  if (g.test.unavailable !== undefined) text = `No conclusion: there is no test, because ${g.test.unavailable}.`;
  else {
    const slope = g.slope.unavailable === undefined && Number.isFinite(g.slope.value.value) ? g.slope.value.value : undefined;
    const per = slope === undefined ? '' : `: the proportion ${slope >= 0 ? 'rises' : 'falls'} by about ${ratePct(Math.abs(slope))} a step`;
    text = g.test.p.value <= ALPHA
      ? `The data show a trend of "${response}" over the groups in their order (${pWords({ raw: g.test.p })})${per}.`
      : `The data don't show a trend of "${response}" over the groups in their order (${pWords({ raw: g.test.p })}). That doesn't prove there is none.`;
  }
  return { analysed: `"${response}" in ${groups}, in this order.`, conclusions: [{ text }], checks: [] };
}

export function mcnemarSummary(reply: McNemarReply, labels: Labels, digits = 4): ResultSummary {
  const g = reply.results[0];
  if (!g) return { analysed: 'Nothing.', conclusions: [], checks: [] };
  const [A, B] = [labels[g.a.id] ?? g.a.id, labels[g.b.id] ?? g.b.id];
  const or = g.oddsRatio.unavailable === undefined ? g.oddsRatio : undefined;
  const text = g.test.unavailable !== undefined
    ? `No conclusion: there is no test, because ${g.test.unavailable}.`
    : contrastConclusion({
        difference: `a difference between the proportions under ${A} and ${B}`,
        greater: '',
        less: '',
        quantity: `the odds ratio of the discordant pairs (${A} only over ${B} only)`,
        ...(or ? { estimate: { value: or.value, interval: or.interval, level: or.level } } : {}),
        direction: { none: 1, above: `the outcome is more common under ${A}`, below: `the outcome is more common under ${B}` },
        p: { raw: g.test.p },
        sides: 'two',
        digits,
      });
  const discordant = g.table.firstOnly + g.table.secondOnly;
  const checks: Check[] = reply.options.test === 'chisq' && discordant < 25
    ? [{ ok: false, label: 'Discordant pairs (chi-square)', text: `Only ${discordant} pairs differ between ${A} and ${B}, so the chi-square p-value may be inaccurate. The exact test doesn't need many.` }]
    : [];
  return { analysed: `${g.n} matched pairs, each under ${A} (${ofWords(g.a.events, g.a.n)}) and ${B} (${ofWords(g.b.events, g.b.n)}); ${discordant} pairs differ.`, conclusions: [{ text }], checks };
}

export function cochranSummary(reply: CochranReply, labels: Labels, digits = 4): ResultSummary {
  const g = reply.results[0];
  if (!g) return { analysed: 'Nothing.', conclusions: [], checks: [] };
  const name = (id: string) => labels[id] ?? id;
  const conclusion = severalConclusion({
    what: 'the proportions',
    names: g.groups.map((x) => name(x.id)),
    p: g.test.unavailable === undefined ? { raw: g.test.p } : undefined,
    why: g.test.unavailable,
    pairs: (g.pairwise ?? []).flatMap((x) => (x.p ? [{ a: x.a, b: x.b, p: x.p.adjusted?.value ?? x.p.raw.value }] : [])),
    postHoc: g.pairwise && g.pairwise.length > 0 ? 'the pairwise post-test' : undefined,
    name,
    digits,
  });
  return { analysed: `${g.n} subjects, each under ${listWords(g.groups.map((x) => `${name(x.id)} (${ofWords(x.events, x.n)})`))}.`, conclusions: [conclusion], checks: [] };
}
