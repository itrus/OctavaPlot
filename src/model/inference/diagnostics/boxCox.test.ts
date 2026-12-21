import { describe, expect, it } from 'vitest';
import { normalQuantile } from '../../../stats/special';
import { BOXCOX_REPLY, BOXCOX_SERIES, STACKLOSS_BOXCOX } from '../__tests__/boxCoxReply';
import { GROW, GROW_PROFILE, LOG_GROW } from '../__tests__/contract40Replies';
import { residualPlots } from '../../../chart/export/residualPlots';
import { regressionPlotFits } from '../regressionText';
import { LM_CHECKS_REPLY, MULTIPLE_CHECKS_REPLY } from '../__tests__/checksReplies';
import { interpretationText } from '../methods';
import { readMultipleReply } from '../multiple/multipleReply';
import { multipleInterpretation, multipleSheet } from '../multiple/multipleText';
import { readRegressionReply } from '../regressionReply';
import { regressionInterpretation, regressionNotes, regressionSheet } from '../regressionText';
import { multipleRScript, regressionRScript } from '../rScript';
import type { BoxCoxCheck } from './diagnosticsReply';

/**
 * The Box-Cox power of Y (contract 39; its profile, contract 40). R's replies are the fixtures; the numbers they are checked against are worked out here by hand: the profile
 * log-likelihood of each power from the least-squares fit of the transformed Y (the normal equations), maximised by golden section, and its interval
 * found by bisection. Not by a second call into R.
 */

const sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);

/** Solves A b = c by Gaussian elimination with partial pivoting. */
function solve(A: number[][], c: number[]): number[] {
  const n = c.length;
  const m = A.map((row, i) => [...row, c[i]]);
  for (let col = 0; col < n; col++) {
    const p = m.reduce((best, row, i) => (i >= col && Math.abs(row[col]) > Math.abs(m[best][col]) ? i : best), col);
    [m[col], m[p]] = [m[p], m[col]];
    for (let i = col + 1; i < n; i++) {
      const f = m[i][col] / m[col][col];
      for (let j = col; j <= n; j++) m[i][j] -= f * m[col][j];
    }
  }
  const b = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) b[i] = (m[i][n] - sum(m[i].slice(i + 1, n).map((v, j) => v * b[i + 1 + j]))) / m[i][i];
  return b;
}

/** The residual sum of squares of z on the columns of X (each row with its 1 for the intercept). */
function rss(X: number[][], z: number[]): number {
  const k = X[0].length;
  const XtX = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_, b) => sum(X.map((row) => row[a] * row[b]))));
  const beta = solve(XtX, Array.from({ length: k }, (_, a) => sum(X.map((row, i) => row[a] * z[i]))));
  return sum(z.map((v, i) => (v - sum(X[i].map((x, j) => x * beta[j]))) ** 2));
}

