import { describe, expect, it } from 'vitest';
import * as F from '../__tests__/rReplies';
import { readComparisonReply, readTableReply } from '../contingency/contingencyReply';
import { readCorrelationReply } from '../correlationReply';
import { readMultiGroupReply } from '../multiGroupReply';
import { readOneSampleReply } from '../oneSampleReply';
import { readRepeatedReply } from '../repeated/repeatedReply';
import { readLogRankReply } from '../survival/logrankReply';
import { readTwoGroupReply } from '../twoGroupReply';
import { readTwoWayReply } from '../twoway/twowayReply';
import { CELL_SEP } from '../groupedGroups';
import { comparisonSummary, expectedCheck, tableSummary } from './countsSummary';
import { multiGroupSummary, oneSampleSummary, twoGroupSummary } from './groupsSummary';
import { correlationSummary, logRankSummary, repeatedSummary, twoWaySummary } from './modelsSummary';
import { contrastConclusion, equalSdCheck, normalityCheck, rangeWords, withSummary, type ResultSummary } from './summary';

const ok = <T,>(r: { ok: true; reply: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const num = (value: number) => ({ value });
const PROVENANCE = { protocol: 1, contract: 33, r: '4.6.0', packages: { stats: '4.6.0' } };
/** Every sentence of a summary, to look for words that must never be there. */
const words = (s: ResultSummary) => [s.analysed, ...s.conclusions.map((c) => c.text), ...s.checks.map((c) => c.text)].join(' ');

describe('the words of a conclusion', () => {
  const base = { difference: 'a difference between the means of A and B', greater: 'the mean of A is greater than that of B', less: 'the mean of A is less than that of B', quantity: 'the difference of the means (A − B)', direction: { none: 0, above: 'the mean of A is higher', below: 'the mean of A is lower' }, digits: 4 };

  it('a significant result says what the data show, which way, and the estimate with its interval', () => {
    const text = contrastConclusion({ ...base, estimate: { value: num(1.2), interval: [num(0.5), num(1.9)], level: 0.95 }, p: { raw: num(0.003) }, sides: 'two' });
    expect(text).toBe('The data show a difference between the means of A and B (p = .003): the mean of A is higher; the difference of the means (A − B) is 1.2 (95% CI: from 0.5 to 1.9).');
  });

  it('a result that is not significant never says "the same": the data don\'t show it, and how large it could be', () => {
    const text = contrastConclusion({ ...base, estimate: { value: num(-1.58), interval: [num(-3.365), num(0.2055)], level: 0.95 }, p: { raw: num(0.079), adjusted: num(0.159) }, sides: 'two' });
    expect(text).toBe("The data don't show a difference between the means of A and B (adjusted p = .159). That doesn't prove there is none: the difference of the means (A − B) could be anywhere from -3.365 to 0.2055 (95% CI).");
    expect(text).not.toMatch(/same|equal|no difference/i);
  });

  it('a one-sided test states its claim, with the open end of the interval in words', () => {
    const text = contrastConclusion({ ...base, estimate: { value: num(-1.58), interval: [num(-Infinity), num(-0.45)], level: 0.9 }, p: { raw: num(0.2) }, sides: 'less' });
    expect(text).toBe("The data don't show that the mean of A is less than that of B (p = .200). That doesn't prove the opposite: the difference of the means (A − B) could be at most -0.45 (90% CI).");
    expect(rangeWords([num(0.93), num(Infinity)], 4)).toBe('at least 0.93');
    expect(rangeWords([num(NaN), num(NaN)], 4)).toBe('');
  });

  it('without a p-value, it says the data can\'t tell', () => {
    expect(contrastConclusion({ ...base, p: { raw: num(NaN) }, sides: 'two' })).toMatch(/^R gave no p-value/);
  });
});

describe('the checks of the conditions', () => {
  const sw = (p: number) => ({ test: 'Shapiro-Wilk', W: num(0.9), p: num(p), warnings: [] });

  it('normality: one check for every set, naming those that may not be normal and what does not assume it', () => {
    expect(normalityCheck([{ name: 'A', normality: sw(0.4) }, { name: 'B', normality: sw(0.6) }], 'X')).toEqual({ ok: true, label: 'Normality (Shapiro-Wilk)', text: 'Nothing suggests that any of A and B is not normal (smallest p = .400).' });
    const flagged = normalityCheck([{ name: 'A', normality: sw(0.01) }, { name: 'B', normality: sw(0.6) }], 'The Mann-Whitney test');
    expect(flagged?.ok).toBe(false);
    expect(flagged?.text).toBe("A (p = .010) may not be normal. The Mann-Whitney test doesn't assume it. A small sample seldom shows a departure, and a large one shows even a trivial one.");
    expect(normalityCheck([{ name: 'A', normality: { test: 'Shapiro-Wilk', unavailable: 'fewer than 3 values', warnings: [] } }], 'X')).toBeNull();
  });

  it('equal SDs: holds whatever Levene says when the test used does not assume them', () => {
    expect(equalSdCheck({ p: num(0.01), of: 'A and B', assumed: true, used: 'u', instead: "Welch's t test" })).toEqual({ ok: false, label: 'Equal SDs (Levene)', text: "The SDs of A and B may differ (p = .010). Welch's t test doesn't assume they are equal." });
    expect(equalSdCheck({ p: num(0.01), of: 'A and B', assumed: false, used: "Welch's t test, used here,", instead: 'x' })?.ok).toBe(true);
    expect(equalSdCheck({ of: 'A and B', assumed: true, used: 'u', instead: 'x' })).toBeNull();
  });

  it('expected counts: Cochran\'s rule for the chi-square test; nothing for Fisher\'s exact test', () => {
    expect(expectedCheck({ chiSquare: true, min: 6.2, below5: 0, cells: 4, digits: 4 })?.ok).toBe(true);
    expect(expectedCheck({ chiSquare: true, min: 2.5, below5: 2, cells: 4, digits: 4 })).toEqual({ ok: false, label: 'Expected counts (chi-square)', text: "2 of 4 expected counts are under 5 (the smallest is 2.5), so the chi-square p-value may be inaccurate. Fisher's exact test doesn't need large counts." });
    expect(expectedCheck({ chiSquare: true, min: 3, below5: 1, cells: 6, digits: 4 })?.ok).toBe(true);
    expect(expectedCheck({ chiSquare: false, min: 2.5, below5: 2, cells: 4, digits: 4 })).toBeNull();
  });
});

describe('the summaries of the replies of R (captured)', () => {
  it('one sample: each column against the test value, and the normality of the columns of the t test', () => {
    const s = oneSampleSummary(ok(readOneSampleReply(F.T_REPLY)), { g1: 'Drug', g2: 'Placebo' }, { g1: { missing: 2, excluded: 0 } });
    expect(s.analysed).toBe('Drug (n = 10; 2 missing left out), Placebo (n = 10) and g3 (n = 1), each against the test value 0.');
    expect(s.conclusions[0]).toEqual({ label: 'Drug', text: "The data don't show that the mean of Drug differs from 0 (adjusted p = .218). That doesn't prove that the mean is 0: the mean could be anywhere from -0.5298 to 2.03 (95% CI)." });
    expect(s.conclusions[1].text).toBe('The data show that the mean of Placebo differs from 0 (adjusted p = .010): it is above 0; the mean is 2.33 (95% CI: from 0.8977 to 3.762).');
    expect(s.conclusions[2].text).toMatch(/^No conclusion: there is no test, because the t test needs at least 2 values/);
    expect(s.checks).toEqual([{ ok: true, label: 'Normality (Shapiro-Wilk)', text: 'Nothing suggests that any of Drug and Placebo is not normal (smallest p = .351).' }]);
  });

  it('two groups, paired: the differences, and their normality flagged with the test that does not assume it', () => {
    const s = twoGroupSummary(ok(readTwoGroupReply(F.TG_T_PAIRED_REPLY)), { a: 'Before', b: 'After' });
    expect(s.analysed).toBe('Before vs After, 10 pairs, paired.');
    expect(s.conclusions).toEqual([{ text: 'The data show a difference between the means of Before and After (p = .003): the mean of Before is lower; the mean of the differences (Before − After) is -1.58 (95% CI: from -2.46 to -0.7001).' }]);
    expect(s.checks).toEqual([{ ok: false, label: 'Normality (Shapiro-Wilk)', text: "The differences (Before − After) (p = .033) may not be normal. The Wilcoxon signed-rank test doesn't assume it. A small sample seldom shows a departure, and a large one shows even a trivial one." }]);
  });

  it("two groups, Welch or Student's test chosen by Levene: the SDs that may differ are no problem for Welch's test", () => {
    const s = twoGroupSummary(ok(readTwoGroupReply(F.TG_T_LEVENE_REPLY)), {});
    expect(s.conclusions.map((c) => c.label)).toEqual(['a vs b', 'c vs d']);
    expect(s.checks.find((c) => c.label === 'Equal SDs (Levene), c vs d')).toEqual({ ok: true, label: 'Equal SDs (Levene), c vs d', text: "The SDs of c and d may differ (p = .017), and Welch's t test, used here, doesn't assume they are equal." });
    expect(words(s)).not.toMatch(/the same/);
  });

  it('several groups: the overall test, then the pairs of the post-test that differ', () => {
    const s = multiGroupSummary(ok(readMultiGroupReply(F.MG_ANOVA_TUKEY_REPLY)), {});
    expect(s.analysed).toBe('ctrl (n = 10), trt1 (n = 10) and trt2 (n = 10), independent groups; the one-way ANOVA.');
    expect(s.conclusions).toEqual([{ text: 'The data show that the means of ctrl, trt1 and trt2 are not all equal (p = .016). Tukey HSD finds 1 of 3 pairs that differ: trt1 vs trt2 (adjusted p = .012).' }]);
    expect(s.checks.map((c) => [c.label, c.ok])).toEqual([['Normality (Shapiro-Wilk)', true], ['Equal SDs (Levene)', true]]);
    // The Kruskal-Wallis test assumes no normality: no check of it.
    expect(multiGroupSummary(ok(readMultiGroupReply(F.MG_KRUSKAL_DUNN_REPLY)), {}).checks).toEqual([]);
  });

  it('correlation: the sign of the correlation, with its interval; a matrix in one sentence', () => {
    const s = correlationSummary(ok(readCorrelationReply(F.COR_PEARSON_REPLY)), {}, 'Dose');
    expect(s.conclusions[1]).toEqual({ label: 'Dose vs b', text: "The data show a correlation between Dose and b (adjusted p = .010): it is negative; Pearson's r is -0.7676 (95% CI: from -0.942 to -0.267)." });
    expect(correlationSummary(ok(readCorrelationReply(F.COR_KENDALL_REPLY)), {}, 'X').conclusions[0].text).toMatch(/Kendall's tau is 0\.\d+\.$/);
    const m = correlationSummary(ok(readCorrelationReply(F.COR_MATRIX_PEARSON_REPLY)), {}, '');
    expect(m.conclusions).toHaveLength(1);
    expect(m.conclusions[0].text).toMatch(/^The data show a correlation in 2 of the 6 pairs tested: v1 and v2 \(r = 0\.9647, adjusted p < \.001\)/);
    expect(m.conclusions[0].text).toMatch(/4 of the 10 pairs could not be tested/);
  });
});

describe('the summaries of the other analyses', () => {
  it('a 2 × 2 table: the risk difference and odds ratio, and the expected counts of the chi-square test', () => {
    const reply = {
      status: 'ok', procedure: 'two_by_two', options: { level: 0.95, test: 'chisq' },
      results: [{
        id: 'comparison', a: { id: 'g1', n: 10, events: 2, proportion: 0.2 }, b: { id: 'g2', n: 12, events: 8, proportion: 0.667 },
        riskDifference: { name: 'risk difference', definition: 'd', value: -0.467, interval: [-0.82, -0.11], level: 0.95, method: 'Newcombe' },
        oddsRatio: { name: 'odds ratio', definition: 'd', value: 0.125, interval: [0.018, 0.88], level: 0.95, method: 'Baptista-Pike' },
        test: { name: "Pearson's chi-squared test", method: 'm', statistic: { name: 'X-squared', value: 3.1, df: [1] }, p: 0.078, calculation: 'chi-squared distribution' },
        warnings: [], output: 'out',
      }],
      adjustment: null, errors: [], provenance: PROVENANCE,
    };
    const s = comparisonSummary(ok(readComparisonReply(reply)), { g1: 'Drug', g2: 'Placebo' }, 'Response');
    expect(s.analysed).toBe('"Response" in Drug: 2 of 10 (20%), against Placebo: 8 of 12 (66.7%); a 2 × 2 table of independent groups.');
    expect(s.conclusions[0].text).toBe("The data don't show a difference between the proportions of \"Response\" in Drug and Placebo (p = .078). That doesn't prove there is none: the risk difference (Drug − Placebo) could be anywhere from -0.82 to -0.11 (95% CI).");
    // Expected counts: 10 × 10 / 22 = 4.545 is under 5.
    expect(s.checks).toEqual([{ ok: false, label: 'Expected counts (chi-square)', text: "1 of 4 expected counts is under 5 (the smallest is 4.545), so the chi-square p-value may be inaccurate. Fisher's exact test doesn't need large counts." }]);
  });

  it('a whole table: the expected counts that R reports', () => {
    const reply = {
      status: 'ok', procedure: 'table_test', options: { level: 0.95, test: 'chisq' },
      results: [{
        id: 'table', n: 60, rows: ['r0', 'r1'], groups: [{ id: 'g1', n: 20 }, { id: 'g2', n: 20 }, { id: 'g3', n: 20 }],
        test: { name: "Pearson's chi-squared test", method: 'm', statistic: { name: 'X-squared', value: 9.1, df: [2] }, p: 0.011, calculation: 'chi-squared distribution' },
        effect: { name: "Cramer's V", definition: 'd', value: 0.39 },
        expected: { min: 4.1, below5: 2, cells: 6 },
        warnings: [], output: 'out',
      }],
      adjustment: null, errors: [], provenance: PROVENANCE,
    };
    const s = tableSummary(ok(readTableReply(reply)), { g1: 'A', g2: 'B', g3: 'C' }, { r0: 'Yes', r1: 'No' });
    expect(s.analysed).toBe('The outcomes Yes and No in A (n = 20), B (n = 20) and C (n = 20), 60 in all.');
    expect(s.conclusions[0].text).toBe("The data show that the outcomes are not spread the same way in every group (p = .011). Cramer's V = 0.39 (0 for no association, 1 for complete).");
    expect(s.checks[0]).toMatchObject({ ok: false, label: 'Expected counts (chi-square)' });
  });

  it('log-rank: the hazard ratio, the restricted mean survival time, and the check of proportional hazards', () => {
    const reply = {
      status: 'ok', procedure: 'logrank', options: { level: 0.95, weights: 'logrank' },
      results: [{
        id: 'logrank', n: 20, events: 14,
        groups: [
          { id: 'g0', n: 10, events: 8, censored: 2, expected: 4.3, median: { value: 11, interval: [3, 20] } },
          { id: 'g1', n: 10, events: 6, censored: 4, expected: 9.7, median: { value: 19, interval: [6, 30] } },
        ],
        test: { name: 'Log-rank test (Mantel-Cox)', method: 'm', statistic: { name: 'chi-squared', value: 5.26, df: [1] }, p: 0.0218, calculation: 'chi-squared distribution' },
        hazardRatio: { name: 'hazard ratio', definition: 'd', value: 0.26, interval: [0.0758, 0.892], level: 0.95, method: 'Cox' },
        cox: { level: 0.95, groups: [{ id: 'g1', hazardRatio: 0.26, interval: [0.0758, 0.892], z: -2.1, p: 0.032 }], tests: [], concordance: 0.66, proportionalHazards: { statistic: 4.8, df: 1, p: 0.028 } },
        rmst: { tau: 20, automatic: true, level: 0.95, groups: [], differences: [{ id: 'g1', value: 4.1, se: 1.9, interval: [0.4, 7.8], z: 2.2, p: 0.03 }] },
        warnings: [], output: 'out',
      }],
      adjustment: null, errors: [], provenance: PROVENANCE,
    };
    const s = logRankSummary(ok(readLogRankReply(reply)), { g0: 'Standard', g1: 'New' });
    expect(s.analysed).toBe('Standard (n = 10, 8 events) and New (n = 10, 6 events); 20 subjects, 14 events in all.');
    expect(s.conclusions[0].text).toBe('The data show a difference between the survival of Standard and New (p = .022): events come later in New; the hazard ratio (New over Standard) is 0.26 (95% CI: from 0.0758 to 0.892).');
    expect(s.conclusions[1]).toEqual({ label: 'Restricted mean survival up to 20', text: 'New − Standard = 4.1 (p = .030); it could be anywhere from 0.4 to 7.8 (95% CI).' });
    expect(s.checks).toEqual([expect.objectContaining({ ok: false, label: 'Proportional hazards (Schoenfeld residuals)' })]);
    expect(s.checks[0].text).toMatch(/RMST, in the results\) doesn't assume it/);
  });

  it('repeated measures: the pairs, and sphericity', () => {
    const reply = {
      status: 'ok', procedure: 'rm_anova', options: { level: 0.95, postHoc: 'pairwise' },
      results: [{
        id: 'repeated', n: 8, groups: ['a', 'b'].map((id, i) => ({ id, n: 8, mean: 8 + i, sd: 1.3, median: 8 + i })),
        test: { name: 'One-way repeated-measures ANOVA', method: 'm', statistic: { name: 'F', value: 1.2, df: [1, 7] }, p: 0.31, calculation: 'F distribution' },
        sphericity: { name: "Mauchly's test of sphericity", W: 0.4, p: 0.02 },
        pairwise: [{ a: 'a', b: 'b', statistic: 1.1, p: { raw: 0.31, adjusted: 0.31 } }],
        warnings: [], output: 'out',
      }],
      adjustment: null, errors: [], provenance: PROVENANCE,
    };
    const s = repeatedSummary(ok(readRepeatedReply(reply)), { a: 'Week 0', b: 'Week 4' });
    expect(s.analysed).toBe('8 subjects, each under Week 0 and Week 4; the repeated-measures ANOVA.');
    expect(s.conclusions[0].text).toBe("The data don't show a difference among the means of Week 0 and Week 4 (p = .310). That doesn't prove there is none.");
    expect(s.checks).toEqual([expect.objectContaining({ ok: false, label: "Sphericity (Mauchly's test)" })]);
  });

  it('two-way ANOVA: the interaction first, then the main effects, and the residuals and SDs of the cells', () => {
    const T = (term: string, p: number) => ({ term, ss: 1, df: 1, ms: 1, f: 2, p, partialEtaSquared: 0.1, etaSquared: 0.1 });
    const reply = {
      status: 'ok', procedure: 'twoway', options: { level: 0.95, ssType: 'III', postHoc: 'none' },
      results: [{
        id: 'twoway', n: 24, rows: ['r1', 'r2'], columns: ['c1', 'c2'], balanced: true,
        cells: [['r1', 'c1'], ['r1', 'c2'], ['r2', 'c1'], ['r2', 'c2']].map(([row, column]) => ({ id: `${row}${CELL_SEP}${column}`, row, column, n: 6, mean: 10, sd: 1 })),
        anova: { terms: [T('row', 0.2), T('column', 0.001), T('interaction', 0.03)], residuals: { ss: 5, df: 20, ms: 0.25 }, ssType: 'III' },
        levene: { name: 'Levene', method: 'm', statistic: { name: 'F', value: 0.1, df: [3, 20] }, p: 0.9, calculation: 'F distribution' },
        residualNormality: { test: 'Shapiro-Wilk (residuals)', W: 0.9, p: 0.01, warnings: [] },
        warnings: [], output: 'out',
      }],
      adjustment: null, errors: [], provenance: PROVENANCE,
    };
    const s = twoWaySummary(ok(readTwoWayReply(reply)), { r1: 'Male', r2: 'Female', c1: 'A', c2: 'B' });
    expect(s.analysed).toBe('24 values in 4 cells: the categories Male and Female by the series A and B; balanced.');
    expect(s.conclusions.map((c) => c.label)).toEqual(['Interaction', 'Categories', 'Series']);
    expect(s.conclusions[0].text).toMatch(/^The data show that the differences among the series are not the same in every category \(p = \.030\)/);
    expect(s.conclusions[1].text).toBe("The data don't show a difference among the means of Male and Female (p = .200). That doesn't prove there is none.");
    expect(s.checks.map((c) => [c.label, c.ok])).toEqual([['Normality (Shapiro-Wilk)', false], ['Equal SDs of the cells (Levene)', true]]);
    expect(s.checks[0].text).toMatch(/^The residuals \(p = \.010\) may not be normal/);
  });
});

describe('the summary in the Interpretation', () => {
  it('comes first, as "In plain words" and "Conditions"', () => {
    const i = withSummary({ results: [{ heading: [{ bold: 'Test' }], items: [['x']] }], methods: ['m'], references: [] }, { analysed: 'A vs B.', conclusions: [{ label: 'A vs B', text: 'The data show…' }], checks: [{ ok: false, label: 'Normality (Shapiro-Wilk)', text: 'A may not be normal.' }] });
    expect(i.results.map((block) => block.heading)).toEqual([[{ bold: 'In plain words' }], [{ bold: 'Conditions' }], [{ bold: 'Test' }]]);
    expect(i.results[0].items).toEqual([['Analysed: A vs B.'], [{ bold: 'A vs B' }, ': The data show…']]);
    expect(i.results[1].items[0]).toEqual([{ bold: 'Normality (Shapiro-Wilk)' }, ': may not hold. A may not be normal.']);
  });
});
