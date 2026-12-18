import { describe, expect, it } from 'vitest';
import { typedNumber, typedOptional, typedWhere } from './typedNumber';

describe('numbers as typed in an options window', () => {
  it('read a comma as a decimal point and refuse what is empty or not a finite number', () => {
    expect(typedNumber(' 2,5 ')).toBe(2.5);
    expect(typedNumber('-0.5')).toBe(-0.5);
    expect(typedNumber('')).toBeNull();
    expect(typedNumber('  ')).toBeNull();
    expect(typedNumber('abc')).toBeNull();
    expect(typedNumber('Infinity')).toBeNull();
  });

  it('refuse a number that does not suit', () => {
    const positive = (v: number) => v > 0;
    expect(typedWhere('12', positive)).toBe(12);
    expect(typedWhere('0', positive)).toBeNull();
    expect(typedWhere('', positive)).toBeNull();
  });

  it('let an optional number be empty (undefined), and refuse what is typed and does not suit (null)', () => {
    const positive = (v: number) => v > 0;
    expect(typedOptional('', positive)).toBeUndefined();
    expect(typedOptional('  ', positive)).toBeUndefined();
    expect(typedOptional('2,5', positive)).toBe(2.5);
    expect(typedOptional('-1', positive)).toBeNull();
    expect(typedOptional('x', positive)).toBeNull();
  });
});
