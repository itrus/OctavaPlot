import { describe, expect, it } from 'vitest';
import { chooseSeed, parseSeed, seedFor } from './SeedField';

describe('the seed of an analysis', () => {
  it('starts as the seed of Settings, keeps its own for the session, and follows Settings again when it is the same', () => {
    expect(seedFor('a1', 2012)).toBe(2012);
    chooseSeed('a1', 77, 2012);
    expect(seedFor('a1', 2012)).toBe(77);
    expect(seedFor('a2', 2012)).toBe(2012);
    chooseSeed('a1', 2012, 2012);
    expect(seedFor('a1', 5)).toBe(5);
  });

  it('reads a whole number from 1 to 2147483647 and nothing else', () => {
    expect(parseSeed(' 42 ')).toBe(42);
    for (const bad of ['', '0', '-3', '1.5', 'abc', '2147483648']) expect(parseSeed(bad)).toBeNull();
  });
});
