import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setNonlinearTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { ASKED_82, BOOT82, PLAIN82, POWER82, SERIES_82, SMALL82 } from '../__tests__/curveResultReplies';
import { nonlinearRequest } from '../nonlinear/nonlinear';
import { readNonlinearReply } from '../nonlinear/nonlinearReply';
import { nonlinearRScript } from '../rScript';
import { normalNlBootstrap } from './bootstrap';
import { bootstrapNotes, bootstrapTables } from './bootstrapText';

const readNl = (reply: unknown) => {
  const r = readNonlinearReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { h: 'Binding' };
const input = { series: SERIES_82.map((s) => ({ ...s, label: 'Binding', incomplete: 0 })), empty: [] as string[], xLabel: 'X', pooled: false, refusal: null };
const v = (x: { value: number }) => x.value;

describe('the bootstrap read from R', () => {
  it('agrees with boot::boot and boot.ci (type perc and bca, the jackknife influence given) on 1000 resamples of 21 points, the same draws', () => {
    const b = readNl(BOOT82).results[0].bootstrap!;
    expect([b.resamples, b.used, b.failed, b.jackknife]).toEqual([1000, 1000, 0, true]);
    expect(b.rows.map((r) => r.name)).toEqual(['Bmax (Vmax)', 'Kd (Km)', 'ratio', 'lnKd']);
    // R by hand: boot(d, stat, R = 1000) after set.seed(20261222), boot.ci(b, type = c("perc", "bca"), L = (n - 1) (mean(jack) - jack)); the estimates differ in the 6th digit (the stopping point of nls).
    const ref = [
      { se: 2.4608974406, perc: [97.51746327, 107.74027476], bca: [97.51658153, 107.67366142] },
      { se: 0.4521333216, perc: [5.11392016, 6.87605588], bca: [5.05049451, 6.80653098] },
      { se: 1.018897405, perc: [15.44279184, 19.30063085], bca: [15.54754935, 19.56121524] },
      { se: 0.0759311458, perc: [1.63196626, 1.92804513], bca: [1.61976688, 1.91792074] },
    ];
    b.rows.forEach((r, i) => {
      expect(v(r.se)).toBeCloseTo(ref[i].se, 5);
      expect(v(r.percentile[0])).toBeCloseTo(ref[i].perc[0], 4);
      expect(v(r.percentile[1])).toBeCloseTo(ref[i].perc[1], 4);
      expect(v(r.bca![0])).toBeCloseTo(ref[i].bca[0], 4);
      expect(v(r.bca![1])).toBeCloseTo(ref[i].bca[1], 4);
    });
    expect(b.rows[2].kind).toBe('quantity');
    expect(b.rows[2].formula).toBe('bmax / kd');
    expect(b.rows[0].kind).toBe('parameter');
    expect(v(b.rows[0].estimate)).toBeCloseTo(102.5999, 3);
  });
  it('is absent when not asked for, and a number of resamples or weights that are not allowed is a problem of the request', () => {
    expect(readNl(PLAIN82).results[0].bootstrap).toBeUndefined();
    for (const [reply, text] of [[SMALL82, /from 200 to 5000/], [POWER82, /estimated from the data/]] as const) {
      const r = reply as { status: string; errors: Array<{ code: string; message: string }> };
      expect(r.status).toBe('failed');
      expect(r.errors[0].code).toBe('options.bootstrap');
      expect(r.errors[0].message).toMatch(text);
      expect(readNonlinearReply(reply).ok).toBe(false);
    }
  });
  it('makes a table with a column for each series, and notes', () => {
    const reply = readNl(BOOT82);
    const t = bootstrapTables(reply.results, labels, 0.95);
    expect(t).toHaveLength(1);
    expect(t[0].label).toBe('Bootstrap');
    expect(t[0].sheet.columns.map((c) => c.label)).toEqual(['Binding']);
    expect(t[0].sheet.rows[0].label).toBe('Bmax (Vmax)');
    expect(t[0].sheet.rows.map((r) => r.label)).toContain('95% BCa CI');
    expect(t[0].sheet.rows.find((r) => r.key === 'b2')?.label).toBe('ratio = bmax / kd');
    expect(t[0].sheet.rows[4].cells[0]).toBe('97.52 to 107.7');
    expect(t[0].sheet.rows.at(-1)?.cells[0]).toBe('1000 of 1000');
    expect(t[0].note).toContain('boot::boot.ci');
    expect(bootstrapNotes(reply.results, labels)).toEqual([]);
    expect(bootstrapTables(readNl(PLAIN82).results, labels, 0.95)).toEqual([]);
  });
  it('explains a series without a bootstrap, without a BCa interval, or with resamples that failed', () => {
    const base = { resamples: 500, used: 100, failed: 400, rows: [] };
    expect(bootstrapNotes([{ id: 'h', bootstrap: { ...base, unavailable: 'fewer than half of the resamples gave a fit' } }], labels)[0].text).toContain('No bootstrap: fewer than half');
    const row = { name: 'Kd', kind: 'parameter' as const, estimate: { value: 1 }, bias: { value: 0 }, se: { value: 1 }, percentile: [{ value: 0 }, { value: 2 }] as never, bcaUnavailable: 'a leave-one-out fit did not converge' };
    const notes = bootstrapNotes([{ id: 'h', bootstrap: { ...base, used: 400, failed: 100, rows: [row] } }], labels).map((n) => n.text);
    expect(notes[0]).toBe('No BCa interval for some statistics: a leave-one-out fit did not converge.');
    expect(notes[1]).toContain('100 of 500 resamples gave no fit');
    expect(notes[1]).toContain('unreliable');
  });
});

describe('the settings', () => {
  it('are a whole number of resamples from 200 to 5000', () => {
    expect(normalNlBootstrap(1000)).toBe(1000);
    expect(normalNlBootstrap(200)).toBe(200);
    expect(normalNlBootstrap(5000)).toBe(5000);
    for (const bad of [199, 5001, 1000.5, '1000', NaN, undefined, null]) expect(normalNlBootstrap(bad)).toBeUndefined();
  });
  it('go into the request, but not with weights estimated from the data', () => {
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'conc', bootstrap: 1000 }, 0.95, input)!.options).toMatchObject({ bootstrap: 1000 });
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'conc', bootstrap: 50 }, 0.95, input)!.options).not.toHaveProperty('bootstrap');
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'conc', bootstrap: 1000, weighting: 'power' }, 0.95, input)!.options).not.toHaveProperty('bootstrap');
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'conc', bootstrap: 1000, weighting: '1/y2' }, 0.95, input)!.options).toMatchObject({ bootstrap: 1000, weighting: '1/y2' });
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const a = setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc', bootstrap: 500 }, 0.95)(addAnalysis('n', 'xy', 'nonlinear')(xy));
    expect(a.analyses?.find((x) => x.id === 'n')?.nonlinear?.bootstrap).toBe(500);
    expect(setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc', bootstrap: 500 }, 0.95)(a)).toBe(a);
    expect(setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc' }, 0.95)(a).analyses?.find((x) => x.id === 'n')?.nonlinear?.bootstrap).toBeUndefined();
    expect(setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc', bootstrap: 500, weighting: 'power' }, 0.95)(a).analyses?.find((x) => x.id === 'n')?.nonlinear?.bootstrap).toBeUndefined();
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'n')?.nonlinear?.bootstrap).toBe(500);
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; nonlinear: { bootstrap: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'n')!.nonlinear.bootstrap = 12;
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/bootstrap could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'n')?.nonlinear?.bootstrap).toBeUndefined();
  });
});

describe('the R script', () => {
  it('has the resamples, the leave-one-out fits and both intervals in base R, with the quantities and fixed parameters', () => {
    const req = nonlinearRequest({ model: 'hyperbola', xScale: 'conc', bootstrap: 1000, quantities: ASKED_82, constraints: { bmax: { fixed: 100 } } }, 0.95, input)!;
    const script = nonlinearRScript(req, labels, 'T', 'X');
    expect(script).toContain('B <- 1000L');
    expect(script).toContain('set.seed(20261222L)');
    expect(script).toContain('bqfix <- list(bmax = 100)');
    expect(script).toContain('parse(text = "bmax / kd")');
    expect(script).toContain('jk <- ');
    expect(script).not.toMatch(/library\((?!lmtest)/);
    expect(nonlinearRScript(nonlinearRequest({ model: 'hyperbola', xScale: 'conc' }, 0.95, input)!, labels, 'T', 'X')).not.toContain('bqfix');
  });
});
