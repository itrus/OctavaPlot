import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setRegressionTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { quantilePlot } from '../../../chart/export/quantilePlot';
import { createExampleProject } from '../../defaults';
import { QUANTILE54, QUANTILE_BAD54, QUANTILE_ORIGIN54, QUANTILE_POLY54, QUANTILE_WEIGHTED54, SPREAD54 } from '../__tests__/robustQuantileReplies';
import { normalRegressionTest, regressionRequest } from '../regression';
import { readRegressionReply } from '../regressionReply';
import { regressionRScript } from '../rScript';
import { normalQuantiles, parseQuantilesText, percentileLabel, quantilesToText } from './quantile';
import { quantileNotes, quantilePlotFits, quantileTables } from './quantileText';

const readLm = (reply: unknown) => {
  const r = readRegressionReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { s: 'Assay' };
const input = { series: [{ id: 's', label: 's', incomplete: 0, x: SPREAD54.x, y: SPREAD54.y }], empty: [] as string[], xLabel: 'X', pooled: false, refusal: null };

describe('the quantile lines read from R', () => {
  it('match quantreg::rq run by hand: the lines at the 10th, 50th and 90th percentiles, sorted, with the rank intervals', () => {
    // R by hand (quantreg 20 points, y ~ x): tau 0.1 0.5133333 + 1.586667 x; 0.5 0.2538462 + 1.846154 x; 0.9 -0.4785714 + 2.578571 x. nid SE of the slope 0.08079087, 0.2036184, 0.04160046.
    const q = readLm(QUANTILE54).results[0].quantile!;
    expect(q.lines!.map((l) => l.tau)).toEqual([0.1, 0.5, 0.9]);
    const slope = (i: number) => q.lines![i].coefficients![1];
    expect(slope(0).estimate.value).toBeCloseTo(1.586667, 5);
    expect(slope(1).estimate.value).toBeCloseTo(1.846154, 5);
    expect(slope(2).estimate.value).toBeCloseTo(2.578571, 5);
    expect(q.lines![0].coefficients![0].estimate.value).toBeCloseTo(0.5133333, 6);
    expect(slope(0).se.value).toBeCloseTo(0.0807909, 5);
    expect(slope(1).se.value).toBeCloseTo(0.2036184, 5);
    expect(slope(1).interval[0].value).toBeCloseTo(1.4890914, 5);
    expect(slope(1).interval[1].value).toBeCloseTo(2.7642793, 5);
    expect(q.lines![0].intervalMethod).toBe('rank');
    expect(q.lines![0].objective!.value).toBeCloseTo(9.166667, 5);
    expect(q.df).toBe(18);
    expect(q.points!.x).toHaveLength(20);
    // The spread grows with X: the slope rises with the percentile.
    expect(slope(2).estimate.value).toBeGreaterThan(slope(0).estimate.value);
  });
  it('has an unbounded rank interval read as infinite, and the nid interval through the origin', () => {
    const q = readLm(QUANTILE54).results[0].quantile!;
    expect(q.lines![0].coefficients![0].interval[0].value).toBe(-Infinity);
    expect(q.lines![2].coefficients![0].interval[1].value).toBe(Infinity);
    const o = readLm(QUANTILE_ORIGIN54).results[0].quantile!.lines![0];
    expect(o.coefficients).toHaveLength(1);
    expect(o.intervalMethod).toBe('nid');
    // R by hand: rq(y ~ 0 + x), slope 1.864286, nid SE 0.1588809, t(0.975, 19) = 2.093024.
    expect(o.coefficients![0].estimate.value).toBeCloseTo(1.864286, 5);
    expect(o.coefficients![0].interval[0].value).toBeCloseTo(1.864286 - 2.093024 * 0.1588809, 4);
  });
  it('says why a polynomial or a weighted fit has none, and refuses quantiles outside 0 to 1', () => {
    expect(readLm(QUANTILE_POLY54).results[0].quantile!.unavailable).toBe('a polynomial is not offered with a quantile regression');
    expect(readLm(QUANTILE_WEIGHTED54).results[0].quantile!.unavailable).toBe('a weighted fit is not offered with a quantile regression');
    expect(readRegressionReply(QUANTILE_BAD54).ok).toBe(false);
    expect(JSON.stringify(QUANTILE_BAD54)).toContain('options.quantiles');
  });
});

describe('the table, the notes and the plot', () => {
  it('has a row for each coefficient of each percentile, and a note on the intervals and the warnings', () => {
    const t = quantileTables(readLm(QUANTILE54).results, labels, 0.95, 4);
    expect(t).toHaveLength(1);
    expect(t[0].sheet.rows).toHaveLength(6);
    expect(t[0].sheet.rows[1].label).toBe('10th percentile: Slope');
    expect(t[0].sheet.rows[3].label).toBe('50th percentile (median): Slope');
    expect(t[0].sheet.rows[3].cells[0]).toBe('1.846');
    expect(t[0].sheet.rows[0].cells[4]).toBe('-∞ to 0.7521');
    expect(t[0].note).toContain('inversion of the rank test');
    expect(t[0].note).toContain('nonunique');
    expect(quantileTables(readLm(QUANTILE_POLY54).results, labels, 0.95)).toEqual([]);
    expect(quantileNotes(readLm(QUANTILE_POLY54).results, labels)[0].text).toBe('No quantile regression: a polynomial is not offered with a quantile regression.');
  });
  it('draws the points and a line for each percentile, with tooltips and a legend', () => {
    const fits = quantilePlotFits(readLm(QUANTILE54).results, labels);
    expect(fits).toHaveLength(1);
    expect(fits[0].lines.map((l) => l.tau)).toEqual([0.1, 0.5, 0.9]);
    const pic = quantilePlot(fits[0])!;
    expect(pic.svg).toContain('<svg');
    expect(pic.svg.match(/<circle/g)).toHaveLength(20);
    expect(pic.svg.match(/<line [^>]*stroke="#[0-9A-Fa-f]{6}" stroke-width="(2|3.5)"/g)!.length).toBeGreaterThanOrEqual(6);
    expect(pic.svg).toContain('50th percentile (median): Y = 0.2538 + 1.846 X');
    expect(quantilePlot({ label: 'x', x: [], y: [], lines: [] })).toBeNull();
  });
  it('names the percentiles', () => {
    expect([0.1, 0.5, 0.9, 0.01, 0.02, 0.03, 0.11, 0.25, 0.975].map(percentileLabel)).toEqual(['10th percentile', '50th percentile (median)', '90th percentile', '1st percentile', '2nd percentile', '3rd percentile', '11th percentile', '25th percentile', '97.5 percentile']);
  });
});

describe('the settings', () => {
  it('are quantiles above 0 and below 1, sorted, typed as percentiles', () => {
    expect(normalQuantiles([0.9, 0.1, 0.5, 0.5])).toEqual([0.1, 0.5, 0.9]);
    expect(normalQuantiles([0, 0.5])).toBeUndefined();
    expect(normalQuantiles([0.5, 1])).toBeUndefined();
    expect(normalQuantiles([])).toBeUndefined();
    expect(normalQuantiles(Array.from({ length: 10 }, (_, i) => (i + 1) / 11))).toBeUndefined();
    expect(parseQuantilesText('90 10; 50, 50')).toEqual({ values: [0.1, 0.5, 0.9] });
    expect(parseQuantilesText('2.5 97.5')).toEqual({ values: [0.025, 0.975] });
    expect(parseQuantilesText('').values).toEqual([]);
    expect(parseQuantilesText('abc').error).toBe('"abc" is not a number.');
    expect(parseQuantilesText('0 50').error).toContain('above 0 and below 100');
    expect(parseQuantilesText('100').error).toContain('above 0 and below 100');
    expect(quantilesToText([0.1, 0.5, 0.975])).toBe('10\n50\n97.5');
  });
  it('are kept only for a straight line with Y as it is and no weights, and go into the request', () => {
    expect(normalRegressionTest({ origin: false, quantiles: [0.9, 0.1] }).quantiles).toEqual([0.1, 0.9]);
    expect(normalRegressionTest({ origin: false, degree: 2, quantiles: [0.5] }).quantiles).toBeUndefined();
    expect(normalRegressionTest({ origin: false, power: 0.5, quantiles: [0.5] }).quantiles).toBeUndefined();
    expect(normalRegressionTest({ origin: false, weighting: '1/x', quantiles: [0.5] }).quantiles).toBeUndefined();
    expect(regressionRequest(0.95, input, { origin: false, quantiles: [0.1, 0.5] })!.options).toMatchObject({ quantiles: [0.1, 0.5] });
    expect(regressionRequest(0.95, input, { origin: false })!.options).not.toHaveProperty('quantiles');
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const a = setRegressionTest('r', { origin: false, quantiles: [0.1, 0.5, 0.9] }, 0.95)(addAnalysis('r', 'xy', 'regression')(xy));
    expect(a.analyses?.find((x) => x.id === 'r')?.regression).toEqual({ origin: false, quantiles: [0.1, 0.5, 0.9] });
    expect(setRegressionTest('r', { origin: false, quantiles: [0.1, 0.5, 0.9] }, 0.95)(a)).toBe(a);
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'r')?.regression?.quantiles).toEqual([0.1, 0.5, 0.9]);
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; regression: { quantiles: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'r')!.regression.quantiles = [0.5, 2];
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/quantiles could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'r')?.regression?.quantiles).toBeUndefined();
  });
});

describe('the R script', () => {
  it('has quantreg::rq at each quantile', () => {
    const script = regressionRScript(regressionRequest(0.95, input, { origin: false, quantiles: [0.1, 0.9] })!, { s: 'A' }, 'T', 'X');
    expect(script).toContain('for (tau in c(0.1, 0.9))');
    expect(script).toContain('quantreg::rq(y ~ x');
    expect(script).toContain('se = "rank"');
    expect(script).not.toMatch(/library\((?!lmtest)/);
    expect(regressionRScript(regressionRequest(0.95, input, { origin: true, quantiles: [0.5] })!, { s: 'A' }, 'T', 'X')).not.toContain('se = "rank"');
    expect(regressionRScript(regressionRequest(0.95, input, { origin: false })!, { s: 'A' }, 'T', 'X')).not.toContain('quantreg');
  });
});
