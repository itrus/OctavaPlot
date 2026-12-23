import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setRegressionTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { BAD71, GIVEN71, JUMP_FREE71, JUMP_GIVEN71, OUTSIDE71, STEP71 } from '../__tests__/trendReplies';
import { normalRegressionTest, regressionRequest } from '../regression';
import { readRegressionReply } from '../regressionReply';
import { regressionRScript } from '../rScript';
import { parseSegmentedAt } from '../regressionSettings';
import { segmentedNotes, segmentedTables } from './segmentedText';

const readLm = (reply: unknown) => {
  const r = readRegressionReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { s: 'Step' };
const sheetOf = (reply: unknown) => {
  const res = readLm(reply).results[0];
  return segmentedTables([{ id: 's', segmented: res.segmented }], labels, 0.95)[0];
};
const cell = (t: ReturnType<typeof sheetOf>, key: string) => t.sheet.rows.find((r) => r.key === key)?.cells[0];

describe('a segmented regression with a given breakpoint or a jump', () => {
  it('matches lm at the given breakpoint (R by hand: lm(y ~ x + pmax(0, x - 10)))', () => {
    // R by hand: coefficients 0.2474129, 0.7067662, 1.5323790 (SE 0.5345896, 0.0760964, 0.1283509), RSS on 17 df, F against one line 142.5392 on 1 and 17 df.
    const s = readLm(GIVEN71).results[0].segmented!;
    expect(s.breakpoint!.fixed).toBe(true);
    expect(s.breakpoint!.estimate.value).toBe(10);
    expect(s.breakpoint!.intervalMethod).toBe('given');
    const c = Object.fromEntries(s.coefficients!.map((k) => [k.name, k]));
    expect(c['Intercept'].estimate.value).toBeCloseTo(0.2474129, 6);
    expect(c['Slope before'].se.value).toBeCloseTo(0.0760964, 6);
    expect(c['Slope change'].estimate.value).toBeCloseTo(1.532379, 6);
    expect(c['Jump']).toBeUndefined();
    expect(s.df).toBe(17);
    expect(s.comparison!.df1).toBe(1);
    expect(s.comparison!.statistic.value).toBeCloseTo(142.5392, 3);
  });
  it('matches lm with a step at the given breakpoint, and shows the jump rows', () => {
    // R by hand: lm(y ~ x + pmax(0, x - 10) + I(x > 10)): jump 2.920606 (SE 0.2401198), slope before 0.5106061, change 1.4887879, 16 df, F 761.2675 on 2 and 16 df.
    const s = readLm(JUMP_GIVEN71).results[0].segmented!;
    const c = Object.fromEntries(s.coefficients!.map((k) => [k.name, k]));
    expect(c['Jump'].estimate.value).toBeCloseTo(2.920606, 6);
    expect(c['Jump'].se.value).toBeCloseTo(0.2401198, 6);
    expect(c['Slope before'].estimate.value).toBeCloseTo(0.5106061, 6);
    expect(c['Slope after'].estimate.value).toBeCloseTo(1.9993939, 6);
    expect(s.df).toBe(16);
    expect(s.comparison!.df1).toBe(2);
    expect(s.comparison!.statistic.value).toBeCloseTo(761.2675, 3);
    const t = sheetOf(JUMP_GIVEN71);
    expect(cell(t, 'psiSe')).toBe('given');
    expect(cell(t, 'psiCi')).toBe('given');
    expect(cell(t, 'jump')).toBeDefined();
    expect(cell(t, 'f')).toContain('(2, 16)');
    expect(t.note).toContain('conditional on it');
    expect(segmentedNotes([{ id: 's', segmented: s }], labels)).toEqual([]);
  });
  it('searches the breakpoint with a jump: a profile interval, df n - 5, the F test on 3 df', () => {
    const s = readLm(JUMP_FREE71).results[0].segmented!;
    expect(s.breakpoint!.fixed).toBe(false);
    expect(s.breakpoint!.intervalMethod).toBe('profile');
    expect(s.breakpoint!.estimate.value).toBeCloseTo(10.1175, 3);
    expect(s.breakpoint!.interval[0].value).toBeLessThanOrEqual(s.breakpoint!.estimate.value);
    expect(s.df).toBe(15);
    expect(s.comparison!.df1).toBe(3);
    expect(s.coefficients!.some((k) => k.name === 'Jump')).toBe(true);
    expect(cell(sheetOf(JUMP_FREE71), 'psiCi')).not.toBe('given');
    // Between two neighbouring X the fit does not change, so the search finds a gap (checked by hand: the residual sum of squares is 1.135939 at 10.0001, 10.1175, 10.4525 and 10.5).
    expect(segmentedNotes([{ id: 's', segmented: s }], labels).map((w) => w.text).join(' ')).toContain('every breakpoint from 10 to 11 fits equally well');
  });
  it('says why a breakpoint outside the range has no fit, and refuses one that is not a number', () => {
    expect(readLm(OUTSIDE71).results[0].segmented!.unavailable).toBe('the given breakpoint is not inside the range of x');
    expect(readRegressionReply(BAD71).ok).toBe(false);
  });
});

const input = { series: [{ id: 's', label: 's', incomplete: 0, x: STEP71.x, y: STEP71.y }], empty: [] as string[], xLabel: 'X', pooled: false, refusal: null };

describe('the settings of a given breakpoint and a jump', () => {
  it('are kept only with a segmented regression and without weights, and go into the request', () => {
    expect(normalRegressionTest({ origin: false, segmentedAt: 10, segmentedJump: true })).toEqual({ origin: false });
    expect(normalRegressionTest({ origin: false, segmented: true, weighting: '1/y', segmentedAt: 10 }).segmentedAt).toBeUndefined();
    expect(normalRegressionTest({ origin: false, segmented: true, segmentedAt: 10, segmentedJump: true })).toEqual({ origin: false, segmented: true, segmentedAt: 10, segmentedJump: true });
    expect(regressionRequest(0.95, input, { origin: false, segmented: true, segmentedAt: 10, segmentedJump: true })!.options).toMatchObject({ segmented: true, segmentedAt: 10, segmentedJump: true });
    expect(regressionRequest(0.95, input, { origin: false, segmented: true })!.options).not.toHaveProperty('segmentedAt');
  });
  it('reads what is typed', () => {
    expect(parseSegmentedAt('')).toEqual({});
    expect(parseSegmentedAt(' 12.5 ')).toEqual({ value: 12.5 });
    expect(parseSegmentedAt('ten').error).toBeDefined();
  });
  it('survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const test = { origin: false, segmented: true as const, segmentedAt: 10, segmentedJump: true as const };
    const a = setRegressionTest('r', test, 0.95)(addAnalysis('r', 'xy', 'regression')(xy));
    expect(a.analyses?.find((x) => x.id === 'r')?.regression).toEqual(test);
    const back = parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'r')?.regression;
    expect(back?.segmentedAt).toBe(10);
    expect(back?.segmentedJump).toBe(true);
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; regression: { segmentedAt: unknown; segmentedJump: unknown } }> } };
    const r = raw.project.analyses.find((x) => x.id === 'r')!.regression;
    r.segmentedAt = 'ten';
    r.segmentedJump = 'yes';
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/segmentedAt could not be read/);
    expect(parsed.notes.join(' ')).toMatch(/segmentedJump could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'r')?.regression?.segmentedAt).toBeUndefined();
  });
  it('write an R script that fits lm at the given breakpoint, with the jump column', () => {
    const s = (test: object) => regressionRScript(regressionRequest(0.95, input, { origin: false, segmented: true, ...test })!, { s: 'A' }, 'T', 'X');
    const given = s({ segmentedAt: 10, segmentedJump: true });
    expect(given).toContain('psi <- 10');
    expect(given).toContain('as.numeric(sg$x > psi)');
    expect(given).toContain('df1 <- 2');
    expect(given).not.toContain('nls(');
    expect(s({ segmentedJump: true })).toContain('grid <- grid[grid < u[m - 1]]');
    expect(s({})).toContain('nls(y ~ b0');
  });
});
