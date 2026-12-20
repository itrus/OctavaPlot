import { describe, expect, it } from 'vitest';
import { DEFAULT_ONE_SAMPLE_TEST, oneSampleRequest } from './oneSample';
import { oneSampleRScript, twoGroupRScript } from './rScript';
import { DEFAULT_TWO_GROUP_TEST, twoGroupRequest } from './twoGroup';
import { SLEEP_1, SLEEP_2 } from './__tests__/rReplies';

const input = (label: string) => ({ refusal: null, columns: [{ id: 'g1', label, values: SLEEP_1, missing: 0, excluded: 0 }] });

describe('oneSampleRScript', () => {
  it('has the data under the names of the table, and the rstatix calls the server makes, with the same options', () => {
    const request = oneSampleRequest({ ...DEFAULT_ONE_SAMPLE_TEST, mu: 0.5, sides: 'less', adjust: 'holm' }, 0.9, input('Drug 1'), true, true);
    const script = oneSampleRScript(request, { g1: 'Drug 1' }, 'Sleep');
    expect(script).toContain('library(rstatix)');
    expect(script).toContain('column = c(rep("Drug 1", 10))');
    expect(script).toContain('value = c(0.7, -1.6, -0.2, -1.2, -0.1, 3.4, 3.7, 0.8, 0, 2)');
    expect(script).toContain('t_test(value ~ 1, mu = 0.5, alternative = "less", conf.level = 0.9, detailed = TRUE, effect.size = TRUE)');
    expect(script).toContain('adjust_pvalue(tests, method = "holm")');
    expect(script).toContain('shapiro.test(log(x))');
  });

  it('runs the Wilcoxon test as the server does, with its rank-biserial r', () => {
    const request = oneSampleRequest({ ...DEFAULT_ONE_SAMPLE_TEST, procedure: 'wilcoxon_signed_rank' }, 0.95, input('A'), false, false);
    const script = oneSampleRScript(request, { g1: 'A' }, 'T');
    expect(script).toContain('wilcox_test(value ~ 1, mu = 0, alternative = "two.sided", conf.level = 0.95, detailed = TRUE)');
    expect(script).toContain('rank_biserial <- function(x, mu)');
    expect(script).not.toContain('adjust_pvalue');
  });

  it('writes a name with quotes or a backslash as a valid R string', () => {
    const request = oneSampleRequest(DEFAULT_ONE_SAMPLE_TEST, 0.95, input('a "b" \\ c'), false, false);
    expect(oneSampleRScript(request, { g1: 'a "b" \\ c' }, 'T')).toContain('rep("a \\"b\\" \\\\ c", 10)');
  });
});

describe('the scripts of the sign tests', () => {
  it('runs the sign test of one sample as the server does, named and without the rank-biserial r of the Wilcoxon test', () => {
    const request = oneSampleRequest({ ...DEFAULT_ONE_SAMPLE_TEST, procedure: 'sign_test' }, 0.95, input('A'), false, false);
    const script = oneSampleRScript(request, { g1: 'A' }, 'T');
    expect(script).toContain('sign_test(value ~ 1, mu = 0, alternative = "two.sided", conf.level = 0.95, detailed = TRUE)');
    expect(script).toContain('sign test of each column');
    expect(script).not.toMatch(/Wilcoxon|wilcox_test|rank_biserial/);
  });
  it('runs the sign test of pairs with sign_test, not wilcox_test, and no rank output', () => {
    const comparison = { id: 'g1~g2', a: { id: 'g1', label: 'Drug 1', values: SLEEP_1, missing: 0, excluded: 0 }, b: { id: 'g2', label: 'Drug 2', values: SLEEP_2, missing: 0, excluded: 0 }, pairsLeftOut: 0 };
    const labels = { g1: 'Drug 1', g2: 'Drug 2' };
    const request = twoGroupRequest({ ...DEFAULT_TWO_GROUP_TEST, procedure: 'paired_sign_test', paired: true }, 0.95, [comparison], false, false)!;
    const script = twoGroupRScript(request, labels, 'Sleep');
    expect(script).toContain('sign_test(data, value ~ group, alternative = "two.sided", conf.level = 0.95, detailed = TRUE)');
    expect(script).not.toMatch(/wilcox_test|rank\.biserial|Wilcoxon/);
    expect(script).toContain('Sign test of the differences of the pairs');
  });
});

