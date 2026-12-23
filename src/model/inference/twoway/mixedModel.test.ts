import { describe, expect, it } from 'vitest';
import { createGroupedTable } from '../../defaults';
import type { DataTable } from '../../types';
import { interpretationText } from '../methods';
import { twoWayRScript } from '../rScript';
import { CLASSICAL87, FULL87, MISSING_87, MISS87 } from '../__tests__/repeatedReplies';
import { twoWayInput, twoWayRequest } from './twoway';
import { readTwoWayReply, type TwoWayReply } from './twowayReply';
import { twoWayInterpretation, twoWaySheet } from './twowayText';

/** The two-way design with repeated measures that keeps the subjects with missing values: a mixed-effects model, Kenward-Roger F tests (contract 87). */

const read = (raw: unknown): TwoWayReply => {
  const r = readTwoWayReply(raw);
  if (!r.ok) throw new Error('unreadable');
  return r.reply;
};
const labels = { r1: 'One', r2: 'Two', r3: 'Three', A: 'Group A', B: 'Group B' };
const sample = (): DataTable => createGroupedTable('G', true, { kind: 'replicates', n: 3 });

describe('the input', () => {
  const blank = (): DataTable => {
    const t = sample();
    return { ...t, groups: t.groups.map((g, i) => (i === 0 ? { ...g, observations: g.observations.map((o, k) => (k === 0 ? { ...o, value: null } : o)) } : g)) };
  };

  it('keeps a subject that misses a value, with null in its place, and says so', () => {
    const input = twoWayInput(blank(), true, true);
    expect(input.refusal).toBeNull();
    expect(input.subjects).toHaveLength(6);
    expect(input.subjects?.[0].values.filter((v) => v === null)).toHaveLength(1);
    expect(input.notes.join(' ')).toMatch(/1 subject with values missing was kept with the values it has \(1 value missing in all\)/);
    expect(twoWayInput(blank(), true, false).subjects).toHaveLength(5);
  });

  it('asks R for the model, and for no comparisons', () => {
    const req = twoWayRequest({ ssType: 'III', postHoc: 'series', repeated: true, keepMissing: true }, 0.95, twoWayInput(blank(), true, true));
    expect(req?.options).toEqual({ level: 0.95, ssType: 'III', postHoc: 'none', repeated: true, mixedModel: true });
    const plain = twoWayRequest({ ssType: 'III', postHoc: 'series', repeated: true }, 0.95, twoWayInput(blank(), true));
    expect(plain?.options).toEqual({ level: 0.95, ssType: 'III', postHoc: 'series', repeated: true });
  });
});

describe('the replies of R', () => {
  const terms = (raw: unknown) => {
    const g = read(raw).results[0];
    if (g.anova.unavailable !== undefined) throw new Error('no anova');
    return g.anova.terms;
  };
  const near = (a: number, b: number, digits = 6) => expect(Math.abs(a - b) / Math.abs(b)).toBeLessThan(10 ** -digits);

  it('with complete data gives the F, df and p of the classical mixed ANOVA', () => {
    const m = terms(FULL87);
    const c = terms(CLASSICAL87);
    for (let i = 0; i < 3; i += 1) {
      near(m[i].f.value, c[i].f.value, 6);
      near(m[i].p.value, c[i].p.value, 5);
      near(m[i].dfError.value, c[i].dfError.value, 8);
    }
    expect(read(FULL87).options.mixedModel).toBe(true);
    expect(read(CLASSICAL87).options.mixedModel).toBe(false);
  });

  it('with missing values matches the Kenward-Roger test against the model without the term (independent lmer fits, nested model by hand)', () => {
    const t = terms(MISS87);
    near(t[0].f.value, 217.4081, 6); near(t[0].dfError.value, 9.049565, 6); near(t[0].p.value, 2.240237e-8, 6);
    near(t[1].f.value, 0.4461924, 6); near(t[1].dfError.value, 5.990407, 6); near(t[1].p.value, 0.5290296, 6);
    near(t[2].f.value, 0.7097986, 6); near(t[2].dfError.value, 9.049565, 6); near(t[2].p.value, 0.517193, 6);
    const g = read(MISS87).results[0];
    expect(g.model).toMatchObject({ values: 21, missing: 3, subjects: 8, singular: false });
    expect(g.cells.reduce((s, c) => s + c.n, 0)).toBe(21);
    expect(MISSING_87.flat().filter((v) => v === null)).toHaveLength(3);
  });

  it('shows no sums of squares, and the variance components, in the sheet and the words', () => {
    const reply = read(MISS87);
    const sheet = twoWaySheet(reply, labels, 'three', 4);
    expect(sheet.corner).toBe('Two-way mixed-effects model');
    expect(sheet.columns.map((c) => c.label)).toEqual(['Categories (within)', 'Series (between)', 'Categories × series', 'Value']);
    const keys = sheet.rows.map((r) => r.key);
    expect(keys).toEqual(expect.arrayContaining(['df', 'dfe', 'f', 'p', 'sdsub', 'sdres', 'icc']));
    expect(keys).not.toContain('ss');
    expect(keys).not.toContain('peta');
    const text = interpretationText(twoWayInterpretation(reply, labels, 'Two-way'));
    expect(text).toContain('Kenward-Roger');
    expect(text).toContain('The model kept 8 subjects and 21 values (3 missing)');
    expect(text).not.toContain('partial eta squared');
    expect(interpretationText(twoWayInterpretation(read(CLASSICAL87), labels, 'Two-way'))).not.toContain('Kenward-Roger F test');
  });
});

describe('the R script', () => {
  it('is the model and the Kenward-Roger tests, with NA for a missing value', () => {
    const input = twoWayInput({ ...sample(), groups: sample().groups.map((g, i) => (i === 0 ? { ...g, observations: g.observations.map((o, k) => (k === 0 ? { ...o, value: null } : o)) } : g)) }, true, true);
    const req = twoWayRequest({ ssType: 'III', postHoc: 'none', repeated: true, keepMissing: true }, 0.95, input);
    if (!req) throw new Error('no request');
    const script = twoWayRScript(req, {}, 'G');
    expect(script).toContain('lmer(y ~ cat_ * ser_ + (1 | subject)');
    expect(script).toContain('KRmodcomp(m, diag(length(fixef(m)))[asg == a, , drop = FALSE])');
    expect(script).toMatch(/c\(NA, /);
  });
});
