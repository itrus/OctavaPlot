import { describe, expect, it } from 'vitest';
import { createChart, createColumnTable, createSurvivalTable, createXyTable } from '../defaults';
import { chartsWithoutFit, resolveFit } from '../options/fitOptions';
import type { Analysis, DataTable, Project, ReplicateLayout } from '../types';
import { recordedReply } from '../../testing/lmFit';
import { regressionInput, regressionKey, regressionRequest } from './regression';
import { readRegressionReply } from './regressionReply';
import { regressionInterpretation, regressionNotes, regressionSheet } from './regressionText';
import { regressionRScript } from './rScript';

/** An XY table of the layout with the given columns of cells (null = empty), X first. */
function table(columns: Array<Array<number | null>>, layout: ReplicateLayout = { kind: 'single' }): DataTable {
  const t = createXyTable('T', false, layout);
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}

const T = table([[1, 2, 3, 4, 5], [2, 4, 6, 8, 10.5], []]);

describe('regressionInput', () => {
  it('refuses a table that is not an XY table, one of means and spreads, one with a date X, and one without a pair, with the reason', () => {
    expect(regressionInput(createColumnTable('C', true)).refusal).toMatch(/needs an XY table/);
    expect(regressionInput(createSurvivalTable('S', true)).refusal).toMatch(/needs an XY table/);
    expect(regressionInput(createXyTable('S', false, { kind: 'summary', format: 'mean-sd-n' })).refusal).toMatch(/means and spreads/);
    expect(regressionInput({ ...T, groups: T.groups.map((g, i) => (i === 0 ? { ...g, time: { kind: 'date' as const, unit: 'd' as const } } : g)) }).refusal).toMatch(/dates or times/);
    expect(regressionInput(table([[1, 2, 3], []])).refusal).toMatch(/no pair/);
    expect(regressionInput(T).refusal).toBeNull();
  });

  it('takes the pairs of a series, sets aside a series with none, and pools replicates', () => {
    const input = regressionInput(T);
    expect(input.series.map((s) => [s.label, s.x, s.y])).toEqual([['Series A', [1, 2, 3, 4, 5], [2, 4, 6, 8, 10.5]]]);
    expect(input.empty).toEqual(['Series B']);
    expect(input.pooled).toBe(false);
    expect(regressionInput(table([[1, 2], [3, 4], [5, 6], [7, 8]], { kind: 'replicates', n: 3 })).pooled).toBe(true);
  });
});

describe('regressionRequest', () => {
  it('names the procedure lm, the level, and the pairs of each series by ID', () => {
    const request = regressionRequest(0.9, regressionInput(T));
    expect(request).toMatchObject({ protocol: 1, procedure: 'lm', options: { level: 0.9 }, input: { design: 'xy', series: [{ x: [1, 2, 3, 4, 5], y: [2, 4, 6, 8, 10.5] }] } });
    expect(Object.keys(request!.input.series[0]).sort()).toEqual(['id', 'x', 'y']);
  });
  it('is none for a table that is refused, and its key changes with the data and the level', () => {
    expect(regressionRequest(0.95, regressionInput(createColumnTable('C', true)))).toBeNull();
    expect(regressionKey(createColumnTable('C', true), 0.95)).toBeNull();
    const k = regressionKey(T, 0.95);
    expect(k).toBe(regressionKey(T, 0.95));
    expect(k).not.toBe(regressionKey(T, 0.9));
    expect(k).not.toBe(regressionKey(table([[1, 2, 3, 4, 5], [2, 4, 6, 8, 11], []]), 0.95));
  });
});

describe('readRegressionReply', () => {
  const reply = recordedReply(T);
  it('reads the coefficients, the analysis of variance table, the fit and the curve', () => {
    const read = readRegressionReply(reply);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const g = read.reply.results[0];
    expect(g.coefficients.map((c) => c.name)).toEqual(['Intercept', 'Slope']);
    expect(g.anova.map((a) => a.source)).toEqual(['x', 'Residuals']);
    expect(g.df).toBe(3);
    expect(g.curve?.x).toHaveLength(201);
    expect(read.reply.options.level).toBe(0.95);
  });
  it('reads a typed NA (the F of the residuals) as NaN, and says what in the reply it cannot read', () => {
    const results = (reply.results as Array<Record<string, unknown>>).map((g) => ({ ...g, anova: [(g.anova as unknown[])[0], { source: 'Residuals', df: 3, sumSq: 1, meanSq: 1, statistic: { special: 'NA', reason: 'not calculated' }, p: { special: 'NA', reason: 'not calculated' } }] }));
    const read = readRegressionReply({ ...reply, results });
    expect(read.ok && Number.isNaN(read.reply.results[0].anova[1].statistic.value)).toBe(true);
    const bad = readRegressionReply({ ...reply, results: [{ id: 'x', n: 5, coefficients: [{ name: 'Slope' }] }] });
    expect(bad.ok).toBe(false);
    expect(readRegressionReply({ ...reply, procedure: 'correlation' }).ok).toBe(false);
  });
  it('reads a series with no line, with the reason', () => {
    const read = readRegressionReply({ ...reply, status: 'partial', results: [{ id: 's', n: 2, unavailable: 'a line needs at least 3 points', unavailableCode: 'too_few_points' }] });
    expect(read.ok && read.reply.results[0]).toMatchObject({ unavailable: 'a line needs at least 3 points', unavailableCode: 'too_few_points', coefficients: [] });
  });
});

