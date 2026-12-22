import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setNonlinearTest, setRegressionTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { DR4LOG49, DR4LOG_UNKNOWNS49, FLAT49, HYPERBOLA49, HYPERBOLA_UNKNOWNS49, LINE49, LINE_FLAT49, LINE_ORIGIN49, LINE_UNKNOWNS49, LINE_WEIGHTED49 } from '../__tests__/contract49Replies';
import { nonlinearInput, nonlinearRequest } from '../nonlinear/nonlinear';
import { readNonlinearReply } from '../nonlinear/nonlinearReply';
import { normalRegressionTest, regressionInput, regressionRequest } from '../regression';
import { readRegressionReply } from '../regressionReply';
import { nonlinearRScript, regressionRScript } from '../rScript';
import { MAX_UNKNOWNS, normalUnknowns, parseUnknownsText, unknownsToText } from './unknowns';
import { unknownsNotes, unknownsSheet, unknownsTables } from './unknownsText';

const readLm = (reply: unknown) => {
  const r = readRegressionReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const readNl = (reply: unknown) => {
  const r = readNonlinearReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { a: 'Assay', f: 'Flat', h: 'Binding', d: 'Dose' };

function xyTable(x: number[], y: number[]): DataTable {
  const t = createXyTable('Standards', false, { kind: 'single' });
  const columns = [x, y];
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}

/** The line by hand, and the X whose prediction interval holds y0 found by bisection on the interval itself (not by the quadratic of the server). */
function lineByHand(x: number[], y: number[], y0: number) {
  const n = x.length;
  const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  const sxx = x.reduce((s, v) => s + (v - mx) ** 2, 0);
  const b = x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) / sxx;
  const a = my - b * mx;
  const rss = x.reduce((s, v, i) => s + (y[i] - a - b * v) ** 2, 0);
  const s = Math.sqrt(rss / (n - 2));
  return { a, b, s, x0: (y0 - a) / b, mx, sxx, n };
}
/** Whether y0 lies in the 95% prediction interval of the line at x (t(0.975, 4) = 2.776445105197793). */
const T4 = 2.776445105197793;
const holds = (h: ReturnType<typeof lineByHand>, y0: number, x: number) => Math.abs(y0 - (h.a + h.b * x)) <= T4 * h.s * Math.sqrt(1 + 1 / h.n + (x - h.mx) ** 2 / h.sxx);
function bisect(h: ReturnType<typeof lineByHand>, y0: number, inside: number, outside: number) {
  let lo = inside, hi = outside;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (holds(h, y0, mid)) lo = mid; else hi = mid;
  }
  return lo;
}

describe('the values typed', () => {
  it('are numbers separated by spaces, semicolons or line breaks, with a comma as the decimal point or a trailing comma', () => {
    expect(parseUnknownsText('')).toEqual({ values: [] });
    expect(parseUnknownsText('5 8.5\n13;2,5')).toEqual({ values: [5, 8.5, 13, 2.5] });
    expect(parseUnknownsText('5, 8, 9,')).toEqual({ values: [5, 8, 9] });
    expect(parseUnknownsText('5 abc').error).toMatch(/"abc" is not a number/);
    expect(parseUnknownsText(Array(MAX_UNKNOWNS + 1).fill('1').join(' ')).error).toMatch(/At most 1000/);
    expect(unknownsToText([5, 8.5])).toBe('5\n8.5');
    expect(normalUnknowns([1, 2])).toEqual([1, 2]);
    expect(normalUnknowns([])).toBeUndefined();
    expect(normalUnknowns([1, Number.NaN])).toBeUndefined();
    expect(normalUnknowns('5')).toBeUndefined();
  });
});

