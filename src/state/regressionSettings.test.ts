import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../model/defaults';
import type { Project } from '../model/types';
import { addAnalysis, addDataTable, setRegressionTest } from './commands';
import { parseProjectWithNotes, stringifyProject } from './serialize';

const base = (): Project => addAnalysis('reg', 'xy', 'regression')(addDataTable('xy', 'xy', { sample: true })(createEmptyProject()));
const regression = (p: Project) => p.analyses?.find((a) => a.id === 'reg');

describe('the setting of a linear regression through the origin', () => {
  it('is written only when it is on, and goes back to no setting when it is turned off', () => {
    const on = setRegressionTest('reg', { origin: true }, 0.9)(base());
    expect(regression(on)).toMatchObject({ kind: 'regression', level: 0.9, regression: { origin: true } });
    const off = setRegressionTest('reg', { origin: false }, 0.9)(on);
    expect(regression(off)?.level).toBe(0.9);
    expect(regression(off)).not.toHaveProperty('regression');
  });

  it('makes no new project for the same settings, and ignores another kind of analysis and a level that is not one', () => {
    const on = setRegressionTest('reg', { origin: true }, 0.95)(base());
    expect(setRegressionTest('reg', { origin: true }, 0.95)(on)).toBe(on);
    const plain = base();
    expect(setRegressionTest('reg', { origin: false }, 0.95)(plain)).toBe(plain);
    expect(setRegressionTest('reg', { origin: true }, 1.5)(plain)).toBe(plain);
    const other = addAnalysis('d', 'xy', 'descriptive')(plain);
    expect(setRegressionTest('d', { origin: true }, 0.95)(other)).toBe(other);
  });

  it('is kept in the file, and a file without it (every older file) reads as a line with an intercept', () => {
    const on = setRegressionTest('reg', { origin: true }, 0.95)(base());
    const back = parseProjectWithNotes(stringifyProject(on));
    expect(regression(back.project)?.regression).toEqual({ origin: true });
    expect(back.notes).toEqual([]);
    const plain = parseProjectWithNotes(stringifyProject(base()));
    expect(regression(plain.project)).not.toHaveProperty('regression');
  });

  it('is read as no setting, with a note, when it is not one this version knows', () => {
    const json = JSON.parse(stringifyProject(base())) as { project: { analyses: Array<Record<string, unknown>> } };
    json.project.analyses[0].regression = { origin: 'yes' };
    const read = parseProjectWithNotes(JSON.stringify(json));
    expect(regression(read.project)).not.toHaveProperty('regression');
    expect(read.notes.join(' ')).toMatch(/regression could not be read/);
  });
});

