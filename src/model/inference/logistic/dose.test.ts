import { describe, expect, it } from 'vitest';
import { createColumnTable, createXyTable } from '../../defaults';
import type { DataTable } from '../../types';
import { addAnalysis, addDataTable, setLogisticTest } from '../../../state/commands';
import { parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { dosePlot } from '../../../chart/export/dosePlot';
import { DOSE66, DOSE_BAD_LINK66, DOSE_CLOGLOG66, DOSE_FEW66, DOSE_NONE66, DOSE_NOTCOUNT66, DOSE_PROBIT66, DOSE_SAME66, DOSE_SEPARATED66 } from '../__tests__/logisticDoseReplies';
import { interpretationText } from '../methods';
import { doseRScript } from '../rScript';
import { defaultGrouped, doseChoice, doseInput, doseRequest } from './dose';
import { readDoseReply } from './doseReply';
import { doseInterpretation, doseNotes, dosePlotFits, doseSheet, doseTables } from './doseText';

const read = (reply: unknown) => {
  const r = readDoseReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const DOSE = [0.5, 1, 2, 4, 8, 16, 32, 64];
const RESP = [0, 1, 2, 3, 6, 10, 15, 19];
const SIZE = RESP.map(() => 20);
function table(columns: Array<Array<number | null>>): DataTable {
  const t = createXyTable('Assay', false, { kind: 'single' });
  return { ...t, groups: t.groups.map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null })) })) };
}
const T = table([DOSE, RESP, SIZE]);
const labels = { [T.groups[1].id]: 'Responders', [T.groups[2].id]: 'Group size' };

describe('doseInput, doseChoice and doseRequest', () => {
  it('takes the X column as the dose and the first two series as the responders and the group size, and sends three variables', () => {
    const input = doseInput(T);
    expect(input.refusal).toBeNull();
    expect(input.dose?.values.filter((v) => v !== null)).toEqual(DOSE);
    expect(defaultGrouped(input)).toEqual({ responders: T.groups[1].id, total: T.groups[2].id });
    const req = doseRequest({ grouped: { responders: T.groups[1].id, total: T.groups[2].id }, link: 'probit', xAt: 90 }, 0.95, input);
    expect(req).toMatchObject({ protocol: 1, procedure: 'dose_proportion', options: { level: 0.95, dose: T.groups[0].id, responders: T.groups[1].id, total: T.groups[2].id, link: 'probit', xAt: 90 }, input: { design: 'variables' } });
    expect(req?.input.variables.map((v) => v.id)).toEqual([T.groups[0].id, T.groups[1].id, T.groups[2].id]);
    // The logit is the default: it is not sent.
    expect(doseRequest({ grouped: { responders: T.groups[1].id, total: T.groups[2].id } }, 0.9, input)?.options).not.toHaveProperty('link');
  });
  it('refuses a column table, a table with replicates and a table with one series, and a series that is gone', () => {
    expect(doseInput(createColumnTable('C', true)).refusal).toMatch(/XY table/);
    expect(doseInput(table([DOSE, RESP])).refusal).toMatch(/at least two Y series/);
    const rep = createXyTable('Rep', true, { kind: 'replicates', n: 3 });
    expect(doseInput(rep).refusal).toMatch(/replicates/);
    const input = doseInput(T);
    expect(doseChoice({ grouped: { responders: 'gone', total: T.groups[2].id } }, input)).toHaveProperty('problem');
    expect(doseChoice({ grouped: { responders: T.groups[1].id, total: T.groups[1].id } }, input)).toHaveProperty('problem');
    expect(doseRequest({ grouped: { responders: 'gone', total: T.groups[2].id } }, 0.95, input)).toBeNull();
  });
});

