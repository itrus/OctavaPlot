import { describe, expect, it } from 'vitest';
import { createColumnTable, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { interpretationText } from '../methods';
import { nonlinearRScript } from '../rScript';
import { DEFAULT_NONLINEAR_TEST, nonlinearInput, nonlinearRequest, nonlinearTestOf } from './nonlinear';
import { nonlinearFitKey, resolveFit } from '../../options/fitOptions';
import { curveYValues, drawFit, runFit } from '../../../chart/xy/fitCurve';
import { readNonlinearReply } from './nonlinearReply';
import { nonlinearInterpretation, nonlinearNotes, nonlinearSheet } from './nonlinearText';

function table(columns: Array<Array<number | null>>): DataTable {
  const t = createXyTable('Dose', false, { kind: 'single' });
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}
const T = table([[0.1, 1, 10, 100, 1000], [5, 20, 55, 90, 98], [4, 15, 40, 85, 99]]);

describe('nonlinearInput and nonlinearRequest', () => {
  it('refuses what is not an XY table, in the words of the curve, and sends the pairs of each series', () => {
    expect(nonlinearInput(createColumnTable('C', true)).refusal).toMatch(/A nonlinear regression needs an XY table/);
    expect(nonlinearTestOf({})).toEqual(DEFAULT_NONLINEAR_TEST);
    const input = nonlinearInput(T);
    expect(input.refusal).toBeNull();
    const req = nonlinearRequest({ model: 'dr4', xScale: 'log10', ecx: 80 }, 0.9, input);
    expect(req).toMatchObject({ protocol: 1, procedure: 'nonlinear', options: { level: 0.9, model: 'dr4', xScale: 'log10', ecx: 80 }, input: { design: 'xy' } });
    expect(req?.input.series).toHaveLength(2);
    expect(req?.input.series[0].x).toEqual([0.1, 1, 10, 100, 1000]);
    expect(nonlinearRequest(DEFAULT_NONLINEAR_TEST, 0.95, nonlinearInput(createColumnTable('C', true)))).toBeNull();
  });

  it('sends the scale and the ECx only for a dose-response curve', () => {
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'log10', ecx: 80 }, 0.95, nonlinearInput(T))?.options).toEqual({ level: 0.95, model: 'hyperbola', xScale: 'conc' });
  });
});

const NUM = (v: number) => v;
const coef = (name: string, key: string, v: number) => ({ name, key, estimate: NUM(v), se: NUM(v / 10), statistic: NUM(10), p: NUM(0.001), interval: [NUM(v * 0.8), NUM(v * 1.2)] });
const series = (id: string, ec50: number, extra: object = {}) => ({
  id, n: 20, dropped: 0, df: 16, model: 'dr4', formula: 'y ~ x',
  fixed: [],
  coefficients: [coef('Bottom', 'bottom', 5), coef('Top', 'top', 100), coef('EC50', 'ec50', ec50), coef('HillSlope', 'hill', 1.2)],
  derived: [{ name: 'Span (Top - Bottom)', value: 95, interval: [93, 97], method: 'delta method' }, { name: 'EC80', value: ec50 * 3, interval: [ec50 * 2.5, ec50 * 3.5], method: 'delta method on the log scale, then 10 to the power' }],
  sumSq: 44, rSquared: 0.9986, adjustedRSquared: 0.9984, sigma: 1.6,
  curve: { x: [1, 2], fit: [1, 2], confLower: [1, 2], confUpper: [1, 2], predLower: [1, 2], predUpper: [1, 2], from: 1, to: 2 },
  warnings: [], output: 'nls output',
  ...extra,
});
const REPLY = (results: object[], comparison?: object) => ({
  status: 'ok', procedure: 'nonlinear', options: { level: 0.95, model: 'dr4', xScale: 'conc', ecx: 80 },
  results, ...(comparison ? { comparison } : {}), adjustment: null, errors: [],
  provenance: { protocol: 1, contract: 31, r: '4.6.0', packages: { stats: '4.6.0' } },
});
const CMP = { rows: [
  { parameter: 'Bottom', sumSqShared: 90, sumSqSeparate: 88, df1: 1, df2: 32, statistic: 0.7, p: 0.41 },
  { parameter: 'EC50', sumSqShared: 400, sumSqSeparate: 88, df1: 1, df2: 32, statistic: 461.5, p: 1.4e-20 },
  { parameter: 'All parameters (one curve for all the series)', sumSqShared: 900, sumSqSeparate: 88, df1: 4, df2: 32, statistic: 219.3, p: 9e-23 },
] };
const labels = { a: 'Drug A', b: 'Drug B' };
const input = { xLabel: 'Dose', pooled: true };

