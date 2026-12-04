import { describe, expect, it } from 'vitest';
import { withSoftware } from './rReply';

describe('withSoftware', () => {
  const p = { r: '4.5.1', platform: 'x86_64-pc-linux-gnu', time: '2026-12-04T10:00:00.000Z', packages: { stats: '4.5.1', rstatix: '0.7.2', plumber2: '0.1.0' } };

  it('heads the output with R, stats and, when the script loads it, rstatix', () => {
    const out = withSoftware('result', p, 'library(rstatix)\nx <- 1');
    expect(out).toBe('# R version 4.5.1 (x86_64-pc-linux-gnu)\n# Packages: stats 4.5.1, rstatix 0.7.2\n# Calculated 2026-12-04T10:00:00.000Z\n\nresult');
    expect(withSoftware('result', p, 'x <- 1')).toContain('# Packages: stats 4.5.1\n');
  });

  it('says what the server did not report', () => {
    expect(withSoftware('r', { packages: {} }, 'library(rstatix)')).toBe('# R version not reported\n# Packages: stats version not reported, rstatix version not reported\n\nr');
  });
});
