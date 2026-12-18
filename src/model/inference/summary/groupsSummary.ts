/** The summaries of the tests of values: one sample against a test value, two groups, and several groups (see summary.ts). */
import type { Id } from '../../types';
import type { MultiGroupReply } from '../multiGroupReply';
import type { OneSampleReply } from '../oneSampleReply';
import { ALPHA, fmt, pText } from '../report';
import type { TwoGroupReply } from '../twoGroupReply';
import { capital, contrastConclusion, equalSdCheck, leftOutWords, listWords, named, normalityCheck, pWords, type Check, type Conclusion, type ResultSummary } from './summary';

type Labels = Record<Id, string>;
type Left = Record<string, { missing: number; excluded: number }>;

/** "A (n = 8; 2 missing)". */
const namedLeft = (name: string, n: number, left?: { missing: number; excluded: number }) => {
  const out = leftOutWords(left?.missing, left?.excluded);
  return out ? `${name} (n = ${n}; ${out} left out)` : named(name, n);
};

/** No test for a result: why, as its conclusion. */
const noTest = (label: string | undefined, why: string | undefined): Conclusion => ({ ...(label ? { label } : {}), text: `No conclusion: there is no test, because ${why ?? 'R gave no result'}.` });

export function oneSampleSummary(reply: OneSampleReply, labels: Labels, left: Left = {}, digits = 4): ResultSummary {
  const { mu, sides } = reply.options;
  const t = reply.procedure === 'one_sample_t';
  const sign = reply.procedure === 'sign_test';
  const m = fmt(mu, 15);
  const many = reply.results.length > 1;
  const name = (id: string) => labels[id] ?? id;
  const centre = t ? 'mean' : 'median';
  const conclusions = reply.results.map((g): Conclusion => {
    const label = many ? name(g.id) : undefined;
    if (g.unavailable || !g.p) return noTest(label, g.unavailable);
    const of = t ? `the mean of ${name(g.id)}` : sign ? `the median of ${name(g.id)}` : `the location of ${name(g.id)}`;
    return {
      ...(label ? { label } : {}),
      text: contrastConclusion({
        difference: `that ${of} differs from ${m}`,
        greater: `${of} is greater than ${m}`,
        less: `${of} is less than ${m}`,
        quantity: t ? `the mean` : sign ? 'the median' : 'the pseudo-median (Hodges-Lehmann)',
        ...(g.estimate ? { estimate: { value: g.estimate.value, interval: g.estimate.interval, level: g.estimate.level } } : {}),
        direction: { none: mu, above: `it is above ${m}`, below: `it is below ${m}` },
        notProven: `that the ${centre} is ${m}`,
        p: g.p,
        sides,
        digits,
      }),
    };
  });
  const checks: Check[] = [];
  if (t) {
    const c = normalityCheck(reply.results.map((g) => ({ name: name(g.id), normality: g.normality })), 'The Wilcoxon signed-rank test');
    if (c) checks.push(c);
  }
  const sets = reply.results.map((g) => namedLeft(name(g.id), g.n, left[g.id]));
  return { analysed: `${listWords(sets)}${many ? ', each' : ''} against the test value ${m}.`, conclusions, checks };
}