describe('the dose-response read from R', () => {
  // R by hand (glm(cbind(r, n - r) ~ dose, binomial(link)), MASS::dose.p and a brute-force Fieller interval): logit B0 -2.1962202, B1 0.1041811 (SE 0.01809435), LR 77.43487, deviance 9.301289 on 6 df,
  // Pearson 8.42152, AIC 32.51193, ED50 21.08079 (SE 2.619341, Fieller 16.6482 to 27.80606), ED90 42.17123 (SE 5.604231, Fieller 33.76288 to 58.40076); probit ED50 22.46973, ED90 45.03559; cloglog ED50 27.7783, deviance 17.71704.
  it('matches glm and dose.p on the logit link', () => {
    const reply = read(DOSE66);
    expect(reply.procedure).toBe('dose_proportion');
    expect(reply.options).toMatchObject({ link: 'logit', xAt: 90 });
    const g = reply.results[0];
    expect(g.coefficients[0].estimate.value).toBeCloseTo(-2.1962202, 6);
    expect(g.coefficients[1].estimate.value).toBeCloseTo(0.1041811, 6);
    expect(g.coefficients[1].se.value).toBeCloseTo(0.01809435, 7);
    expect(g.likelihoodRatio?.statistic.value).toBeCloseTo(77.43487, 4);
    expect(g.goodnessOfFit?.statistic.value).toBeCloseTo(9.301289, 5);
    expect(g.goodnessOfFit?.df).toBe(6);
    expect(g.pearson?.statistic.value).toBeCloseTo(8.42152, 4);
    expect(g.aic?.value).toBeCloseTo(32.51193, 4);
    expect(g.ed.map((e) => e.probability)).toEqual([0.5, 0.9]);
    expect(g.ed[0].value.value).toBeCloseTo(21.08079, 4);
    expect(g.ed[0].se.value).toBeCloseTo(2.619341, 5);
    expect(g.ed[0].interval[0].value).toBeCloseTo(16.6482, 3);
    expect(g.ed[0].interval[1].value).toBeCloseTo(27.80606, 3);
    expect(g.ed[1].value.value).toBeCloseTo(42.17123, 4);
    expect(g.ed[1].interval[1].value).toBeCloseTo(58.40076, 3);
    expect(g.groups).toHaveLength(8);
    expect(g.groups[5]).toMatchObject({ x: 16, n: 20, responders: 10, rate: 0.5 });
    expect(g.groups[5].interval[0]).toBeCloseTo(0.2719578, 6);
    expect(g.curve?.x).toHaveLength(201);
    expect(g.responders).toBe(56);
    expect(g.total).toBe(160);
  });
  it('matches glm on the probit and the complementary log-log links, and reads the poor fit of the second', () => {
    const probit = read(DOSE_PROBIT66);
    expect(probit.options.link).toBe('probit');
    expect(probit.results[0].ed[0].value.value).toBeCloseTo(22.46973, 4);
    expect(probit.results[0].ed[1].value.value).toBeCloseTo(45.03559, 4);
    expect(probit.results[0].goodnessOfFit?.statistic.value).toBeCloseTo(10.21607, 4);
    const cll = read(DOSE_CLOGLOG66);
    expect(cll.options.link).toBe('cloglog');
    expect(cll.results[0].ed[0].value.value).toBeCloseTo(27.7783, 3);
    expect(cll.results[0].goodnessOfFit?.p.value).toBeLessThan(0.01);
    expect(doseNotes(cll.results[0], labels, 0.95).some((n) => /goodness of fit is poor/.test(n.text))).toBe(true);
    expect(doseNotes(read(DOSE66).results[0], labels, 0.95)).toEqual([]);
  });
  it('says why a fit is refused: not counts, no responders, a complete separation, two doses, and what R refused outright', () => {
    for (const [reply, code, words] of [[DOSE_NOTCOUNT66, 'not_counts', /whole numbers/], [DOSE_NONE66, 'constant_y', /no one responded/], [DOSE_SEPARATED66, 'separation', /all or none/], [DOSE_FEW66, 'too_few_points', /at least 3/]] as const) {
      const g = read(reply).results[0];
      expect(g.unavailableCode).toBe(code);
      expect(doseNotes(g, labels, 0.95)[0].text).toMatch(words);
    }
    expect(readDoseReply(DOSE_BAD_LINK66)).toMatchObject({ ok: false });
    expect(readDoseReply(DOSE_SAME66)).toMatchObject({ ok: false });
  });
  it('writes the sheet: counts, coefficients, the odds ratio for the logit only, each ED with both intervals, and the tests of the fit', () => {
    const sheet = doseSheet(read(DOSE66), { resp: 'Responders' }, 'four', 4);
    const rows = Object.fromEntries(sheet.rows.map((r) => [r.key, r.cells[0]]));
    expect(sheet.corner).toMatch(/logit/);
    expect(rows.n).toBe('8');
    expect(rows.resp).toBe('56');
    expect(rows.total).toBe('160');
    expect(rows.c1).toBe('0.1042');
    expect(rows.or).toBe('1.11');
    expect(rows.ed0).toBe('21.08');
    expect(rows.ed0ci).toBe('16.65 to 27.81');
    expect(rows.ed1).toBe('42.17');
    expect(rows.lr).toBe('77.43 (1)');
    expect(rows.gof).toBe('9.301 (6)');
    expect(sheet.rows.find((r) => r.key === 'ed0')?.label).toBe('ED50 (dose at a response of 50%)');
    expect(sheet.rows.find((r) => r.key === 'ed1')?.label).toBe('ED90 (dose at a response of 90%)');
    expect(doseSheet(read(DOSE_PROBIT66), { resp: 'Responders' }).rows.some((r) => r.key === 'or')).toBe(false);
  });
  it('tabulates the doses, gives the plot its data, draws it, and writes the interpretation', () => {
    const reply = read(DOSE66);
    const tables = doseTables(reply, { resp: 'Responders' }, 4);
    expect(tables).toHaveLength(1);
    expect(tables[0].sheet.columns).toHaveLength(8);
    expect(tables[0].sheet.rows.find((r) => r.key === 'r')?.cells).toEqual(['0', '1', '2', '3', '6', '10', '15', '19']);
    const fits = dosePlotFits(reply, { resp: 'Responders' }, 'Dose');
    expect(fits).toHaveLength(1);
    expect(fits[0].curve).toHaveLength(201);
    expect(fits[0].ed[0].value).toBeCloseTo(21.08079, 4);
    const picture = dosePlot(fits[0]);
    expect(picture?.svg).toMatch(/^<svg/);
    expect(picture?.svg).toContain('ED50 = 21.1');
    expect(picture?.svg).toContain('Dose 16: 10 of 20 (50%');
    expect(dosePlot({ ...fits[0], groups: [] })).toBeNull();
    const text = interpretationText(doseInterpretation(reply, { resp: 'Responders' }, 'Dose-response of proportions', 'Dose'));
    expect(text).toMatch(/rose statistically significantly with Dose/);
    expect(text).toMatch(/ED50 = 21\.\d+ \(95% Fieller CI \[16\.\d+, 27\.\d+\]\)/);
    expect(text).toMatch(/binomial regression/);
    expect(text).toMatch(/Fieller interval/);
  });
});

