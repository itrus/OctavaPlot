import type { Group } from '../types';

/**
 * The cells of a column of a table as a test reads them: from the first row to the last one with a value (the empty rows
 * after it are not cells), a value left out (empty, excluded or not a number) as null, and how many of each were left out.
 */
export function scanColumn(group: Group): { cells: Array<number | null>; missing: number; excluded: number } {
  const last = group.observations.reduce((at, o, i) => (o.value !== null ? i : at), -1);
  const seen = group.observations.slice(0, last + 1);
  return {
    cells: seen.map((o) => (o.value !== null && !o.excluded && Number.isFinite(o.value) ? o.value : null)),
    missing: seen.filter((o) => o.value === null).length,
    excluded: seen.filter((o) => o.value !== null && o.excluded).length,
  };
}
