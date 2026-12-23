import { describe, expect, it } from 'vitest';
import { NESTED_89, NESTED_89_CELLS, NESTED_89_ONE } from '../__tests__/nestedReplies';
import { interpretationText } from '../methods';
import type { TwoWayInput } from '../twoway/twoway';
import { nestedRequest } from './nested';
import { readNestedReply } from './nestedReply';
import { nestedRScript } from './nestedScript';
import { nestedInterpretation, nestedNotes, nestedSheet, nestedSummary } from './nestedText';

/**
 * Nested replicates (contract 89). The reference numbers are those of the classical ANOVA formulas of this balanced design written out in R by hand (4 experiments,
 * 2 groups, 3 wells in each plate; the REML estimates equal the ANOVA ones when they are positive): MS(wells) = 0.13833333, plate variance (MS(plates) - MS(wells)) / 3 = 0.46180556,
 * experiment variance (MS(experiments) - MS(plates)) / 6 = 0.17518519, F of the groups = MS(groups) / MS(plates) = 13.598305 on 1 and 3 df, the SE of a group mean
 * sqrt((3 s2_exp + 3 s2_plate + s2_well) / 12) = 0.41324988, the SE of the difference sqrt(2 MS(plates) / 12) = 0.50394279.
 */

const read = (raw: unknown) => {
  const r = readNestedReply(raw);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { Control: 'Control', Drug: 'Drug' };
const input: TwoWayInput = {
  cells: NESTED_89_CELLS.map((c) => ({ ...c, label: c.id })),
  rows: ['E1', 'E2', 'E3', 'E4'].map((id) => ({ id, label: id })),
  columns: ['Control', 'Drug'].map((id) => ({ id, label: id })),
  notes: [],
  refusal: null,
};

describe('the request', () => {
  it('is the two-way cells with the level only, and none for a refused table', () => {
    const req = nestedRequest(0.9, input)!;
    expect(req.procedure).toBe('nested');
    expect(req.options).toEqual({ level: 0.9 });
    expect(req.input.design).toBe('twoway');
    expect(req.input.cells).toHaveLength(8);
    expect(nestedRequest(0.95, { ...input, refusal: 'no' })).toBeNull();
  });
});

describe('the reply', () => {
  const g = read(NESTED_89).results[0];
  it('splits the variance into experiments, plates and wells as the ANOVA formulas do', () => {
    expect(g.components.map((c) => c.level)).toEqual(['experiment', 'plate', 'well']);
    expect(g.components[0].variance.value).toBeCloseTo(0.17518519, 6);
    expect(g.components[1].variance.value).toBeCloseTo(0.46180556, 6);
    expect(g.components[2].variance.value).toBeCloseTo(0.13833333, 6);
    expect(g.components.reduce((a, c) => a + c.share.value, 0)).toBeCloseTo(1, 12);
    expect(g.components[1].sd.value).toBeCloseTo(Math.sqrt(0.46180556), 6);
    expect(g.singular).toBe(false);
    expect([g.n, g.plates, g.experiments]).toEqual([24, 8, 4]);
  });
  it('tests the groups by the Kenward-Roger F (13.598305 on 1 and 3 df)', () => {
    if (g.test.unavailable !== undefined) throw new Error('no test');
    expect(g.test.statistic?.value.value).toBeCloseTo(13.598305, 5);
    expect(g.test.statistic?.df.map((x) => x.value)).toEqual([1, expect.closeTo(3, 8)]);
  });
  it('has the group means with the SE that allows for the nesting (0.41324988) and the naive SE of the wells (0.14052571, 0.30028396)', () => {
    expect(g.groups.map((x) => x.modelMean!.value.value)).toEqual([expect.closeTo(10.466667, 5), expect.closeTo(12.325, 5)]);
    expect(g.groups[0].modelMean!.se.value).toBeCloseTo(0.41324988, 6);
    expect(g.groups[0].naiveSe.value).toBeCloseTo(0.14052571, 6);
    expect(g.groups[1].naiveSe.value).toBeCloseTo(0.30028396, 6);
    expect(g.groups[0].modelMean!.se.value).toBeGreaterThan(g.groups[0].naiveSe.value);
    expect(g.groups.map((x) => [x.n, x.plates])).toEqual([[12, 4], [12, 4]]);
  });
  it('has the difference of the groups with the SE 0.50394279, on 3 df', () => {
    const p = g.pairwise![0];
    expect(p.estimate!.value).toBeCloseTo(1.858333, 5);
    expect(p.se!.value).toBeCloseTo(0.50394279, 6);
    expect(p.df!.value).toBeCloseTo(3, 6);
    expect(p.interval![0].value).toBeCloseTo(1.858333 - 3.182446 * 0.50394279, 4);
  });
  it('is refused with the reason when no plate has two wells', () => {
    const f = read(NESTED_89_ONE);
    expect(f.status).toBe('failed');
    expect(f.results[0].test.unavailable).toMatch(/no plate has two wells/);
    expect(nestedNotes(f.results[0], input, labels).some((n) => n.text.includes('no plate has two wells'))).toBe(true);
    expect(nestedSheet(f, labels).rows.length).toBeGreaterThan(0);
  });
});

describe('the sheet, the Interpretation and the summary', () => {
  const reply = read(NESTED_89);
  it('has a column for each group and one of the comparison, with the two standard errors and the shares of the variance', () => {
    const sheet = nestedSheet(reply, labels, 'four', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Control', 'Drug', 'Comparison']);
    const cell = (key: string, i: number) => sheet.rows.find((r) => r.key === key)?.cells[i];
    expect(cell('mmse', 0)).toBe('0.4132');
    expect(cell('naive', 0)).toBe('0.1405');
    expect(cell('n', 2)).toBe('24');
    expect(cell('exps', 2)).toBe('4');
    expect(sheet.rows.find((r) => r.key === 'sd-plate')?.label).toBe('SD between plates within experiments');
    expect(cell('share-plate', 2)).toBe('59.56');
    expect(cell('p', 2)).toBe('0.0346');
  });
  it('says what each level adds and why the wells are not independent', () => {
    const text = interpretationText(nestedInterpretation(reply, labels, 'Nested replicates', 4));
    expect(text).toContain('59.56% between plates within experiments');
    expect(text).toContain('Wells are not independent samples');
    expect(text).toContain('Control 0.4132 against 0.1405 had every well been counted as independent');
    expect(text).toContain('nested mixed-effects model');
    expect(text).toContain('Kenward-Roger');
  });
  it('summarises with a warning for so few experiments', () => {
    const s = nestedSummary(reply, labels, 4);
    expect(s.analysed).toContain('24 wells in 8 plates from 4 experiments');
    expect(s.checks.some((c) => c.label === 'Number of experiments' && !c.ok)).toBe(true);
    expect(s.conclusions).toHaveLength(1);
  });
});

describe('the R script', () => {
  it('fits lmer with random experiments and plates, the Kenward-Roger test and the naive SE', () => {
    const script = nestedRScript(nestedRequest(0.95, input)!, labels, 'Wells');
    expect(script).toContain('m <- lmer(y ~ 0 + group + (1 | experiment) + (1 | plate), data = d, REML = TRUE, control = ctl)');
    expect(script).toContain('d$plate <- interaction(d$experiment, d$group, drop = TRUE)');
    expect(script).toContain('KRmodcomp(m, lmer(y ~ 1 + (1 | experiment) + (1 | plate)');
    expect(script).toContain('se.naive = naive');
    expect(script).toContain('data.frame(experiment = "E1", group = "Control", y = c(10.6, 10.9, 10.3))');
  });
});
