import { describe, expect, it } from 'vitest';
import { displayPatch, lognormalityOf, normalityOf, precisionOf, starsOf } from './display';

describe('the defaults of the options of an analysis calculated by R', () => {
  it('the asterisks start as the Settings say (three levels unless changed) and the normality tests as the kind says (on for a one-sample test, off for descriptive statistics), unless the analysis chose', () => {
    expect(normalityOf({ kind: 'onesample' })).toBe(true);
    expect(normalityOf({ kind: 'descriptive' })).toBe(false);
    expect(normalityOf({ kind: 'descriptive', normality: true })).toBe(true);
    expect(normalityOf({ kind: 'onesample', normality: false })).toBe(false);
    expect(starsOf({}, { statsStars: 'three' })).toBe('three');
    expect(starsOf({}, { statsStars: 'four' })).toBe('four');
    expect(starsOf({ stars: 'none' }, { statsStars: 'four' })).toBe('none');
  });

  it('the lognormality test is its own choice and starts off for every kind', () => {
    expect(lognormalityOf({})).toBe(false);
    expect(lognormalityOf({ lognormality: true })).toBe(true);
    const d = { statsStars: 'three' as const, statsPrecision: 4 };
    expect(displayPatch({ normality: true, lognormality: true, stars: 'three', precision: 4 }, 'onesample', d)).toEqual({ normality: undefined, lognormality: true, stars: undefined, precision: undefined });
    expect(displayPatch({ normality: false, lognormality: false, stars: 'three', precision: 4 }, 'onesample', d).lognormality).toBeUndefined();
  });

  it('the significant digits follow the Settings unless the analysis chose its own', () => {
    expect(precisionOf({}, { statsPrecision: 4 })).toBe(4);
    expect(precisionOf({}, { statsPrecision: 6 })).toBe(6);
    expect(precisionOf({ precision: 3 }, { statsPrecision: 6 })).toBe(3);
  });

  it('keeps a choice only when it differs from the default', () => {
    const d = { statsStars: 'three' as const, statsPrecision: 4 };
    expect(displayPatch({ normality: false, lognormality: false, stars: 'three', precision: 4 }, 'descriptive', d)).toEqual({ normality: undefined, stars: undefined, precision: undefined });
    expect(displayPatch({ normality: true, lognormality: false, stars: 'four', precision: 4 }, 'descriptive', d)).toEqual({ normality: true, stars: 'four', precision: undefined });
    expect(displayPatch({ normality: true, lognormality: false, stars: 'none', precision: 4 }, 'onesample', d)).toEqual({ normality: undefined, stars: 'none', precision: undefined });
    expect(displayPatch({ normality: false, lognormality: false, stars: 'four', precision: 6 }, 'onesample', { statsStars: 'four', statsPrecision: 4 })).toEqual({ normality: false, stars: undefined, precision: 6 });
  });
});