describe('the requests', () => {
  it('carry the unknowns only where they can be read off: a straight line without weights, and a curve without weights', () => {
    const table = xyTable(LINE49.x, LINE49.y);
    const input = regressionInput(table);
    expect(regressionRequest(0.95, input, { origin: false, unknowns: [5, 8.5] })?.options).toEqual({ level: 0.95, unknowns: [5, 8.5] });
    expect(regressionRequest(0.95, input, { origin: false })?.options).toEqual({ level: 0.95 });
    expect(regressionRequest(0.95, input, { origin: false, degree: 2, unknowns: [5] })?.options).not.toHaveProperty('unknowns');
    expect(regressionRequest(0.95, input, { origin: false, power: 0.5, unknowns: [5] })?.options).not.toHaveProperty('unknowns');
    expect(regressionRequest(0.95, input, { origin: false, weighting: '1/x', unknowns: [5] })?.options).not.toHaveProperty('unknowns');
    expect(normalRegressionTest({ origin: true, unknowns: [5] })).toEqual({ origin: true, unknowns: [5] });
    const nl = nonlinearInput(xyTable(HYPERBOLA49.x, HYPERBOLA49.y));
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'conc', unknowns: [30] }, 0.95, nl)?.options).toMatchObject({ unknowns: [30] });
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'conc', unknowns: [30], weighting: '1/y' }, 0.95, nl)?.options).not.toHaveProperty('unknowns');
  });
});

describe('a straight line (contract 49) against the line and the prediction interval worked by hand', () => {
  it('gives the X of each Y and the X whose prediction interval holds it', () => {
    const r = readLm(LINE_UNKNOWNS49);
    const u = r.results[0].unknowns!;
    expect(r.status).toBe('ok');
    expect(u.df).toBe(4);
    for (const i of [0, 3]) {
      const v = u.values![i];
      const h = lineByHand(LINE49.x, LINE49.y, v.y);
      expect(v.status).toBe('within');
      expect(v.x!.value).toBeCloseTo(h.x0, 10);
      const lo = bisect(h, v.y, h.x0, h.x0 - 10), hi = bisect(h, v.y, h.x0, h.x0 + 10);
      expect(v.interval![0].value).toBeCloseTo(lo, 8);
      expect(v.interval![1].value).toBeCloseTo(hi, 8);
      expect(v.interval![0].value).toBeLessThan(v.x!.value);
      expect(v.interval![1].value).toBeGreaterThan(v.x!.value);
    }
  });

  it('marks a Y below or above the line over the standards and gives no X for it', () => {
    const u = readLm(LINE_UNKNOWNS49).results[0].unknowns!;
    expect(u.values!.map((v) => v.status)).toEqual(['within', 'below', 'above', 'within']);
    expect(Number.isNaN(u.values![1].x!.value)).toBe(true);
    expect(Number.isNaN(u.values![2].interval![0].value)).toBe(true);
    // The line at X 1 is 2.0 and at X 6 is 12.0: 1 is below and 13 above.
    const h = lineByHand(LINE49.x, LINE49.y, 0);
    expect(h.a + h.b * 1).toBeGreaterThan(1);
    expect(h.a + h.b * 6).toBeLessThan(13);
  });

  it('through the origin uses the line y = b x and its own prediction variance', () => {
    const v = readLm(LINE_ORIGIN49).results[0].unknowns!.values![0];
    const b = LINE49.x.reduce((s, x, i) => s + x * LINE49.y[i], 0) / LINE49.x.reduce((s, x) => s + x * x, 0);
    expect(v.x!.value).toBeCloseTo(5 / b, 10);
    const rss = LINE49.x.reduce((s, x, i) => s + (LINE49.y[i] - b * x) ** 2, 0);
    const s = Math.sqrt(rss / 5), sxx = LINE49.x.reduce((t, x) => t + x * x, 0);
    const t5 = 2.570581835636314;
    const inside = (x: number) => Math.abs(5 - b * x) <= t5 * s * Math.sqrt(1 + (x * x) / sxx);
    let lo = v.x!.value, out = lo - 10;
    for (let i = 0; i < 200; i++) { const m = (lo + out) / 2; if (inside(m)) lo = m; else out = m; }
    expect(v.interval![0].value).toBeCloseTo(lo, 8);
  });

  it('has no interval when the line is too flat, and says why when it is weighted', () => {
    const flat = readLm(LINE_FLAT49).results[0].unknowns!.values![0];
    expect(flat.flat).toBe(true);
    expect(flat.x!.value).toBeCloseTo(3, 10);
    expect(Number.isNaN(flat.interval![0].value)).toBe(true);
    expect(Number.isNaN(flat.interval![1].value)).toBe(true);
    expect(FLAT49.y.length).toBe(5);
    const w = readLm(LINE_WEIGHTED49).results[0];
    expect(w.unknowns?.unavailable).toMatch(/weighted fit has no prediction variance/);
    expect(unknownsNotes(readLm(LINE_WEIGHTED49).results, labels)[0].text).toBe('No unknowns: a weighted fit has no prediction variance at an unmeasured X.');
  });
});

