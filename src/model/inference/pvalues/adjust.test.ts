import { describe, expect, it } from 'vitest';
import type { PAdjust } from '../../types';
import { ADJUST_CHOICES, ADJUST_INFO, R_ADJUST } from './adjust';
import { DEFAULT_ONE_SAMPLE_TEST, oneSampleRequest } from '../oneSample';
import { adjustmentMethods, plain } from '../methods';
import { pRows, pSentence } from '../report';
import { readCommonOptions } from '../rReply';
import { oneSampleRScript } from '../rScript';
import { SLEEP_1 } from '../__tests__/rReplies';

const ALL: PAdjust[] = ['none', 'holm', 'bonferroni', 'hochberg', 'hommel', 'bh'];

describe('the adjustments of the p-values', () => {
  it('have a name, a short name for the headings and the R method the server and the scripts use', () => {
    expect(ADJUST_CHOICES).toEqual(['holm', 'bonferroni', 'hochberg', 'hommel', 'bh']);
    expect(ALL.map((a) => R_ADJUST[a])).toEqual(['none', 'holm', 'bonferroni', 'hochberg', 'hommel', 'BH']);
    expect(ADJUST_INFO.bh).toMatchObject({ short: 'Benjamini-Hochberg', controls: 'false discovery rate' });
  });

  it('are read from a reply: a name it does not know is no adjustment', () => {
    const read = (adjust: unknown) => readCommonOptions({ sides: 'two', level: 0.95, adjust, normality: false }).adjust;
    expect(ALL.map(read)).toEqual(ALL);
    expect(read('exotic')).toBe('none');
    expect(read(undefined)).toBe('none');
  });

  it('are named in the row of the sheet, in the sentence of a p-value and in the methods', () => {
    const row = (key: string, label: string) => ({ key, label, cells: [] });
    const labels = (adjust: PAdjust) => pRows(row as never, { sides: 'two', adjust, convention: 'three', calculation: false }).map((r) => r.label);
    expect(labels('none')).toEqual(['P value (two-sided)', 'P value summary']);
    expect(labels('bonferroni')).toEqual(['P value (two-sided)', 'P value, Bonferroni-adjusted', 'P value summary (adjusted)']);
    expect(labels('bh')[1]).toBe('P value, Benjamini-Hochberg-adjusted');
    const p = { raw: { value: 0.0167 }, adjusted: { value: 0.025 }, calculation: 'x' };
    expect(pSentence(p, false, 'hommel')).toBe('p = .017 (Hommel-adjusted p = .025)');
    expect(pSentence(p, false)).toContain('Holm-adjusted');
    expect(plain(adjustmentMethods('bh', 3, 'column')[0])).toMatch(/by Benjamini-Hochberg, which controls the false discovery rate/);
    expect(plain(adjustmentMethods('hochberg', 3, 'column')[0])).toMatch(/by Hochberg's method, which controls the family-wise error rate/);
    expect(plain(adjustmentMethods('none', 3, 'column')[0])).toMatch(/not adjusted/);
    expect(adjustmentMethods('bh', 1, 'column')).toEqual([]);
  });

  it('are in the R script of the test with the method name R spells', () => {
    const input = { refusal: null, columns: [{ id: 'g1', label: 'A', values: SLEEP_1, missing: 0, excluded: 0 }] };
    const script = (adjust: PAdjust) => oneSampleRScript(oneSampleRequest({ ...DEFAULT_ONE_SAMPLE_TEST, adjust }, 0.95, input, false, false), { g1: 'A' }, 'T');
    expect(script('bh')).toContain('adjust_pvalue(tests, method = "BH")');
    expect(script('bh')).toContain("Benjamini-Hochberg's method");
    expect(script('hommel')).toContain('method = "hommel"');
    expect(script('none')).not.toContain('adjust_pvalue');
  });
});
