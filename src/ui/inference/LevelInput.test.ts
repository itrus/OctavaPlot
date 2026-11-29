import { describe, expect, it } from 'vitest';
import { levelText, parseLevel } from './LevelInput';

describe('parseLevel', () => {
  it('reads a percentage as a fraction above 0 and below 1', () => {
    expect(parseLevel('95')).toBe(0.95);
    expect(parseLevel('97,5 %')).toBe(0.975);
    expect(levelText(0.975)).toBe('97.5');
  });
  it('refuses what is not a level, also what rounds up to 100 %', () => {
    for (const text of ['', 'x', '0', '100', '-5', '99.9999996']) expect(parseLevel(text)).toBeNull();
  });
});
