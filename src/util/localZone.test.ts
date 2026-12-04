import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveTimeAxis } from '../chart/shared/axes/timeAxis';
import { formatTimeCell, parseTimeCell, timeColumn, timeColumnOf } from './timeColumn';

// Europe/Berlin: UTC+1 in winter, UTC+2 in summer (clocks go forward on the last Sunday of March, 2026-03-29).
const LOCAL = timeColumn('datetime', 's', 'local');
const UTC = timeColumn('datetime');
let zone: string | undefined;
beforeAll(() => {
  zone = process.env.TZ;
  process.env.TZ = 'Europe/Berlin';
});
afterAll(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});
const at = (text: string, col = LOCAL): number => {
  const r = parseTimeCell(text, col);
  if (!r.ok) throw new Error(r.message);
  return r.value as number;
};

describe('a date and time column in the time zone of this computer', () => {
  it('reads a time typed without an offset as the clock here, summer and winter', () => {
    expect(at('2026-07-01T12:00:00')).toBe(at('2026-07-01T10:00:00Z', UTC));
    expect(at('2026-01-01T12:00:00')).toBe(at('2026-01-01T11:00:00Z', UTC));
  });

  it('reads a time with an offset as that instant, and writes every value as the clock here', () => {
    expect(at('2026-07-01T10:00:00Z')).toBe(at('2026-07-01T10:00:00Z', UTC));
    expect(formatTimeCell(at('2026-07-01T10:00:00Z', UTC), LOCAL)).toBe('2026-07-01T12:00:00');
    expect(formatTimeCell(at('2026-01-01T11:00:00Z', UTC), LOCAL)).toBe('2026-01-01T12:00:00');
    expect(formatTimeCell(at('2026-07-01T10:00:00Z', UTC), UTC)).toBe('2026-07-01T10:00:00');
  });

  it('is a stored type, and a column in UTC stays without a zone', () => {
    expect(timeColumnOf({ kind: 'datetime', unit: 's', zone: 'local' })).toEqual(LOCAL);
    expect(timeColumnOf({ kind: 'datetime', unit: 's' })).toEqual(UTC);
    expect('zone' in timeColumn('date', 'd', 'local')).toBe(false);
  });

  it('puts the ticks of a week on local midnights, also across the change of clocks', () => {
    const cfg = { reverse: false, minorTicks: 0, tickFontSizePt: 12 };
    const start = at('2026-03-26T00:00:00');
    const end = at('2026-04-02T00:00:00');
    const a = resolveTimeAxis({ values: [start, end], includeZero: false, min: null, max: null, majorInterval: null, tickCountHint: 8 }, cfg, LOCAL);
    const days = a.ticks.filter((t) => formatTimeCell(t, LOCAL).endsWith('T00:00:00'));
    expect(days.length).toBeGreaterThanOrEqual(7);
    // The 29th of March is 23 hours long here.
    expect(at('2026-03-30T00:00:00') - at('2026-03-29T00:00:00')).toBe(23 * 3600);
    expect(a.ticks.map(a.tickLabel).some((l) => l.includes('2026-03-29'))).toBe(true);
  });
});