describe('the setting of a polynomial regression', () => {
  it('is written with its degree, goes back to no setting at degree 1, and keeps its degree through the origin', () => {
    const cubic = setRegressionTest('reg', { origin: false, degree: 3 }, 0.95)(base());
    expect(regression(cubic)?.regression).toEqual({ origin: false, degree: 3 });
    expect(setRegressionTest('reg', { origin: false, degree: 3 }, 0.95)(cubic)).toBe(cubic);
    const quadratic = setRegressionTest('reg', { origin: false, degree: 2 }, 0.95)(cubic);
    expect(regression(quadratic)?.regression).toEqual({ origin: false, degree: 2 });
    expect(regression(setRegressionTest('reg', { origin: false, degree: 1 }, 0.95)(cubic))).not.toHaveProperty('regression');
    expect(regression(setRegressionTest('reg', { origin: true, degree: 3 }, 0.95)(cubic))?.regression).toEqual({ origin: true, degree: 3 });
    expect(regression(setRegressionTest('reg', { origin: false, degree: 12 }, 0.95)(cubic))).not.toHaveProperty('regression');
  });

  it('is kept in the file', () => {
    const cubic = setRegressionTest('reg', { origin: false, degree: 3 }, 0.95)(base());
    const back = parseProjectWithNotes(stringifyProject(cubic));
    expect(regression(back.project)?.regression).toEqual({ origin: false, degree: 3 });
    expect(back.notes).toEqual([]);
  });

  const read = (setting: unknown) => {
    const json = JSON.parse(stringifyProject(base())) as { project: { analyses: Array<Record<string, unknown>> } };
    json.project.analyses[0].regression = setting;
    return parseProjectWithNotes(JSON.stringify(json));
  };

  it('is read as a straight line, with a note, when the degree is not a whole number from 1 to 10', () => {
    for (const degree of [11, 0, 2.5, '3']) {
      const back = read({ origin: false, degree });
      expect(regression(back.project)).not.toHaveProperty('regression');
      expect(back.notes.join(' ')).toMatch(/degree could not be read/);
    }
    const one = read({ origin: false, degree: 1 });
    expect(regression(one.project)).not.toHaveProperty('regression');
    expect(one.notes).toEqual([]);
  });

  it('keeps both the origin and the degree when a file asks for both (since 21 Dec 2026)', () => {
    const back = read({ origin: true, degree: 2 });
    expect(regression(back.project)?.regression).toEqual({ origin: true, degree: 2 });
    expect(back.notes).toEqual([]);
  });
});

describe('the setting of a power of Y', () => {
  const read = (setting: unknown) => {
    const json = JSON.parse(stringifyProject(base())) as { project: { analyses: Array<Record<string, unknown>> } };
    json.project.analyses[0].regression = setting;
    return parseProjectWithNotes(JSON.stringify(json));
  };

  it('is written with the power, with a degree too, and goes back to no setting at 1', () => {
    const log = setRegressionTest('reg', { origin: false, power: 0 }, 0.95)(base());
    expect(regression(log)?.regression).toEqual({ origin: false, power: 0 });
    expect(setRegressionTest('reg', { origin: false, power: 0 }, 0.95)(log)).toBe(log);
    expect(regression(setRegressionTest('reg', { origin: false, degree: 2, power: -0.5 }, 0.95)(log))?.regression).toEqual({ origin: false, degree: 2, power: -0.5 });
    expect(regression(setRegressionTest('reg', { origin: false, power: 1 }, 0.95)(log))).not.toHaveProperty('regression');
  });

  it('is never kept with the origin, nor when it is not one of the powers offered', () => {
    expect(regression(setRegressionTest('reg', { origin: true, power: 0 }, 0.95)(base()))?.regression).toEqual({ origin: true });
    expect(regression(setRegressionTest('reg', { origin: false, power: 3 }, 0.95)(base()))).not.toHaveProperty('regression');
  });

  it('is kept in the file', () => {
    const p = setRegressionTest('reg', { origin: false, degree: 3, power: 0.5 }, 0.95)(base());
    const back = parseProjectWithNotes(stringifyProject(p));
    expect(regression(back.project)?.regression).toEqual({ origin: false, degree: 3, power: 0.5 });
    expect(back.notes).toEqual([]);
  });

  it('is read as Y, with a note, when the power is not one offered, and is left out, with a note, through the origin', () => {
    for (const power of [3, -3, '0', 0.25]) {
      const back = read({ origin: false, power });
      expect(regression(back.project)).not.toHaveProperty('regression');
      expect(back.notes.join(' ')).toMatch(/power could not be read \(one of -2, -1, -0\.5, 0, 0\.5, 1 and 2\); Y is fitted as it is/);
    }
    const one = read({ origin: false, power: 1 });
    expect(regression(one.project)).not.toHaveProperty('regression');
    expect(one.notes).toEqual([]);
    const both = read({ origin: true, power: -1 });
    expect(regression(both.project)?.regression).toEqual({ origin: true });
    expect(both.notes.join(' ')).toMatch(/power was left out: a power of Y is not fitted through the origin/);
  });
});