export function twoGroupSummary(reply: TwoGroupReply, labels: Labels, left: Record<string, { a: { missing: number; excluded: number }; b: { missing: number; excluded: number }; pairsLeftOut: number }> = {}, digits = 4): ResultSummary {
  const { sides, paired, variances } = reply.options;
  const t = reply.procedure === 'two_sample_t';
  const sign = reply.procedure === 'paired_sign_test';
  const name = (id: string) => labels[id] ?? id;
  const many = reply.results.length > 1;
  const conclusions = reply.results.map((g): Conclusion => {
    const [A, B] = [name(g.a.id), name(g.b.id)];
    const label = many ? `${A} vs ${B}` : undefined;
    if (g.unavailable || !g.p) return noTest(label, g.unavailable);
    const quantity = t
      ? paired ? `the mean of the differences (${A} − ${B})` : `the difference of the means (${A} − ${B})`
      : sign ? `the median of the differences (${A} − ${B})` : paired ? `the pseudo-median of the differences (${A} − ${B})` : `the location shift (${A} − ${B})`;
    return {
      ...(label ? { label } : {}),
      text: contrastConclusion({
        difference: t ? `a difference between the means of ${A} and ${B}` : `a difference between ${A} and ${B}`,
        greater: t ? `the mean of ${A} is greater than that of ${B}` : `${A} tends to be greater than ${B}`,
        less: t ? `the mean of ${A} is less than that of ${B}` : `${A} tends to be less than ${B}`,
        quantity,
        ...(g.estimate ? { estimate: { value: g.estimate.value, interval: g.estimate.interval, level: g.estimate.level } } : {}),
        direction: { none: 0, above: t ? `the mean of ${A} is higher` : `${A} tends to be higher`, below: t ? `the mean of ${A} is lower` : `${A} tends to be lower` },
        p: g.p,
        sides,
        digits,
      }),
    };
  });
  const checks: Check[] = [];
  if (t) {
    for (const g of reply.results) {
      const of = many ? `, ${name(g.a.id)} vs ${name(g.b.id)}` : '';
      const normal = paired
        ? normalityCheck([{ name: `the differences (${name(g.a.id)} − ${name(g.b.id)})`, normality: g.differences?.normality }], 'The Wilcoxon signed-rank test')
        : normalityCheck([{ name: name(g.a.id), normality: g.a.normality }, { name: name(g.b.id), normality: g.b.normality }], 'The Mann-Whitney (Wilcoxon rank-sum) test');
      if (normal) checks.push({ ...normal, label: normal.label + of });
      if (!paired) {
        const used = g.variances ?? (variances === 'levene' ? 'welch' : variances);
        const sd = equalSdCheck({ p: g.levene?.p, of: `${name(g.a.id)} and ${name(g.b.id)}`, assumed: used !== 'welch', used: "Welch's t test, used here,", instead: "Welch's t test" });
        if (sd) checks.push({ ...sd, label: sd.label + of });
      }
    }
  }
  const analysed = reply.results.map((g) => {
    const l = left[g.id];
    return paired
      ? `${name(g.a.id)} vs ${name(g.b.id)}, ${g.a.n} pairs${l?.pairsLeftOut ? ` (${l.pairsLeftOut} left out for a missing or excluded value)` : ''}`
      : `${namedLeft(name(g.a.id), g.a.n, l?.a)} vs ${namedLeft(name(g.b.id), g.b.n, l?.b)}`;
  });
  return { analysed: `${analysed.join('; ')}${paired ? ', paired' : ', independent groups'}.`, conclusions, checks };
}

/** The pairs of a post-test that differ, in words: "A vs C (adjusted p = .003)", at most five, then how many more. */
function pairsWords(pairs: ReadonlyArray<{ a: string; b: string; p: number }>, name: (id: string) => string): string {
  const shown = pairs.slice(0, 5).map((x) => `${name(x.a)} vs ${name(x.b)} (adjusted ${pText(x.p)})`);
  return `${listWords(shown)}${pairs.length > 5 ? `, and ${pairs.length - 5} more` : ''}`;
}

/**
 * The conclusion of a test of several groups (also the conditions of repeated measures): the overall test, then the pairs of the
 * post-test that differ; when the overall test is not significant, how large a difference of two groups could be (the farthest end
 * of the post-test's intervals).
 */
