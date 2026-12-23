import { layoutOf, xySeries } from '../../table/tableLayout';
import type { DataTable, Id, RegressionTest } from '../../types';
import { scanColumn } from '../columns';
import { STATS_PROTOCOL } from '../rReply';

/**
 * Growth curves with random slopes (contract 94, plan item 7.6), a choice of the Options of the linear regression: an XY table whose X is the time, every Y
 * series a group and every replicate column of a series a subject (a mouse, a patient) measured at the times of the rows. The visits may differ between the
 * rows (the X column) and a subject may miss some; each subject has its own line (a random intercept and slope, or an intercept only), and the average slopes
 * of the groups are compared (lme4::lmer with Kenward and Roger's degrees of freedom).
 */

/** The random effects as they are kept: a random slope (and intercept) unless the intercept alone is chosen. */
export const normalGrowth = (growth: RegressionTest['growth']): RegressionTest['growth'] => (growth === undefined ? undefined : { random: growth.random === 'intercept' ? 'intercept' : 'slope' });

interface GrowthSubject {
  /** The place of the replicate column in its series, from 1: what the subject is called. */
  number: number;
  x: number[];
  y: number[];
}

interface GrowthGroup {
  id: Id;
  label: string;
  subjects: GrowthSubject[];
}

export interface GrowthInput {
  xLabel: string;
  /** The series with a pair of values, in the order of the table. */
  groups: GrowthGroup[];
  /** The names of the series with no pair. */
  empty: string[];
  /** Why this table cannot be analysed; null when it can. */
  refusal: string | null;
}

const refused = (refusal: string): GrowthInput => ({ xLabel: '', groups: [], empty: [], refusal });

export function growthInput(table: DataTable): GrowthInput {
  if (table.kind !== 'xy') return refused('Growth curves need an XY table: the time as X, each Y series a group and each replicate column a subject.');
  if (table.groups[0]?.time) return refused('Growth curves need numbers: the X values here are dates or times.');
  if (layoutOf(table).kind !== 'replicates') return refused('Growth curves need replicates: give each Y series two or more replicate columns (the subjects of the group) in the layout of the table.');
  const xGroup = table.groups[0];
  const xs = scanColumn(xGroup).cells;
  const all = xySeries(table).map((s): GrowthGroup => ({
    id: s.id,
    label: s.name,
    subjects: s.columns.map((g, j) => {
      const ys = scanColumn(g).cells;
      const x: number[] = [];
      const y: number[] = [];
      for (let i = 0; i < Math.min(xs.length, ys.length); i += 1) if (xs[i] !== null && ys[i] !== null) { x.push(xs[i] as number); y.push(ys[i] as number); }
      return { number: j + 1, x, y };
    }),
  }));
  const groups = all.filter((g) => g.subjects.some((s) => s.x.length > 0));
  const empty = all.filter((g) => !g.subjects.some((s) => s.x.length > 0)).map((g) => g.label);
  if (groups.length === 0) return { xLabel: xGroup.name, groups, empty, refusal: 'The table has no pair of time and value.' };
  return { xLabel: xGroup.name, groups, empty, refusal: null };
}

/** The request of protocol 1 (null when the table is refused or the choice is not made). */
export function growthRequest(test: RegressionTest, level: number, input: GrowthInput) {
  if (input.refusal || !test.growth) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'growth' as const,
    options: { level, random: normalGrowth(test.growth)!.random },
    input: { design: 'growth' as const, groups: input.groups.map((g) => ({ id: g.id, subjects: g.subjects.map((s) => ({ x: s.x, y: s.y })) })) },
  };
}
export type GrowthRequest = NonNullable<ReturnType<typeof growthRequest>>;
