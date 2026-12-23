import { describe, expect, it } from 'vitest';
import { DR69, DR69_2, TWO_SERIES69 } from '../__tests__/curveFitReplies';
import { interpretationText } from '../methods';
import { nonlinearRequest } from './nonlinear';
import { readNonlinearReply } from './nonlinearReply';
import { nonlinearInterpretation, nonlinearSheet } from './nonlinearText';
import { nonlinearRScript } from '../rScript';

/**
 * The shared fit as a result (contract 69): the fit of two series with a parameter shared, the fit the extra sum-of-squares F test used, with its estimates.
 * The reference numbers are those of stats::nls(y ~ b[g] + (t[g] - b[g]) / (1 + (e[g] / x)^h), ...) with the Hill slope shared, and of the fit of one curve for
 * both series, run in R 4.6.0 on the same 32 points (nls stops at its own tolerance, so the estimates are compared to 4 decimals).
 */

const read = (reply: unknown) => {
  const r = readNonlinearReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const reply = read(TWO_SERIES69);
const row = (name: string) => reply.comparison.find((c) => c.parameter === name)!;

describe('the fit with the Hill slope shared', () => {
  const s = row('HillSlope').shared!;
  const by = (key: string, series?: string) => s.parameters.find((p) => p.key === key && p.series === series)!;

  it('has the sum of squares, the degrees of freedom and σ of the nls fit', () => {
    expect(s.sumSq.value).toBeCloseTo(51.58278661, 5);
    expect(s.df).toBe(25);
    expect(s.sigma.value).toBeCloseTo(Math.sqrt(51.58278661 / 25), 6);
    // The F test of the row is of this fit against the separate fits.
    const f = ((s.sumSq.value - row('HillSlope').sumSqSeparate!.value) / (s.df - row('HillSlope').df2!)) / (row('HillSlope').sumSqSeparate!.value / row('HillSlope').df2!);
    expect(f).toBeCloseTo(row('HillSlope').statistic!.value, 9);
  });

  it('has one value of the shared parameter and one for each series of the others', () => {
    expect(s.parameters.map((p) => `${p.key}${p.series ? `:${p.series}` : ''}`)).toEqual(['bottom:dr', 'bottom:d2', 'top:dr', 'top:d2', 'ec50:dr', 'ec50:d2', 'hill']);
    expect(by('hill').estimate.value).toBeCloseTo(1.479959075, 4);
    expect(by('hill').se.value).toBeCloseTo(0.04153203382, 5);
    expect(by('bottom', 'dr').estimate.value).toBeCloseTo(5.0917785, 4);
    expect(by('top', 'd2').estimate.value).toBeCloseTo(105.7324962, 4);
    expect(by('top', 'd2').se.value).toBeCloseTo(0.69691992, 5);
  });

  it('has the t interval on the residual df of that fit', () => {
    const h = by('hill');
    const t = 2.059539; // qt(0.975, 25)
    expect(h.interval[0].value).toBeCloseTo(h.estimate.value - t * h.se.value, 5);
    expect(h.interval[1].value).toBeCloseTo(h.estimate.value + t * h.se.value, 5);
  });
});

describe('the fit of one curve for all the series', () => {
  const s = reply.comparison[reply.comparison.length - 1].shared!;
  it('is the nls fit of the common curve: every parameter shared', () => {
    expect(s.parameters.every((p) => p.series === undefined)).toBe(true);
    expect(s.parameters.map((p) => p.key)).toEqual(['bottom', 'top', 'ec50', 'hill']);
    expect(s.sumSq.value).toBeCloseTo(463.0211893, 5);
    expect(s.df).toBe(28);
    expect(s.parameters[1].estimate.value).toBeCloseTo(100.4719436, 4);
    expect(s.parameters[1].se.value).toBeCloseTo(1.488917, 5);
    expect(s.parameters[3].estimate.value).toBeCloseTo(1.479957781, 4);
    expect(s.parameters[3].se.value).toBeCloseTo(0.1177100762, 5);
  });
});

describe('on the sheet and in the Interpretation', () => {
  const labels = { dr: 'A', d2: 'B' };
  it('has the shared parameter with its standard error and interval under each F test', () => {
    const sheet = nonlinearSheet(reply, labels);
    const hill = sheet.rows.find((r) => r.key === 'cmp3s0')!;
    expect(hill.label).toBe('Shared HillSlope: estimate (SE)');
    expect(hill.cells[hill.cells.length - 1]).toBe('1.48 (0.04153)');
    expect(sheet.rows.find((r) => r.key === 'cmp3s0ci')?.cells.at(-1)).toMatch(/^1\.\d+ to 1\.\d+$/);
    // One curve for all: the four common parameters.
    expect(sheet.rows.filter((r) => /^cmp4s\d(ci)?$/.test(r.key)).map((r) => r.label)).toEqual(['Shared Bottom: estimate (SE)', '95% CI', 'Shared Top: estimate (SE)', '95% CI', 'Shared EC50: estimate (SE)', '95% CI', 'Shared HillSlope: estimate (SE)', '95% CI']);
  });

  it('gives the common value of a parameter that the test did not reject, not of one it did', () => {
    const text = interpretationText(nonlinearInterpretation(reply, labels, 'Nonlinear regression', { xLabel: 'X', pooled: false }));
    expect(text).toContain('The common HillSlope was 1.48 (95% CI [1.394, 1.565]).');
    expect(text).toContain('The common EC50 was 0.5089');
    expect(text).not.toContain('The common Top was');
    expect(text).toContain('Each of these fits is a result of its own');
  });

  it('prints the coefficients of each shared fit in the R script', () => {
    const request = nonlinearRequest({ model: 'dr4', xScale: 'conc' }, 0.95, { xLabel: 'X', series: [{ ...DR69, label: 'A', incomplete: 0 }, { ...DR69_2, label: 'B', incomplete: 0 }], empty: [], pooled: false, refusal: null });
    const script = nonlinearRScript(request!, { dr: 'A', d2: 'B' }, 'T', 'X');
    expect(script).toContain('print(summary(sh)$coefficients)   # the fit with this parameter shared (contract 69)');
    expect(script).toContain('print(summary(sh)$coefficients)   # the common curve (contract 69)');
  });
});

describe('a reply from before contract 69', () => {
  it('has no shared fits, and the sheet and the text still work', () => {
    const old = JSON.parse(JSON.stringify(TWO_SERIES69)) as { comparison: { rows: Array<Record<string, unknown>> } };
    for (const r of old.comparison.rows) delete r.shared;
    const r = read(old);
    expect(r.comparison.every((c) => c.shared === undefined)).toBe(true);
    expect(nonlinearSheet(r, { dr: 'A', d2: 'B' }).rows.some((x) => x.key.includes('s0'))).toBe(false);
  });
});