describe('the reply, its sheet and its words', () => {
  it('reads two series with the comparison, and shows coefficients, derived values and the F tests', () => {
    const read = readNonlinearReply(REPLY([series('a', 0.3), series('b', 1)], CMP));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.reply.comparison).toHaveLength(3);
    const sheet = nonlinearSheet(read.reply, labels, 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Drug A', 'Drug B', 'Comparison']);
    const cell = (key: string, col: number) => sheet.rows.find((r) => r.key === key)?.cells[col];
    expect(cell('c2', 0)).toBe('0.3');
    expect(cell('c2', 1)).toBe('1');
    expect(sheet.rows.find((r) => r.key === 'c2')?.label).toBe('EC50');
    expect(cell('d1', 1)).toBe('3');
    expect(cell('cmp1', 2)).toBe('461.5 (1, 32)');
    expect(cell('cmp1p', 2)).toBe('< 0.0001');
    expect(sheet.rows.find((r) => r.key === 'cmp2')?.label).toBe('One curve for all: F (df1, df2)');
    const words = interpretationText(nonlinearInterpretation(read.reply, labels, 'Nonlinear regression', input, 4));
    expect(words).toMatch(/Drug A: Bottom = 5/);
    expect(words).toMatch(/EC80 = 0\.9/);
    expect(words).toMatch(/The EC50 differed statistically significantly among the series/);
    expect(words).toMatch(/The Bottom did not differ statistically significantly/);
    expect(words).toMatch(/One curve did not fit all the series/);
    expect(words).toMatch(/extra sum-of-squares F test/);
  });

  it('has no comparison column for one series, and says why a series has no curve or what was left out', () => {
    const one = readNonlinearReply(REPLY([series('a', 0.3)]));
    expect(one.ok && nonlinearSheet(one.reply, labels).columns.map((c) => c.label)).toEqual(['Drug A']);
    const bad = readNonlinearReply(REPLY([series('a', 0.3, { dropped: 2 }), { id: 'b', n: 3, dropped: 0, unavailable: 'the curve has 4 parameters', unavailableCode: 'too_few_points', fixed: [], coefficients: [], derived: [], warnings: [], output: '' }]));
    expect(bad.ok).toBe(true);
    if (!bad.ok) return;
    expect(nonlinearNotes(bad.reply.results[0], labels, bad.reply).map((n) => n.text).join(' ')).toMatch(/2 points have an X of 0 or less/);
    expect(nonlinearNotes(bad.reply.results[1], labels, bad.reply).map((n) => n.text)).toEqual(['No curve: the curve has 4 parameters.']);
    expect(readNonlinearReply({ ...REPLY([series('a', 0.3)]), options: { level: 0.95, model: 'other', xScale: 'conc' } }).ok).toBe(false);
  });
});

describe('nonlinearRScript', () => {
  it('uses nls with the formula and starting values of the curve, and the F tests for two series', () => {
    const req = nonlinearRequest({ model: 'dr4', xScale: 'conc', ecx: 80 }, 0.95, nonlinearInput(T));
    const script = nonlinearRScript(req as NonNullable<typeof req>, { ...labels }, 'Dose', 'Dose');
    expect(script).toContain('nls(y ~ bottom + (top - bottom) / (1 + (ec50 / x)^hill)');
    expect(script).toContain('subset(d, x > 0)');
    expect(script).toContain('EC80');
    expect(script).toContain('extra sum-of-squares');
    expect(script).toContain('One curve for all the series');
    const log = nonlinearRequest({ model: 'dr3', xScale: 'log10' }, 0.95, nonlinearInput(T));
    const s2 = nonlinearRScript(log as NonNullable<typeof log>, labels, 'Dose', '');
    expect(s2).toContain('10^((logec50 - x) * (if (cor(x, y) >= 0) 1 else -1))');
    expect(s2).toContain('10^est[["logec50"]]');
    const hyp = nonlinearRequest({ model: 'hyperbola', xScale: 'conc' }, 0.95, nonlinearInput(T));
    expect(nonlinearRScript(hyp as NonNullable<typeof hyp>, labels, 'Dose', '')).toContain('subset(d, x >= 0)');
  });
});