describe('the R script of a dose-response', () => {
  it('holds the data and the same glm, ED and Fieller steps as the server', () => {
    const req = doseRequest({ grouped: { responders: T.groups[1].id, total: T.groups[2].id }, link: 'probit', xAt: 90 }, 0.95, doseInput(T));
    if (!req) throw new Error('no request');
    const script = doseRScript(req, labels, 'Assay', 'X');
    expect(script).toContain('link <- "probit"');
    expect(script).toContain('probs <- c(0.5, 0.9)');
    expect(script).toContain('glm(cbind(r, n - r) ~ x, family = binomial(link = link), data = d)');
    expect(script).toContain('Fieller');
    expect(script).toContain('c(0.5, 1, 2, 4, 8, 16, 32, 64');
    expect(script).toContain('qbeta');
  });
});

describe('the settings of grouped data', () => {
  it('are set, kept in a canonical form, refused when they make no sense, and saved and read back', () => {
    const xy = addDataTable('t', 'xy', { sample: true })(createExampleProject());
    const added = addAnalysis('lg', 't', 'logistic')(xy);
    const id = 'lg';
    const grouped = { responders: T.groups[1].id, total: T.groups[2].id };
    const set = setLogisticTest(id, { grouped, link: 'probit', xAt: 90 }, 0.9)(added);
    expect(set.analyses?.find((a) => a.id === id)).toMatchObject({ logistic: { xAt: 90, grouped, link: 'probit' }, level: 0.9 });
    expect(setLogisticTest(id, { grouped, link: 'probit', xAt: 90 }, 0.9)(set)).toBe(set);
    // The logit is the default, and a link with no grouped data is no setting.
    expect(setLogisticTest(id, { grouped, link: 'logit' }, 0.9)(set).analyses?.find((a) => a.id === id)?.logistic).toEqual({ grouped });
    expect(setLogisticTest(id, { link: 'probit' }, 0.9)(set)).toBe(set);
    expect(setLogisticTest(id, { grouped: { responders: 'a', total: 'a' } }, 0.9)(set)).toBe(set);
    const back = parseProjectWithNotes(stringifyProject(set));
    expect(back.project.analyses?.find((a) => a.id === id)?.logistic).toEqual({ xAt: 90, grouped, link: 'probit' });
    const bad = JSON.parse(stringifyProject(set));
    bad.project.analyses.find((a: { id: string }) => a.id === id).logistic = { grouped: { responders: 'a' }, link: 'log' };
    const notes = parseProjectWithNotes(JSON.stringify(bad));
    expect(notes.project.analyses?.find((a) => a.id === id)?.logistic).toEqual({});
    expect(notes.notes.join(' ')).toMatch(/grouped could not be read/);
    expect(notes.notes.join(' ')).toMatch(/link had an invalid value/);
  });
});
