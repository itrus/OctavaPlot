import { describe, expect, it } from 'vitest';
import { studentTQuantileUpper, studentTUpperTail } from '../../stats/special';
import { readOneSampleReply, type OneSampleReply } from './oneSampleReply';
import { readNum } from './rReply';
import { SLEEP_1, SLEEP_2, T_LESS_REPLY, T_REPLY, W_REPLY } from './__tests__/rReplies';

const read = (reply: unknown): OneSampleReply => {
  const r = readOneSampleReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};

const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length;
const sd = (x: number[]) => Math.sqrt(x.reduce((s, v) => s + (v - mean(x)) ** 2, 0) / (x.length - 1));

describe('readOneSampleReply', () => {
  it('reads the replies of R, with typed special values as infinities and NaN, and their reasons', () => {
    const w = read(W_REPLY);
    expect(w.procedure).toBe('wilcoxon_signed_rank');
    expect(w.results[0].estimate?.interval[1]).toEqual({ value: Infinity, reason: 'one-sided interval: no upper limit' });
    const t = read(T_LESS_REPLY);
    expect(t.results[0].estimate?.interval[0].value).toBe(-Infinity);
    expect(t.results[0].effect).toMatchObject({ name: "Cohen's d", magnitude: 'negligible' });
    const g3 = read(T_REPLY).results[2];
    expect(g3.unavailable).toBe('the t test needs at least 2 values');
    expect(g3.describe.sd).toEqual({ value: NaN, reason: 'needs 2 values' });
  });

  it('reads the provenance: the versions of R and of the packages', () => {
    expect(read(T_REPLY).provenance).toMatchObject({ r: '4.6.0', protocol: 1, contract: 3, packages: { stats: '4.6.0', rstatix: '1.1.0', plumber2: '0.2.0' } });
  });

  it('takes a single warning written as a string (as R writes a vector of one) as a list of one', () => {
    const reply = structuredClone(T_REPLY) as { results: Array<Record<string, unknown>> };
    reply.results[0].warnings = 'one warning';
    expect(read(reply).results[0].warnings).toEqual(['one warning']);
  });

  it('says what it cannot read rather than guess', () => {
    expect(readOneSampleReply(null)).toEqual({ ok: false, error: 'This version cannot read the reply of the reply.' });
    const bad = structuredClone(T_REPLY) as { results: Array<{ statistic: { value: unknown } }> };
    bad.results[0].statistic.value = 'big';
    expect(readOneSampleReply(bad)).toMatchObject({ ok: false, error: expect.stringContaining('results[0].statistic.value') });
    expect(readOneSampleReply({ ...(T_REPLY as object), procedure: 'anova' })).toMatchObject({ ok: false });
    expect(() => readNum('1')).toThrow();
  });
});

/**
 * The numbers R sent, checked against values worked out here without R: the app's own t distribution, a count of all the
 * sign patterns for the exact Wilcoxon p-value, and the formulas. Shapiro-Wilk and the interval of Cohen's d are checked
 * against R only (they would need an implementation of their own).
 */
