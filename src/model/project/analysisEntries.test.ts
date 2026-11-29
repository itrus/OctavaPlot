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

  it('offer for a column table no regression or contingency analysis; for a contingency table only the analyses of counts', () => {
    expect(offered('column')).toEqual(['descriptive', 'groups', 'correlation', 'matched']);
    expect(offered('grouped')).toEqual(['descriptive', 'groups', 'correlation']);
    expect(offered('xy')).toEqual(['descriptive', 'correlation', 'regression']);
    expect(offered('contingency')).toEqual(['matched', 'contingency']);
    // A survival table has no analysis: the survival summary was in JavaScript, and every analysis is calculated by R now.
    expect(offered('survival')).toEqual([]);
  });

  it('leave no kind of table without an analysis but the survival table', () => {
    for (const k of KINDS.filter((x) => x !== 'survival')) expect(offered(k).length).toBeGreaterThan(0);
  });
});
