import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../defaults';
import type { Project } from '../../types';
import { addAnalysis, addDataTable, setRegressionTest } from '../../../state/commands';
import { parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { GAM70, K6_70, LINE70, LINE_GAM70, LOESS70, WAVE70 } from '../__tests__/trendReplies';
import { normalRegressionTest, regressionRequest } from '../regression';
import { readRegressionReply } from '../regressionReply';
import { regressionRScript } from '../rScript';
import { parseSmoothText, smoothSettings } from '../regressionSettings';
import { smoothNotes, smoothPlotFits, smoothTables } from './smoothText';

/**
 * The choices of the smooth trend (contract 70): k of the spline, loess with a span, and the F test of the spline against a straight line. The reference numbers
 * come from R 4.6.0 run on the same points: loess(y ~ x, span = 0.5, degree = 2) and predict(se = TRUE) for loess, and anova(gam(y ~ x), gam(y ~ s(x, k)), test = "F") for the test.
 */

const read = (reply: unknown) => {
  const r = readRegressionReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { w: 'Wave' };
const wave = { id: 'w', label: 'w', incomplete: 0, x: WAVE70.x, y: WAVE70.y };
const input = { series: [wave], empty: [] as string[], xLabel: 'X', pooled: false, refusal: null };

describe('the F test of the spline against a straight line', () => {
  const s = read(GAM70).results[0].smooth!;
  const t = s.linearTest!;
  it('is the anova.gam test: F = (RSS line - RSS smooth) / df1 / the scale of the smooth', () => {
    if (t.unavailable !== undefined) throw new Error('no test');
    expect(t.sumSqLine.value).toBeCloseTo(313.550534, 5);
    expect(t.sumSqSmooth.value).toBeCloseTo(21.115163, 5);
    expect(t.statistic.value).toBeCloseTo(((t.sumSqLine.value - t.sumSqSmooth.value) / t.df1.value) / s.sigma!.value ** 2, 6);
    expect(t.p.value).toBeLessThan(1e-9);
  });
  it('has k = 6 numbers of R: F 82.51295 on 4.019252 df, with a warning that k may be too small', () => {
    const k6 = read(K6_70).results[0].smooth!;
    const k = k6.linearTest!;
    if (k.unavailable !== undefined) throw new Error('no test');
    expect(k6.k).toBe(6);
    expect(k.statistic.value).toBeCloseTo(82.51295, 4);
    expect(k.df1.value).toBeCloseTo(4.019252, 5);
    expect(k.p.value).toBeCloseTo(1.128026e-13, 18);
    expect(k6.edf!.value).toBeCloseTo(4.81107, 5);
    expect(k6.kLimited).toBe(true);
    expect(smoothNotes([{ id: 'w', smooth: k6 }], labels).map((n) => n.text).join(' ')).toContain('a larger k may be needed');
  });
  it('is not made for points that lie on a straight line: the smooth is a line', () => {
    const line = read(LINE_GAM70).results[0].smooth!;
    expect(line.edf!.value).toBeCloseTo(1, 3);
    expect(line.linearTest?.unavailable).toContain('already a straight line');
    const table = smoothTables([{ id: 'w', smooth: line }], labels, 0.95)[0].sheet;
    expect(table.rows.find((r) => r.key === 'lp')?.cells).toEqual(['NA']);
    expect(table.rows.find((r) => r.key === 'bent')?.cells).toEqual(['a straight line']);
    expect(smoothNotes([{ id: 'w', smooth: line }], labels).map((n) => n.text)).toContain('No test against a straight line: the smooth is already a straight line (effective degrees of freedom about 1), so there is no bend to test.');
    expect(LINE70.x).toHaveLength(20);
  });
  it('is a row of the table, with the verdict', () => {
    const table = smoothTables([{ id: 'w', smooth: s }], labels, 0.95)[0].sheet;
    expect(table.rows.find((r) => r.key === 'lf')?.cells[0]).toMatch(/^45\.83 \(6\.789, 21\.21\)$/);
    expect(table.rows.find((r) => r.key === 'bent')?.cells).toEqual(['Yes']);
  });
});

describe('loess', () => {
  const s = read(LOESS70).results[0].smooth!;
  it('has the numbers of loess(y ~ x, span = 0.5, degree = 2) and predict(se = TRUE)', () => {
    expect(s.method).toBe('loess');
    expect(s.span).toBe(0.5);
    expect(s.edf!.value).toBeCloseTo(7.096415, 5);
    expect(s.enp!.value).toBeCloseTo(6.426177, 5);
    expect(s.sigma!.value).toBeCloseTo(0.9744564, 6);
    expect(s.df).toBeCloseTo(22.601, 3);
    expect(s.curve!.fit[0]).toBeCloseTo(11.47722, 4);
    expect(s.curve!.fit[100]).toBeCloseTo(8.307063, 5);
    expect(s.curve!.confLower[100]).toBeCloseTo(7.417945, 4);
    expect(s.curve!.confUpper[100]).toBeCloseTo(2 * 8.307063 - 7.417945, 4);
    expect(s.statistic).toBeUndefined();
  });
  it('is a table without a test, and a plot of the curve with its band', () => {
    const t = smoothTables([{ id: 'w', smooth: s }], labels, 0.95)[0];
    expect(t.sheet.corner).toBe('Smooth trend (loess)');
    expect(t.sheet.rows.map((r) => r.key)).toEqual(['edf', 'enp', 'r2', 'sigma', 'span']);
    expect(t.note).toContain('nearest 50% of the points');
    expect(t.note).toContain('There is no test');
    expect(smoothPlotFits([{ id: 'w', smooth: s }], labels, 0.95)).toHaveLength(1);
  });
});

describe('the settings', () => {
  it('keep only what is not the default, and only with a smooth trend', () => {
    expect(smoothSettings({ smooth: true, smoothK: 10 })).toEqual({});
    expect(smoothSettings({ smooth: true, smoothK: 6 })).toEqual({ smoothK: 6 });
    expect(smoothSettings({ smooth: true, smoothK: 3 })).toEqual({});
    expect(smoothSettings({ smooth: true, smoothMethod: 'loess', smoothSpan: 0.5, smoothK: 6 })).toEqual({ smoothMethod: 'loess', smoothSpan: 0.5 });
    expect(smoothSettings({ smooth: true, smoothMethod: 'loess', smoothSpan: 0.75 })).toEqual({ smoothMethod: 'loess' });
    expect(smoothSettings({ smoothK: 6 })).toEqual({});
    expect(normalRegressionTest({ origin: false, smooth: true, smoothK: 6 })).toEqual({ origin: false, smooth: true, smoothK: 6 });
    expect(normalRegressionTest({ origin: false, smoothK: 6 })).toEqual({ origin: false });
    expect(normalRegressionTest({ origin: false, smooth: true, weighting: '1/y', smoothK: 6 })).toEqual({ origin: false, weighting: '1/y' });
  });
  it('are typed as a whole number from 4 to 50 and a span from 0.1 to 1', () => {
    expect(parseSmoothText('12', 'k')).toEqual({ value: 12 });
    expect(parseSmoothText('3', 'k').error).toBeDefined();
    expect(parseSmoothText('5.5', 'k').error).toBeDefined();
    expect(parseSmoothText('', 'k').error).toBeDefined();
    expect(parseSmoothText('0.4', 'span')).toEqual({ value: 0.4 });
    expect(parseSmoothText('1.2', 'span').error).toBeDefined();
  });
  it('go into the request and the R script', () => {
    expect(regressionRequest(0.95, input, { origin: false, smooth: true, smoothK: 6 })?.options).toEqual({ level: 0.95, smooth: true, smoothK: 6 });
    const loess = regressionRequest(0.95, input, { origin: false, smooth: true, smoothMethod: 'loess', smoothSpan: 0.5 })!;
    expect(loess.options).toEqual({ level: 0.95, smooth: true, smoothMethod: 'loess', smoothSpan: 0.5 });
    const script = regressionRScript(loess, { w: 'Wave' }, 'T', 'X');
    expect(script).toContain('sm <- loess(y ~ x, data = d, span = 0.5, degree = 2, family = "gaussian")');
    expect(script).not.toContain('mgcv::gam');
    const spline = regressionRScript(regressionRequest(0.95, input, { origin: false, smooth: true, smoothK: 6 })!, { w: 'Wave' }, 'T', 'X');
    expect(spline).toContain('k <- min(6, length(unique(d$x)))');
    expect(spline).toContain('print(anova(mgcv::gam(y ~ x, data = d, method = "REML"), sm, test = "F"))');
  });
  it('are kept in the project, read back, and the unreadable ones are noted', () => {
    let p: Project = createEmptyProject();
    p = addDataTable('t', 'xy')(p);
    p = addAnalysis('a', 't', 'regression')(p);
    p = setRegressionTest('a', { origin: false, smooth: true, smoothMethod: 'loess', smoothSpan: 0.5 }, 0.95)(p);
    const back = parseProjectWithNotes(stringifyProject(p));
    expect(back.notes).toEqual([]);
    expect(back.project.analyses?.find((a) => a.id === 'a')?.regression).toMatchObject({ smooth: true, smoothMethod: 'loess', smoothSpan: 0.5 });
    const bad = JSON.parse(stringifyProject(p)) as { project: { analyses: Array<{ id: string; regression: Record<string, unknown> }> } };
    Object.assign(bad.project.analyses.find((a) => a.id === 'a')!.regression, { smoothMethod: 'lowess', smoothSpan: 7, smoothK: 3 });
    const read = parseProjectWithNotes(JSON.stringify(bad));
    expect(read.notes.join(' ')).toContain('smoothMethod could not be read');
    expect(read.notes.join(' ')).toContain('smoothSpan could not be read');
    expect(read.notes.join(' ')).toContain('smoothK could not be read');
    expect(read.project.analyses?.find((a) => a.id === 'a')?.regression?.smoothMethod).toBeUndefined();
  });
});
