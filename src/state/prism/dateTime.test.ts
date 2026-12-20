import { describe, expect, it } from 'vitest';
import { parseDateCell, parseElapsedCell } from './dateTime';

describe('the date cells of a Prism file', () => {
  it('reads every shape the import met, as UTC (one reader for the X column and for the days between two dates)', () => {
    const day = Date.UTC(2024, 8, 6);
    expect(['2024-09-06', '2024-09-06 00:00:00', '2024-09-06T00:00:00', '2024-09-06T00:00:00Z', '2024-09-06T00:00:00z', '09/06/2024', '6-Sep-2024', 'Sep 6, 2024'].map(parseDateCell)).toEqual(Array(8).fill(day));
    expect(parseDateCell('13/02/2024')).toBe(Date.UTC(2024, 1, 13));
    expect(parseDateCell('2024')).toBe(Date.UTC(2024, 0, 1));
  });

  it('keeps the fraction of a second to the millisecond, however many digits it has', () => {
    expect(parseDateCell('2024-09-06 10:00:00.1234')).toBe(Date.UTC(2024, 8, 6, 10, 0, 0, 123));
    expect(parseDateCell('2024-09-06 10:00:00.5')).toBe(Date.UTC(2024, 8, 6, 10, 0, 0, 500));
  });

  it('refuses impossible dates, and reads a year below 100 as that year, not as 1900 and more', () => {
    expect(['2024-13-40', '2024-02-30', '31/02/2024', '2024-09-06 24:00', '', '   ', 'soon', null].map(parseDateCell)).toEqual(Array(8).fill(null));
    const y50 = parseDateCell('0050');
    expect(y50 === null ? null : new Date(y50).getUTCFullYear()).toBe(50);
  });

  it('reads elapsed times as seconds', () => {
    expect(['90', '1:30', '0:01:30', '1:00:00.5'].map(parseElapsedCell)).toEqual([90, 90, 90, 3600.5]);
    expect(['1:60', '-5', 'x'].map(parseElapsedCell)).toEqual([null, null, null]);
  });
});
