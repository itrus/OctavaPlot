import { describe, expect, it } from 'vitest';
import { createXyTable } from '../../defaults';
import { createExampleProject } from '../../defaults';
import type { DataTable } from '../../types';
import { addAnalysis, addDataTable, setLogisticTest } from '../../../state/commands';
import { parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { FIRTH_BAD67, FIRTH_HOURS67, FIRTH_SEPARATED67, FIRTH_ZERO67, HOURS67, ORDINARY_SEPARATED67, SEPARATED67 } from '../__tests__/logisticDoseReplies';
import { interpretationText } from '../methods';
import { logisticRScript } from '../rScript';
import { logisticInput, logisticRequest } from './logistic';
import { readLogisticReply } from './logisticReply';
import { logisticInterpretation, logisticNotes, logisticSheet } from './logisticText';

const read = (reply: unknown) => {
  const r = readLogisticReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
function table(x: number[], y: number[]): DataTable {
  const t = createXyTable('Assay', false, { kind: 'single' });
  const cols = [x, y];
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: cols[gi]?.[ri] ?? null })) })) };
}
const labels = { s: 'Outcome' };

describe('Firth logistic regression read from R', () => {
  // By hand in R (the penalised log-likelihood l + 0.5 log|X'WX| maximised with optim, its profile by brute force with optimize and uniroot) on x = 1 to 10, y = 0 for x up to 5 and 1 above:
  // B0 -5.33861, B1 0.970656 (SE 3.32274, 0.576545), penalised log-likelihood -1.080698, penalised LR chi-squared 6.37416 (P 0.011579) and 7.758753 (P 0.0053453),
  // profile intervals -30.78183 to -0.8312745 and 0.196158 to 5.564239. The hours data: B0 -3.28659, B1 1.201231, penalised LR 7.940467 and 9.838863, intervals -7.0012607 to -0.8756427 and 0.3833223 to 2.5432217.
  it('gives finite estimates and profile intervals where the data are separated', () => {
    const reply = read(FIRTH_SEPARATED67);
    expect(reply.options).toMatchObject({ firth: true, xAt: 90 });
    const g = reply.results[0];
    expect(g.firth).toBe(true);
    expect(g.separated).toBe(true);
    expect(g.coefficients[0].estimate.value).toBeCloseTo(-5.33861, 4);
    expect(g.coefficients[1].estimate.value).toBeCloseTo(0.970656, 4);
    expect(g.coefficients[1].se.value).toBeCloseTo(0.5765452, 5);
    expect(g.coefficients[1].statistic.value).toBeCloseTo(7.758753, 4);
    expect(g.coefficients[1].p.value).toBeCloseTo(0.0053453, 6);
    expect(g.coefficients[0].interval[0].value).toBeCloseTo(-30.78183, 3);
    expect(g.coefficients[1].interval[0].value).toBeCloseTo(0.196158, 4);
    expect(g.coefficients[1].interval[1].value).toBeCloseTo(5.564239, 4);
    expect(g.penalisedLogLik?.value).toBeCloseTo(-1.080698, 5);
    expect(g.oddsRatio?.value.value).toBeCloseTo(Math.exp(0.970656), 4);
    expect(g.xAt.map((a) => a.probability)).toEqual([0.5, 0.9]);
    expect(g.xAt[0].value.value).toBeCloseTo(5.5, 3);
    expect(g.aic).toBeUndefined();
  });
  it('matches the penalised likelihood on data that are not separated', () => {
    const g = read(FIRTH_HOURS67).results[0];
    expect(g.separated).toBe(false);
    expect(g.coefficients[0].estimate.value).toBeCloseTo(-3.28659, 4);
    expect(g.coefficients[1].estimate.value).toBeCloseTo(1.201231, 4);
    expect(g.coefficients[1].statistic.value).toBeCloseTo(9.838863, 4);
    expect(g.coefficients[0].interval[0].value).toBeCloseTo(-7.0012607, 3);
    expect(g.coefficients[1].interval[1].value).toBeCloseTo(2.5432217, 4);
  });
  it('refuses a series with no event, and the ordinary fit of the separated series, which points to Firth', () => {
    const zero = read(FIRTH_ZERO67).results[0];
    expect(zero.unavailableCode).toBe('constant_y');
    const sep = read(ORDINARY_SEPARATED67).results[0];
    expect(sep.unavailableCode).toBe('separation');
    expect(logisticNotes(sep, labels)[0].text).toMatch(/Choose Firth's penalised regression/);
    expect(readLogisticReply(FIRTH_BAD67)).toMatchObject({ ok: false });
  });
  it('words the sheet, the notes and the interpretation for the penalised fit', () => {
    const reply = read(FIRTH_SEPARATED67);
    const sheet = logisticSheet(reply, labels, 'four', 4);
    expect(sheet.corner).toMatch(/Firth/);
    const row = (key: string) => sheet.rows.find((r) => r.key === key);
    expect(sheet.rows.some((r) => r.label === 'Penalised LR chi-squared (1 df)')).toBe(true);
    expect(row('c1z')?.label).toBe('B1 (slope)');
    expect(row('c1z')?.cells[0]).toBe('7.759');
    expect(row('lr')?.label).toMatch(/Penalised likelihood-ratio/);
    expect(row('pll')?.cells[0]).toBe('-1.081');
    expect(row('aic')).toBeUndefined();
    expect(logisticNotes(reply.results[0], labels).some((n) => /does not exist/.test(n.text))).toBe(true);
    expect(logisticNotes(read(FIRTH_HOURS67).results[0], labels)).toEqual([]);
    const text = interpretationText(logisticInterpretation(reply, labels, 'Logistic regression', { xLabel: 'Dose', pooled: false }));
    expect(text).toMatch(/penalised likelihood-ratio chi-squared\(1\) = 7\.7\d+/);
    expect(text).toMatch(/Firth penalised logistic regression/);
    expect(text).not.toMatch(/z = /);
  });
});

describe('the request, the R script and the settings of Firth', () => {
  it('sends options.firth only when it is set', () => {
    const input = logisticInput(table(SEPARATED67.x, SEPARATED67.y));
    expect(logisticRequest({ firth: true }, 0.95, input)?.options).toEqual({ level: 0.95, firth: true });
    expect(logisticRequest({}, 0.95, input)?.options).toEqual({ level: 0.95 });
  });
  it('writes a script of base R with the penalised likelihood and the profile', () => {
    const req = logisticRequest({ firth: true, xAt: 90 }, 0.95, logisticInput(table(HOURS67.x, HOURS67.y)));
    if (!req) throw new Error('no request');
    const script = logisticRScript(req, { [req.input.series[0].id]: 'Passed' }, 'Exam', 'Hours');
    expect(script).toContain('firth_fit <- function');
    expect(script).toContain('0.5 * as.numeric(determinant');
    expect(script).toContain('uniroot');
    expect(script).toContain('probs <- c(0.5, 0.9)');
    expect(script).not.toContain('glm(');
  });
  it('are set, kept, refused with grouped data, and saved and read back', () => {
    const xy = addDataTable('t', 'xy', { sample: true })(createExampleProject());
    const added = addAnalysis('lg', 't', 'logistic')(xy);
    const set = setLogisticTest('lg', { firth: true, xAt: 90 }, 0.9)(added);
    expect(set.analyses?.find((a) => a.id === 'lg')?.logistic).toEqual({ xAt: 90, firth: true });
    expect(setLogisticTest('lg', { firth: true, xAt: 90 }, 0.9)(set)).toBe(set);
    expect(setLogisticTest('lg', { firth: false }, 0.9)(set).analyses?.find((a) => a.id === 'lg')?.logistic).toEqual({});
    expect(setLogisticTest('lg', { firth: true, grouped: { responders: 'a', total: 'b' } }, 0.9)(set)).toBe(set);
    expect(parseProjectWithNotes(stringifyProject(set)).project.analyses?.find((a) => a.id === 'lg')?.logistic).toEqual({ xAt: 90, firth: true });
    const bad = JSON.parse(stringifyProject(set));
    bad.project.analyses.find((a: { id: string }) => a.id === 'lg').logistic = { firth: 'yes' };
    const parsed = parseProjectWithNotes(JSON.stringify(bad));
    expect(parsed.project.analyses?.find((a) => a.id === 'lg')?.logistic).toEqual({});
    expect(parsed.notes.join(' ')).toMatch(/firth could not be read/);
  });
});
