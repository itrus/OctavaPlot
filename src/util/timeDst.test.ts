import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { formatTimeCell, parseTimeCell, timeColumn } from './timeColumn';

describe('a local date-time column on the night the clocks go back', () => {
  const was = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = 'Europe/Warsaw';
  });
  afterEach(() => {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  });

  it('writes the repeated hour with its offset, so that the two instants have two texts, and reads both back as they were', () => {
    const col = timeColumn('datetime', 's', 'local');
    const instants = [Date.parse('2026-10-25T00:30:00Z') / 1000, Date.parse('2026-10-25T01:30:00Z') / 1000];
    const texts = instants.map((v) => formatTimeCell(v, col));
    expect(texts[0]).not.toBe(texts[1]);
    expect(texts.filter((t) => t.includes('+'))).toHaveLength(1);
    const back = texts.map((t) => parseTimeCell(t, col));
    expect(back.map((r) => (r.ok ? r.value : null))).toEqual(instants);
  });

  it('writes any other time as the wall clock, without an offset', () => {
    const col = timeColumn('datetime', 's', 'local');
    expect(formatTimeCell(Date.parse('2026-07-01T10:00:00Z') / 1000, col)).toBe('2026-07-01T12:00:00');
    expect(formatTimeCell(Date.parse('2026-03-29T00:30:00Z') / 1000, col)).toBe('2026-03-29T01:30:00');
  });
});
