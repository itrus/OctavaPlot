import { describe, expect, it } from 'vitest';
import { citeMethods } from './citations';
import { b, buildInterpretation, interpretationText, plain, r } from '../methods';

describe('citeMethods', () => {
  it('numbers a method at its first mention, in order of appearance, and lists the references in that order', () => {
    const { methods, references } = citeMethods(["The Shapiro-Wilk test was used, then Welch's t test, then the Shapiro-Wilk test again."]);
    expect(plain(methods)).toBe("The Shapiro-Wilk test [1] was used, then Welch's t test [2], then the Shapiro-Wilk test again.");
    expect(references).toHaveLength(2);
    expect(references[0]).toMatch(/^Shapiro SS, Wilk MB\./);
    expect(references[1]).toMatch(/^Welch BL\./);
  });

  it('cites a method in bold after its bold words, and starts from the number given', () => {
    const { methods } = citeMethods(r`Outliers were found by the ${b('ROUT method')} with Q = 1%.`, 3);
    expect(methods).toEqual(['Outliers were found by the ', { bold: 'ROUT method' }, ' [3]', ' with Q = 1%.']);
  });

  it("cites Motulsky and Brown for the ROUT method, and Welch's 1951 paper, not his 1947 one, for Welch's ANOVA", () => {
    const out = citeMethods(["The ROUT method and Welch's one-way ANOVA with Welch's degrees of freedom."]);
    expect(out.references[0]).toBe('Motulsky HJ, Brown RE. Detecting outliers when fitting data with nonlinear regression - a new method based on robust nonlinear regression and the false discovery rate. BMC Bioinformatics. 2006;7:123. doi:10.1186/1471-2105-7-123');
    expect(out.references[1]).toMatch(/On the comparison of several mean values/);
    expect(out.references).toHaveLength(2);
  });

  it('leaves a method with no reference, and the Wilcoxon of the Gehan-Breslow-Wilcoxon test, uncited', () => {
    expect(citeMethods(['The runs test and the Gehan-Breslow-Wilcoxon test.']).references).toHaveLength(1);
    expect(citeMethods(['The runs test was used.']).references).toEqual([]);
  });
});

describe('the references of an Interpretation', () => {
  it('number the literature first, then the software the last sentence cites', () => {
    const i = buildInterpretation({
      heading: 'Heading', items: [['an item']], tested: [], methods: [["Groups were compared by Tukey's honest significant difference test."]],
      software: { r: '4.6.0', time: '2026-11-28T10:00:00Z', packages: { rstatix: '1.1.0' } }, usesRstatix: true,
    });
    const text = interpretationText(i);
    expect(text).toContain("by Tukey's honest significant difference test [1].");
    expect(text).toContain('using R version 4.6.0 [2] and the rstatix package version 1.1.0 [3].');
    expect(i.references.map((x) => x.split(/[.,]/)[0])).toEqual(['Tukey JW', 'R Core Team', 'Kassambara A']);
  });
});
