import { describe, expect, it } from 'vitest';
import { parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { addAnalysis, addDataTable, setRegressionTest } from '../../../state/commands';
import { createEmptyProject } from '../../defaults';
import type { Project } from '../../types';
import { BAD80, CMP3_80, CMP4_80, ONE80, ORIGIN80, PLAIN80, SERIES_80 } from '../__tests__/lineComparisonReplies';
import { interpretationText } from '../methods';
import { normalRegressionTest, regressionRequest, type RegressionInput } from '../regression';
import { readRegressionReply } from '../regressionReply';
import { regressionInterpretation } from '../regressionText';
import { regressionRScript } from '../rScript';
import { lineComparisonNotes, lineComparisonTables } from './lineCompare';

const read = (reply: unknown) => {
  const r = readRegressionReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { a: 'Control', b: 'Drug', c: 'Other', d: 'Late' };
const value = (v: unknown) => (v as { value: number }).value;

/** The analysis of covariance written out here from the sums of squares of each series. */
function ancova(series: Array<{ x: number[]; y: number[] }>) {
  const st = series.map((s) => {
    const n = s.x.length, mx = s.x.reduce((p, q) => p + q, 0) / n, my = s.y.reduce((p, q) => p + q, 0) / n;
    let sxx = 0, sxy = 0, syy = 0;
    s.x.forEach((xv, i) => { sxx += (xv - mx) ** 2; sxy += (xv - mx) * (s.y[i] - my); syy += (s.y[i] - my) ** 2; });
    return { n, mx, my, sxx, sxy, syy };
  });
  const k = st.length, N = st.reduce((p, s) => p + s.n, 0);
  const sxx = st.reduce((p, s) => p + s.sxx, 0), sxy = st.reduce((p, s) => p + s.sxy, 0), syy = st.reduce((p, s) => p + s.syy, 0);
  const rssSep = st.reduce((p, s) => p + s.syy - s.sxy ** 2 / s.sxx, 0);
  const slope = sxy / sxx, rssPar = syy - slope * sxy;
  const X = st.reduce((p, s) => p + s.n * s.mx, 0) / N, Y = st.reduce((p, s) => p + s.n * s.my, 0) / N;
  let gxx = 0, gxy = 0, gyy = 0;
  st.forEach((s) => { gxx += s.sxx + s.n * (s.mx - X) ** 2; gxy += s.sxy + s.n * (s.mx - X) * (s.my - Y); gyy += s.syy + s.n * (s.my - Y) ** 2; });
  const rssOne = gyy - gxy ** 2 / gxx;
  const s2 = rssPar / (N - k - 1);
  const gaps = st.slice(1).map((s) => {
    const d = s.my - st[0].my - slope * (s.mx - st[0].mx);
    return { d, se: Math.sqrt(s2 * (1 / s.n + 1 / st[0].n + (s.mx - st[0].mx) ** 2 / sxx)) };
  });
  return {
    fSlopes: (rssPar - rssSep) / (k - 1) / (rssSep / (N - 2 * k)), fHeights: (rssOne - rssPar) / (k - 1) / (rssPar / (N - k - 1)),
    fCoincident: (rssOne - rssSep) / (2 * (k - 1)) / (rssSep / (N - 2 * k)), slope, slopeSe: Math.sqrt(s2 / sxx), gaps,
  };
}

describe('the comparison of the lines of the series', () => {
  it('matches the analysis of covariance written out here, and R, for three and for four series', () => {
    for (const [reply, take, r] of [
      [CMP3_80, 3, { fs: 132.725749351, fh: 138.7476769049, fc: 1049.5687986783, slope: 1.178968254, se: 0.0561425901, gaps: [4.9625, 1] }],
      [CMP4_80, 4, { fs: 95.8086403631, fh: 122.8755072156, fc: 781.4378299260, slope: 1.1209276018, se: 0.043694038, gaps: [4.9625, 1, -0.1695135747] }],
    ] as const) {
      const c = read(reply).lineComparison!;
      const mine = ancova(SERIES_80.slice(0, take));
      expect(value(c.slopes.statistic)).toBeCloseTo(mine.fSlopes, 8);
      expect(value(c.heights.statistic)).toBeCloseTo(mine.fHeights, 8);
      expect(value(c.coincident.statistic)).toBeCloseTo(mine.fCoincident, 8);
      expect(value(c.slopes.statistic)).toBeCloseTo(r.fs, 7);
      expect(value(c.heights.statistic)).toBeCloseTo(r.fh, 7);
      expect(value(c.coincident.statistic)).toBeCloseTo(r.fc, 6);
      expect(value(c.commonSlope.estimate)).toBeCloseTo(mine.slope, 9);
      expect(value(c.commonSlope.estimate)).toBeCloseTo(r.slope, 9);
      expect(value(c.commonSlope.se)).toBeCloseTo(r.se, 9);
      c.gaps.forEach((g, i) => {
        expect(value(g.estimate)).toBeCloseTo(mine.gaps[i].d, 9);
        expect(value(g.se)).toBeCloseTo(mine.gaps[i].se, 9);
        expect(value(g.estimate)).toBeCloseTo(r.gaps[i], 9);
      });
      expect([c.slopes.df1, c.slopes.df2]).toEqual(take === 3 ? [2, 18] : [3, 23]);
    }
  });

  it('is absent from a reply that did not ask, and says why it is unavailable', () => {
    expect(read(PLAIN80).lineComparison).toBeUndefined();
    const one = read(ONE80).lineComparison!;
    expect(one.unavailable).toMatch(/2 or more/);
    expect(lineComparisonTables(one, labels, 0.95)).toEqual([]);
    expect(lineComparisonNotes(one)[0].text).toMatch(/No comparison of the lines/);
    expect(read(ORIGIN80).lineComparison!.unavailable).toMatch(/origin/);
    expect(readRegressionReply(BAD80).ok).toBe(false);
  });

  it('writes a table, a note and the words of the interpretation', () => {
    const reply = read(CMP3_80);
    const [tab] = lineComparisonTables(reply.lineComparison, labels, 0.95);
    expect(tab.label).toBe('Comparison of lines');
    const rows = Object.fromEntries(tab.sheet.rows.map((row) => [row.key, row.cells[0]]));
    expect(rows.series).toBe('3');
    expect(rows.n).toBe('24');
    expect(rows.slopes).toMatch(/^132\.7 \(2, 18\)$/);
    expect(rows.gap0).toMatch(/^4\.96/);
    expect(tab.sheet.rows.find((row) => row.key === 'gap0')?.label).toContain('Drug from Control');
    expect(lineComparisonNotes(reply.lineComparison)[0].text).toMatch(/slopes differ/);
    const input = { xLabel: 'X', series: [], empty: [], pooled: false, refusal: null } as RegressionInput;
    const words = JSON.stringify(regressionInterpretation(reply, labels, 'Linear regression', input.xLabel, false));
    expect(words).toContain('Comparison of lines');
    expect(words).toContain('the slopes differ statistically significantly');
    expect(interpretationText(regressionInterpretation(reply, labels, 'Linear regression', 'X', false))).toContain('analysis of covariance');
  });

  it('is asked for only for a plain straight line, and goes into the request and the R script', () => {
    const input = { xLabel: 'X', series: SERIES_80.map((s) => ({ ...s, label: labels[s.id as 'a'], n: s.x.length })), empty: [], pooled: false, refusal: null } as unknown as RegressionInput;
    expect(regressionRequest(0.95, input, { origin: false })?.options).toEqual({ level: 0.95 });
    const asked = regressionRequest(0.95, input, { origin: false, compareLines: true })!;
    expect(asked.options).toEqual({ level: 0.95, compareLines: true });
    for (const other of [{ origin: true }, { degree: 2 }, { power: 0.5 }, { weighting: '1/y2' as const }]) {
      expect(normalRegressionTest({ origin: false, compareLines: true, ...other }).compareLines).toBeUndefined();
    }
    const script = regressionRScript(asked, labels, 'T', 'X');
    expect(script).toContain('anova(parallel, separate)');
    expect(script).toContain('anova(one, separate)');
    expect(regressionRScript(regressionRequest(0.95, input)!, labels, 'T', 'X')).not.toContain('parallel');
  });

  it('is kept in the file, and left out with a note when the line is not a plain one', () => {
    const base = (): Project => addAnalysis('reg', 'xy', 'regression')(addDataTable('xy', 'xy', { sample: true })(createEmptyProject()));
    const on = setRegressionTest('reg', { origin: false, compareLines: true }, 0.95)(base());
    expect(on.analyses?.find((a) => a.id === 'reg')).toMatchObject({ regression: { compareLines: true } });
    const back = parseProjectWithNotes(stringifyProject(on));
    expect(back.project.analyses?.find((a) => a.id === 'reg')).toMatchObject({ regression: { compareLines: true } });
    expect(back.notes).toEqual([]);
    const text = stringifyProject(on).replace('"compareLines": true', '"compareLines": true, "origin": true');
    const odd = parseProjectWithNotes(text);
    expect(odd.notes.join(' ')).toContain('compareLines was left out');
  });
});