/** The Box-Cox power of y on X by hand, at the 95% level. */
function boxCoxByHand(X: number[][], y: number[]) {
  const n = y.length;
  const logs = y.map(Math.log);
  const ll = (la: number) => -(n / 2) * Math.log(rss(X, y.map((v, i) => (la === 0 ? logs[i] : (v ** la - 1) / la))) / n) + (la - 1) * sum(logs);
  // The best of a grid by 0.01, then golden section between its neighbours.
  let g = -5;
  for (let la = -5; la <= 5; la += 0.01) if (ll(la) > ll(g)) g = la;
  let [a, b] = [g - 0.01, g + 0.01];
  const ratio = (Math.sqrt(5) - 1) / 2;
  while (b - a > 1e-12) {
    const c = b - ratio * (b - a);
    const d = a + ratio * (b - a);
    if (ll(c) > ll(d)) b = d;
    else a = c;
  }
  const lambda = (a + b) / 2;
  const top = ll(lambda);
  const cut = top - 1.959963984540054 ** 2 / 2;
  const cross = (inside: number, outside: number) => {
    let [lo, hi] = [inside, outside];
    for (let i = 0; i < 100; i++) {
      const mid = (lo + hi) / 2;
      if (ll(mid) >= cut) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  return { lambda, interval: [cross(lambda, -5), cross(lambda, 5)], none: 2 * (top - ll(1)), log: 2 * (top - ll(0)), ll, top };
}

/** R's numbers against those by hand; the P value of each likelihood ratio is that of χ²(1), whose root is a normal deviate. */
function expectByHand(bc: BoxCoxCheck | undefined, hand: ReturnType<typeof boxCoxByHand>) {
  expect(bc?.level).toBe(0.95);
  expect(bc?.lambda?.value).toBeCloseTo(hand.lambda, 7);
  expect(bc?.interval?.[0].value).toBeCloseTo(hand.interval[0], 7);
  expect(bc?.interval?.[1].value).toBeCloseTo(hand.interval[1], 7);
  expect(bc?.none?.statistic.value).toBeCloseTo(hand.none, 7);
  expect(bc?.log?.statistic.value).toBeCloseTo(hand.log, 7);
  expect(-normalQuantile((bc?.none?.p.value ?? NaN) / 2)).toBeCloseTo(Math.sqrt(hand.none), 5);
  expect(-normalQuantile((bc?.log?.p.value ?? NaN) / 2)).toBeCloseTo(Math.sqrt(hand.log), 5);
}

const read = readRegressionReply(BOXCOX_REPLY);
if (!read.ok) throw new Error(read.error);
const reply = read.reply;
const labels = { grow: 'Growth', line: 'Line', zero: 'Zero' };
const of = (id: string) => reply.results.find((g) => g.id === id);
const lineDesign = (x: readonly number[]) => x.map((v) => [1, v]);

describe('the Box-Cox power of Y of a linear regression', () => {
  it('is the power with the highest profile likelihood, with its interval and the tests of 1 and 0, as worked by hand', () => {
    for (const s of BOXCOX_SERIES.slice(0, 2)) expectByHand(of(s.id)?.diagnostics?.boxCox, boxCoxByHand(lineDesign(s.x), s.y));
  });

  it('suggests log Y for growth (its interval holds 0, not 1), nothing for a straight line, and is not made with a Y of 0', () => {
    expect(of('grow')?.diagnostics?.boxCox?.suggested).toBe(0);
    expect(of('line')?.diagnostics?.boxCox?.suggested).toBe(1);
    expect(of('zero')?.diagnostics?.boxCox).toEqual({ unavailable: 'a power of Y needs every Y above 0' });
  });

  it('is shown in the sheet with its interval, the two tests and the transformation suggested', () => {
    const rows = regressionSheet(reply, labels).rows;
    const row = (key: string) => rows.find((r) => r.key === key);
    expect(row('chk-bc')?.label).toBe('Box-Cox power of Y, λ (95% CI)');
    expect(row('chk-bc')?.cells).toEqual(['0.0234 [-0.164, 0.216]', '0.985 [0.881, 1.09]', '']);
    expect(row('chk-bc1')?.cells[0]).toBe('30.48');
    expect(row('chk-bc1-p')?.cells[0]).toBe('< 0.0001');
    expect(row('chk-bc0-p')?.cells[0]).toBe('0.7944');
    expect(row('chk-bcs')?.cells).toEqual(['log Y (λ = 0)', 'none (Y as it is)', '']);
  });

  it('is described in words, with its method, and a note says why a series has none', () => {
    const text = interpretationText(regressionInterpretation(reply, labels, 'Linear regression', 'X', false, 4, BOXCOX_SERIES.map((s) => ({ ...s, label: s.id, incomplete: 0 })) as never));
    expect(text).toContain('the best power of Y was λ = 0.02339 (95% CI -0.1639 to 0.216), and 1, Y as it is, lay outside the interval (λ = 1: χ²(1) = 30.48, p < .001): log Y (λ = 0) lay within it');
    expect(text).toContain('the Box-Cox method gave no reason to transform Y');
    expect(text).toContain('Box-Cox method');
    expect(text).toContain('MASS::boxcox');
    const zero = of('zero');
    if (!zero) throw new Error('no series');
    expect(regressionNotes(zero, labels, { xLabel: 'X' }).map((n) => n.text).join(' ')).toContain('the Box-Cox power of Y (a power of Y needs every Y above 0)');
  });

  it('is not shown for a result calculated before it existed', () => {
    const old = readRegressionReply(LM_CHECKS_REPLY);
    if (!old.ok) throw new Error(old.error);
    expect(regressionSheet(old.reply, {}).rows.some((r) => r.key.startsWith('chk-bc'))).toBe(false);
    expect(interpretationText(regressionInterpretation(old.reply, {}, 'Linear regression', 'X', false))).not.toContain('Box-Cox');
  });

  it('is in the R script of a line and of a polynomial, not in that of a line through the origin', () => {
    const series = BOXCOX_SERIES.slice(0, 1);
    const script = (options: object) => regressionRScript({ protocol: 1, procedure: 'lm', options: { level: 0.95, ...options }, input: { design: 'xy', series } } as never, labels, 'T', 'X');
    expect(script({})).toContain('boxcox_power(fit, 0.95)');
    expect(script({ degree: 2 })).toContain('boxcox_power(fit, level)');
    expect(script({ origin: true })).not.toContain('boxcox_power');
  });
});

describe('the Box-Cox power of Y of a multiple regression (stackloss, row 3 missing)', () => {
  const read = readMultipleReply(MULTIPLE_CHECKS_REPLY);
  if (!read.ok) throw new Error(read.error);
  const g = read.reply.results[0];
  if (!g.diagnostics) throw new Error('no checks');
  const withBoxCox = readMultipleReply({ ...(MULTIPLE_CHECKS_REPLY as object), results: [{ ...((MULTIPLE_CHECKS_REPLY as { results: object[] }).results[0]), diagnostics: { ...((MULTIPLE_CHECKS_REPLY as { results: Array<{ diagnostics: object }> }).results[0].diagnostics), boxCox: STACKLOSS_BOXCOX } }] });
  if (!withBoxCox.ok) throw new Error(withBoxCox.error);
  const air = [80, 80, 75, 62, 62, 62, 62, 62, 58, 58, 58, 58, 58, 58, 50, 50, 50, 50, 50, 56, 70];
  const water = [27, 27, 25, 24, 22, 23, 24, 24, 23, 18, 18, 17, 18, 19, 18, 18, 19, 19, 20, 20, 20];
  const acid = [89, 88, 90, 87, 87, 87, 93, 93, 87, 80, 89, 88, 82, 93, 89, 86, 72, 79, 80, 82, 91];
  const loss = [42, 37, 37, 28, 18, 18, 19, 20, 15, 14, 14, 13, 11, 12, 8, 7, 8, 8, 9, 15, 15];
  const rows = air.map((_, i) => i).filter((i) => i !== 2);

  it('is the power of the profile likelihood on the three predictors, as worked by hand', () => {
    expectByHand(withBoxCox.reply.results[0].diagnostics?.boxCox, boxCoxByHand(rows.map((i) => [1, air[i], water[i], acid[i]]), rows.map((i) => loss[i])));
  });

  it('is shown in the sheet and in words, suggesting the square root', () => {
    const names = { 'stack.loss': 'Loss', 'Air.Flow': 'Air', 'Water.Temp': 'Water', 'Acid.Conc.': 'Acid' };
    const sheet = multipleSheet(withBoxCox.reply, names);
    expect(sheet.rows.find((r) => r.key === 'chk-bcs')?.cells.some((c) => c === '√Y (λ = 0.5)')).toBe(true);
    const text = interpretationText(multipleInterpretation(withBoxCox.reply, names, 'Multiple regression', { averaged: false }));
    expect(text).toContain('√Y (λ = 0.5) lay within it');
    expect(text).toContain('Box-Cox method');
    expect(interpretationText(multipleInterpretation(read.reply, names, 'Multiple regression', { averaged: false }))).not.toContain('Box-Cox');
  });

  it('is in the R script', () => {
    const script = multipleRScript({ protocol: 1, procedure: 'multiple_lm', options: { level: 0.95, dependent: 'y', predictors: ['a'] }, input: { design: 'variables', variables: [{ id: 'y', values: [1, 2, 4] }, { id: 'a', values: [1, 2, 3] }] } }, {}, 'S');
    expect(script).toContain('boxcox_power(fit, 0.95)');
  });
});

describe('the profile likelihood of the Box-Cox power (contract 40)', () => {
  const r = readRegressionReply(GROW_PROFILE);
  if (!r.ok) throw new Error(r.error);
  const g = r.reply.results[0];
  const bc = g.diagnostics?.boxCox;
  const hand = boxCoxByHand(lineDesign(GROW.x), GROW.y);

  it('is the log-likelihood less its maximum on 81 powers around the interval, and the level that cuts it, as worked by hand', () => {
    const profile = bc?.profile;
    if (!profile || !bc?.lambda) throw new Error('no profile');
    expect(profile.lambda).toHaveLength(81);
    expect(profile.cut).toBeCloseTo(-(1.959963984540054 ** 2) / 2, 10);
    // From the lower end less the width of the interval to the upper end plus it (at least ±0.5 about λ, within ±5), in equal steps.
    const [a, b] = hand.interval;
    const from = Math.max(-5, Math.min(a - (b - a), hand.lambda - 0.5));
    const to = Math.min(5, Math.max(b + (b - a), hand.lambda + 0.5));
    expect(profile.lambda[0]).toBeCloseTo(from, 7);
    expect(profile.lambda[80]).toBeCloseTo(to, 7);
    profile.lambda.forEach((la, i) => expect(profile.logLik[i]).toBeCloseTo(hand.ll(la) - hand.top, 7));
    expect(Math.max(...profile.logLik)).toBeLessThanOrEqual(0);
  });

  it('is drawn as a third panel of the plots of the residuals, and not for a fit to a power of Y', () => {
    const series = [{ id: 'grow', label: 'Growth', x: GROW.x, y: GROW.y, incomplete: 0 }];
    const fit = regressionPlotFits(r.reply, { grow: 'Growth' }, series).fits[0];
    expect(fit.boxCox).toMatchObject({ estimate: bc?.lambda?.value, level: 0.95, cut: bc?.profile?.cut });
    expect(fit.boxCox?.interval[0]).toBeCloseTo(hand.interval[0], 7);
    const svg = residualPlots([fit])?.svg ?? '';
    expect(svg).toContain('Power of Y, λ');
    expect(svg).toContain('Log-likelihood less its maximum');
    expect(svg).toMatch(/<polyline points="[^"]+"/);
    expect(svg).toContain('Box-Cox (right)');
    const withOut = residualPlots([{ ...fit, boxCox: undefined }]);
    expect(withOut?.svg).not.toContain('Power of Y');
    expect((residualPlots([fit])?.width ?? 0) > (withOut?.width ?? 0)).toBe(true);
    const log = readRegressionReply(LOG_GROW);
    if (!log.ok) throw new Error(log.error);
    expect(regressionPlotFits(log.reply, { grow: 'Growth' }, series).fits[0].boxCox).toBeUndefined();
  });
});
