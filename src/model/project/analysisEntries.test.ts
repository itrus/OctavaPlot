import { describe, expect, it } from 'vitest';
import type { TableKind } from '../types';
import { ANALYSIS_ENTRIES, ANALYSIS_TYPES, analysisKindApplies, entryApplies, entryOfKind } from './analysis';

const KINDS: TableKind[] = ['column', 'xy', 'grouped', 'contingency', 'survival'];
const offered = (table: TableKind) => ANALYSIS_ENTRIES.filter((e) => entryApplies(e, table)).map((e) => e.id);
const membersFor = (id: string, table: TableKind) => ANALYSIS_ENTRIES.find((e) => e.id === id)?.kinds.filter((k) => analysisKindApplies(k, table));

describe('the entries of the Analyze menu and the New analysis window', () => {
  it('are ten, the analyses that belong together grouped in four families, and reach every analysis through exactly one entry', () => {
    expect(ANALYSIS_ENTRIES.map((e) => e.id)).toEqual(['descriptive', 'checks', 'groups', 'correlation', 'regressions', 'proportions', 'logrank', 'roc', 'bland', 'auc']);
    expect(ANALYSIS_ENTRIES.find((e) => e.id === 'groups')?.kinds).toEqual(['onesample', 'twogroup', 'multigroup', 'twoway', 'repeated']);
    expect(ANALYSIS_ENTRIES.find((e) => e.id === 'regressions')?.kinds).toEqual(['regression', 'nonlinear', 'logistic', 'multiple']);
    expect(ANALYSIS_ENTRIES.find((e) => e.id === 'checks')?.kinds).toEqual(['assumptions', 'outliers']);
    expect(ANALYSIS_ENTRIES.find((e) => e.id === 'proportions')?.kinds).toEqual(['contingency', 'matched']);
    expect(ANALYSIS_ENTRIES.flatMap((e) => e.kinds).sort()).toEqual(ANALYSIS_TYPES.map((a) => a.kind).sort());
  });

  it('give an analysis on its own the name of its kind, and a family a name that is no kind, with the question the window asks under it', () => {
    const kinds: string[] = ANALYSIS_TYPES.map((a) => a.kind);
    for (const e of ANALYSIS_ENTRIES) {
      if (e.kinds.length === 1) expect(e.id).toBe(e.kinds[0]);
      else {
        expect(kinds).not.toContain(e.id);
        expect(e.ask).toMatch(/\?$/);
      }
    }
  });

  it('find the entry of a kind', () => {
    expect(entryOfKind('nonlinear').id).toBe('regressions');
    expect(entryOfKind('twoway').id).toBe('groups');
    expect(entryOfKind('logrank').id).toBe('logrank');
  });

  it('offer for a table only the families and analyses that have a member for it', () => {
    expect(offered('column')).toEqual(['descriptive', 'checks', 'groups', 'correlation', 'regressions', 'proportions']);
    expect(offered('grouped')).toEqual(['descriptive', 'groups', 'correlation']);
    expect(offered('xy')).toEqual(['descriptive', 'correlation', 'regressions', 'roc', 'bland', 'auc']);
    expect(offered('contingency')).toEqual(['proportions']);
    // A survival table has the log-rank test (the survival summary was in JavaScript and is gone; every analysis is calculated by R).
    expect(offered('survival')).toEqual(['logrank']);
  });

  it('keep, under a family, only the members that suit the table (a column table has the multiple regression, not the regression of X and Y)', () => {
    expect(membersFor('regressions', 'column')).toEqual(['multiple']);
    expect(membersFor('regressions', 'xy')).toEqual(['regression', 'nonlinear', 'logistic', 'multiple']);
    expect(membersFor('groups', 'column')).toEqual(['onesample', 'twogroup', 'multigroup', 'repeated']);
    expect(membersFor('groups', 'grouped')).toEqual(['onesample', 'twogroup', 'multigroup', 'twoway']);
    expect(membersFor('proportions', 'contingency')).toEqual(['contingency', 'matched']);
    expect(membersFor('proportions', 'column')).toEqual(['matched']);
  });

  it('leave no kind of table without an analysis', () => {
    for (const k of KINDS) expect(offered(k).length).toBeGreaterThan(0);
  });
});
