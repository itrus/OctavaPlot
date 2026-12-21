import { describe, expect, it } from 'vitest';
import { readOneSampleReply, type OneSampleReply } from './oneSampleReply';
import { stars } from './display';
import { interpretationText, plain, type Interpretation } from './methods';
import { interpretation, notesOf, oneSampleSheet } from './oneSampleText';
import { fmt, pCell, pText } from './report';
import { T_LESS_REPLY, T_REPLY, W_REPLY } from './__tests__/rReplies';

const read = (reply: unknown): OneSampleReply => {
  const r = readOneSampleReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const LABELS = { g1: 'Drug 1', g2: 'Drug 2', g3: 'One value' };

describe('number formats', () => {
  it('give 4 significant digits, the special values in words, and P values in the usual forms', () => {
    expect([fmt(0.217597780068449), fmt(2.33), fmt(-0.529780413526232), fmt(NaN), fmt(Infinity), fmt(-Infinity), fmt(0)]).toEqual(['0.2176', '2.33', '-0.5298', 'NA', '∞', '-∞', '0']);
    expect([pCell(0.00507), pCell(0.00004), pCell(NaN)]).toEqual(['0.0051', '< 0.0001', 'NA']);
    expect([pText(0.2176), pText(0.0004), pText(0.9999)]).toEqual(['p = .218', 'p < .001', 'p > .999']);
    expect([0.06, 0.05, 0.01, 0.001, 0.0001].map((p) => stars(p))).toEqual(['ns', '*', '**', '***', '****']);
  });
  it('count a P value equal to a level as below it in both conventions, as the verdicts do (p ≤ 0.05), so that p = 0.05 is not "ns"', () => {
    expect([0.0501, 0.05, 0.01, 0.001, 0.0005].map((p) => stars(p, 'three'))).toEqual(['ns', '*', '**', '***', '***']);
    expect(stars(0.05, 'four')).toBe('*');
  });
  it('never round a P value onto 0.05 or across it: more decimals then, so the number agrees with the verdict', () => {
    expect([pText(0.0496), pText(0.0504), pText(0.04996), pText(0.05), pText(0.0449), pText(0.051)]).toEqual(['p = .0496', 'p = .0504', 'p = .04996', 'p = .050', 'p = .045', 'p = .051']);
    expect([pCell(0.04996), pCell(0.050004), pCell(0.05), pCell(0.0496), pCell(0.5)]).toEqual(['0.04996', '0.050004', '0.0500', '0.0496', '0.5000']);
  });
});

describe('oneSampleSheet', () => {
  it('has one column for each group, named as in the table, and the rows of a t test', () => {
    const sheet = oneSampleSheet(read(T_REPLY), LABELS, { g1: { missing: 1, excluded: 2 } });
    expect(sheet.columns.map((c) => c.label)).toEqual(['Drug 1', 'Drug 2', 'One value']);
    const row = (key: string) => sheet.rows.find((r) => r.key === key);
    expect(row('left')?.cells[0]).toBe('1, 2');
    expect(row('stat')?.cells).toEqual(['1.326', '3.68', '']);
    expect(row('df')?.cells.slice(0, 2)).toEqual(['9', '9']);
    expect(row('ci')?.cells[0]).toBe('-0.5298 to 2.03');
    expect(row('ci')?.label).toBe('95% CI of the mean');
    expect(row('padj')?.cells.slice(0, 2)).toEqual(['0.2176', '0.0102']);
    expect(row('stars')?.cells.slice(0, 2)).toEqual(['ns', '*']);
    expect(row('d')?.cells[1]).toBe('1.164');
    expect(row('magnitude')?.cells.slice(0, 2)).toEqual(['small', 'large']);
    expect(notesOf(read(T_REPLY).results[2])).toEqual(['No test: the t test needs at least 2 values.', 'No Shapiro-Wilk test: needs 3 to 5000 values; there are 1.']);
    // The copy has full precision.
    expect(row('stat')?.exact?.[0]).toBe('1.32571014071382');
  });

  it('has the rows of a Wilcoxon test: values equal to the test value, the pseudo-median and its interval, V, the calculation, r', () => {
    const sheet = oneSampleSheet(read(W_REPLY), LABELS);
    const row = (key: string) => sheet.rows.find((r) => r.key === key);
    expect(row('zeros')?.cells).toEqual(['1', '0']);
    expect(row('est')?.cells).toEqual(['0.7', '2.25']);
    expect(row('ci')?.cells[0]).toBe('-0.25 to ∞');
    expect(row('ci')?.label).toBe('95% CI of the pseudo-median');
    expect(row('stat')?.label).toBe('V');
    expect(row('calc')?.cells[0]).toBe('exact, conditional on the ranks');
    expect(row('r')?.cells[0]).toBe('0.3333');
    expect(notesOf(read(W_REPLY).results[0])).toEqual(['1 value equal to the test value: ranked with the others, adding nothing to V (Pratt).', 'No lognormality test: needs all values above 0.']);
    expect(row('p')?.label).toBe('P value (one-sided, greater)');
  });
});

/** The results of an interpretation as plain text, blocks one after the other (a heading, then its items). */
const resultText = (i: Interpretation): string => i.results.map((block) => `${plain(block.heading)} ${block.items.map(plain).join(' ')}`).join(' ');

describe('interpretation', () => {
  it('has the results as a bold heading and an item for each column, in the style of a report, with the Shapiro-Wilk results', () => {
    const { results } = interpretation(read(T_REPLY), LABELS);
    expect(results.map((block) => plain(block.heading))).toEqual(['One-sample t test']);
    expect(results[0].items.map(plain)).toEqual([
      'Drug 1 (n = 10): the mean was not statistically significantly different from the test value of 0 (M = 0.75, SD = 1.789, 95% CI [-0.5298, 2.03]), t(9) = 1.326, p = .218 (Holm-adjusted p = .218), d = 0.419. Shapiro-Wilk test: normality W = 0.926, p = .408.',
      'Drug 2 (n = 10): the mean was different from the test value of 0 (M = 2.33, SD = 2.002, 95% CI [0.8977, 3.762]), t(9) = 3.68, p = .005 (Holm-adjusted p = .010), d = 1.16. Shapiro-Wilk test: normality W = 0.919, p = .351.',
      'One value (n = 1): no test, because the t test needs at least 2 values.',
    ]);
    // The names of the columns (from the table) and the test value (from Options) are bold; the rest is not.
    expect(results[0].items[0].filter((s) => typeof s !== 'string')).toEqual([{ bold: 'Drug 1' }, { bold: '0' }]);
    expect(results[0].heading).toEqual([{ bold: 'One-sample t test' }]);
    // What was done is not in the results.
    expect(resultText(interpretation(read(T_REPLY), LABELS))).not.toContain('Analyses were performed');
  });

  it('has the methods of a t test: the test and its options (in bold), Cohen\'s d, the adjustment, the Shapiro-Wilk diagnostic and the software with numbered citations', () => {
    const { methods } = interpretation(read(T_REPLY), LABELS);
    const text = plain(methods);
    expect(text).toMatch(/^The mean of each column was compared with the test value of 0 using a two-sided one-sample t test, with 95% confidence intervals\./);
    expect(text).toContain("Cohen's d [1] was calculated as the difference between the mean and the test value divided by the standard deviation.");
    expect(text).toContain("adjusted for the 2 columns tested by Holm's method [2], which controls the family-wise error rate");
    expect(text).toContain('The Shapiro-Wilk test [3] was used as a normality diagnostic, on the values.');
    expect(text).toMatch(/Analyses were performed through OctavaPlot using R version 4\.6\.0 \[4\] and the rstatix package version 1\.1\.0 \[5\]\.$/);
    // The values of Options are bold: the test value, the sides, the confidence level, the adjustment.
    expect(methods.filter((s) => typeof s !== 'string')).toEqual([{ bold: '0' }, { bold: 'two-sided' }, { bold: '95%' }, { bold: "Holm's method" }]);
    // Dropped: the assumption of the t test, and the remark that the diagnostic is for information only.
    expect(text).not.toContain('assumes');
    expect(text).not.toContain('for information only');
  });

  it('lists the references in Vancouver style, numbered in the order of the citations, with the date of the answer as the date cited', () => {
    const { references } = interpretation(read(T_REPLY), LABELS);
    expect(references).toEqual([
      'Cohen J. Statistical power analysis for the behavioral sciences. 2nd ed. Hillsdale (NJ): Lawrence Erlbaum Associates; 1988.',
      'Holm S. A simple sequentially rejective multiple test procedure. Scand J Stat. 1979;6(2):65-70.',
      'Shapiro SS, Wilk MB. An analysis of variance test for normality (complete samples). Biometrika. 1965;52(3-4):591-611. doi:10.1093/biomet/52.3-4.591',
      'R Core Team. R: a language and environment for statistical computing [Internet]. Version 4.6.0. Vienna (Austria): R Foundation for Statistical Computing; 2026 [cited 2026 Nov 28]. doi:10.32614/R.manuals. Available from: https://www.R-project.org/',
      'Kassambara A. rstatix: pipe-friendly framework for basic statistical tests [Internet]. R package version 1.1.0. 2026 [cited 2026 Nov 28]. doi:10.32614/CRAN.package.rstatix. Available from: https://rpkgs.datanovia.com/rstatix/',
    ]);
  });

  it('words a one-sided test, and a Wilcoxon test with its estimate and its calculation', () => {
    const less = interpretation(read(T_LESS_REPLY), LABELS);
    expect(plain(less.methods)).toMatch(/^The mean of the column was compared with the test value of 1 using a one-sided \(alternative: the mean is below 1\) one-sample t test, with 90% confidence intervals\./);
    expect(plain(less.results[0].items[0])).toContain('the mean was not statistically significantly less than the test value of 1 (M = 0.75, SD = 1.789, 90% CI [-∞, 1.532])');
    const w = interpretation(read(W_REPLY), LABELS);
    expect(plain(w.methods)).toMatch(/^The location of each column was compared with the test value of 0 using a one-sided \(alternative: the location is above 0\) Wilcoxon signed-rank test \[1\], with the pseudo-median \(the Hodges-Lehmann estimator\) and its 95% confidence interval;/);
    expect(w.results[0].items.map(plain)).toEqual([
      'Drug 1 (n = 10; 1 value equal to 0, ranked with the others, adding nothing to V (Pratt)): the location was not statistically significantly greater than the test value of 0 (pseudo-median = 0.7, 95% CI [-0.25, ∞]), V = 36, p = .201 (exact, conditional on the ranks), r = 0.333. Shapiro-Wilk test: normality W = 0.926, p = .408.',
      'Drug 2 (n = 10): the location was greater than the test value of 0 (pseudo-median = 2.25, 95% CI [0.95, ∞]), V = 53.5, p = .003 (exact, conditional on the ranks), r = 0.945. Shapiro-Wilk test: normality W = 0.919, p = .351.',
    ]);
    expect(plain(w.methods)).toContain('The p-values were not adjusted for the 2 columns tested.');
    expect(plain(w.methods)).toContain('The rank-biserial correlation r was calculated as (R+ - R-) / (R+ + R-) from the ranks used.');
  });
});

describe('interpretationText', () => {
  it('is the results (a list as lines with a dash), the methods and the numbered references under their headings, for the clipboard', () => {
    const text = interpretationText(interpretation(read(T_REPLY), LABELS));
    expect(text.split('\n').filter((l) => ['Results', 'Methods', 'References'].includes(l))).toEqual(['Results', 'Methods', 'References']);
    expect(text).toContain('Results\nOne-sample t test\n- Drug 1 (n = 10): the mean was');
    expect(text).toContain('\n\nMethods\nThe mean of each column was compared');
    expect(text).toMatch(/\n4\. R Core Team\..*\n5\. Kassambara A\./);
    const one = { results: [{ heading: ['Heading'], items: [['only item']] }], methods: ['m'], references: [] };
    expect(interpretationText(one)).toBe('Results\nHeading\nonly item\n\nMethods\nm');
  });
});

describe('asterisks and the normality tests as options', () => {
  it('stars follow the convention: four levels, three levels (a level itself counts as below it, as in the verdicts), or none', () => {
    const ps = [0.2, 0.05, 0.03, 0.01, 0.005, 0.001, 0.0005, 0.0001, 0.00001];
    expect(ps.map((p) => stars(p, 'four'))).toEqual(['ns', '*', '*', '**', '**', '***', '***', '****', '****']);
    expect(ps.map((p) => stars(p, 'three'))).toEqual(['ns', '*', '*', '**', '**', '***', '***', '***', '***']);
    expect(stars(0.01, 'none')).toBe('');
    expect(stars(Number.NaN, 'four')).toBe('');
  });

  it('the sheet has the asterisks of the P values and of both Shapiro-Wilk tests, by the convention, and none for none', () => {
    const reply = read(T_REPLY);
    const sheet = oneSampleSheet(reply, LABELS, {}, 'four');
    const row = (key: string) => sheet.rows.find((r) => r.key === key);
    expect(row('stars')?.cells.slice(0, 2)).toEqual(['ns', '*']);
    expect(row('sw')?.label).toBe('Normality, Shapiro-Wilk W');
    expect(row('sws')?.cells.slice(0, 2)).toEqual(['ns', 'ns']);
    expect(row('lsw')?.label).toBe('Lognormality, Shapiro-Wilk W');
    // The sleep data have negative values: no lognormality for them, and a note says why.
    expect(row('lsws')?.cells).toEqual(['', '', '']);
    expect(notesOf(reply.results[0])).toContain('No lognormality test: needs all values above 0.');
    const none = oneSampleSheet(reply, LABELS, {}, 'none');
    expect(none.rows.some((r) => r.key === 'stars' || r.key === 'sws' || r.key === 'lsws')).toBe(false);
    expect(none.rows.some((r) => r.key === 'swp')).toBe(true);
  });

  it('without the normality option the sheet and the paragraph have no Shapiro-Wilk', () => {
    const reply = read(T_LESS_REPLY);
    expect(reply.options.normality).toBe(false);
    expect(oneSampleSheet(reply, LABELS).rows.some((r) => r.key === 'sw' || r.key === 'lsw')).toBe(false);
    const text = interpretation(reply, LABELS);
    expect(resultText(text)).not.toContain('Shapiro-Wilk');
    expect(plain(text.methods)).not.toContain('Shapiro-Wilk');
    expect(resultText(interpretation(read(T_REPLY), LABELS))).not.toContain('lognormality');
  });
});

describe('a level typed to more than one decimal', () => {
  it('is written as typed in the report and the script (99.99% is not 100%)', async () => {
    const { pct } = await import('./report');
    expect(pct(0.9999)).toBe('99.99%');
    expect(pct(0.95)).toBe('95%');
    expect(pct(0.975)).toBe('97.5%');
    expect(pct(0.999)).toBe('99.9%');
  });
});
