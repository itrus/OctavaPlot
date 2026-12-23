import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setNonlinearTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { AREA_BAD51, AREA_DR4LOG51, AREA_HYPERBOLA51, AREA_OUTSIDE51, AREA_WEIGHTED51, DR4LOG51, HYPERBOLA51 } from '../__tests__/curveResultReplies';
import { nonlinearRequest } from '../nonlinear/nonlinear';
import { readNonlinearReply } from '../nonlinear/nonlinearReply';
import { nonlinearRScript } from '../rScript';
import { normalArea } from './area';
import { areaNotes, areaTables } from './areaText';

const readNl = (reply: unknown) => {
  const r = readNonlinearReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { h: 'Binding', d: 'Dose' };
const input = (x: number[], y: number[]) => ({ series: [{ id: 'h', label: 'h', incomplete: 0, x, y }], empty: [] as string[], xLabel: 'X', pooled: false, refusal: null });

describe('the area read from R', () => {
  it('is the closed form of the hyperbola, and its interval that of R run by hand (nls, integrate, numDeriv::grad, the covariance of the estimates)', () => {
    const r = readNl(AREA_HYPERBOLA51);
    const g = r.results[0];
    const bmax = g.coefficients.find((c) => c.name === 'Bmax (Vmax)')!.estimate.value, kd = g.coefficients.find((c) => c.name === 'Kd (Km)')!.estimate.value;
    // The integral of Bmax x / (Kd + x) from 1 to 16: Bmax (16 - 1 - Kd ln((Kd + 16) / (Kd + 1))).
    const exact = bmax * (15 - kd * Math.log((kd + 16) / (kd + 1)));
    expect(g.area!.value!.value).toBeCloseTo(exact, 6);
    // R by hand: 768.6724, SE 12.55911, 736.3882 to 800.9566 (t(0.975, 5)).
    expect(g.area!.value!.value).toBeCloseTo(768.6724, 3);
    expect(g.area!.se!.value).toBeCloseTo(12.55911, 4);
    expect(g.area!.interval![0].value).toBeCloseTo(736.3882, 3);
    expect(g.area!.interval![1].value).toBeCloseTo(800.9566, 3);
    expect(g.area!.df).toBe(5);
    expect(g.area!.outside).toBeUndefined();
    expect(r.options.level).toBe(0.95);
  });
  it('marks a range beyond the X of the data, and works on a log10 X and with weights', () => {
    expect(readNl(AREA_OUTSIDE51).results[0].area!.outside).toBe(true);
    const log = readNl(AREA_DR4LOG51).results[0].area!;
    expect(log.xScale).toBe('log10');
    expect(log.value!.value).toBeGreaterThan(77);
    expect(log.value!.value).toBeLessThan(79);
    const w = readNl(AREA_WEIGHTED51).results[0].area!;
    expect(w.value!.value).not.toBeCloseTo(768.6724, 0);
  });
  it('is refused when from is not below to', () => {
    expect(readNonlinearReply(AREA_BAD51).ok).toBe(false);
    expect(JSON.stringify(AREA_BAD51)).toContain('from must be below to');
  });
  it('has no area when none was asked for', () => {
    expect(readNl({ ...(AREA_HYPERBOLA51 as object), results: [{ ...(AREA_HYPERBOLA51 as { results: object[] }).results[0], area: undefined }] }).results[0].area).toBeUndefined();
  });
});

describe('the table and the notes', () => {
  it('has a column for each series with the area, its standard error and interval, and whether the range is within the data', () => {
    const t = areaTables(readNl(AREA_HYPERBOLA51).results, labels, 0.95, 4);
    expect(t).toHaveLength(1);
    expect(t[0].label).toBe('Area under the curve');
    expect(t[0].sheet.columns.map((c) => c.label)).toEqual(['Binding']);
    expect(t[0].sheet.rows[0].cells[0]).toBe('768.7');
    expect(t[0].sheet.rows[2].cells[0]).toBe('736.4 to 801');
    expect(t[0].sheet.rows[4].cells[0]).toBe('Within the X of the data');
    expect(t[0].note).toContain('delta method');
    expect(t[0].note).not.toContain('beyond');
  });
  it('says when the range reaches beyond the data, and that a log10 X is integrated over the log', () => {
    expect(areaTables(readNl(AREA_OUTSIDE51).results, labels, 0.95)[0].note).toContain('One range reaches beyond the X of the data');
    expect(areaTables(readNl(AREA_DR4LOG51).results.map((g) => ({ ...g, id: 'd' })), labels, 0.95)[0].note).toContain('log10 of the concentration');
    expect(areaTables([{ id: 'h', area: { unavailable: 'x' } }], labels, 0.95)).toEqual([]);
  });
  it('explains a series without an area', () => {
    expect(areaNotes([{ id: 'h', area: { unavailable: 'the curve cannot be integrated' } }], labels)[0].text).toBe('No area: the curve cannot be integrated.');
  });
});

describe('the settings', () => {
  it('are two finite numbers with from below to', () => {
    expect(normalArea({ from: 1, to: 16 })).toEqual({ from: 1, to: 16 });
    expect(normalArea({ from: 16, to: 1 })).toBeUndefined();
    expect(normalArea({ from: 1, to: 1 })).toBeUndefined();
    expect(normalArea({ from: 1, to: NaN })).toBeUndefined();
    expect(normalArea({ from: '1', to: 2 })).toBeUndefined();
    expect(normalArea(null)).toBeUndefined();
  });
  it('go into the request for any model', () => {
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'conc', area: { from: 1, to: 16 } }, 0.95, input(HYPERBOLA51.x, HYPERBOLA51.y))!.options).toMatchObject({ area: { from: 1, to: 16 } });
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'conc', area: { from: 16, to: 1 } }, 0.95, input(HYPERBOLA51.x, HYPERBOLA51.y))!.options).not.toHaveProperty('area');
    expect(nonlinearRequest({ model: 'dr4', xScale: 'log10', weighting: '1/y', area: { from: -8, to: -6 } }, 0.95, input(DR4LOG51.x, DR4LOG51.y))!.options).toMatchObject({ area: { from: -8, to: -6 } });
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const a = setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc', area: { from: 1, to: 16 } }, 0.95)(addAnalysis('n', 'xy', 'nonlinear')(xy));
    expect(a.analyses?.find((x) => x.id === 'n')?.nonlinear?.area).toEqual({ from: 1, to: 16 });
    expect(setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc', area: { from: 1, to: 16 } }, 0.95)(a)).toBe(a);
    expect(setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc', area: { from: 16, to: 1 } }, 0.95)(a).analyses?.find((x) => x.id === 'n')?.nonlinear?.area).toBeUndefined();
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'n')?.nonlinear?.area).toEqual({ from: 1, to: 16 });
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; nonlinear: { area: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'n')!.nonlinear.area = { from: 5, to: 2 };
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/area could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'n')?.nonlinear?.area).toBeUndefined();
  });
});

describe('the R script', () => {
  it('has the integral and its delta-method interval in base R', () => {
    const req = nonlinearRequest({ model: 'hyperbola', xScale: 'conc', area: { from: 1, to: 16 } }, 0.95, input(HYPERBOLA51.x, HYPERBOLA51.y))!;
    const script = nonlinearRScript(req, { h: 'A' }, 'T', 'X');
    expect(script).toContain('area_of');
    expect(script).toContain('integrate');
    expect(script).not.toMatch(/library\((?!lmtest)/);
    expect(nonlinearRScript(nonlinearRequest({ model: 'hyperbola', xScale: 'conc' }, 0.95, input(HYPERBOLA51.x, HYPERBOLA51.y))!, { h: 'A' }, 'T', 'X')).not.toContain('area_of');
  });
});
