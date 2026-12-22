import { describe, expect, it } from 'vitest';
import { clipLine, comparisonPlot } from '../../../chart/export/comparisonPlot';
import { addAnalysis, addDataTable, setBlandTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { DEMING248, FALLING48, LINES48, LINES_FALLING48, LINES_PARTIAL48, LINES_TIES48, TIES48 } from '../__tests__/contract48Replies';
import { PAIRS47 } from '../__tests__/contract47Replies';
import { interpretationText } from '../methods';
import { blandRScript } from '../rScript';
import { blandInput, blandRequest, normalBlandTest, sameBlandTest } from './bland';
import { readBlandReply } from './blandReply';
import { blandInterpretation, blandNotes, blandSheet } from './blandText';

const read = (reply: unknown) => {
  const r = readBlandReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { s: 'B', ties: 'Ties', short: 'Short', falling: 'Falling' };

function pairsTable(): DataTable {
  const t = createXyTable('A', false, { kind: 'single' });
  const columns = [PAIRS47.x, PAIRS47.y];
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}

/** t(0.975, 8) and t(0.95, 8), and z = 1.959963984540054. */
const T8 = 2.306004135033371;
const T8_90 = 1.859548033273799;
const Z = 1.959963984540054;

/** Deming regression by the formulas, written out with sums and without the code of the server. */
function demingFit(x: number[], y: number[], delta: number): { intercept: number; slope: number } {
  const n = x.length;
  const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
    sxy += (x[i] - mx) * (y[i] - my);
  }
  sxx /= n - 1; syy /= n - 1; sxy /= n - 1;
  const d = syy - delta * sxx;
  const slope = (d + Math.sqrt(d * d + 4 * delta * sxy * sxy)) / (2 * sxy);
  return { slope, intercept: my - slope * mx };
}
function demingJackknife(x: number[], y: number[], delta: number) {
  const n = x.length;
  const loo = x.map((_, i) => demingFit(x.filter((__, k) => k !== i), y.filter((__, k) => k !== i), delta));
  const se = (pick: (f: { intercept: number; slope: number }) => number) => {
    const m = loo.reduce((s, f) => s + pick(f), 0) / n;
    return Math.sqrt(((n - 1) / n) * loo.reduce((s, f) => s + (pick(f) - m) ** 2, 0));
  };
  return { slopeSe: se((f) => f.slope), interceptSe: se((f) => f.intercept) };
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
/** Passing-Bablok regression by the published steps, with 1-based ranks. */
function passingBablok(x: number[], y: number[]) {
  const n = x.length;
  const all: number[] = [];
  let excluded = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (x[j] === x[i]) { excluded++; continue; }
    const s = (y[j] - y[i]) / (x[j] - x[i]);
    if (s !== -1) all.push(s);
  }
  all.sort((a, b) => a - b);
  const N = all.length, K = all.filter((s) => s < -1).length;
  const S = (k: number) => all[k - 1];
  const slope = N % 2 ? S((N + 1) / 2 + K) : (S(N / 2 + K) + S(N / 2 + K + 1)) / 2;
  const C = Z * Math.sqrt((n * (n - 1) * (2 * n + 5)) / 18);
  const m1 = Math.round((N - C) / 2), m2 = N - m1 + 1;
  const lo = S(m1 + K), hi = S(m2 + K);
  return { N, K, excluded, slope, lo, hi, intercept: median(y.map((v, i) => v - slope * x[i])), interceptLo: median(y.map((v, i) => v - hi * x[i])), interceptHi: median(y.map((v, i) => v - lo * x[i])) };
}

describe('the request', () => {
  it('has the lines only when they are asked for, and a bad setting is left out', () => {
    expect(normalBlandTest({ scale: 'difference', deming: 2, passingBablok: true })).toEqual({ scale: 'difference', deming: 2, passingBablok: true });
    expect(normalBlandTest({ scale: 'difference', deming: 0, passingBablok: false })).toEqual({ scale: 'difference' });
    expect(normalBlandTest({ scale: 'ratio', deming: Number.NaN })).toEqual({ scale: 'ratio' });
    expect(sameBlandTest({ scale: 'difference' }, { scale: 'difference', passingBablok: false })).toBe(true);
    expect(sameBlandTest({ scale: 'difference', deming: 1 }, { scale: 'difference' })).toBe(false);
    const input = blandInput(pairsTable());
    expect(blandRequest({ scale: 'difference' }, 0.95, input)?.options).toEqual({ level: 0.95, scale: 'difference' });
    expect(blandRequest({ scale: 'difference', deming: 2, passingBablok: true }, 0.9, input)?.options).toEqual({ level: 0.9, scale: 'difference', deming: 2, passingBablok: true });
  });
});

describe('the reply of R (contract 48) against the formulas worked by hand', () => {
  it('has the Deming slope and intercept of the closed form, with the jackknife standard errors and t intervals', () => {
    const g = read(LINES48).results[0];
    const h = demingFit(PAIRS47.x, PAIRS47.y, 1);
    const j = demingJackknife(PAIRS47.x, PAIRS47.y, 1);
    expect(g.deming?.errorRatio?.value).toBe(1);
    expect(g.deming?.slope?.value).toBeCloseTo(h.slope, 10);
    expect(g.deming?.intercept?.value).toBeCloseTo(h.intercept, 10);
    expect(g.deming?.slopeSe?.value).toBeCloseTo(j.slopeSe, 10);
    expect(g.deming?.interceptSe?.value).toBeCloseTo(j.interceptSe, 10);
    expect(g.deming?.df).toBe(8);
    expect(g.deming?.slopeInterval?.[0].value).toBeCloseTo(h.slope - T8 * j.slopeSe, 8);
    expect(g.deming?.slopeInterval?.[1].value).toBeCloseTo(h.slope + T8 * j.slopeSe, 8);
    expect(g.deming?.interceptInterval?.[0].value).toBeCloseTo(h.intercept - T8 * j.interceptSe, 8);
    // Orthogonal regression of nearly parallel data: a slope a little above that of the points' diagonal, and not the least-squares one.
    expect(h.slope).toBeCloseTo(1.11097468322122, 10);
  });

  it('uses the error ratio and the level it is given', () => {
    const r = read(DEMING248);
    expect(r.options).toMatchObject({ level: 0.9, deming: 2, passingBablok: false });
    const g = r.results[0];
    const h = demingFit(PAIRS47.x, PAIRS47.y, 2);
    const j = demingJackknife(PAIRS47.x, PAIRS47.y, 2);
    expect(g.passingBablok).toBeUndefined();
    expect(g.deming?.slope?.value).toBeCloseTo(h.slope, 10);
    expect(g.deming?.slope?.value).not.toBeCloseTo(demingFit(PAIRS47.x, PAIRS47.y, 1).slope, 5);
    expect(g.deming?.slopeInterval?.[1].value).toBeCloseTo(h.slope + T8_90 * j.slopeSe, 8);
  });

  it('has the Passing-Bablok slope, intercept and intervals of the published steps', () => {
    const g = read(LINES48).results[0];
    const h = passingBablok(PAIRS47.x, PAIRS47.y);
    expect(h.N).toBe(45);
    expect(g.passingBablok).toMatchObject({ slopes: 45, excluded: 0, shifted: 0 });
    expect(g.passingBablok?.slope?.value).toBeCloseTo(h.slope, 12);
    expect(g.passingBablok?.slopeInterval?.[0].value).toBeCloseTo(h.lo, 12);
    expect(g.passingBablok?.slopeInterval?.[1].value).toBeCloseTo(h.hi, 12);
    expect(g.passingBablok?.intercept?.value).toBeCloseTo(h.intercept, 12);
    expect(g.passingBablok?.interceptInterval?.[0].value).toBeCloseTo(h.interceptLo, 12);
    expect(g.passingBablok?.interceptInterval?.[1].value).toBeCloseTo(h.interceptHi, 12);
    expect(g.pairs).toEqual({ a: PAIRS47.x, b: PAIRS47.y });
    expect(read(LINES48).options).toMatchObject({ deming: 1, passingBablok: true });
  });

  it('leaves out the pairs of points that share their A value, and says so', () => {
    const g = read(LINES_TIES48).results[0];
    const h = passingBablok(TIES48.x, TIES48.y);
    expect(h.excluded).toBe(2);
    expect(g.passingBablok).toMatchObject({ excluded: 2, slopes: h.N, shifted: h.K });
    expect(g.passingBablok?.slope?.value).toBeCloseTo(h.slope, 12);
    expect(g.passingBablok?.slopeInterval?.[0].value).toBeCloseTo(h.lo, 12);
    expect(g.passingBablok?.slopeInterval?.[1].value).toBeCloseTo(h.hi, 12);
    expect(g.warnings.join(' ')).toMatch(/2 pairs of points share their A value/);
  });

  it('says why a line is not given: too few pairs, and falling slopes', () => {
    const r = read(LINES_PARTIAL48);
    expect(r.status).toBe('partial');
    expect(r.results[1].deming?.unavailable).toMatch(/3 or more pairs/);
    expect(r.results[1].passingBablok?.unavailable).toMatch(/3 or more pairs/);
    expect(blandNotes(r.results[1], labels).map((n) => n.text)).toEqual(expect.arrayContaining(['No Deming regression: Deming regression needs 3 or more pairs of values.']));
    const falling = read(LINES_FALLING48).results[0];
    expect(FALLING48.y[0]).toBeGreaterThan(FALLING48.y[5]);
    expect(falling.deming?.slope?.value).toBeCloseTo(demingFit(FALLING48.x, FALLING48.y, 1).slope, 10);
    expect(falling.deming?.slope?.value).toBeLessThan(0);
    expect(falling.passingBablok?.unavailable).toMatch(/most of the slopes are below -1/);
    expect(falling.passingBablok?.slope).toBeUndefined();
  });

  it('reads a reply without lines as before', () => {
    const g = read(LINES48).results[0];
    expect(g.bias?.value).toBeCloseTo(2.04, 12);
    expect(g.deming?.interceptInterval).toHaveLength(2);
  });
});

describe('the sheet and the words', () => {
  it('lays the lines under the agreement, a row for each only when asked for', () => {
    const sheet = blandSheet(read(LINES48), labels, 4);
    const row = (k: string) => sheet.rows.find((r) => r.key === k);
    expect(sheet.corner).toMatch(/^Comparison of two methods: Bland-Altman agreement/);
    expect(row('dem-slope')?.label).toBe('Deming regression: slope (error ratio 1)');
    expect(row('dem-slope')?.cells[0]).toBe('1.111');
    expect(row('dem-slope-1')?.cells[0]).toBe('no');
    expect(row('dem-intercept-0')?.cells[0]).toBe('yes');
    expect(row('pb-slope')?.cells[0]).toBe('1.111');
    expect(row('pb-slope-ci')?.cells[0]).toMatch(/^1\.075\d* to 1\.127/);
    expect(row('pb-slopes')?.cells[0]).toBe('45 (0)');
    const dem = blandSheet(read(DEMING248), labels, 4);
    expect(dem.rows.some((r) => r.key.startsWith('pb-'))).toBe(false);
    expect(dem.rows.find((r) => r.key === 'dem-slope')?.label).toContain('error ratio 2');
    const none = blandSheet(read(LINES_PARTIAL48), labels, 4);
    expect(none.rows.find((r) => r.key === 'dem-slope')?.cells[1]).toBe('');
    expect(none.rows.find((r) => r.key === 'pb-slopes')?.cells[1]).toBe('');
  });

  it('words each line with its test of 1 and of 0, and cites the methods', () => {
    const text = interpretationText(blandInterpretation(read(LINES48), labels, 'Bland-Altman agreement', { xLabel: 'Method A' }, 4));
    expect(text).toContain('Deming regression (error ratio 1): slope 1.111');
    expect(text).toContain('which excludes 1: the methods differ in proportion');
    expect(text).toContain('which holds 0: no constant difference was shown');
    expect(text).toContain('Passing-Bablok regression: slope 1.111');
    expect(text).toMatch(/Deming regression.*\[\d\]/s);
    expect(text).toContain('Deming WE. Statistical adjustment of data');
    expect(text).toContain('Passing H, Bablok W.');
    expect(text).toContain('leave-one-out jackknife');
    expect(text).toContain('The test of linearity (Cusum) is not given');
    const plain = interpretationText(blandInterpretation(read(LINES_FALLING48), labels, 'x', { xLabel: 'Method A' }, 4));
    expect(plain).toContain('No Passing-Bablok regression: most of the slopes are below -1');
  });
});

describe('blandRScript', () => {
  it('has the Deming and Passing-Bablok regressions in base R when they are asked for, and not otherwise', () => {
    const input = blandInput(pairsTable());
    const req = blandRequest({ scale: 'difference', deming: 2, passingBablok: true }, 0.95, input);
    if (!req) throw new Error('no request');
    const script = blandRScript(req, { [req.input.series[0].id]: 'B' }, 'T', 'A');
    expect(script).toContain('delta <- 2');
    expect(script).toContain('deming_fit <- function(a, b)');
    expect(script).toContain('loo <- t(sapply(seq_len(n)');
    expect(script).toContain('s <- sort(s[s != -1])');
    expect(script).toContain('comparison(d0$a, d0$b)');
    expect(script).not.toMatch(/library\(/);
    const plain = blandRequest({ scale: 'difference' }, 0.95, input);
    if (!plain) throw new Error('no request');
    const base = blandRScript(plain, { [plain.input.series[0].id]: 'B' }, 'T', 'A');
    expect(base).not.toContain('comparison');
    expect(base).not.toContain('delta');
  });
});

describe('the comparison plot', () => {
  it('clips a line to the square of the axes', () => {
    expect(clipLine(0, 1, 0, 10)).toEqual([[0, 0], [10, 10]]);
    expect(clipLine(2, 1, 0, 10)).toEqual([[0, 2], [8, 10]]);
    expect(clipLine(-3, 2, 0, 10)).toEqual([[1.5, 0], [6.5, 10]]);
    expect(clipLine(20, 0, 0, 10)).toBeNull();
    expect(clipLine(5, 0, 0, 10)).toEqual([[0, 5], [10, 5]]);
    expect(clipLine(20, 1, 0, 10)).toBeNull();
    expect(clipLine(Number.NaN, 1, 0, 10)).toBeNull();
  });

  it('draws the points, identity and each line with its equation, and the legend', () => {
    const g = read(LINES48).results[0];
    const line = (l: typeof g.deming) => ({ intercept: l!.intercept!.value, slope: l!.slope!.value });
    const picture = comparisonPlot({ label: 'B', a: g.pairs!.a, b: g.pairs!.b, deming: line(g.deming), passingBablok: line(g.passingBablok) });
    expect(picture?.svg).toContain('Identity (B = A)');
    expect(picture?.svg).toContain('Deming: B = -0.7344 + 1.111 A');
    expect(picture?.svg).toContain('Passing-Bablok: B = -0.8056 + 1.111 A');
    expect((picture?.svg.match(/<circle/g) ?? []).length).toBe(10);
    expect(picture?.svg).toContain('Method A');
    expect(comparisonPlot({ label: 'x', a: [], b: [] })).toBeNull();
    expect(comparisonPlot({ label: 'x', a: [1, 2, 3], b: [1, 2, 3] })?.svg).not.toContain('Deming');
  });
});

describe('the settings in a project', () => {
  it('are set in one step with the lines, survive a save, and bad ones are left out with a note', () => {
    const xy = addAnalysis('b', 'xy', 'bland')(addDataTable('xy', 'xy', { sample: true })(createExampleProject()));
    const set = setBlandTest('b', { scale: 'difference', deming: 2, passingBablok: true }, 0.9)(xy);
    expect(set.analyses?.find((a) => a.id === 'b')).toMatchObject({ bland: { scale: 'difference', deming: 2, passingBablok: true }, level: 0.9 });
    expect(setBlandTest('b', { scale: 'difference', deming: 2, passingBablok: true }, 0.9)(set)).toBe(set);
    expect(setBlandTest('b', { scale: 'difference', deming: 3, passingBablok: true }, 0.9)(set)).not.toBe(set);
    expect(parseProject(stringifyProject(set)).analyses?.find((a) => a.id === 'b')?.bland).toEqual({ scale: 'difference', deming: 2, passingBablok: true });
    const bad = stringifyProject(set).replace('"deming": 2', '"deming": -1').replace('"passingBablok": true', '"passingBablok": "yes"');
    const parsed = parseProjectWithNotes(bad);
    expect(parsed.project.analyses?.find((a) => a.id === 'b')?.bland).toEqual({ scale: 'difference' });
    expect(parsed.notes.join(' ')).toMatch(/deming had an invalid value/);
    expect(parsed.notes.join(' ')).toMatch(/passingBablok had an invalid value/);
  });
});