describe('the texts of a regression', () => {
  const read = readRegressionReply(recordedReply(T));
  if (!read.ok) throw new Error(read.error);
  const labels = { [read.reply.results[0].id]: 'Group A' };
  it('has a column for each series with the fit, the coefficients and the analysis of variance table', () => {
    const sheet = regressionSheet(read.reply, labels, 'four', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Group A']);
    const keys = sheet.rows.map((r) => r.key);
    for (const k of ['n', 'df', 'r2', 'adj', 'sigma', 'c0', 'c1', 'c1p', 'c1ci', 'a0', 'aF', 'aP', 'a1']) expect(keys).toContain(k);
    expect(sheet.rows.find((r) => r.key === 'n')?.cells).toEqual(['5']);
    expect(regressionSheet(read.reply, labels, 'none', 4).rows.map((r) => r.key)).not.toContain('c1s');
  });
  it('writes the interpretation of the slope and the fit, and the methods with R cited', () => {
    const text = regressionInterpretation(read.reply, labels, 'Linear regression', 'X', false, 4);
    expect(JSON.stringify(text.results)).toContain('Group A');
    expect(JSON.stringify(text.results)).toMatch(/slope = /);
    expect(JSON.stringify(text.methods)).toContain('lm');
    expect(text.references.join(' ')).toContain('R Core Team');
  });
  it('notes a series with no line', () => {
    const none = readRegressionReply({ status: 'failed', procedure: 'lm', options: { level: 0.95 }, results: [{ id: 's', n: 2, unavailable: 'a line needs at least 3 points' }], adjustment: null, errors: [], provenance: {} });
    expect(none.ok && regressionNotes(none.reply.results[0], { s: 'S' }, { xLabel: 'X' })[0].text).toBe('No line: a line needs at least 3 points.');
  });
});

describe('regressionRScript', () => {
  it('has the data, lm, its summary, the analysis of variance table and the bands, at the level', () => {
    const request = regressionRequest(0.9, regressionInput(T))!;
    const script = regressionRScript(request, { [request.input.series[0].id]: 'Group A' }, 'T', 'X');
    expect(script).toContain('"Group A" = data.frame(x = c(1, 2, 3, 4, 5), y = c(2, 4, 6, 8, 10.5))');
    for (const part of ['lm(y ~ x, data = d)', 'summary(fit)', 'anova(fit)', 'confint(fit, level = 0.9)', 'interval = "confidence", level = 0.9', 'interval = "prediction"']) expect(script).toContain(part);
  });
});

describe('resolveFit', () => {
  const analysis = (result?: Analysis['result']): Analysis => ({ id: 'a', name: 'A', kind: 'regression', dataTableId: T.id, level: 0.95, ...(result ? { result } : {}) });
  const project = (a: Analysis): Pick<Project, 'analyses' | 'dataTables'> => ({ analyses: [a], dataTables: [T] });
  const chartFit = { analysisId: 'a', band: 'confidence' as const, extend: false, showParameters: false };
  it('has the reply the analysis keeps when it answers the data as they are, and waits (no reply) when there is none or it is out of date', () => {
    const key = regressionKey(T, 0.95)!;
    expect(resolveFit(chartFit, project(analysis({ key, reply: recordedReply(T) })), T.id)).toMatchObject({ chosen: true, key });
    expect(resolveFit(chartFit, project(analysis({ key, reply: recordedReply(T) })), T.id).reply).not.toBeNull();
    expect(resolveFit(chartFit, project(analysis()), T.id)).toMatchObject({ chosen: true, reply: null });
    expect(resolveFit(chartFit, project(analysis({ key: key + ' ', reply: recordedReply(T) })), T.id).reply).toBeNull();
  });
  it('draws no line for an analysis that is not a regression of the graph table, or none chosen', () => {
    expect(resolveFit({ ...chartFit, analysisId: null }, project(analysis()), T.id).chosen).toBe(false);
    expect(resolveFit(chartFit, project(analysis()), 'other').chosen).toBe(false);
    expect(resolveFit(chartFit, project({ ...analysis(), kind: 'descriptive' }), T.id).chosen).toBe(false);
  });
});

describe('chartsWithoutFit', () => {
  const analysis = (result?: Analysis['result']): Analysis => ({ id: 'a', name: 'A', kind: 'regression', dataTableId: T.id, level: 0.95, ...(result ? { result } : {}) });
  const chart = { ...createChart(T.id, undefined, 'xyScatter'), fit: { analysisId: 'a', band: 'confidence' as const, extend: false, showParameters: false } };
  const project = (a: Analysis, t: DataTable = T): Pick<Project, 'analyses' | 'dataTables'> => ({ analyses: [a], dataTables: [t] });
  it('lists a graph whose line has no result that answers the data as they are, and not one that has it', () => {
    const key = regressionKey(T, 0.95)!;
    expect(chartsWithoutFit(project(analysis({ key, reply: recordedReply(T) })), [chart])).toEqual([]);
    expect(chartsWithoutFit(project(analysis()), [chart])).toEqual([chart]);
    // The data are edited after R answered: the stored reply is for the old values.
    const edited = table([[1, 2, 3, 4, 5], [2, 4, 6, 8, 99], []]);
    expect(chartsWithoutFit(project(analysis({ key, reply: recordedReply(T) }), { ...edited, id: T.id }), [chart])).toEqual([chart]);
  });
  it('does not list a graph with no line chosen, or one of a kind that draws none', () => {
    expect(chartsWithoutFit(project(analysis()), [{ ...chart, fit: { ...chart.fit, analysisId: null } }])).toEqual([]);
    expect(chartsWithoutFit(project(analysis()), [{ ...chart, type: 'xyOffset' }, { ...chart, type: 'xyVolcano' }])).toEqual([]);
  });
});