export function severalConclusion(c: {
  label?: string;
  what: string;
  names: string[];
  p: { raw: { value: number }; adjusted?: { value: number } } | undefined;
  why?: string;
  pairs?: ReadonlyArray<{ a: string; b: string; p: number; interval?: [{ value: number }, { value: number }] }>;
  postHoc?: string;
  name: (id: string) => string;
  digits: number;
}): Conclusion {
  const label = c.label ? { label: c.label } : {};
  if (!c.p) return noTest(c.label, c.why);
  const p = c.p.adjusted?.value ?? c.p.raw.value;
  const among = `${c.what} of ${listWords(c.names)}`;
  const pw = pWords(c.p);
  if (Number.isNaN(p)) return { ...label, text: `R gave no p-value, so the data can't say whether ${among} differ.` };
  const pairs = c.pairs ?? [];
  if (p <= ALPHA) {
    const differ = pairs.filter((x) => x.p <= ALPHA);
    const post = c.postHoc && pairs.length > 0
      ? differ.length === 0
        ? ` ${capital(c.postHoc)} finds no pair that differs on its own: the difference is spread over the groups, or too small for any one pair.`
        : ` ${capital(c.postHoc)} finds ${differ.length} of ${pairs.length} pairs that differ: ${pairsWords(differ, c.name)}.`
      : '';
    return { ...label, text: `The data show that ${among} are not all equal (${pw}).${post}` };
  }
  const ends = pairs.flatMap((x) => (x.interval ? [Math.abs(x.interval[0].value), Math.abs(x.interval[1].value)] : [])).filter(Number.isFinite);
  const range = ends.length > 0 ? `: by ${c.postHoc}'s intervals, two of them could differ by as much as ${fmt(Math.max(...ends), c.digits)}` : '';
  return { ...label, text: `The data don't show a difference among ${among} (${pw}). That doesn't prove there is none${range}.` };
}

export function multiGroupSummary(reply: MultiGroupReply, labels: Labels, left: Left = {}, digits = 4, familyLabels: Labels = {}): ResultSummary {
  const anova = reply.procedure === 'anova';
  const welch = reply.options.variances === 'welch';
  const name = (id: string) => labels[id] ?? id;
  const many = reply.results.length > 1;
  const test = anova ? (welch ? "Welch's ANOVA" : 'the one-way ANOVA') : 'the Kruskal-Wallis test';
  const conclusions = reply.results.map((g) =>
    severalConclusion({
      label: many ? familyLabels[g.id] ?? g.id : undefined,
      what: anova ? 'the means' : 'the distributions',
      names: g.groups.map((x) => name(x.id)),
      p: g.unavailable ? undefined : g.p,
      why: g.unavailable,
      pairs: g.postHoc && !g.postHoc.unavailable ? g.postHoc.comparisons.map((x) => ({ a: x.a, b: x.b, p: x.p.adjusted.value, ...(x.interval ? { interval: x.interval } : {}) })) : [],
      postHoc: g.postHoc && !g.postHoc.unavailable ? g.postHoc.label : undefined,
      name,
      digits,
    }),
  );
  const checks: Check[] = [];
  if (anova) {
    for (const g of reply.results) {
      const of = many ? `, ${familyLabels[g.id] ?? g.id}` : '';
      const normal = normalityCheck(g.groups.map((x) => ({ name: name(x.id), normality: x.normality })), 'The Kruskal-Wallis test');
      if (normal) checks.push({ ...normal, label: normal.label + of });
      const sd = equalSdCheck({ p: g.levene?.p, of: 'the groups', assumed: !welch, used: "Welch's ANOVA, used here,", instead: "Welch's ANOVA" });
      if (sd) checks.push({ ...sd, label: sd.label + of });
    }
  }
  const groups = (g: MultiGroupReply['results'][number]) => listWords(g.groups.map((x) => namedLeft(name(x.id), x.n, left[x.id])));
  const analysed = many
    ? `The ${reply.results.length} categories (${listWords(reply.results.map((g) => familyLabels[g.id] ?? g.id))}), each testing its own series; ${test}.`
    : `${reply.results[0] ? groups(reply.results[0]) : 'no groups'}, independent groups; ${test}.`;
  return { analysed, conclusions, checks };
}

