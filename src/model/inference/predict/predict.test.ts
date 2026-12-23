import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setNonlinearTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { DR4LOG52, HYPERBOLA52, PREDICT_BAD52, PREDICT_CONC0_52, PREDICT_DR4LOG52, PREDICT_HYPERBOLA52, PREDICT_WEIGHTED52 } from '../__tests__/curveResultReplies';
import { nonlinearRequest } from '../nonlinear/nonlinear';
import { readNonlinearReply } from '../nonlinear/nonlinearReply';
import { nonlinearRScript } from '../rScript';
import { predictTables } from './predictText';

const readNl = (reply: unknown) => {
  const r = readNonlinearReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { h: 'Binding', d: 'Dose' };
const input = (d: { x: number[]; y: number[] }) => ({ series: [{ id: 'h', label: 'h', incomplete: 0, x: d.x, y: d.y }], empty: [] as string[], xLabel: 'X', pooled: false, refusal: null });

describe('the fitted Y read from R', () => {
  it('is the curve at X with the intervals of R run by hand (nls, numDeriv::grad, the covariance of the estimates, sigma)', () => {
    const r = readNl(PREDICT_HYPERBOLA52);
    const g = r.results[0];
    const bmax = g.coefficients.find((c) => c.name === 'Bmax (Vmax)')!.estimate.value, kd = g.coefficients.find((c) => c.name === 'Kd (Km)')!.estimate.value;
    const v = g.predicted!.values;
    expect(v.map((q) => q.x.value)).toEqual([3, 10, 64]);
    for (const q of v) expect(q.y!.value).toBeCloseTo((bmax * q.x.value) / (kd + q.x.value), 9);
    // R by hand, x = 3: y 37.04793, SE 1.063088, CI 34.31518 to 39.78069, prediction 31.41061 to 42.68525 (t(0.975, 5)).
    expect(v[0].se!.value).toBeCloseTo(1.063088, 5);
    expect(v[0].interval![0].value).toBeCloseTo(34.31518, 4);
    expect(v[0].interval![1].value).toBeCloseTo(39.78069, 4);
    expect(v[0].predictionInterval![0].value).toBeCloseTo(31.41061, 4);
    expect(v[0].predictionInterval![1].value).toBeCloseTo(42.68525, 4);
    expect(v[2].y!.value).toBeCloseTo(71.47006, 4);
    expect(v[2].predictionInterval![1].value).toBeCloseTo(78.03163, 4);
    expect(v.map((q) => q.outside === true)).toEqual([false, false, true]);
    expect(g.predicted!.df).toBe(5);
  });
  it('widens the prediction interval beyond the confidence interval, on a log10 X and with weights', () => {
    const d = readNl(PREDICT_DR4LOG52).results[0].predicted!;
    expect(d.xScale).toBe('log10');
    const q = d.values[0];
    expect(q.predictionInterval![0].value).toBeLessThan(q.interval![0].value);
    expect(q.predictionInterval![1].value).toBeGreaterThan(q.interval![1].value);
    const w = readNl(PREDICT_WEIGHTED52).results[0].predicted!.values[0];
    expect(w.y!.value).not.toBeCloseTo(37.04793, 1);
    // R by hand, 1/y weights: y 36.17497, prediction 30.86431 to 41.48562.
    expect(w.predictionInterval![0].value).toBeCloseTo(30.86431, 4);
  });
  it('reads the limit of a curve at X = 0 and refuses what is not a list of numbers', () => {
    const v = readNl(PREDICT_CONC0_52).results[0].predicted!.values;
    expect(v[0].y!.value).toBeCloseTo(1.6212, 3);
    expect(v[1].outside).toBeUndefined();
    expect(readNonlinearReply(PREDICT_BAD52).ok).toBe(false);
    expect(JSON.stringify(PREDICT_BAD52)).toContain('options.predict');
  });
});

describe('the table', () => {
  it('has a row for each X with the fitted Y, its interval, the prediction interval and the position', () => {
    const t = predictTables(readNl(PREDICT_HYPERBOLA52).results, labels, 0.95, false, 4);
    expect(t).toHaveLength(1);
    expect(t[0].label).toBe('Fitted Y');
    expect(t[0].sheet.rows).toHaveLength(3);
    expect(t[0].sheet.rows[0].cells).toEqual(['3', '37.05', '1.063', '34.32 to 39.78', '31.41 to 42.69', 'Within the X of the data']);
    expect(t[0].sheet.rows[2].cells[5]).toBe('Beyond the X of the data');
    expect(t[0].note).toContain('One X lies beyond the X of the data');
    expect(t[0].note).not.toContain('weight');
    expect(predictTables(readNl(PREDICT_WEIGHTED52).results, labels, 0.95, true)[0].note).toContain('divided by the weight');
    expect(predictTables(readNl(PREDICT_DR4LOG52).results.map((g) => ({ ...g, id: 'd' })), labels, 0.95, false)[0].sheet.columns[0].label).toBe('X (log10)');
    expect(predictTables([{ id: 'h' }], labels, 0.95, false)).toEqual([]);
  });
  it('names each series when there are several', () => {
    const one = readNl(PREDICT_HYPERBOLA52).results[0];
    expect(predictTables([{ id: 'h', predicted: one.predicted }, { id: 'd', predicted: one.predicted }], labels, 0.95, false).map((t) => t.label)).toEqual(['Fitted Y: Binding', 'Fitted Y: Dose']);
  });
});

describe('the settings', () => {
  it('go into the request for any model, and only as finite numbers', () => {
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'conc', predict: [3, 10] }, 0.95, input(HYPERBOLA52))!.options).toMatchObject({ predict: [3, 10] });
    expect(nonlinearRequest({ model: 'hyperbola', xScale: 'conc', predict: [3, NaN] }, 0.95, input(HYPERBOLA52))!.options).not.toHaveProperty('predict');
    expect(nonlinearRequest({ model: 'dr4', xScale: 'log10', weighting: '1/y', predict: [-7] }, 0.95, input(DR4LOG52))!.options).toMatchObject({ predict: [-7] });
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const a = setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc', predict: [3, 10] }, 0.95)(addAnalysis('n', 'xy', 'nonlinear')(xy));
    expect(a.analyses?.find((x) => x.id === 'n')?.nonlinear?.predict).toEqual([3, 10]);
    expect(setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc', predict: [3, 10] }, 0.95)(a)).toBe(a);
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'n')?.nonlinear?.predict).toEqual([3, 10]);
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; nonlinear: { predict: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'n')!.nonlinear.predict = 'x';
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/predict could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'n')?.nonlinear?.predict).toBeUndefined();
  });
});

describe('the R script', () => {
  it('has the fitted Y and its intervals in base R, weighted or not', () => {
    const plain = nonlinearRScript(nonlinearRequest({ model: 'hyperbola', xScale: 'conc', predict: [3] }, 0.95, input(HYPERBOLA52))!, { h: 'A' }, 'T', 'X');
    expect(plain).toContain('at <- c(3)');
    expect(plain).toContain('pv <- sigma(m)^2');
    expect(plain).not.toMatch(/library\((?!lmtest)/);
    const weighted = nonlinearRScript(nonlinearRequest({ model: 'hyperbola', xScale: 'conc', weighting: '1/y', predict: [3] }, 0.95, input(HYPERBOLA52))!, { h: 'A' }, 'T', 'X');
    expect(weighted).toContain('1 / y0');
    expect(nonlinearRScript(nonlinearRequest({ model: 'hyperbola', xScale: 'conc' }, 0.95, input(HYPERBOLA52))!, { h: 'A' }, 'T', 'X')).not.toContain('at <- c');
  });
});