describe('the numbers of R against independent values', () => {
  it('t test: t, df, the two-sided p, the 95% interval of the mean and Cohen\'s d of the sleep data', () => {
    const t = read(T_REPLY);
    for (const [g, x] of [[t.results[0], SLEEP_1], [t.results[1], SLEEP_2]] as const) {
      const n = x.length;
      const tValue = mean(x) / (sd(x) / Math.sqrt(n));
      expect(g.statistic?.value.value).toBeCloseTo(tValue, 12);
      expect(g.statistic?.df[0].value).toBe(n - 1);
      expect(g.p?.raw.value).toBeCloseTo(2 * studentTUpperTail(Math.abs(tValue), n - 1), 12);
      const half = studentTQuantileUpper(0.025, n - 1) * (sd(x) / Math.sqrt(n));
      expect(g.estimate?.interval[0].value).toBeCloseTo(mean(x) - half, 10);
      expect(g.estimate?.interval[1].value).toBeCloseTo(mean(x) + half, 10);
      expect(g.effect?.value.value).toBeCloseTo(mean(x) / sd(x), 12);
    }
    // The published values for drug 1 (R's help page of t.test): t = 1.3257, df = 9, p = 0.2176, CI -0.5298 to 2.0298.
    expect(t.results[0].statistic?.value.value).toBeCloseTo(1.3257, 4);
    expect(t.results[0].p?.raw.value).toBeCloseTo(0.2176, 4);
  });

  it("Holm's adjustment of two p-values: the smaller times 2, the larger kept when it is larger", () => {
    const [g1, g2] = read(T_REPLY).results;
    expect(g2.p?.adjusted?.value).toBeCloseTo(2 * (g2.p?.raw.value ?? NaN), 14);
    expect(g1.p?.adjusted?.value).toBeCloseTo(Math.max(g1.p?.raw.value ?? NaN, g2.p?.adjusted?.value ?? NaN), 14);
  });

  it('one-sided t (less than 1, 90%): p is the lower tail and the interval is open below', () => {
    const g = read(T_LESS_REPLY).results[0];
    const n = SLEEP_1.length;
    const tValue = (mean(SLEEP_1) - 1) / (sd(SLEEP_1) / Math.sqrt(n));
    expect(g.p?.raw.value).toBeCloseTo(1 - studentTUpperTail(tValue, n - 1), 12);
    expect(g.estimate?.interval[1].value).toBeCloseTo(mean(SLEEP_1) + studentTQuantileUpper(0.1, n - 1) * (sd(SLEEP_1) / Math.sqrt(n)), 10);
  });

  /**
   * The exact test as R 4.6 does it under 50 values (Pratt): the |x| of all values ranked, values equal to 0 included
   * (mid-ranks for ties), V the sum of the ranks of the positive values, and the exact distribution of V from all 2^k sign
   * patterns of the k ranks of the values that are not 0.
   */
  function prattExact(x: number[]): { v: number; p: number; rPlus: number; rMinus: number } {
    const abs = x.map(Math.abs);
    const sorted = [...abs].sort((a, b) => a - b);
    const rank = (a: number) => {
      const first = sorted.findIndex((s) => Math.abs(s - a) < 1e-9);
      const last = sorted.length - 1 - [...sorted].reverse().findIndex((s) => Math.abs(s - a) < 1e-9);
      return (first + last) / 2 + 1;
    };
    const ranks = abs.map(rank);
    const rPlus = ranks.reduce((s, r, i) => s + (x[i] > 0 ? r : 0), 0);
    const rMinus = ranks.reduce((s, r, i) => s + (x[i] < 0 ? r : 0), 0);
    const signed = ranks.filter((_, i) => x[i] !== 0);
    let atLeast = 0;
    const total = 2 ** signed.length;
    for (let mask = 0; mask < total; mask++) {
      let sum = 0;
      for (let i = 0; i < signed.length; i++) if (mask & (1 << i)) sum += signed[i];
      if (sum >= rPlus - 1e-9) atLeast++;
    }
    return { v: rPlus, p: atLeast / total, rPlus, rMinus };
  }

  it('Wilcoxon signed-rank (greater than 0): V, the exact p and the rank-biserial r, with a value equal to 0 (ranked) and with a tie', () => {
    const [g1, g2] = read(W_REPLY).results;
    for (const [g, x] of [[g1, SLEEP_1], [g2, SLEEP_2]] as const) {
      const e = prattExact(x);
      expect(g.statistic?.value.value).toBe(e.v);
      expect(g.p?.raw.value).toBeCloseTo(e.p, 14);
      expect(g.effect?.value.value).toBeCloseTo((e.rPlus - e.rMinus) / (e.rPlus + e.rMinus), 12);
      expect(g.p?.calculation).toBe('exact, conditional on the ranks');
    }
    expect(g1.zeros).toBe(1);
    expect(g1.zerosHandling).toMatch(/Pratt/);
  });

  it('Wilcoxon: the pseudo-median is the median of the averages of all pairs of values (values equal to 0 included in the exact test)', () => {
    const [g1, g2] = read(W_REPLY).results;
    for (const [g, x] of [[g1, SLEEP_1], [g2, SLEEP_2]] as const) {
      const walsh: number[] = [];
      for (let i = 0; i < x.length; i++) for (let j = i; j < x.length; j++) walsh.push((x[i] + x[j]) / 2);
      walsh.sort((a, b) => a - b);
      const m = walsh.length % 2 ? walsh[(walsh.length - 1) / 2] : (walsh[walsh.length / 2 - 1] + walsh[walsh.length / 2]) / 2;
      expect(g.estimate?.value.value).toBeCloseTo(m, 12);
    }
  });
});
