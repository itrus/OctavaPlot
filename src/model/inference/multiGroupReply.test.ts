import { describe, expect, it } from 'vitest';
import { interpretationText, plain } from './methods';
import { multiGroupHeading } from './multiGroup';
import { readMultiGroupReply, type MultiGroupReply } from './multiGroupReply';
import { multiGroupInterpretation, multiGroupNotes, multiGroupSheet } from './multiGroupText';
import { MG_ANOVA_NONE_REPLY, MG_ANOVA_PAIRWISE_REPLY, MG_ANOVA_TUKEY_REPLY, MG_FEW_REPLY, MG_KRUSKAL_DUNN_REPLY, MG_WELCH_GAMES_HOWELL_REPLY } from './__tests__/rReplies';

const read = (reply: unknown): MultiGroupReply => {
  const r = readMultiGroupReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const LABELS = { ctrl: 'Control', trt1: 'Treatment 1', trt2: 'Treatment 2', a: 'A', b: 'B' };
const heading = (reply: MultiGroupReply) => multiGroupHeading({ procedure: reply.procedure, variances: reply.options.variances });

// The reference values below are R's own (PlantGrowth: aov, oneway.test, kruskal.test, rstatix 1.1.0, run in R 4.6.0 apart from this code).
describe('the reply of R to a test of three or more groups', () => {
  it("agrees with R for the classic ANOVA: F(2, 27) = 4.846, p = 0.01591, eta squared 0.2641, Levene's F = 1.119", () => {
    const reply = read(MG_ANOVA_TUKEY_REPLY);
    expect(reply.status).toBe('ok');
    expect(reply.options).toEqual({ level: 0.95, normality: true, postHoc: 'tukey', variances: 'classic' });
    const g = reply.results[0];
    expect(g.groups.map((x) => [x.id, x.n])).toEqual([['ctrl', 10], ['trt1', 10], ['trt2', 10]]);
    expect(g.groups[0].describe.mean.value).toBeCloseTo(5.032, 10);
    expect(g.groups[0].normality?.W?.value).toBeCloseTo(0.9567, 3);
    expect(g.statistic?.value.value).toBeCloseTo(4.84608786, 7);
    expect(g.statistic?.df.map((d) => d.value)).toEqual([2, 27]);
    expect(g.p?.raw.value).toBeCloseTo(0.01590996, 8);
    expect(g.effect?.value.value).toBeCloseTo(0.2641483, 7);
    expect(g.levene?.statistic?.value).toBeCloseTo(1.119186, 6);
    expect(g.levene?.p?.value).toBeCloseTo(0.3412266, 7);
  });

  it('agrees with R for Tukey HSD: the difference is second minus first, with its interval and adjusted p', () => {
    const ph = read(MG_ANOVA_TUKEY_REPLY).results[0].postHoc!;
    expect(ph.method).toBe('tukey');
    expect(ph.level).toBe(0.95);
    expect(ph.comparisons.map((c) => [c.a, c.b])).toEqual([['ctrl', 'trt1'], ['ctrl', 'trt2'], ['trt1', 'trt2']]);
    const [c1, , c3] = ph.comparisons;
    expect(c1.estimate?.value).toBeCloseTo(-0.371, 10);
    expect(c1.interval?.[0].value).toBeCloseTo(-1.0622161, 6);
    expect(c1.interval?.[1].value).toBeCloseTo(0.3202161, 6);
    expect(c1.p.adjusted.value).toBeCloseTo(0.39087114, 7);
    expect(c1.p.raw).toBeUndefined();
    expect(c3.p.adjusted.value).toBeCloseTo(0.01200642, 7);
  });

  it("agrees with R for Welch's ANOVA with Games-Howell: F = 5.181 on 2 and 17.13 df, p = 0.01739", () => {
    const g = read(MG_WELCH_GAMES_HOWELL_REPLY).results[0];
    expect(g.statistic?.value.value).toBeCloseTo(5.18097241, 7);
    expect(g.statistic?.df[1].value).toBeCloseTo(17.12841862, 6);
    expect(g.p?.raw.value).toBeCloseTo(0.01739282, 7);
    const adjusted = g.postHoc!.comparisons.map((c) => c.p.adjusted.value);
    expect(adjusted[0]).toBeCloseTo(0.47455492, 7);
    expect(adjusted[1]).toBeCloseTo(0.11288918, 7);
    expect(adjusted[2]).toBeCloseTo(0.02370345, 7);
  });

  it('agrees with R for the pairwise t tests (pooled SD, Holm): raw and adjusted p, and the difference of the means', () => {
    const cs = read(MG_ANOVA_PAIRWISE_REPLY).results[0].postHoc!.comparisons;
    expect(cs.map((c) => c.p.raw?.value ?? NaN)[1]).toBeCloseTo(0.08768168, 7);
    expect(cs[2].p.raw?.value).toBeCloseTo(0.004459236, 8);
    expect(cs[1].p.adjusted.value).toBeCloseTo(0.17536335, 7);
    expect(cs[2].p.adjusted.value).toBeCloseTo(0.01337771, 7);
    expect(cs[2].estimate?.value).toBeCloseTo(0.865, 10);
    expect(cs[0].interval).toBeUndefined();
  });

  it("agrees with R for Kruskal-Wallis (H = 7.988, df 2, p = 0.01842, eta squared 0.2218, large) and Dunn's test", () => {
    const reply = read(MG_KRUSKAL_DUNN_REPLY);
    expect(reply.options.postHoc).toBe('dunn');
    const g = reply.results[0];
    expect(g.statistic?.name).toBe('H');
    expect(g.statistic?.value.value).toBeCloseTo(7.988229, 6);
    expect(g.p?.raw.value).toBeCloseTo(0.01842376, 8);
    expect(g.effect?.value.value).toBeCloseTo(0.2217862, 7);
    expect(g.effect?.magnitude).toBe('large');
    expect(g.levene).toBeUndefined();
    const [c1, , c3] = g.postHoc!.comparisons;
    expect(c1.estimate?.value).toBeCloseTo(-4.4, 10);
    expect(c1.statistic?.value.value).toBeCloseTo(-1.117725, 6);
    expect(c3.p.adjusted.value).toBeCloseTo(0.01500087, 7);
  });

  it('says why there is no test: a group of one value gives no ANOVA and no Games-Howell interval', () => {
    const reply = read(MG_FEW_REPLY);
    expect(reply.status).toBe('partial');
    const g = reply.results[0];
    expect(g.unavailable).toBeTruthy();
    expect(g.postHoc?.comparisons[0].interval?.[0].value).toBeNaN();
    expect(multiGroupNotes(g, LABELS).join(' ')).toMatch(/No overall test/);
  });

  it('is refused with what cannot be read, not guessed', () => {
    const bad = { ...(MG_ANOVA_NONE_REPLY as object), procedure: 'friedman' };
    expect(readMultiGroupReply(bad)).toMatchObject({ ok: false });
    const noP = structuredClone(MG_ANOVA_TUKEY_REPLY) as { results: Array<{ postHoc: { comparisons: Array<{ p: unknown }> } }> };
    noP.results[0].postHoc.comparisons[0].p = {};
    expect(readMultiGroupReply(noP)).toMatchObject({ ok: false });
  });
});

describe('multiGroupSheet', () => {
  it('has a column for all the groups and one for each pair, with the overall test and the post-test in their own cells', () => {
    const sheet = multiGroupSheet(read(MG_ANOVA_TUKEY_REPLY), LABELS, { ctrl: { missing: 1, excluded: 0 } }, 'four');
    expect(sheet.corner).toBe('One-way ANOVA, Tukey HSD');
    expect(sheet.columns.map((c) => c.label)).toEqual(['All 3 groups', 'Control vs Treatment 1', 'Control vs Treatment 2', 'Treatment 1 vs Treatment 2']);
    const row = (label: string) => sheet.rows.find((r) => r.label === label)?.cells;
    expect(row('F')).toEqual(['4.846', '', '', '']);
    expect(row('df (within groups)')?.[0]).toBe('27');
    expect(row('P value (overall test)')?.[0]).toBe('0.0159');
    expect(row('Eta squared')?.[0]).toBe('0.264');
    expect(row("Levene's test, P value")?.[0]).toBe('0.3412');
    expect(row('First group')).toEqual(['', 'Control', 'Control', 'Treatment 1']);
    expect(row('Left out: empty, excluded (first; second)')?.slice(1)).toEqual(['1, 0; 0, 0', '1, 0; 0, 0', '0, 0; 0, 0']);
    expect(row('Difference of the means (second - first)')).toEqual(['', '-0.371', '0.494', '0.865']);
    expect(row('95% CI of the difference')?.[1]).toBe('-1.062 to 0.3202');
    expect(row('P value, adjusted for the 3 comparisons')).toEqual(['', '0.3909', '0.1980', '0.0120']);
    expect(row('P value summary (pairs: adjusted)')?.[0]).toBe('*');
    expect(row('Normality, Shapiro-Wilk P value (first group)')?.[1]).toBe('0.7475');
    expect(sheet.rows.find((r) => r.label === 'P value, adjusted for the 3 comparisons')?.exact?.[3]).toBe('0.0120064239794527');
  });

  it("has the unadjusted p-values of the pairs beside the adjusted ones for Dunn's test, with z, and no Levene rows for Kruskal-Wallis", () => {
    const sheet = multiGroupSheet(read(MG_KRUSKAL_DUNN_REPLY), LABELS);
    expect(sheet.corner).toBe("Kruskal-Wallis test, Dunn's test");
    const row = (label: string) => sheet.rows.find((r) => r.label === label)?.cells;
    expect(row('H')?.[0]).toBe('7.988');
    expect(row('df')?.[0]).toBe('2');
    expect(row('Magnitude of eta squared (H)')?.[0]).toBe('large');
    expect(row('P value (overall test; pairs: unadjusted)')).toEqual(['0.0184', '0.2637', '0.0912', '0.0050']);
    expect(row('P value, adjusted for the 3 comparisons')?.slice(1)).toEqual(['0.2637', '0.1823', '0.0150']);
    expect(row('z')?.slice(1)).toEqual(['-1.118', '1.689', '2.807']);
    expect(sheet.rows.some((r) => r.label.startsWith("Levene's"))).toBe(false);
  });

  it('has a column for each group when there is no post-test, with its numbers and its Shapiro-Wilk results', () => {
    const sheet = multiGroupSheet(read(MG_ANOVA_NONE_REPLY), LABELS);
    expect(sheet.columns.map((c) => c.label)).toEqual(['All 3 groups', 'Control', 'Treatment 1', 'Treatment 2']);
    const row = (label: string) => sheet.rows.find((r) => r.label === label)?.cells;
    expect(row('Mean')).toEqual(['', '5.032', '4.661', '5.526']);
    expect(row('Number of values')).toEqual(['', '10', '10', '10']);
    expect(row('Number of values, all groups')?.[0]).toBe('30');
    expect(row('Normality, Shapiro-Wilk W')?.[1]).toBe('0.9567');
    expect(sheet.rows.some((r) => r.label.startsWith('P value, adjusted'))).toBe(false);
  });
});

describe('multiGroupInterpretation', () => {
  const interpret = (reply: MultiGroupReply) => multiGroupInterpretation(reply, LABELS, heading(reply));

  it('reports the groups, the overall test and every pair in the style of a report, and cites R and rstatix', () => {
    const i = interpret(read(MG_ANOVA_TUKEY_REPLY));
    expect(i.results.map((block) => plain(block.heading))).toEqual(['Groups', 'One-way ANOVA', 'Post-test: Tukey HSD']);
    const [groups, overall, pairs] = i.results;
    expect(plain(groups.items[0])).toMatch(/^Control \(n = 10, M = 5\.032, SD = 0\.5831, median = 5\.155\)\. Shapiro-Wilk test: normality W = /);
    expect(plain(overall.items[0])).toBe("The means of the 3 groups differed statistically significantly: F(2, 27) = 4.846, p = .016, η² = 0.264. Levene's test: F(2, 27) = 1.119, p = .341.");
    expect(plain(pairs.items[0])).toBe('Control vs. Treatment 1: the means did not differ statistically significantly (mean difference = -0.371, 95% CI [-1.062, 0.3202], adjusted p = .391).');
    expect(plain(pairs.items[2])).toMatch(/^Treatment 1 vs\. Treatment 2: the means differed \(mean difference = 0\.865, 95% CI \[0\.1738, 1\.556\], adjusted p = \.012\)\.$/);
    expect(i.methods.some((s) => typeof s !== 'string' && s.bold === 'a one-way ANOVA')).toBe(true);
    expect(plain(i.methods)).toContain("Tukey's honest significant difference test");
    expect(plain(i.methods)).toContain('whether or not the overall test was significant');
    // The literature cited in the methods (the test, Tukey, Holm, Shapiro-Wilk, ...), then R and rstatix.
    expect(i.references.length).toBeGreaterThan(2);
    expect(i.references.slice(-2).map((x) => x.split('.')[0])).toEqual(['R Core Team', 'Kassambara A']);
    expect(interpretationText(i)).toMatch(/Results\nGroups\n- Control/);
  });

  it("has the unadjusted and the Holm-adjusted p-value of a pair for Dunn's test, and says when the overall test was not significant", () => {
    const i = interpret(read(MG_KRUSKAL_DUNN_REPLY));
    expect(plain(i.results[1].items[0])).toBe('The locations of the 3 groups differed statistically significantly: H(2) = 7.988, p = .018, η²(H) = 0.222 (large).');
    expect(plain(i.results[2].items[1])).toBe('Control vs. Treatment 2: the locations did not differ statistically significantly (mean rank difference = 6.65, z = 1.689, p = .091, adjusted p = .182).');
    expect(plain(i.methods)).toContain("Dunn's rank-sum comparisons");
    const flat = structuredClone(MG_ANOVA_PAIRWISE_REPLY) as { results: Array<{ p: { raw: number } }> };
    flat.results[0].p.raw = 0.4;
    expect(plain(interpret(read(flat)).results[1].items[0])).toContain('The overall test was not significant at the 0.05 level; the post-test is reported all the same.');
  });

  it("describes Welch's ANOVA and says when there was no test or no post-test", () => {
    const welch = interpret(read(MG_WELCH_GAMES_HOWELL_REPLY));
    expect(plain(welch.methods)).toContain("Welch's one-way ANOVA");
    expect(plain(welch.methods)).toContain("Welch's degrees of freedom");
    expect(interpret(read(MG_ANOVA_NONE_REPLY)).results.map((b) => plain(b.heading))).toEqual(['Groups', 'One-way ANOVA']);
    expect(plain(interpret(read(MG_FEW_REPLY)).results[1].items[0])).toMatch(/^No overall test, because /);
  });
});

describe('the normality and lognormality tests, each asked for on its own', () => {
  /** The reply of the ANOVA without a post-test with only the tests the request asked for: what R does when options.normality or options.lognormality is false. */
  const asked = (normality: boolean, lognormality: boolean) => {
    const reply = structuredClone(MG_ANOVA_NONE_REPLY) as { options: Record<string, unknown>; results: Array<{ groups: Array<Record<string, unknown>> }> };
    reply.options.normality = normality;
    for (const g of reply.results[0].groups) {
      if (!normality) delete g.normality;
      if (!lognormality) delete g.lognormality;
    }
    return read(reply);
  };
  const labels = (sheet: ReturnType<typeof multiGroupSheet>) => sheet.rows.map((r) => r.label).filter((l) => /normality/i.test(l));

  it('has the rows of the normality test alone, of the lognormality test alone, or both', () => {
    expect(labels(multiGroupSheet(asked(true, false), LABELS)).every((l) => l.startsWith('Normality'))).toBe(true);
    expect(labels(multiGroupSheet(asked(true, false), LABELS))).not.toHaveLength(0);
    const logs = labels(multiGroupSheet(asked(false, true), LABELS));
    expect(logs).not.toHaveLength(0);
    expect(logs.every((l) => l.startsWith('Lognormality'))).toBe(true);
    const both = labels(multiGroupSheet(asked(true, true), LABELS));
    expect(both.some((l) => l.startsWith('Normality'))).toBe(true);
    expect(both.some((l) => l.startsWith('Lognormality'))).toBe(true);
    expect(labels(multiGroupSheet(asked(false, false), LABELS))).toHaveLength(0);
  });

  it('says in the methods which of the two tests was run, and in the bullets only the results there are', () => {
    const methods = (n: boolean, l: boolean) => plain(multiGroupInterpretation(asked(n, l), LABELS, 'One-way ANOVA').methods);
    expect(methods(true, false)).toContain('as a normality diagnostic, on the values.');
    expect(methods(false, true)).toContain('as a normality diagnostic, on the logarithms of the values (lognormality).');
    expect(methods(true, true)).toContain('on the values and on their logarithms (lognormality).');
    expect(methods(false, false)).not.toContain('Shapiro-Wilk');
    const groupLine = (n: boolean, l: boolean) => plain(multiGroupInterpretation(asked(n, l), LABELS, 'One-way ANOVA').results[0].items[0]);
    expect(groupLine(true, false)).toMatch(/normality W = /);
    expect(groupLine(true, false)).not.toMatch(/lognormality/);
    expect(groupLine(false, true)).toMatch(/Shapiro-Wilk test: lognormality W = /);
  });

  it('reads a Conover-Iman post-test (t on the pooled ranks, the difference of the mean ranks) and says so in the words', () => {
    const dunn = MG_KRUSKAL_DUNN_REPLY as { options: Record<string, unknown>; results: Array<{ postHoc: { comparisons: Array<{ statistic: { name: string } }> } & Record<string, unknown> }> };
    const conover = { ...dunn, options: { ...dunn.options, postHoc: 'conover' }, results: [{ ...dunn.results[0], postHoc: { ...dunn.results[0].postHoc, method: 'conover', label: 'Conover-Iman test', comparisons: dunn.results[0].postHoc.comparisons.map((c) => ({ ...c, statistic: { ...c.statistic, name: 't' } })) } }] };
    const reply = read(conover);
    expect(reply.options.postHoc).toBe('conover');
    expect(reply.results[0].postHoc?.comparisons[0].statistic?.name).toBe('t');
    const words = interpretationText(multiGroupInterpretation(reply, LABELS, 'Kruskal-Wallis test', 4));
    expect(words).toMatch(/Post-test: Conover-Iman test/);
    expect(words).toMatch(/mean rank difference = /);
    expect(words).toMatch(/Every pair of groups was then compared by the Conover-Iman test: Conover-Iman comparisons of the pooled ranks \(t on N - k degrees of freedom/);
  });
});
