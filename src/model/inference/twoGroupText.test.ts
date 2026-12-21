import { describe, expect, it } from 'vitest';
import { interpretationText, plain } from './methods';
import { twoGroupHeading } from './twoGroup';
import { readTwoGroupReply, type TwoGroupReply } from './twoGroupReply';
import { twoGroupInterpretation, twoGroupNotes, twoGroupSheet } from './twoGroupText';
import { TG_T_LEVENE_REPLY, TG_T_PAIRED_REPLY, TG_T_REPLY, TG_T_STUDENT_LESS_REPLY, TG_W_PAIRED_REPLY, TG_W_REPLY, TG_W_TIES_REPLY } from './__tests__/rReplies';

const read = (reply: unknown): TwoGroupReply => {
  const r = readTwoGroupReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const LABELS = { a: 'Drug 1', b: 'Drug 2', c: 'C', d: 'D', e: 'E', f: 'F' };
const heading = (reply: TwoGroupReply) => twoGroupHeading({ procedure: reply.procedure, paired: reply.options.paired, variances: reply.options.variances });
const interpret = (reply: TwoGroupReply, precision = 4) => twoGroupInterpretation(reply, LABELS, heading(reply), precision);

describe('twoGroupSheet', () => {
  it('has one column for each comparison, named as in the table, and the rows of a t test of independent groups', () => {
    const sheet = twoGroupSheet(read(TG_T_REPLY), LABELS, { 'a:b': { a: { id: 'a', label: 'Drug 1', values: [], missing: 1, excluded: 2 }, b: { id: 'b', label: 'Drug 2', values: [], missing: 0, excluded: 0 }, pairsLeftOut: 0 } }, 'four');
    expect(sheet.columns.map((c) => c.label)).toEqual(['Drug 1 vs Drug 2', 'C vs D', 'E vs F']);
    const row = (label: string) => sheet.rows.find((r) => r.label === label)?.cells;
    expect(row('First group')).toEqual(['Drug 1', 'C', 'E']);
    expect(row('Number of values, second group')).toEqual(['10', '5', '2']);
    expect(row('Left out: empty, excluded (first; second)')?.[0]).toBe('1, 2; 0, 0');
    expect(row('Mean difference (first - second)')).toEqual(['-1.58', '-3.5', '']);
    expect(row('95% CI of the difference')?.slice(0, 2)).toEqual(['-3.365 to 0.2055', '-8.758 to 1.758']);
    expect(row('t')).toEqual(['-1.861', '-1.725', '']);
    expect(row('df')?.[0]).toBe('17.78');
    expect(row('P value (two-sided)')).toEqual(['0.0794', '0.1467', '']);
    expect(row('P value, Holm-adjusted')?.[0]).toBe('0.1588');
    expect(row('P value summary (adjusted)')?.[0]).toBe('ns');
    expect(row("Cohen's d")?.[0]).toBe('-0.8322');
    // The Shapiro-Wilk tests of each group, and of the logarithms.
    expect(row('Normality, Shapiro-Wilk W (first group)')?.slice(0, 2)).toEqual(['0.9258', '0.9929']);
    expect(row('Lognormality, Shapiro-Wilk W (second group)')).toEqual(['', '0.94', '']);
    expect(sheet.rows.find((r) => r.key === 'est')?.exact?.[0]).toBe('-1.58');
  });

  it('counts pairs when paired, and tests the differences for normality', () => {
    const sheet = twoGroupSheet(read(TG_T_PAIRED_REPLY), LABELS, { 'a:b': { a: { id: 'a', label: 'Drug 1', values: [], missing: 0, excluded: 0 }, b: { id: 'b', label: 'Drug 2', values: [], missing: 0, excluded: 0 }, pairsLeftOut: 2 } }, 'three');
    const row = (label: string) => sheet.rows.find((r) => r.label === label)?.cells[0];
    expect(row('Number of pairs')).toBe('10');
    expect(row('Pairs left out: an empty or excluded value')).toBe('2');
    expect(row('Mean of the differences (first - second)')).toBe('-1.58');
    expect(row('t')).toBe('-4.062');
    expect(row('P value (two-sided)')).toBe('0.0028');
    expect(row('P value summary')).toBe('**');
    expect(row('Normality, Shapiro-Wilk P value (differences)')).toBe('0.0333');
    expect(sheet.rows.some((r) => r.label.includes('first group') && r.label.includes('Normality'))).toBe(false);
  });

  it('has W and the calculation of P for the rank-sum test, V for the paired one, and no asterisks when the convention is none', () => {
    const w = twoGroupSheet(read(TG_W_REPLY), LABELS, {}, 'none');
    const wrow = (label: string) => w.rows.find((r) => r.label === label)?.cells;
    expect(wrow('W')).toEqual(['25.5', '4.5']);
    expect(wrow('Location shift (Hodges-Lehmann)')).toEqual(['-1.35', '-2']);
    expect(wrow('Rank-biserial r')?.[0]).toBe('-0.49');
    expect(wrow('Calculation of P')?.[0]).toMatch(/^normal approximation/);
    expect(w.rows.some((r) => r.label.startsWith('P value summary'))).toBe(false);
    const v = twoGroupSheet(read(TG_W_PAIRED_REPLY), LABELS, {}, 'four');
    expect(v.rows.find((r) => r.label === 'V')?.cells[0]).toBe('0');
    expect(v.rows.find((r) => r.label === 'Pseudo-median of the differences (Hodges-Lehmann)')?.cells[0]).toBe('-1.3');
  });

  it('shows the numbers with the precision chosen', () => {
    const cell = (digits: number) => twoGroupSheet(read(TG_T_REPLY), LABELS, {}, 'four', digits).rows.find((r) => r.label === 't')?.cells[0];
    expect([cell(3), cell(6)]).toEqual(['-1.86', '-1.86081']);
  });
});

describe('twoGroupNotes', () => {
  it('say why a comparison has no result and what R said about the Shapiro-Wilk tests, and what was done with differences equal to 0', () => {
    expect(read(TG_T_REPLY).results.flatMap(twoGroupNotes)).toEqual([
      'No lognormality test of the first group: needs all values above 0.',
      'No lognormality test of the second group: needs all values above 0.',
      'No test: the t test needs at least 2 values in each group.',
      'No Shapiro-Wilk test of the first group: needs 3 to 5000 values; there are 1.',
      'No Shapiro-Wilk test of the second group: needs 3 to 5000 values; there are 2.',
    ]);
    expect(read(TG_W_PAIRED_REPLY).results.flatMap(twoGroupNotes)).toEqual(['1 difference equal to 0: ranked with the others, adding nothing to V (Pratt).']);
  });
});

describe("Levene's test, Hedges' g and the interval of d", () => {
  it("reports Levene's test in the sheet and the bullet, and which test was used", () => {
    const reply = read(TG_T_LEVENE_REPLY);
    const sheet = twoGroupSheet(reply, LABELS, {}, 'four');
    const row = (label: string) => sheet.rows.find((r) => r.label === label)?.cells;
    expect(row("Levene's test, F")).toEqual(['0.2482', '8.122']);
    expect(row("Levene's test, df")).toEqual(['1, 18', '1, 10']);
    expect(row("Levene's test, P value")).toEqual(['0.6244', '0.0173']);
    expect(row('t test used')).toEqual(["Student's (equal variances)", "Welch's"]);
    const items = interpret(reply).results[0].items.map(plain);
    expect(items[0]).toContain("Levene's test: F(1, 18) = 0.2482, p = .624. Student's test was used.");
    expect(items[1]).toContain("Levene's test: F(1, 10) = 8.122, p = .017. Welch's test was used.");
    expect(plain(interpret(reply).results[0].heading)).toBe("Welch's or Student's t test (chosen by Levene's test)");
    expect(plain(interpret(reply).methods)).toContain("For each comparison the test was chosen by Levene's test [2] of equal variances (centred on the medians, the Brown-Forsythe [3] form): Student's t test when p > .05, Welch's t test [4] otherwise.");
    // The paired test has no Levene's test.
    expect(twoGroupSheet(read(TG_T_PAIRED_REPLY), LABELS).rows.some((r) => r.label.startsWith('Levene'))).toBe(false);
  });

  it("shows Hedges' g in place of Cohen's d, with its interval and the correction in the methods", () => {
    const reply = read(TG_T_LEVENE_REPLY);
    const sheet = twoGroupSheet(reply, LABELS, {}, 'four');
    const row = (label: string) => sheet.rows.find((r) => r.label === label)?.cells;
    expect(row("Hedges' g")).toEqual(['-0.797', '-0.3246']);
    expect(row('95% CI of g')).toEqual(['-1.665 to 0.09142', '-1.377 to 0.728']);
    expect(row('Magnitude of g')).toEqual(['moderate', 'small']);
    expect(sheet.rows.some((r) => r.label === "Cohen's d")).toBe(false);
    expect(plain(interpret(reply).results[0].items[0])).toContain('g = -0.797 (95% CI [-1.67, 0.0914])');
    const methods = plain(interpret(reply).methods);
    expect(methods).toContain("Hedges' g [5] was calculated as Cohen's d [6], which is the difference between the means divided by the pooled standard deviation (Student's test) or by the root mean square of the two standard deviations (Welch's test), times the small-sample correction J = 1 - 3 / (4 df - 1).");
    expect(methods).toContain("The confidence interval of g was calculated from the noncentral t distribution and, for Welch's test, whose d has no exact interval, by the normal approximation of Hedges and Olkin [7] (the interval of d times J).");
  });

  it('has the interval of Cohen\'s d in the sheet, with the exact value for the copy', () => {
    const sheet = twoGroupSheet(read(TG_T_STUDENT_LESS_REPLY), LABELS, {}, 'four');
    expect(sheet.rows.find((r) => r.label === '90% CI of d')?.cells).toEqual(['-1.591 to -0.05161']);
    expect(sheet.rows.find((r) => r.key === 'dci')?.exact?.[0]).toMatch(/^-1\.59\d+ to -0\.0516\d+$/);
  });
});

describe('twoGroupInterpretation', () => {
  it('has a bullet for each comparison in the style of a report, the names of the columns in bold, with the Shapiro-Wilk results added', () => {
    const { results } = interpret(read(TG_T_REPLY));
    expect(results.map((b) => plain(b.heading))).toEqual(["Welch's t test"]);
    const items = results[0].items;
    expect(plain(items[0])).toMatch(/^Drug 1 \(M = 0\.75, SD = 1\.789\) vs\. Drug 2 \(M = 2\.33, SD = 2\.002\), n = 10 and 10: the means did not differ statistically significantly \(mean difference = -1\.58, 95% CI \[-3\.365, 0\.2055\]\), t\(17\.78\) = -1\.861, p = \.079 \(Holm-adjusted p = \.159\), d = -0\.832 \(95% CI \[-1\.75, 0\.0815\]\)\./);
    expect(plain(items[0])).toContain('Shapiro-Wilk test of Drug 1: normality W = 0.926, p = .408.');
    expect(plain(items[2])).toBe('E (M = 1, SD = NA) vs. F (M = 2.5, SD = 0.7071), n = 1 and 2: no test, because the t test needs at least 2 values in each group.');
    expect(items[0].filter((s) => typeof s !== 'string').slice(0, 2)).toEqual([{ bold: 'Drug 1' }, { bold: 'Drug 2' }]);
  });

  it('words the verdicts: differed, one-sided less, and the paired test with its pairs and the Shapiro-Wilk test of the differences', () => {
    expect(plain(interpret(read(TG_T_STUDENT_LESS_REPLY)).results[0].items[0])).toContain('the mean of the first group was less than that of the second (mean difference = -1.58, 90% CI [-∞, -0.4504]), t(18) = -1.861, p = .040, d = -0.832 (90% CI [-1.59, -0.0516]). Levene\'s test: F(1, 18) = 0.2482, p = .624.');
    expect(plain(interpret(read(TG_T_PAIRED_REPLY)).results[0].items[0])).toBe(
      'Drug 1 (M = 0.75, SD = 1.789) vs. Drug 2 (M = 2.33, SD = 2.002), n = 10 pairs: the means differed (mean difference = -1.58, 95% CI [-2.46, -0.7001]), t(9) = -4.062, p = .003, d = -1.28 (95% CI [-2.12, -0.415]). Shapiro-Wilk test of the differences: normality W = 0.83, p = .033.',
    );
  });

  it('words the Wilcoxon tests with their estimate, calculation and r', () => {
    expect(interpret(read(TG_W_REPLY)).results[0].items.map(plain)[0]).toBe(
      'Drug 1 (M = 0.75, SD = 1.789) vs. Drug 2 (M = 2.33, SD = 2.002), n = 10 and 10: the locations did not differ statistically significantly (location shift = -1.35, 95% CI [-3.6, 0.1]), W = 25.5, p = .066 (normal approximation with continuity correction), r = -0.49.',
    );
    const paired = plain(interpret(read(TG_W_PAIRED_REPLY)).results[0].items[0]);
    expect(paired).toContain('n = 10 pairs; 1 difference equal to 0, ranked with the others, adding nothing to V (Pratt): the location of the first group was not statistically significantly greater than that of the second (pseudo-median of the differences = -1.3, 95% CI [-2.1, ∞]), V = 0');
  });

  it('has the methods: the test and its options in bold, the variances, Cohen\'s d, the adjustment, the Shapiro-Wilk diagnostic and the software cited', () => {
    const { methods, references } = interpret(read(TG_T_REPLY));
    const text = plain(methods);
    expect(text).toMatch(/^The means of two groups were compared by Welch's t test \[1\], two-sided, with 95% confidence intervals of the difference between the means \(first group minus second\); the first two columns of the table were compared\./);
    expect(text).toContain("The test does not assume equal variances. Levene's test [2] of equal variances (centred on the medians) is reported for information.");
    expect(text).toContain("Cohen's d [3] was calculated as the difference between the means divided by the root mean square of the two standard deviations. The confidence interval of d was calculated by the normal approximation of Hedges and Olkin [4].");
    expect(text).toContain("adjusted for the 2 comparisons tested by Holm's method [5]");
    expect(text).toContain('The Shapiro-Wilk test [6] was used as a normality diagnostic');
    expect(text).toMatch(/using R version 4\.6\.0 \[7\] and the rstatix package version 1\.1\.0 \[8\]\.$/);
    expect(methods.filter((s) => typeof s !== 'string')).toEqual([{ bold: "Welch's t test" }, { bold: 'two-sided' }, { bold: '95%' }, { bold: "Holm's method" }]);
    expect(references).toHaveLength(8);
    expect(plain(interpret(read(TG_T_STUDENT_LESS_REPLY)).methods)).toContain('Student\'s t test [1], one-sided (alternative: the first group is below the second), with 90% confidence');
    expect(plain(interpret(read(TG_T_STUDENT_LESS_REPLY)).methods)).toContain('The variances of the two groups were assumed equal.');
    expect(plain(interpret(read(TG_T_STUDENT_LESS_REPLY)).methods)).toContain("divided by the pooled standard deviation. The confidence interval of d was calculated from the noncentral t distribution.");
    expect(plain(interpret(read(TG_T_PAIRED_REPLY)).methods)).toContain('Cohen\'s d [1] was calculated as the mean of the differences divided by their standard deviation. The confidence interval of d was calculated from the noncentral t distribution.');
    expect(plain(interpret(read(TG_T_PAIRED_REPLY)).methods)).toContain('A pair with a value missing or excluded in either column was left out.');
    expect(plain(interpret(read(TG_W_REPLY)).methods)).toContain('The rank-biserial correlation r was calculated as 2U / (n1 n2) - 1.');
  });

  it('shows the numbers with the precision chosen, the secondary ones one fewer, and is one text for the clipboard', () => {
    expect(plain(interpret(read(TG_T_PAIRED_REPLY), 6).results[0].items[0])).toMatch(/t\(9\) = -4\.06213, p = \.003, d = -1\.28\d{2} \(95% CI \[-2\.1\d+, -0\.41\d+\]\)\./);
    const text = interpretationText(interpret(read(TG_T_REPLY)));
    expect(text).toContain("Results\nWelch's t test\n- Drug 1 (M = 0.75");
    expect(text).toMatch(/\n\nMethods\nThe means of two groups/);
  });
});

describe('how the p-value of a Wilcoxon test was obtained, in the text', () => {
  it('says what R did: the sheet and the bullet have the calculation of the reply, and the methods say exact, conditional on the ranks, with ties', () => {
    const reply = read(TG_W_TIES_REPLY);
    const sheet = twoGroupSheet(reply, LABELS, {}, 'none');
    expect(sheet.rows.find((r) => r.label === 'Calculation of P')?.cells).toEqual(['exact, conditional on the ranks']);
    expect(plain(interpret(reply).results[0].items[0])).toContain('exact, conditional on the ranks');
    const methods = plain(interpret(reply).methods);
    expect(methods).toContain('exact below 50 values in each group (with ties, exact conditional on the ranks)');
    expect(methods).not.toContain('without ties');
    expect(plain(interpret(read(TG_W_PAIRED_REPLY)).methods)).toContain('exact below 50 pairs (with ties or differences equal to 0, exact conditional on the ranks)');
  });
});

describe("one SD pooled over the categories", () => {
  // What R gave on the test server (contract 33): two categories, Student's t on one SD pooled over both, Benjamini-Hochberg.
  const POOLED = {"status":"ok","procedure":"two_sample_t","options":{"mu":0,"sides":"two","level":0.95,"adjust":"bh","normality":false,"lognormality":false,"paired":false,"variances":"pooled","hedges":false},"results":[{"id":"r1","a":{"id":"r1a","n":4,"describe":{"mean":5.15,"sd":0.903696114115064,"median":5.1}},"b":{"id":"r1b","n":3,"describe":{"mean":7.43333333333333,"sd":0.850490054811538,"median":7.1}},"method":"T-test, SD pooled over the comparisons","statistic":{"name":"t","value":-2.58735924238639,"df":[10]},"p":{"raw":0.0270723389239057,"calculation":"t distribution","adjusted":0.0541446778478114},"estimate":{"name":"mean difference","value":-2.28333333333333,"interval":[-4.2496562268419,-0.31701043982477],"level":0.95,"sides":"two","se":0.882495672007014},"variances":"pooled","levene":{"test":"Levene (centred on the medians)","statistic":0.0195694716242661,"df":[1,5],"p":0.894206676028364,"center":"median"},"effect":{"name":"Cohen's d","definition":"(mean A - mean B) / pooled SD","value":-2.58647146059672,"magnitude":"large","interval":[-4.69072613765997,-0.372578071330292],"intervalMethod":"noncentral t distribution","intervalLevel":0.95},"warnings":[],"output":"output","pooled":{"sd":1.15545806212659,"df":10,"comparisons":2}},{"id":"r2","a":{"id":"r2a","n":3,"describe":{"mean":11.1666666666667,"sd":1.04083299973307,"median":11.5}},"b":{"id":"r2b","n":4,"describe":{"mean":12.975,"sd":1.55857841210081,"median":13.05}},"method":"T-test, SD pooled over the comparisons","statistic":{"name":"t","value":-2.04911297663447,"df":[10]},"p":{"raw":0.0676086082526181,"calculation":"t distribution","adjusted":0.0676086082526181},"estimate":{"name":"mean difference","value":-1.80833333333333,"interval":[-3.7746562268419,0.15798956017523],"level":0.95,"sides":"two","se":0.882495672007014},"variances":"pooled","levene":{"test":"Levene (centred on the medians)","statistic":0.257499373311422,"df":[1,5],"p":0.633427261311869,"center":"median"},"effect":{"name":"Cohen's d","definition":"(mean A - mean B) / pooled SD","value":-1.31507906100083,"magnitude":"large","interval":[-2.96011898866639,0.427528133688446],"intervalMethod":"noncentral t distribution","intervalLevel":0.95},"warnings":[],"output":"output","pooled":{"sd":1.15545806212659,"df":10,"comparisons":2}}],"adjustment":{"method":"bh","controls":"false discovery rate","family":["r1","r2"],"size":2},"errors":[],"provenance":{"protocol":1,"contract":33,"r":"4.6.0","time":"2026-12-17T23:23:08.502Z","durationMs":188.4,"requestId":"22220-1797549788502790"}};
  it("says in the sheet and the methods that the SD is pooled, and how", () => {
    const reply = read(POOLED);
    const labels = { r1a: "Low: A", r1b: "Low: B", r2a: "High: A", r2b: "High: B" };
    const sheet = twoGroupSheet(reply, labels, {}, "four", 4);
    const row = (key: string) => sheet.rows.find((r) => r.key === key)?.cells;
    expect(row("used")).toEqual(["Student's, one SD pooled over the categories", "Student's, one SD pooled over the categories"]);
    expect(row("pooledSd")?.[0]).toBe(row("pooledSd")?.[1]);
    expect(row("pooledN")).toEqual(["2", "2"]);
    expect(row("df")).toEqual(["10", "10"]);
    const text = interpretationText(twoGroupInterpretation(reply, labels, twoGroupHeading({ procedure: "two_sample_t", paired: false, variances: "pooled" }), 4));
    expect(text).toMatch(/Student's t test with one SD pooled over the categories/);
    expect(text).toMatch(/pooled over the 2 comparisons tested \(SD = [0-9.]+, df = 10\)/);
    expect(text).toMatch(/Benjamini-Hochberg|false discovery rate/);
  });
});
