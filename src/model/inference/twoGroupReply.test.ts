import { describe, expect, it } from 'vitest';
import { readTwoGroupReply, type TwoGroupReply } from './twoGroupReply';
import { TG_T_LEVENE_REPLY, TG_T_PAIRED_REPLY, TG_T_REPLY, TG_W_MANY_TIES_REPLY, TG_W_PAIRED_REPLY, TG_W_REPLY, TG_W_TIES_REPLY } from './__tests__/rReplies';

const read = (reply: unknown): TwoGroupReply => {
  const r = readTwoGroupReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};

describe('the reply of R to a test of two groups', () => {
  it('is read with the options, the groups of each comparison, the test and what R said about itself', () => {
    const reply = read(TG_T_REPLY);
    expect(reply.status).toBe('partial');
    expect(reply.options).toEqual({ sides: 'two', level: 0.95, adjust: 'holm', normality: true, paired: false, variances: 'welch', hedges: false });
    expect(reply.results.map((g) => [g.id, g.a.id, g.b.id, g.a.n, g.b.n])).toEqual([['a:b', 'a', 'b', 10, 10], ['c:d', 'c', 'd', 4, 5], ['e:f', 'e', 'f', 1, 2]]);
    const [sleep, , few] = reply.results;
    expect(sleep.method).toBe('Welch t-test');
    expect(sleep.statistic?.value.value).toBeCloseTo(-1.860813, 5);
    expect(sleep.statistic?.df[0].value).toBeCloseTo(17.77647, 4);
    expect(sleep.p?.raw.value).toBeCloseTo(0.07939414, 6);
    expect(sleep.p?.adjusted?.value).toBeCloseTo(0.1587883, 6);
    expect(sleep.estimate?.value.value).toBeCloseTo(-1.58, 10);
    expect(sleep.effect?.name).toBe("Cohen's d");
    expect(sleep.a.normality?.W?.value).toBeCloseTo(0.9258, 3);
    expect(few.unavailable).toMatch(/at least 2 values in each group/);
    expect(reply.provenance.packages.rstatix).toBeTruthy();
  });

  it('agrees with R\'s own results for Student\'s sleep data: the paired t test is t = -4.0621, df = 9, p = 0.002833', () => {
    const reply = read(TG_T_PAIRED_REPLY);
    expect(reply.options.paired).toBe(true);
    const g = reply.results[0];
    expect(g.statistic?.value.value).toBeCloseTo(-4.062128, 5);
    expect(g.statistic?.df[0].value).toBe(9);
    expect(g.p?.raw.value).toBeCloseTo(0.002832891, 7);
    expect(g.estimate?.interval[0].value).toBeCloseTo(-2.4598858, 6);
    expect(g.estimate?.interval[1].value).toBeCloseTo(-0.7001142, 6);
    expect(g.differences?.normality?.W?.value).toBeGreaterThan(0);
  });

  it('has the Wilcoxon rank-sum test (W, the calculation with ties) and the paired one (V, a difference equal to 0)', () => {
    const w = read(TG_W_REPLY).results[0];
    expect(w.statistic?.name).toBe('W');
    expect(w.statistic?.value.value).toBe(25.5);
    expect(w.p?.calculation).toBe('normal approximation with continuity correction');
    expect(w.effect?.name).toBe('rank-biserial r');
    expect(w.effect?.value.value).toBeCloseTo(2 * 25.5 / 100 - 1, 10);
    const v = read(TG_W_PAIRED_REPLY).results[0];
    expect(v.statistic?.name).toBe('V');
    expect(v.zeros).toBe(1);
    expect(v.zerosHandling).toMatch(/Pratt/);
    // A one-sided interval has an open end.
    expect(v.estimate?.interval[1].value).toBe(Infinity);
  });

  it("has Levene's test, the test used, Hedges' g and the interval of the effect size", () => {
    const reply = read(TG_T_LEVENE_REPLY);
    expect(reply.options).toMatchObject({ variances: 'levene', hedges: true });
    const [sleep, spread] = reply.results;
    expect([sleep.variances, spread.variances]).toEqual(['student', 'welch']);
    // car::leveneTest(extra ~ group, data = sleep) (centre = median): F = 0.2482, df 1 and 18, p = 0.6244.
    expect(sleep.levene?.statistic?.value).toBeCloseTo(0.2482050, 6);
    expect(sleep.levene?.df.map((x) => x.value)).toEqual([1, 18]);
    expect(sleep.levene?.p?.value).toBeCloseTo(0.6243743, 6);
    expect(sleep.effect?.name).toBe("Hedges' g");
    // g = d * J, J = 1 - 3 / (4 * 18 - 1): d = -0.8321811 for the sleep data.
    expect(sleep.effect?.value.value).toBeCloseTo(-0.8321811 * (1 - 3 / 71), 6);
    expect(sleep.effect?.intervalMethod).toBe('noncentral t distribution');
    expect(spread.effect?.intervalMethod).toBe('normal approximation (Hedges and Olkin)');
    const [low, high] = sleep.effect?.interval ?? [];
    expect(low!.value).toBeLessThan(sleep.effect!.value.value);
    expect(high!.value).toBeGreaterThan(sleep.effect!.value.value);
    // The paired test has no Levene's test.
    expect(read(TG_T_PAIRED_REPLY).results[0].levene).toBeUndefined();
  });

  it('says what about its shape it cannot read, and does not guess', () => {
    expect(readTwoGroupReply('x')).toEqual({ ok: false, error: 'This version cannot read the reply of the reply.' });
    expect(readTwoGroupReply({ ...(TG_T_REPLY as object), procedure: 'one_sample_t' })).toMatchObject({ ok: false });
    expect(readTwoGroupReply({ ...(TG_T_REPLY as object), results: [{ id: 'x' }] })).toMatchObject({ ok: false });
  });
});

// The reference values are R 4.6.0's: wilcox.test(c(1, 1, 2), c(2, 3, 4)) is W = 0.5, p = 0.2 by the exact test (the default for under 50 values in each group, ties too); with exact = FALSE it is p = 0.1157.
describe('the Wilcoxon rank-sum test with ties', () => {
  it('is the exact test conditional on the ranks under 50 values in each group, as R 4.6 gives it, not a normal approximation', () => {
    const g = read(TG_W_TIES_REPLY).results[0];
    expect(g.statistic?.value.value).toBe(0.5);
    expect(g.p?.raw.value).toBeCloseTo(0.2, 12);
    expect(g.p?.calculation).toBe('exact, conditional on the ranks');
  });

  it('is the normal approximation with a continuity correction from 50 values in a group', () => {
    const g = read(TG_W_MANY_TIES_REPLY).results[0];
    expect(g.p?.calculation).toBe('normal approximation with continuity correction');
    expect(g.p?.raw.value).toBeCloseTo(0.02154043, 7);
  });
});
