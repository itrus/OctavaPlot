import { describe, expect, it } from 'vitest';
import { createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { addAnalysis, addDataTable, setLogisticTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { BAD79, DATA_A79, PLAIN_A79, QUASI_A79, QUASI_B79, QUASI_PROBIT79 } from '../__tests__/logisticDoseReplies';
import { interpretationText } from '../methods';
import { doseRScript } from '../rScript';
import { doseInput, doseRequest } from './dose';
import { readDoseReply } from './doseReply';
import { doseInterpretation, doseNotes, doseSheet } from './doseText';

const read = (reply: unknown) => {
  const r = readDoseReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
function table(columns: number[][]): DataTable {
  const t = createXyTable('Assay', false, { kind: 'single' });
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}
const T = table([DATA_A79.dose, DATA_A79.resp, DATA_A79.n]);
const grouped = { responders: T.groups[1].id, total: T.groups[2].id };
const labels = { resp: 'Responders' };

describe('the quasi-binomial dose-response', () => {
  // R by hand (glm quasibinomial, summary, anova F, MASS::dose.p, Fieller roots by uniroot):
  // A: dispersion 1.4035869153 on 6 df, B0 -2.1962201820 (SE 0.3732047897, t -5.8847588, P 0.0010675912, CI -3.1094194047 to -1.2830209592), B1 0.1041811028 (SE 0.0214369271, t 4.8598898, P 0.0028231653,
  // CI 0.0517268318 to 0.1566353738), F 55.1692721182 (P 0.0003064532), ED50 21.0807922313 (SE 3.1032134847, Fieller 14.77409022 to 33.32779507).
  it('matches glm run by hand on eight doses whose groups vary more than binomial chance', () => {
    const g = read(QUASI_A79).results[0];
    expect(g.quasi).toBe(true);
    expect(read(QUASI_A79).options.quasi).toBe(true);
    expect(g.dispersion!.value).toBeCloseTo(1.4035869153, 9);
    const [b0, b1] = g.coefficients;
    expect(b0.estimate.value).toBeCloseTo(-2.196220182, 9);
    expect(b0.se.value).toBeCloseTo(0.3732047897, 9);
    expect(b0.statistic.value).toBeCloseTo(-5.8847588313, 8);
    expect(b0.p.value).toBeCloseTo(0.0010675912, 9);
    expect(b0.interval[0].value).toBeCloseTo(-3.1094194047, 8);
    expect(b0.interval[1].value).toBeCloseTo(-1.2830209592, 8);
    expect(b1.se.value).toBeCloseTo(0.0214369271, 9);
    expect(b1.statistic.value).toBeCloseTo(4.8598897683, 8);
    expect(b1.p.value).toBeCloseTo(0.0028231653, 9);
    expect(b1.interval[0].value).toBeCloseTo(0.0517268318, 9);
    expect(b1.interval[1].value).toBeCloseTo(0.1566353738, 9);
    expect(g.likelihoodRatio!.statistic.value).toBeCloseTo(55.1692721182, 8);
    expect([g.likelihoodRatio!.df, g.likelihoodRatio!.df2]).toEqual([1, 6]);
    expect(g.likelihoodRatio!.p.value).toBeCloseTo(0.0003064532, 9);
    expect(g.ed[0].value.value).toBeCloseTo(21.0807922313, 9);
    expect(g.ed[0].se.value).toBeCloseTo(3.1032134847, 9);
    expect(g.ed[0].interval[0].value).toBeCloseTo(14.77409022, 7);
    expect(g.ed[0].interval[1].value).toBeCloseTo(33.32779507, 7);
    expect(Number.isFinite(g.aic!.value)).toBe(false);
  });
  it('keeps the coefficients of the binomial fit and only widens the intervals when the dispersion is above 1', () => {
    const q = read(QUASI_A79).results[0], p = read(PLAIN_A79).results[0];
    expect(q.coefficients[1].estimate.value).toBeCloseTo(p.coefficients[1].estimate.value, 12);
    expect(q.coefficients[1].se.value / p.coefficients[1].se.value).toBeCloseTo(Math.sqrt(q.dispersion!.value), 4);
    expect(p.quasi).toBeUndefined();
    expect(read(PLAIN_A79).options.quasi).toBeUndefined();
  });
  // B (doses 1 to 8, responders 1 3 5 9 12 15 18 19 of 20): dispersion 0.0605375601 on 6 df, F 1257.3234587550, ED50 4.3911735196 (SE 0.0647802967, Fieller 4.23178389 to 4.55008717).
  it('also gives a dispersion below 1, with a note, and works with the probit link', () => {
    const g = read(QUASI_B79).results[0];
    expect(g.dispersion!.value).toBeCloseTo(0.0605375601, 9);
    expect(g.likelihoodRatio!.statistic.value).toBeCloseTo(1257.323458755, 6);
    expect(g.ed[0].interval[0].value).toBeCloseTo(4.23178389, 7);
    expect(g.ed[0].interval[1].value).toBeCloseTo(4.55008717, 7);
    expect(doseNotes(g, labels, 0.95).map((x) => x.text).join(' ')).toContain('below 1');
    expect(doseNotes(read(QUASI_A79).results[0], labels, 0.95).map((x) => x.text).join(' ')).toContain('scaled up by 1.18 ');
    expect(read(QUASI_PROBIT79).results[0].link).toBe('probit');
  });
  it('is not accepted with a value other than true or false', () => {
    expect(readDoseReply(BAD79).ok).toBe(false);
  });
  it('says t and F in the sheet and the words, and has no AIC row', () => {
    const sheet = doseSheet(read(QUASI_A79), labels);
    expect(sheet.corner).toContain('quasi-binomial');
    expect(sheet.rows.find((r) => r.key === 'c1z')!.label).toBe('t (df 6)');
    expect(sheet.rows.find((r) => r.key === 'lr')!.label).toBe('F test of the slope: F (df)');
    expect(sheet.rows.find((r) => r.key === 'lr')!.cells[0]).toBe('55.17 (1, 6)');
    expect(sheet.rows.some((r) => r.key === 'aic')).toBe(false);
    expect(doseSheet(read(PLAIN_A79), labels).rows.some((r) => r.key === 'aic')).toBe(true);
    const text = interpretationText(doseInterpretation(read(QUASI_A79), labels, 'Dose', 'Dose'));
    expect(text).toContain('F(1, 6) = 55.17');
    expect(text).toContain('quasi-binomial');
  });
  it('is sent only with grouped data, kept, compared and written to the R script', () => {
    const input = doseInput(T);
    const req = doseRequest({ grouped, quasi: true }, 0.95, input)!;
    expect(req.options).toMatchObject({ quasi: true });
    expect(doseRequest({ grouped }, 0.95, input)!.options).not.toHaveProperty('quasi');
    const script = doseRScript(req, { [grouped.responders]: 'Responders', [grouped.total]: 'Group size' }, 'Assay', 'Dose');
    expect(script).toContain('quasibinomial(link = link)');
    expect(script).toContain('qt(1 - (1 - level) / 2, fit$df.residual)');
    expect(script).not.toContain('AIC(fit)');
    expect(doseRScript(doseRequest({ grouped }, 0.95, input)!, {}, 'Assay', 'Dose')).toContain('binomial(link = link)');
  });
  it('is saved in the project file; without grouped data it is dropped with a note', () => {
    const xy = addAnalysis('l', 'xy', 'logistic')(addDataTable('xy', 'xy', { sample: true })(createExampleProject()));
    const set = setLogisticTest('l', { grouped: { responders: 'a', total: 'b' }, quasi: true }, 0.95)(xy);
    expect(setLogisticTest('l', { grouped: { responders: 'a', total: 'b' }, quasi: true }, 0.95)(set)).toBe(set);
    expect(setLogisticTest('l', { quasi: true }, 0.95)(xy)).toBe(xy);
    expect(parseProject(stringifyProject(set)).analyses?.find((a) => a.id === 'l')?.logistic).toMatchObject({ quasi: true });
    const bad = JSON.parse(stringifyProject(set));
    delete bad.project.analyses.find((a: { id: string }) => a.id === 'l').logistic.grouped;
    const again = parseProjectWithNotes(JSON.stringify(bad));
    expect(again.project.analyses?.find((a) => a.id === 'l')?.logistic).not.toHaveProperty('quasi');
    expect(again.notes.join(' ')).toContain('quasi was left out');
  });
});
