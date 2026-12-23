import { describe, expect, it } from 'vitest';
import { FULL83 } from '../__tests__/repeatedReplies';
import { interpretationText } from '../methods';
import { repeatedRScript } from '../rScript';
import { repeatedInput, repeatedRequest } from './repeated';
import { mixedComparisonTables, mixedComparisonWords, readMixedComparison } from './mixedComparison';
import { readRepeatedReply } from './repeatedReply';
import { repeatedInterpretation } from './repeatedText';
import { createColumnTable } from '../../defaults';
import type { DataTable } from '../../types';

const read = (reply: unknown) => {
  const r = readRepeatedReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { c1: 'Before', c2: 'Week 1', c3: 'Week 2' };
const v = (x: { value: number }) => x.value;

describe('the comparison of mixed models', () => {
  it('agrees with lme4 (anova of the two ML fits, AIC, BIC) and lm run by hand: 8 subjects, 3 conditions', () => {
    const c = read(FULL83).results[0].model!.comparison!;
    expect(c.values).toBe(24);
    expect(c.models.map((m) => m.parameters)).toEqual([5, 3, 4]);
    // R by hand: anova(lmer(y ~ 1 + (1|s), REML = FALSE), lmer(y ~ 0 + c + (1|s), REML = FALSE)): chi 34.7960275437 on 2 df, p 2.780601e-08; AIC 52.49921197, 83.29523951, and lm 90.62355927; BIC 58.38948112.
    expect(v(c.models[0].aic)).toBeCloseTo(52.49921197, 7);
    expect(v(c.models[1].aic)).toBeCloseTo(83.29523951, 7);
    expect(v(c.models[2].aic)).toBeCloseTo(90.62355927, 7);
    expect(v(c.models[0].bic)).toBeCloseTo(58.38948112, 7);
    expect(v(c.models[0].deltaAic)).toBe(0);
    const [cond, subj] = c.tests;
    expect([cond.term, cond.df, cond.boundary]).toEqual(['conditions', 2, false]);
    expect(v(cond.chiSquare)).toBeCloseTo(34.7960275437, 8);
    expect(v(cond.p)).toBeCloseTo(2.780601e-8, 13);
    // The subject variance: 2 (logLik full - logLik lm) = 40.1243473038, half the tail of chi-squared on 1 df 1.191502e-10.
    expect([subj.term, subj.df, subj.boundary]).toEqual(['subjects', 1, true]);
    expect(v(subj.chiSquare)).toBeCloseTo(40.1243473038, 8);
    expect(v(subj.p)).toBeCloseTo(1.191502e-10, 15);
  });
  it('is a table of the three models and the two tests, and words with the lowest AIC', () => {
    const c = read(FULL83).results[0].model!.comparison!;
    const [t] = mixedComparisonTables(c);
    expect(t.label).toBe('Model comparison');
    expect(t.sheet.columns.map((x) => x.label)).toEqual(['Conditions and subjects', 'Without the conditions (one mean)', 'Without the subject effect']);
    const row = (k: string) => t.sheet.rows.find((r) => r.key === k)?.cells;
    expect(row('npar')).toEqual(['5', '3', '4']);
    expect(row('aic')).toEqual(['52.5', '83.3', '90.62']);
    expect(row('chi')).toEqual(['', '34.8 (2 df)', '40.12 (1 df)']);
    expect(row('p')?.[1]).toBe('< 0.0001');
    expect(t.note).toContain('half the chi-squared tail');
    const words = mixedComparisonWords(c);
    expect(words[0]).toContain('the conditions improved the model (likelihood-ratio chi-squared(2) = 34.8, p < .001)');
    expect(words[1]).toContain('on the edge of the parameter space');
    expect(words[2]).toContain('The lowest AIC (52.5) is that of the model "Conditions and subjects"');
    const text = interpretationText(repeatedInterpretation(read(FULL83), labels, 'Mixed-effects model', 4));
    expect(text).toContain('By maximum likelihood, the conditions improved the model');
  });
  it('is absent from a reply that has none, and an unavailable comparison has no table or words', () => {
    expect(mixedComparisonTables(undefined)).toEqual([]);
    const none = readMixedComparison({ unavailable: 'a refit failed: x' }, 'c')!;
    expect(none.unavailable).toBe('a refit failed: x');
    expect(mixedComparisonTables(none)).toEqual([]);
    expect(mixedComparisonWords(none)).toEqual([]);
    expect(readMixedComparison(undefined, 'c')).toBeUndefined();
    expect(() => readMixedComparison({ models: 'x', tests: [] }, 'c')).toThrow();
  });
  it('is in the R script: the ML fits, anova, and the subject variance on the boundary', () => {
    const t: DataTable = createColumnTable('Visits', false);
    const table = { ...t, rowCount: 5, rows: Array.from({ length: 5 }, (_, i) => ({ id: `r${i}`, title: '' })), groups: [[1, 2, 3, 4, 5], [2, 3, 5, 5, 6]].map((vals, gi) => ({ ...t.groups[0], id: `c${gi + 1}`, name: `c${gi + 1}`, observations: vals.map((x, ri) => ({ id: `o${gi}-${ri}`, value: x })) })) } as DataTable;
    const script = repeatedRScript(repeatedRequest({ procedure: 'rm_mixed', postHoc: 'pairwise' }, 0.95, repeatedInput(table, 'rm_mixed'))!, { c1: 'A', c2: 'B' }, 'T');
    expect(script).toContain('REML = FALSE');
    expect(script).toContain('print(anova(ml0, ml))');
    expect(script).toContain('0.5 * pchisq(chi, 1, lower.tail = FALSE)');
  });
});