describe('a curve (contract 49) against the delta method worked by hand', () => {
  it('reads the hyperbola back: the curve at X is Y, and the interval is that of R run by hand', () => {
    const r = readNl(HYPERBOLA_UNKNOWNS49);
    const g = r.results[0];
    const bmax = g.coefficients.find((c) => c.name === 'Bmax (Vmax)')!.estimate.value, kd = g.coefficients.find((c) => c.name === 'Kd (Km)')!.estimate.value;
    const v = g.unknowns!.values![0];
    expect(bmax).toBeCloseTo(74.89222, 4);
    expect(bmax * v.x!.value / (kd + v.x!.value)).toBeCloseTo(30, 9);
    // R run by hand (nls, the covariance of the estimates, dx/dKd = y/(B - y), dx/dB = -Kd y/(B - y)^2, dx/dy = Kd B/(B - y)^2, plus sigma^2): 2.04789542721, SE 0.250793285291, t(0.975, 5) = 2.570581835636.
    expect(v.x!.value).toBeCloseTo(2.04789542721, 5);
    expect(v.se!.value).toBeCloseTo(0.250793285291, 5);
    expect(v.interval![0].value).toBeCloseTo(1.40321076355, 5);
    expect(v.interval![1].value).toBeCloseTo(2.69258009088, 5);
    expect(g.unknowns!.values!.map((u) => u.status)).toEqual(['within', 'below', 'above']);
    expect(g.unknowns!.df).toBe(5);
  });

  it('on a log10 X adds the concentration and its interval, 10 to the power of the X and of its ends', () => {
    const g = readNl(DR4LOG_UNKNOWNS49).results[0];
    const v = g.unknowns!.values![0];
    const ec50 = g.coefficients.find((c) => c.name === 'LogEC50')!.estimate.value;
    expect(g.unknowns!.xScale).toBe('log10');
    expect(v.concentration!.value).toBeCloseTo(10 ** v.x!.value, 14);
    expect(v.concentrationInterval![0].value).toBeCloseTo(10 ** v.interval![0].value, 14);
    expect(v.concentrationInterval![1].value).toBeCloseTo(10 ** v.interval![1].value, 14);
    // 50 is about the middle of the curve (Top 100, Bottom 0): X is close to LogEC50.
    expect(Math.abs(v.x!.value - ec50)).toBeLessThan(0.2);
    expect(DR4LOG49.x.length).toBe(10);
    expect(g.unknowns!.values!.map((u) => u.status)).toEqual(['within', 'below', 'above']);
  });
});

describe('the tables and the notes', () => {
  it('lay one row for each unknown, with the position, and a column of concentrations on a log10 X', () => {
    const lm = readLm(LINE_UNKNOWNS49);
    const sheet = unknownsSheet(lm.results[0].unknowns!, 0.95, 4)!;
    expect(sheet.columns.map((c) => c.label)).toEqual(['Y measured', 'X', '95% CI lower', '95% CI upper', 'Position']);
    expect(sheet.rows).toHaveLength(4);
    expect(sheet.rows[0].cells[0]).toBe('5');
    expect(sheet.rows[0].cells[4]).toBe('Within the standards');
    expect(sheet.rows[1].cells.slice(1, 4)).toEqual(['', '', '']);
    expect(sheet.rows[1].cells[4]).toBe('Below the standards');
    expect(sheet.rows[2].cells[4]).toBe('Above the standards');
    const log = unknownsSheet(readNl(DR4LOG_UNKNOWNS49).results[0].unknowns!, 0.95, 4)!;
    expect(log.columns.map((c) => c.label)).toContain('Concentration (10^X)');
    const flat = unknownsSheet(readLm(LINE_FLAT49).results[0].unknowns!, 0.95, 4)!;
    expect(flat.rows[0].cells[4]).toMatch(/too flat/);
    expect(unknownsSheet({ unavailable: 'x' }, 0.95)).toBeNull();
  });

  it('name each series when there are several, and note what is not extrapolated or unbounded', () => {
    const tables = unknownsTables(readLm(LINE_UNKNOWNS49).results, labels, 0.95, true, 4);
    expect(tables).toHaveLength(1);
    expect(tables[0].label).toBe('Unknowns');
    expect(tables[0].note).toContain('prediction interval');
    expect(tables[0].note).toContain('2 values lie outside the range of the curve over the X of the standards');
    const flat = unknownsTables(readLm(LINE_FLAT49).results, labels, 0.95, true, 4);
    expect(flat[0].note).toContain('too flat to give a limit');
    const two = unknownsTables([{ id: 'a', unknowns: readLm(LINE_UNKNOWNS49).results[0].unknowns }, { id: 'f', unknowns: readLm(LINE_FLAT49).results[0].unknowns }], labels, 0.95, true);
    expect(two.map((t) => t.label)).toEqual(['Unknowns: Assay', 'Unknowns: Flat']);
    expect(unknownsTables(readNl(HYPERBOLA_UNKNOWNS49).results, labels, 0.95, false)[0].note).toContain('delta method');
  });
});

