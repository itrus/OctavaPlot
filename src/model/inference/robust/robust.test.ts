import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setRegressionTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { OUTLIER53, ROBUST_BAD53, ROBUST_BISQUARE53, ROBUST_HUBER53, ROBUST_ORIGIN53, ROBUST_POLY53, ROBUST_WEIGHTED53 } from '../__tests__/robustQuantileReplies';
import { normalRegressionTest, regressionRequest } from '../regression';
import { readRegressionReply } from '../regressionReply';
import { regressionRScript } from '../rScript';
import { normalRobust } from './robust';
import { robustNotes, robustTables } from './robustText';

const readLm = (reply: unknown) => {
  const r = readRegressionReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { o: 'Assay' };
const input = { series: [{ id: 'o', label: 'o', incomplete: 0, x: OUTLIER53.x, y: OUTLIER53.y }], empty: [] as string[], xLabel: 'X', pooled: false, refusal: null };

describe('the robust fit read from R', () => {
  it('matches MASS::rlm run by hand (Huber): the outlier at X = 7 gets a weight near 0 and the line is back near y = 1 + 2x', () => {
    // R by hand: rlm(y ~ x, psi = psi.huber): intercept 1.003195 (se 0.16277021), slope 2.014737 (se 0.02623279), scale 0.1933587, 8 df; weights 1 except 0.010447 (X = 7) and 0.773577 (X = 9).
    const g = readLm(ROBUST_HUBER53).results[0];
    const r = g.robust!;
    expect(r.psi).toBe('huber');
    expect(r.tuning).toBe(1.345);
    expect(r.coefficients![0].estimate.value).toBeCloseTo(1.003195, 5);
    expect(r.coefficients![1].estimate.value).toBeCloseTo(2.014737, 5);
    expect(r.coefficients![1].se.value).toBeCloseTo(0.02623279, 6);
    expect(r.coefficients![1].statistic.value).toBeCloseTo(76.80221, 4);
    expect(r.scale!.value).toBeCloseTo(0.1933587, 6);
    expect(r.df).toBe(8);
    expect(r.converged).toBe(true);
    expect(r.points!.map((p) => Number(p.weight.value.toFixed(6)))).toEqual([1, 1, 1, 1, 1, 1, 0.010447, 1, 0.773577, 1]);
    expect(r.downweighted).toBe(1);
    expect(r.points![6].downweighted).toBe(true);
    // The least-squares line is pulled by the outlier.
    expect(g.coefficients[1].estimate.value).toBeCloseTo(2.459394, 5);
    // The interval is estimate +- t(0.975, 8) SE.
    const t8 = 2.306004135;
    expect(r.coefficients![1].interval[0].value).toBeCloseTo(2.014737 - t8 * 0.02623279, 5);
    expect(r.coefficients![1].p.value).toBeCloseTo(9.2068e-13, 15);
  });
  it('has the bisquare weights (0 for the outlier) and the line through the origin', () => {
    const b = readLm(ROBUST_BISQUARE53).results[0].robust!;
    expect(b.tuning).toBe(4.685);
    expect(b.coefficients![1].estimate.value).toBeCloseTo(2.006671, 5);
    expect(b.points![6].weight.value).toBe(0);
    const o = readLm(ROBUST_ORIGIN53).results[0].robust!;
    expect(o.coefficients).toHaveLength(1);
    expect(o.coefficients![0].name).toBe('Slope');
    expect(o.df).toBe(9);
  });
  it('says why a polynomial or a weighted fit has none, and refuses a psi that is not offered', () => {
    expect(readLm(ROBUST_POLY53).results[0].robust!.unavailable).toBe('a polynomial is not offered with a robust fit');
    expect(readLm(ROBUST_WEIGHTED53).results[0].robust!.unavailable).toBe('a weighted fit is not offered with a robust fit');
    expect(readRegressionReply(ROBUST_BAD53).ok).toBe(false);
    expect(JSON.stringify(ROBUST_BAD53)).toContain('options.robust');
  });
});

describe('the tables', () => {
  it('has the robust coefficients beside the least-squares ones, and a weight for each point', () => {
    const t = robustTables(readLm(ROBUST_HUBER53).results, labels, 0.95, 4);
    expect(t.map((x) => x.label)).toEqual(['Robust fit', 'Robust weights']);
    expect(t[0].sheet.rows.map((r) => r.label)).toEqual(['Intercept', 'Slope', 'Residual scale (MAD)']);
    expect(t[0].sheet.rows[1].cells.slice(0, 2)).toEqual(['2.015', '2.459']);
    expect(t[0].note).toContain('approximate');
    expect(t[1].sheet.rows).toHaveLength(10);
    expect(t[1].sheet.rows[6].cells[5]).toBe('Downweighted');
    expect(t[1].sheet.rows[8].cells[5]).toBe('Reduced');
    expect(t[1].sheet.rows[0].cells[5]).toBe('Full weight');
    expect(t[1].note).toContain('One point was downweighted.');
    expect(robustTables(readLm(ROBUST_POLY53).results, labels, 0.95)).toEqual([]);
  });
  it('names each series when there are several, and notes what is unavailable', () => {
    const g = readLm(ROBUST_HUBER53).results[0];
    const two = robustTables([{ ...g, id: 'o' }, { ...g, id: 'p' }], { o: 'Assay', p: 'Other' }, 0.95);
    expect(two.map((x) => x.label)).toEqual(['Robust fit', 'Robust weights: Assay', 'Robust weights: Other']);
    expect(two[0].sheet.rows[0].label).toBe('Assay: Intercept');
    expect(robustNotes(readLm(ROBUST_POLY53).results, labels)[0].text).toBe('No robust fit: a polynomial is not offered with a robust fit.');
  });
});

describe('the settings', () => {
  it('are huber or bisquare, kept only for a straight line with Y as it is and no weights', () => {
    expect(normalRobust('huber')).toBe('huber');
    expect(normalRobust('cauchy')).toBeUndefined();
    expect(normalRegressionTest({ origin: false, robust: 'huber' }).robust).toBe('huber');
    expect(normalRegressionTest({ origin: false, degree: 2, robust: 'huber' }).robust).toBeUndefined();
    expect(normalRegressionTest({ origin: false, power: 0.5, robust: 'huber' }).robust).toBeUndefined();
    expect(normalRegressionTest({ origin: false, weighting: '1/x', robust: 'huber' }).robust).toBeUndefined();
    expect(regressionRequest(0.95, input, { origin: false, robust: 'bisquare' })!.options).toMatchObject({ robust: 'bisquare' });
    expect(regressionRequest(0.95, input, { origin: false })!.options).not.toHaveProperty('robust');
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const a = setRegressionTest('r', { origin: false, robust: 'huber' }, 0.95)(addAnalysis('r', 'xy', 'regression')(xy));
    expect(a.analyses?.find((x) => x.id === 'r')?.regression).toEqual({ origin: false, robust: 'huber' });
    expect(setRegressionTest('r', { origin: false, robust: 'huber' }, 0.95)(a)).toBe(a);
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'r')?.regression?.robust).toBe('huber');
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; regression: { robust: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'r')!.regression.robust = 'x';
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/robust could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'r')?.regression?.robust).toBeUndefined();
  });
});

describe('the R script', () => {
  it('has the robust fit in base R and MASS::rlm', () => {
    const req = regressionRequest(0.95, input, { origin: false, robust: 'huber' })!;
    const script = regressionRScript(req, { o: 'A' }, 'T', 'X');
    expect(script).toContain('MASS::rlm(y ~ x');
    expect(script).toContain('MASS::psi.huber');
    expect(script).not.toMatch(/library\((?!lmtest)/);
    expect(regressionRScript(regressionRequest(0.95, input, { origin: false })!, { o: 'A' }, 'T', 'X')).not.toContain('rlm');
  });
});