describe('twoGroupRScript', () => {
  const comparison = { id: 'g1~g2', a: { id: 'g1', label: 'Drug 1', values: SLEEP_1, missing: 0, excluded: 0 }, b: { id: 'g2', label: 'Drug 2', values: SLEEP_2, missing: 0, excluded: 0 }, pairsLeftOut: 0 };
  const labels = { g1: 'Drug 1', g2: 'Drug 2' };

  it('has the comparisons under the names of the table, and the rstatix calls the server makes, with the same options', () => {
    const request = twoGroupRequest({ ...DEFAULT_TWO_GROUP_TEST, variances: 'student', hedges: false, sides: 'less' }, 0.9, [comparison], true, true);
    const script = twoGroupRScript(request!, labels, 'Sleep');
    expect(script).toContain('library(rstatix)');
    expect(script).toContain('"Drug 1 vs Drug 2" = list(a = c(0.7, -1.6, -0.2, -1.2, -0.1, 3.4, 3.7, 0.8, 0, 2), b = c(1.9, 0.8, 1.1, 0.1, -0.1, 4.4, 5.5, 1.6, 4.6, 3.4))');
    expect(script).toContain('  equal <- TRUE');
    expect(script).toContain('t_test(data, value ~ group, paired = FALSE, var.equal = equal, alternative = "less", conf.level = 0.9, detailed = TRUE)');
    expect(script).toContain('cohens_d(data, value ~ group, paired = FALSE, var.equal = equal, hedges.correction = FALSE)');
    expect(script).toContain('levene_test(data, value ~ group)');
    expect(script).toContain('d_interval <- function(d, kind, n1, n2, level)');
    expect(script).not.toContain('adjust_pvalue');
    expect(script).toContain('shapiro.test(log(x))');
  });

  it('chooses the test by Levene\'s test when asked, and has Hedges\' g with its correction', () => {
    const script = twoGroupRScript(twoGroupRequest({ ...DEFAULT_TWO_GROUP_TEST, variances: 'levene', hedges: true }, 0.95, [comparison], false, false)!, labels, 'Sleep');
    expect(script).toContain('equal <- levene$p > 0.05');
    expect(script).toContain('hedges.correction = TRUE');
    expect(script).toContain('j <- 1 - 3 / (4 * (length(cmp$a) + length(cmp$b) - 2) - 1)');
    expect(script).toContain("Welch's or Student's t test");
  });

  it('pairs the values for a paired test, and the Wilcoxon tests have the rank-biserial r of the server', () => {
    const paired = twoGroupRScript(twoGroupRequest({ ...DEFAULT_TWO_GROUP_TEST, paired: true }, 0.95, [comparison], true, true)!, labels, 'Sleep');
    expect(paired).toContain('paired = TRUE');
    expect(paired).toContain('differences');
    const unpaired = twoGroupRScript(twoGroupRequest({ ...DEFAULT_TWO_GROUP_TEST, procedure: 'two_sample_wilcoxon' }, 0.95, [comparison], false, false)!, labels, 'Sleep');
    expect(unpaired).toContain('wilcox_test(data, value ~ group, paired = FALSE, alternative = "two.sided"');
    expect(unpaired).toContain('rank.biserial = 2 * test$statistic / (length(cmp$a) * length(cmp$b)) - 1');
    const signed = twoGroupRScript(twoGroupRequest({ ...DEFAULT_TWO_GROUP_TEST, procedure: 'two_sample_wilcoxon', paired: true }, 0.95, [comparison], false, false)!, labels, 'Sleep');
    expect(signed).toContain('(sum(r[s > 0]) - sum(r[s < 0])) / (sum(r[s > 0]) + sum(r[s < 0]))');
  });

  it('writes the line breaks of its cat() calls as \\n, so that no R string runs over two lines of the script', () => {
    const one = oneSampleRScript(oneSampleRequest(DEFAULT_ONE_SAMPLE_TEST, 0.95, input('A'), true, true), { g1: 'A' }, 'T');
    const unpaired = twoGroupRScript(twoGroupRequest(DEFAULT_TWO_GROUP_TEST, 0.95, [comparison], true, true)!, labels, 'Sleep');
    const paired = twoGroupRScript(twoGroupRequest({ ...DEFAULT_TWO_GROUP_TEST, paired: true }, 0.95, [comparison], true, false)!, labels, 'Sleep');
    for (const script of [one, unpaired, paired]) {
      expect(script).toContain('cat("\\n#", name');
      for (const line of script.split('\n').filter((l) => l.includes('cat("'))) expect((line.match(/"/g) ?? []).length % 2, line).toBe(0);
    }
  });
});
