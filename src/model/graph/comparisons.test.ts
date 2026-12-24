import { describe, expect, it } from 'vitest';
import { bracketRoom, placeBrackets } from '../../chart/shared/parts/brackets';
import { comparisonLabel, sanitizeComparisons } from './comparisons';

describe('comparisons on a column graph', () => {
  it('writes the P value, asterisks or the level under it', () => {
    expect([0.2, 0.0032, 0.0004, 0.00001].map((p) => comparisonLabel(p, { label: 'p' }))).toEqual(['P = 0.200', 'P = 0.003', 'P = 0.0004', 'P < 0.0001']);
    expect([0.2, 0.03, 0.00001].map((p) => comparisonLabel(p, { label: 'asterisks' }))).toEqual(['ns', '*', '****']);
    expect(comparisonLabel(0.00001, { label: 'asterisks', stars: 'three' })).toBe('***');
    expect([0.2, 0.03, 0.005].map((p) => comparisonLabel(p, { label: 'threshold' }))).toEqual(['ns', 'P < 0.05', 'P < 0.01']);
  });

  it('reads the setting of a file, or none', () => {
    expect(sanitizeComparisons({ analysisId: 'a', show: 'x', label: 'asterisks' })).toEqual({ analysisId: 'a', show: 'significant', label: 'asterisks' });
    expect(sanitizeComparisons({ show: 'all' })).toBeUndefined();
  });

  it('stacks the brackets, short ones below, and draws the pairs asked for', () => {
    const pairs = [{ a: 'a', b: 'c', p: 0.01 }, { a: 'a', b: 'b', p: 0.001 }, { a: 'b', b: 'c', p: 0.4 }];
    const found = { analysisId: 'x', show: 'all' as const, label: 'p' as const, state: 'ready' as const, pairs };
    expect(placeBrackets(found, ['a', 'b', 'c']).map((b) => [b.id, b.level])).toEqual([['a~b', 0], ['b~c', 0], ['a~c', 1]]);
    expect(placeBrackets({ ...found, show: 'significant' }, ['a', 'b', 'c']).map((b) => b.id)).toEqual(['a~b', 'a~c']);
    expect(placeBrackets(found, ['a', 'b'])).toHaveLength(1);
    expect(placeBrackets({ ...found, state: 'waiting' }, ['a', 'b', 'c'])).toEqual([]);
    expect(bracketRoom({ yAxis: { tickFontSizePt: 10 } } as never, [])).toBe(0);
  });
});
