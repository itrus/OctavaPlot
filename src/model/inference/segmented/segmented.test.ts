import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setRegressionTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { segmentedPlot } from '../../../chart/export/segmentedPlot';
import { createExampleProject } from '../../defaults';
import { BENT56, SEGMENTED_BAD56, SEGMENTED_BENT56, SEGMENTED_FEW56, SEGMENTED_LINE56, SEGMENTED_WEIGHTED56 } from '../__tests__/contract56Replies';
import { normalRegressionTest, regressionRequest } from '../regression';
import { readRegressionReply } from '../regressionReply';
import { regressionRScript } from '../rScript';
import { segmentedNotes, segmentedPlotFits, segmentedTables } from './segmentedText';

const readLm = (reply: unknown) => {
  const r = readRegressionReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { b: 'Bent', l: 'Line' };
const input = { series: [{ id: 'b', label: 'b', incomplete: 0, x: BENT56.x, y: BENT56.y }], empty: [] as string[], xLabel: 'X', pooled: false, refusal: null };

describe('the segmented regression read from R', () => {
  it('matches nls by hand on twenty-four points on two lines', () => {
    // R by hand (a profile over the breakpoint, then nls): psi 10.8217882 (SE 0.38976591), b0 1.0333355 (0.15864246), b1 1.0012116 (0.02556755), b2 -0.5023107 (0.02984553),
    // residual sum of squares 1.078604 on 20 df, F against one straight line 158.2915 on 2 and 20 df.
    const s = readLm(SEGMENTED_BENT56).results[0].segmented!;
    expect(s.breakpoint!.estimate.value).toBeCloseTo(10.8217882, 5);
    expect(s.breakpoint!.se.value).toBeCloseTo(0.38976591, 6);
    expect(s.breakpoint!.seMethod).toBe('nls');
    expect(s.breakpoint!.intervalMethod).toBe('profile');
    expect(s.breakpoint!.interval[0].value).toBeLessThan(s.breakpoint!.estimate.value);
    expect(s.breakpoint!.interval[1].value).toBeGreaterThan(s.breakpoint!.estimate.value);
    expect(s.breakpoint!.interval[0].value).toBeCloseTo(10.035, 2);
    expect(s.breakpoint!.interval[1].value).toBeCloseTo(11.622, 2);
    expect(s.breakpoint!.lowerAtEdge || s.breakpoint!.upperAtEdge).toBe(false);
    const c = Object.fromEntries(s.coefficients!.map((k) => [k.name, k]));
    expect(c['Intercept'].estimate.value).toBeCloseTo(1.0333355, 6);
    expect(c['Intercept'].se.value).toBeCloseTo(0.15864246, 6);
    expect(c['Slope before'].estimate.value).toBeCloseTo(1.0012116, 6);
    expect(c['Slope change'].estimate.value).toBeCloseTo(-0.5023107, 6);
    expect(c['Slope change'].se.value).toBeCloseTo(0.02984553, 6);
    expect(c['Slope after'].estimate.value).toBeCloseTo(0.4989008, 6);
    expect(s.df).toBe(20);
    expect(s.sumSq!.value).toBeCloseTo(1.078604, 5);
    expect(s.comparison!.statistic.value).toBeCloseTo(158.2915, 3);
    expect(s.comparison!.df1).toBe(2);
    expect(s.comparison!.df2).toBe(20);
    expect(s.curve!.x).toHaveLength(201);
    expect(s.points!.x).toHaveLength(24);
  });
  it('flags both ends of the interval at the edge for points on one straight line', () => {
    const b = readLm(SEGMENTED_LINE56).results[0].segmented!.breakpoint!;
    expect(b.lowerAtEdge).toBe(true);
    expect(b.upperAtEdge).toBe(true);
  });
  it('says why too few points or a weighted fit have none, and refuses a segmented that is not true or false', () => {
    expect(readLm(SEGMENTED_FEW56).results[0].segmented!.unavailable).toBe('a segmented regression needs at least 6 points and 4 different x values');
    expect(readLm(SEGMENTED_WEIGHTED56).results[0].segmented!.unavailable).toBe('a weighted fit is not offered with a segmented regression');
    expect(readRegressionReply(SEGMENTED_BAD56).ok).toBe(false);
    expect(JSON.stringify(SEGMENTED_BAD56)).toContain('options.segmented');
  });
});

describe('the table, the notes and the plot', () => {
  it('has a column for each series with the breakpoint, the slopes and the comparison with a line, and a note', () => {
    const t = segmentedTables(readLm(SEGMENTED_BENT56).results.map((g) => ({ ...g, id: 'b' })), labels, 0.95, 4);
    expect(t).toHaveLength(1);
    expect(t[0].sheet.columns.map((c) => c.label)).toEqual(['Bent']);
    expect(t[0].sheet.rows[0].cells[0]).toBe('10.82');
    expect(t[0].sheet.rows[2].cells[0]).toMatch(/^10\.0\d* to 11\.6\d*$/);
    expect(t[0].sheet.rows.find((r) => r.key === 'p')!.cells[0]).toBe('< 0.0001');
    expect(t[0].note).toContain('profile');
    expect(t[0].note).not.toContain('reaches the edge');
    const line = segmentedTables(readLm(SEGMENTED_LINE56).results.map((g) => ({ ...g, id: 'l' })), labels, 0.95)[0];
    expect(line.note).toContain('reaches the edge');
    expect(segmentedTables(readLm(SEGMENTED_FEW56).results, labels, 0.95)).toEqual([]);
    expect(segmentedNotes(readLm(SEGMENTED_FEW56).results, labels)[0].text).toBe('No segmented regression: a segmented regression needs at least 6 points and 4 different x values.');
  });
  it('draws the points, the two lines and the breakpoint with its interval, with tooltips and a legend', () => {
    const fits = segmentedPlotFits(readLm(SEGMENTED_BENT56).results.map((g) => ({ ...g, id: 'b' })), labels, 0.95);
    expect(fits).toHaveLength(1);
    const pic = segmentedPlot(fits[0])!;
    expect(pic.svg.match(/<polyline/g)).toHaveLength(2);
    expect(pic.svg.match(/<circle/g)).toHaveLength(24);
    expect(pic.svg).toContain('stroke-dasharray');
    expect(pic.svg).toContain('Breakpoint 10.82, 95% interval');
    expect(segmentedPlot({ ...fits[0], x: [], y: [] })).toBeNull();
  });
});

describe('the settings', () => {
  it('are true, kept with any line or polynomial but not with weights, and go into the request', () => {
    expect(normalRegressionTest({ origin: false, segmented: true }).segmented).toBe(true);
    expect(normalRegressionTest({ origin: false, degree: 2, segmented: true }).segmented).toBe(true);
    expect(normalRegressionTest({ origin: false, weighting: '1/x', segmented: true }).segmented).toBeUndefined();
    expect(regressionRequest(0.95, input, { origin: false, segmented: true })!.options).toMatchObject({ segmented: true });
    expect(regressionRequest(0.95, input, { origin: false })!.options).not.toHaveProperty('segmented');
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const a = setRegressionTest('r', { origin: false, segmented: true }, 0.95)(addAnalysis('r', 'xy', 'regression')(xy));
    expect(a.analyses?.find((x) => x.id === 'r')?.regression).toEqual({ origin: false, segmented: true });
    expect(setRegressionTest('r', { origin: false, segmented: true }, 0.95)(a)).toBe(a);
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'r')?.regression?.segmented).toBe(true);
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; regression: { segmented: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'r')!.regression.segmented = 'yes';
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/segmented could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'r')?.regression?.segmented).toBeUndefined();
  });
});

describe('the R script', () => {
  it('has the profile over the breakpoint and nls in base R, for a line, a power of Y and a polynomial', () => {
    const s = (test: object) => regressionRScript(regressionRequest(0.95, input, { origin: false, ...test })!, { b: 'A' }, 'T', 'X');
    expect(s({ segmented: true })).toContain('nls(y ~ b0 + b1 * x + b2 * pmax(0, x - psi)');
    expect(s({ segmented: true, power: 0.5 })).toContain('sg <- data.frame(x = d$x, y = series[[name]]$y)');
    expect(s({ segmented: true, degree: 2 })).toContain('optimize(sse_at');
    expect(s({ segmented: true })).not.toMatch(/library\((?!lmtest)/);
    expect(s({})).not.toContain('sse_at');
  });
});