describe('the R scripts', () => {
  it('have the unknowns in base R for the line and for the curve', () => {
    const lmReq = regressionRequest(0.95, regressionInput(xyTable(LINE49.x, LINE49.y)), { origin: false, unknowns: [5, 8.5] })!;
    const lm = regressionRScript(lmReq, { [lmReq.input.series[0].id]: 'A' }, 'T', 'X');
    expect(lm).toContain('unknowns <- c(5, 8.5)');
    expect(lm).toContain('A <- b^2 - k * c11');
    expect(lm).toContain('too flat');
    expect(lm).not.toMatch(/library\((?!lmtest)/);
    const plain = regressionRequest(0.95, regressionInput(xyTable(LINE49.x, LINE49.y)))!;
    expect(regressionRScript(plain, { [plain.input.series[0].id]: 'A' }, 'T', 'X')).not.toContain('unknowns');
    const nlReq = nonlinearRequest({ model: 'dr4', xScale: 'log10', unknowns: [50] }, 0.95, nonlinearInput(xyTable(DR4LOG49.x, DR4LOG49.y)))!;
    const nl = nonlinearRScript(nlReq, { [nlReq.input.series[0].id]: 'D' }, 'T', 'X');
    expect(nl).toContain('unknowns <- c(50)');
    expect(nl).toContain('uniroot');
    expect(nl).toContain('concentration:');
  });
});

describe('the settings in a project', () => {
  it('are kept for the line and the curve, survive a save, and are dropped with a note when they cannot be used', () => {
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const reg = setRegressionTest('r', { origin: false, unknowns: [5, 8.5] }, 0.95)(addAnalysis('r', 'xy', 'regression')(xy));
    expect(reg.analyses?.find((a) => a.id === 'r')?.regression).toEqual({ origin: false, unknowns: [5, 8.5] });
    expect(setRegressionTest('r', { origin: false, unknowns: [5, 8.5] }, 0.95)(reg)).toBe(reg);
    expect(setRegressionTest('r', { origin: false, degree: 2, unknowns: [5] }, 0.95)(reg).analyses?.find((a) => a.id === 'r')?.regression).toEqual({ origin: false, degree: 2 });
    expect(parseProject(stringifyProject(reg)).analyses?.find((a) => a.id === 'r')?.regression?.unknowns).toEqual([5, 8.5]);
    const nl = setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc', unknowns: [30] }, 0.95)(addAnalysis('n', 'xy', 'nonlinear')(xy));
    expect(nl.analyses?.find((a) => a.id === 'n')?.nonlinear?.unknowns).toEqual([30]);
    expect(setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc', unknowns: [30] }, 0.95)(nl)).toBe(nl);
    expect(setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc', unknowns: [30], weighting: '1/y' }, 0.95)(nl).analyses?.find((a) => a.id === 'n')?.nonlinear?.unknowns).toBeUndefined();
    expect(parseProject(stringifyProject(nl)).analyses?.find((a) => a.id === 'n')?.nonlinear?.unknowns).toEqual([30]);
    const raw = JSON.parse(stringifyProject(reg)) as { project: { analyses: Array<{ id: string; regression: { unknowns: unknown } }> } };
    raw.project.analyses.find((a) => a.id === 'r')!.regression.unknowns = '5';
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/unknowns could not be read/);
    expect(parsed.project.analyses?.find((a) => a.id === 'r')?.regression?.unknowns).toBeUndefined();
  });
});
