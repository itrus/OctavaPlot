import { describe, expect, it } from 'vitest';
import type { TableKind } from '../types';
import { ANALYSIS_ENTRIES, ANALYSIS_TYPES, entryApplies } from './analysis';

const KINDS: TableKind[] = ['column', 'xy', 'grouped', 'contingency', 'survival'];
const offered = (table: TableKind) => ANALYSIS_ENTRIES.filter((e) => entryApplies(e, table)).map((e) => e.id);

describe('the entries of the Analyze menu and the New analysis window', () => {
  it('make the three tests of groups one entry, placed where the first of them was, and keep every other analysis as it was', () => {
    const ids = ANALYSIS_ENTRIES.map((e) => e.id);
    expect(ids.filter((id) => id === 'groups')).toHaveLength(1);
    expect(ids).not.toContain('onesample');
    expect(ids).not.toContain('twogroup');
    expect(ids).not.toContain('multigroup');
    expect(ANALYSIS_ENTRIES.find((e) => e.id === 'groups')?.kinds).toEqual(['onesample', 'twogroup', 'multigroup']);
    expect(ids.indexOf('groups')).toBe(ANALYSIS_TYPES.findIndex((a) => a.kind === 'onesample'));
    // Every kind is reachable through exactly one entry.
    expect(ANALYSIS_ENTRIES.flatMap((e) => e.kinds).sort()).toEqual(ANALYSIS_TYPES.map((a) => a.kind).sort());
  });

  it('offer for a column table no regression of X and Y or contingency analysis (the multiple regression of its columns); for a contingency table only the analyses of counts', () => {
    expect(offered('column')).toEqual(['descriptive', 'groups', 'correlation', 'matched', 'assumptions', 'outliers', 'repeated', 'multiple']);
    expect(offered('grouped')).toEqual(['descriptive', 'groups', 'correlation', 'twoway']);
    expect(offered('xy')).toEqual(['descriptive', 'correlation', 'nonlinear', 'regression', 'logistic', 'multiple', 'auc']);
    expect(offered('contingency')).toEqual(['matched', 'contingency']);
    // A survival table has the log-rank test (the survival summary was in JavaScript and is gone; every analysis is calculated by R).
    expect(offered('survival')).toEqual(['logrank']);
  });

  it('leave no kind of table without an analysis', () => {
    for (const k of KINDS) expect(offered(k).length).toBeGreaterThan(0);
  });
});
