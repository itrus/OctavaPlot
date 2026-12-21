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
  it('is written with its degree, goes back to no setting at degree 1, and is replaced by the origin when that is chosen', () => {
    const cubic = setRegressionTest('reg', { origin: false, degree: 3 }, 0.95)(base());
    expect(regression(cubic)?.regression).toEqual({ origin: false, degree: 3 });
    expect(setRegressionTest('reg', { origin: false, degree: 3 }, 0.95)(cubic)).toBe(cubic);
    const quadratic = setRegressionTest('reg', { origin: false, degree: 2 }, 0.95)(cubic);
    expect(regression(quadratic)?.regression).toEqual({ origin: false, degree: 2 });
    expect(regression(setRegressionTest('reg', { origin: false, degree: 1 }, 0.95)(cubic))).not.toHaveProperty('regression');
    expect(regression(setRegressionTest('reg', { origin: true, degree: 3 }, 0.95)(cubic))?.regression).toEqual({ origin: true });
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

  it('keeps the origin and leaves the degree out, with a note, when a file asks for both', () => {
    const back = read({ origin: true, degree: 2 });
    expect(regression(back.project)?.regression).toEqual({ origin: true });
    expect(back.notes.join(' ')).toMatch(/not fitted through the origin/);
  });
});