describe('the curve on a graph', () => {
  const analysis = { id: 'a', name: 'A', kind: 'nonlinear' as const, dataTableId: T.id, level: 0.95, nonlinear: { model: 'dr4' as const, xScale: 'conc' as const } };
  const chartFit = { analysisId: 'a', band: 'confidence' as const, extend: false, showParameters: false };
  /** A reply of the shape R gives: a sigmoid on a geometric grid, made by hand. */
  const reply = () => {
    const grid = Array.from({ length: 201 }, (_, i) => 0.1 * 10 ** ((4 * i) / 200));
    const fit = grid.map((x) => 4 + 96 / (1 + (3 / x) ** 1.2));
    const coefficient = (name: string, v: number) => ({ name, estimate: v, se: 1, statistic: 1, p: 0.5, interval: [v - 1, v + 1] });
    const results = ['s1', 's2'].map((id) => ({
      id, n: 5, dropped: 0, df: 1, model: 'dr4', fixed: [], derived: [], rSquared: 0.99, warnings: [], output: '',
      coefficients: [coefficient('Bottom', 4), coefficient('Top', 100), coefficient('EC50', 3), coefficient('Hill slope', 1.2)],
      curve: { x: grid, fit, confLower: fit.map((v) => v - 3), confUpper: fit.map((v) => v + 3), predLower: fit.map((v) => v - 6), predUpper: fit.map((v) => v + 6), from: 0.1, to: 1000 },
    }));
    return { status: 'ok', procedure: 'nonlinear', options: { level: 0.95, model: 'dr4', xScale: 'conc' }, results, comparison: { rows: [] }, errors: [], provenance: {} };
  };
  it('is kept for the graph only while it answers the table as it is, and is read as a curve with its own grid', () => {
    const key = nonlinearFitKey(analysis, T)!;
    const project = (k: string) => ({ analyses: [{ ...analysis, result: { key: k, reply: reply() } }], dataTables: [T] });
    const fit = resolveFit(chartFit, project(key), T.id);
    expect(fit).toMatchObject({ chosen: true, shape: 'curve', key });
    expect(fit.reply?.results[0].curve?.x).toHaveLength(201);
    expect(resolveFit(chartFit, project(key + ' '), T.id).reply).toBeNull();
    expect(nonlinearFitKey({ ...analysis, nonlinear: undefined } as never, T)).toBeNull();
  });
  it('is drawn through the points R evaluated it at, bending where a line would not', () => {
    const key = nonlinearFitKey(analysis, T)!;
    const fit = resolveFit(chartFit, { analyses: [{ ...analysis, result: { key, reply: reply() } }], dataTables: [T] }, T.id);
    const a = runFit(fit, 's1');
    expect(a).toMatchObject({ shape: 'curve', failure: null, xRange: [0.1, 1000] });
    expect(curveYValues(a)).toHaveLength(201);
    const linear = runFit({ ...fit, shape: 'line' }, 's1');
    expect(linear.shape).toBe('line');
    // Drawn on plain axes the path follows the grid: one point of the path for each point of the grid.
    const axis = { domain: [0, 1000], log: false } as never;
    const drawn = drawFit(a, fit, { xAxis: axis, yAxis: { domain: [0, 110] } as never, xScale: (v) => v, yScale: (v) => -v });
    expect(drawn.path.match(/L/g)).toHaveLength(200);
    expect(drawn.summary?.coefficients.map((c) => c.name)).toEqual(['Bottom', 'Top', 'EC50', 'Hill slope']);
    expect(drawn.bandPath).not.toBe('');
  });
});
