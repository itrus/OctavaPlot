import { describe, expect, it } from 'vitest';
import { COMPLETE_83, FULL83, MISS83 } from '../__tests__/repeatedReplies';
import { interpretationText } from '../methods';
import { readRepeatedReply } from './repeatedReply';
import { repeatedInterpretation, repeatedSheet } from './repeatedText';

const read = (reply: unknown) => {
  const r = readRepeatedReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { c1: 'Before', c2: 'Week 1', c3: 'Week 2' };
const variance = (x: number[]) => { const m = x.reduce((a, b) => a + b, 0) / x.length; return x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1); };

describe('the R squared of the mixed model', () => {
  it('equals Nakagawa and Schielzeth from the ANOVA variance components (R by hand: 0.1849444328, 0.9610465023) for complete data', () => {
    const m = read(FULL83).results[0].model!;
    const cols = COMPLETE_83.map((c) => c.values as number[]);
    const means = cols.map((c) => c.reduce((a, b) => a + b, 0) / c.length);
    // The fixed-effect prediction of every value is the mean of its condition; the variance has the divisor n - 1.
    const vf = variance(cols.flatMap((c, j) => c.map(() => means[j])));
    expect(m.varFixed!.value).toBeCloseTo(vf, 10);
    expect(m.varFixed!.value).toBeCloseTo(0.4747826087, 9);
    expect(m.r2Marginal!.value).toBeCloseTo(0.1849444328, 8);
    expect(m.r2Conditional!.value).toBeCloseTo(0.9610465023, 8);
  });
  it('is the fixed variance over the total, and with the subjects added, for data with values missing', () => {
    const m = read(MISS83).results[0].model!;
    const s2 = m.sdSubjects.value ** 2, e2 = m.sdResidual.value ** 2, f = m.varFixed!.value;
    expect(m.r2Marginal!.value).toBeCloseTo(f / (f + s2 + e2), 12);
    expect(m.r2Conditional!.value).toBeCloseTo((f + s2) / (f + s2 + e2), 12);
    expect(m.r2Conditional!.value).toBeGreaterThan(m.r2Marginal!.value);
  });
  it('is two rows of the sheet and a sentence of the Interpretation, and left out of an older reply', () => {
    const reply = read(FULL83);
    const sheet = repeatedSheet(reply, labels, 'four', 4);
    expect(sheet.rows.find((r) => r.key === 'r2m')?.cells[3]).toBe('0.1849');
    expect(sheet.rows.find((r) => r.key === 'r2c')?.cells[3]).toBe('0.961');
    const text = interpretationText(repeatedInterpretation(reply, labels, 'Mixed-effects model', 4));
    expect(text).toContain('the conditions explain 18.49% of the variance (marginal), the conditions and the subjects together 96.1% (conditional)');
    const old = JSON.parse(JSON.stringify(FULL83)) as { results: Array<{ model: Record<string, unknown> }> };
    for (const k of ['varFixed', 'r2Marginal', 'r2Conditional']) delete old.results[0].model[k];
    expect(repeatedSheet(read(old), labels, 'four', 4).rows.some((r) => r.key === 'r2m')).toBe(false);
    expect(interpretationText(repeatedInterpretation(read(old), labels, 'Mixed-effects model', 4))).not.toContain('the conditions explain');
  });
});
