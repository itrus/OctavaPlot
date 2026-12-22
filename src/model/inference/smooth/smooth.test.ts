import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setRegressionTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { smoothPlot } from '../../../chart/export/smoothPlot';
import { createExampleProject } from '../../defaults';
import { SMOOTH_BAD55, SMOOTH_FEW55, SMOOTH_LINE55, SMOOTH_WAVE55, SMOOTH_WEIGHTED55, WAVE55 } from '../__tests__/contract55Replies';
import { normalRegressionTest, regressionRequest } from '../regression';
import { readRegressionReply } from '../regressionReply';
import { regressionRScript } from '../rScript';
import { smoothNotes, smoothPlotFits, smoothTables } from './smoothText';

const readLm = (reply: unknown) => {
  const r = readRegressionReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { w: 'Wave', l: 'Line' };
const input = { series: [{ id: 'w', label: 'w', incomplete: 0, x: WAVE55.x, y: WAVE55.y }], empty: [] as string[], xLabel: 'X', pooled: false, refusal: null };

describe('the smooth trend read from R', () => {
  it('matches mgcv::gam(y ~ s(x, k = 10), method = "REML") run by hand on thirty points of a wave', () => {
    // R by hand: edf 6.534466, Ref.df 7.67049, F 71.76262, p 0 (underflow), adjusted R squared 0.949863, deviance explained 0.9611602, residual SD 0.96948, residual df 22.4655;
    // the curve at x = 1: 11.76781; at the 101st grid point (x = 15.5) the band is 7.337382 to 9.195655 (fit +- t(0.975, 22.4655) SE).
    const s = readLm(SMOOTH_WAVE55).results[0].smooth!;
    expect(s.k).toBe(10);
    expect(s.edf!.value).toBeCloseTo(6.534466, 5);
    expect(s.refDf!.value).toBeCloseTo(7.67049, 4);
    expect(s.statistic!.value).toBeCloseTo(71.76262, 4);
    expect(s.p!.value).toBeLessThan(1e-10);
    expect(s.rSquaredAdjusted!.value).toBeCloseTo(0.949863, 5);
    expect(s.devianceExplained!.value).toBeCloseTo(0.9611602, 6);
    expect(s.sigma!.value).toBeCloseTo(0.96948, 5);
    expect(s.df).toBe(22);
    expect(s.converged).toBe(true);
    expect(s.curve!.x).toHaveLength(201);
    expect(s.curve!.fit[0]).toBeCloseTo(11.76781, 4);
    expect(s.curve!.confLower[100]).toBeCloseTo(7.337382, 4);
    expect(s.curve!.confUpper[100]).toBeCloseTo(9.195655, 4);
    expect(s.points!.x).toHaveLength(30);
  });
  it('has about one effective degree of freedom for points on a line', () => {
    expect(readLm(SMOOTH_LINE55).results[0].smooth!.edf!.value).toBeCloseTo(1, 3);
  });
  it('says why too few points or a weighted fit have none, and refuses a smooth that is not true or false', () => {
    expect(readLm(SMOOTH_FEW55).results[0].smooth!.unavailable).toBe('a smooth trend needs at least 4 different x values');
    expect(readLm(SMOOTH_WEIGHTED55).results[0].smooth!.unavailable).toBe('a weighted fit is not offered with a smooth trend');
    expect(readRegressionReply(SMOOTH_BAD55).ok).toBe(false);
    expect(JSON.stringify(SMOOTH_BAD55)).toContain('options.smooth');
  });
});

describe('the table, the notes and the plot', () => {
  it('has a column for each series with the edf, the F test, the fit measures, and a note', () => {
    const t = smoothTables(readLm(SMOOTH_WAVE55).results, labels, 0.95, 4);
    expect(t).toHaveLength(1);
    expect(t[0].sheet.columns.map((c) => c.label)).toEqual(['Wave']);
    expect(t[0].sheet.rows[0].cells[0]).toBe('6.534');
    expect(t[0].sheet.rows[2].cells[0]).toBe('< 0.0001');
    expect(t[0].sheet.rows[3].cells[0]).toBe('Yes');
    expect(t[0].sheet.rows.find((r) => r.key === 'k')!.cells[0]).toBe('10');
    expect(t[0].note).toContain('REML');
    expect(t[0].note).not.toContain('straight line describes');
    const line = smoothTables(readLm(SMOOTH_LINE55).results.map((g) => ({ ...g, id: 'l' })), labels, 0.95)[0];
    expect(line.note).toContain('One trend has an effective degrees of freedom below 1.5');
    expect(smoothTables(readLm(SMOOTH_FEW55).results, labels, 0.95)).toEqual([]);
    expect(smoothNotes(readLm(SMOOTH_FEW55).results, labels)[0].text).toBe('No smooth trend: a smooth trend needs at least 4 different x values.');
  });
  it('draws the points, the curve and its band, with tooltips and a legend', () => {
    const fits = smoothPlotFits(readLm(SMOOTH_WAVE55).results, labels, 0.95);
    expect(fits).toHaveLength(1);
    const pic = smoothPlot(fits[0])!;
    expect(pic.svg).toContain('<polygon');
    expect(pic.svg).toContain('<polyline');
    expect(pic.svg.match(/<circle/g)).toHaveLength(30);
    expect(pic.svg).toContain('95% confidence band');
    expect(smoothPlot({ label: 'x', level: 0.95, x: [], y: [], curve: { x: [], fit: [], lower: [], upper: [] } })).toBeNull();
  });
});

describe('the settings', () => {
  it('are true, kept with any line or polynomial but not with weights, and go into the request', () => {
    expect(normalRegressionTest({ origin: false, smooth: true }).smooth).toBe(true);
    expect(normalRegressionTest({ origin: false, degree: 2, smooth: true }).smooth).toBe(true);
    expect(normalRegressionTest({ origin: false, weighting: '1/x', smooth: true }).smooth).toBeUndefined();
    expect(regressionRequest(0.95, input, { origin: false, smooth: true })!.options).toMatchObject({ smooth: true });
    expect(regressionRequest(0.95, input, { origin: false })!.options).not.toHaveProperty('smooth');
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const a = setRegressionTest('r', { origin: false, smooth: true }, 0.95)(addAnalysis('r', 'xy', 'regression')(xy));
    expect(a.analyses?.find((x) => x.id === 'r')?.regression).toEqual({ origin: false, smooth: true });
    expect(setRegressionTest('r', { origin: false, smooth: true }, 0.95)(a)).toBe(a);
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'r')?.regression?.smooth).toBe(true);
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; regression: { smooth: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'r')!.regression.smooth = 'yes';
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/smooth could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'r')?.regression?.smooth).toBeUndefined();
  });
});

describe('the R script', () => {
  it('has the gam smooth and its band in base R and mgcv, for a line, a power of Y and a polynomial', () => {
    const s = (test: object) => regressionRScript(regressionRequest(0.95, input, { origin: false, ...test })!, { w: 'A' }, 'T', 'X');
    expect(s({ smooth: true })).toContain('mgcv::gam(y ~ s(x, k = k), data = d, method = "REML")');
    expect(s({ smooth: true, power: 0.5 })).toContain('data = sd_');
    expect(s({ smooth: true, degree: 2 })).toContain('mgcv::gam');
    expect(s({ smooth: true })).not.toMatch(/library\((?!lmtest)/);
    expect(s({})).not.toContain('mgcv');
  });
});
