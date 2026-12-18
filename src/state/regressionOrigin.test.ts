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
