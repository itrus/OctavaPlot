import { describe, expect, it } from 'vitest';
import { drawFit, runFit } from '../../chart/xy/fitCurve';
import { createXyTable } from '../defaults';
import { NO_FIT_SETTINGS } from '../options/fitOptions';
import type { Analysis, DataTable } from '../types';
import { LM_ORIGIN_REPLY } from './__tests__/rReplies';
import { DEFAULT_REGRESSION_TEST, regressionInput, regressionKey, regressionRequest, regressionTestOf } from './regression';
import { readRegressionReply } from './regressionReply';
import { regressionInterpretation, regressionSheet } from './regressionText';
import { regressionRScript } from './rScript';

/** The sample of the reply: x = 1 to 5, y = 2.1, 3.9, 6.2, 7.8, 10.1 (a line through the origin by hand: slope = sum(xy) / sum(x²) = 110.2 / 55 = 2.0036). */
function table(): DataTable {
  const t = createXyTable('T', false, { kind: 'single' });
  const columns = [[1, 2, 3, 4, 5], [2.1, 3.9, 6.2, 7.8, 10.1]];
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}
const input = regressionInput(table());
const labels = Object.fromEntries(input.series.map((s) => [s.id, s.label]));
const read = readRegressionReply(LM_ORIGIN_REPLY);
if (!read.ok) throw new Error(read.error);
const reply = read.reply;

describe('a linear regression through the origin: the request', () => {
  it('sends origin only when it is true, so that the request of a line with an intercept is what it was', () => {
    expect(regressionRequest(0.95, input)?.options).toEqual({ level: 0.95 });
    expect(regressionRequest(0.95, input, DEFAULT_REGRESSION_TEST)?.options).toEqual({ level: 0.95 });
    expect(regressionRequest(0.95, input, { origin: false })?.options).toEqual({ level: 0.95 });
    expect(regressionRequest(0.95, input, { origin: true })?.options).toEqual({ level: 0.95, origin: true });
  });

  it('tells the stored result of one line from the other: the key changes with the setting', () => {
    const t = table();
    expect(regressionKey(t, 0.95)).not.toBe(regressionKey(t, 0.95, { origin: true }));
    expect(regressionKey(t, 0.95, { origin: false })).toBe(regressionKey(t, 0.95));
  });

  it('reads the setting of an analysis: an intercept unless it was turned off', () => {
    const a: Pick<Analysis, 'regression'> = {};
    expect(regressionTestOf(a)).toEqual({ origin: false });
    expect(regressionTestOf({ regression: { origin: true } })).toEqual({ origin: true });
  });
});

describe('a linear regression through the origin: the reply of R', () => {
  it('is read with the slope alone, n - 1 degrees of freedom, and the origin in the options', () => {
    expect(reply.options).toEqual({ level: 0.95, origin: true });
    const g = reply.results[0];
    expect(g.coefficients.map((c) => c.name)).toEqual(['Slope']);
    expect(g.df).toBe(4);
    // Worked out by hand, apart from R: slope = 110.2 / 55, and its standard error sqrt(RSS / 4 / sum(x²)).
    expect(g.coefficients[0].estimate.value).toBeCloseTo(110.2 / 55, 12);
    expect(g.coefficients[0].se.value).toBeCloseTo(0.0222866375856932, 12);
    expect(g.rSquared?.value).toBeCloseTo(0.999505351829828, 12);
    // The line is drawn from the origin to the last point.
    expect(g.curve?.from).toBe(0);
    expect(g.curve?.to).toBe(5);
  });

  it('has no row for the intercept in the sheet, and says that R squared is about 0', () => {
    const sheet = regressionSheet(reply, labels);
    const names = sheet.rows.map((r) => r.label);
    expect(names).toContain('Slope');
    expect(names).not.toContain('Intercept');
    expect(names).toContain('R squared (about 0)');
    expect(names).toContain('Adjusted R squared (about 0)');
  });

  it('is described in the Interpretation as a line forced through the origin', () => {
    const text = JSON.stringify(regressionInterpretation(reply, labels, 'Linear regression', 'X', false));
    expect(text).toContain('forced through the origin');
    expect(text).toContain('about 0');
    expect(text).not.toContain('intercept =');
    expect(text).toContain('not comparable with it');
  });

  it('is drawn from the origin: the line has no intercept term, and the range drawn takes in 0', () => {
    const fit = { ...NO_FIT_SETTINGS, chosen: true, shape: 'line' as const, reply, key: 'k', band: 'confidence' as const, level: 0.95 };
    const run = runFit(fit, reply.results[0].id);
    expect(run.failure).toBeNull();
    expect(run.xRange).toEqual([0, 5]);
    const drawn = drawFit(run, fit, { xAxis: { scale: 'linear' } as never, yAxis: { scale: 'linear' } as never, xScale: (v) => v, yScale: (v) => -v });
    expect(drawn.failure).toBeNull();
  });
});

describe('a linear regression through the origin: the R script', () => {
  it('fits y ~ 0 + x and draws the grid from the origin', () => {
    const request = regressionRequest(0.95, input, { origin: true });
    if (!request) throw new Error('no request');
    const script = regressionRScript(request, labels, 'T', 'X');
    expect(script).toContain('lm(y ~ 0 + x, data = d)');
    expect(script).toContain('min(d$x, 0)');
    expect(script).toContain('fewer than 2 points');
    const plain = regressionRScript(regressionRequest(0.95, input)!, labels, 'T', 'X');
    expect(plain).toContain('lm(y ~ x, data = d)');
    expect(plain).not.toContain('0 + x');
  });
});
