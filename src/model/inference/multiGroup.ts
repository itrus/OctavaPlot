import type { Analysis, DataTable, Id, MultiGroupProcedure, MultiGroupTest, PostHoc } from '../types';
import { scanColumn } from './columns';
import { groupedAsColumns } from './groupedGroups';
import { STATS_PROTOCOL } from './rReply';

/**
 * The input of a test of three or more groups, and the request sent to R (protocol 1). What is sent and what it means:
 * - every column of a column table is one group, by its ID (the names stay in the browser); each value is an independent
 *   unit; an empty or excluded value is left out;
 * - a column with no value left is not sent (there is nothing to test), and is said in the notes with the results;
 * - one test of all the groups together (one-way ANOVA or Kruskal-Wallis) and, when asked for, a post-test of every pair.
 * Other table kinds are refused with a reason, never guessed.
 */

export const DEFAULT_MULTI_GROUP_TEST: MultiGroupTest = { procedure: 'anova', variances: 'classic', postHoc: 'tukey' };

/** The procedures: the rstatix functions, and the post-tests each allows (the first is its default). */
export const MULTI_GROUP_INFO: Record<MultiGroupProcedure, { label: string; about: string; rstatix: string; postHoc: readonly PostHoc[] }> = {
  anova: {
    label: 'One-way ANOVA (means)',
    about: "Whether the means of the groups differ (the classic F test, or Welch's, which does not assume equal variances; with eta squared)",
    rstatix: 'anova_test',
    postHoc: ['tukey', 'games_howell', 'pairwise_t', 'none'],
  },
  kruskal: {
    label: 'Kruskal-Wallis test (ranks)',
    about: 'Whether the locations of the groups differ (rank-based, with eta squared of H)',
    rstatix: 'kruskal_test',
    postHoc: ['dunn', 'conover', 'none'],
  },
};

/** The post-tests of every pair of groups, with what each does and the rstatix function that runs it. */
export const POST_HOC_INFO: Record<PostHoc, { label: string; about: string; rstatix: string }> = {
  tukey: { label: 'Tukey HSD (differences of means, with intervals; equal variances)', about: 'Every pair, as the difference of the means with a confidence interval; the usual choice after a classic ANOVA, when the variances can be taken as equal.', rstatix: 'tukey_hsd' },
  games_howell: { label: 'Games-Howell (differences of means, with intervals; unequal variances)', about: 'As Tukey, but does not assume equal variances or equal numbers of values: the choice after Welch\'s ANOVA or when the spreads differ.', rstatix: 'games_howell_test' },
  pairwise_t: { label: 'Pairwise t tests (pooled SD, Holm)', about: 'A t test for every pair with the SD of all the groups pooled, Holm-adjusted; p-values only, no intervals.', rstatix: 'pairwise_t_test' },
  dunn: { label: "Dunn's test (mean ranks, Holm)", about: 'The standard post-test of Kruskal-Wallis: a z test of the difference of the mean ranks for every pair. Conservative, and it makes no assumption about the spread of the ranks.', rstatix: 'dunn_test' },
  conover: { label: 'Conover-Iman test (mean ranks, Holm)', about: 'A t test of the difference of the mean ranks for every pair, using the rank variance of the Kruskal-Wallis test: more powerful than Dunn\'s test, so it finds more differences; it is also less conservative, and is meant for use after a significant overall test.', rstatix: 'conover_test' },
  none: { label: 'None', about: 'No comparison of the pairs: only the overall test.', rstatix: '' },
};

/** The settings of a multi-group analysis, with the defaults where it has none (an analysis of another kind has none). */
export const multiGroupTestOf = (analysis: Pick<Analysis, 'multiGroup'>): MultiGroupTest => ({ ...DEFAULT_MULTI_GROUP_TEST, ...analysis.multiGroup });

/** The name of the test as a heading: "One-way ANOVA", "Welch's one-way ANOVA", "Kruskal-Wallis test". */
export function multiGroupHeading(test: Pick<MultiGroupTest, 'procedure' | 'variances'>): string {
  return test.procedure === 'kruskal' ? 'Kruskal-Wallis test' : test.variances === 'welch' ? "Welch's one-way ANOVA" : 'One-way ANOVA';
}

/** One group: a column with its values (empty and excluded cells left out) and how many were left out. */
export interface MultiGroupColumn {
  id: Id;
  label: string;
  values: number[];
  missing: number;
  excluded: number;
}

/** A family of groups tested together: the columns of a column table, or the series of one category of a grouped table. */
interface MultiGroupFamily {
  /** "groups" for a column table; the ID of the category (its row) for a grouped table. */
  id: Id;
  /** The name of the category; empty for a column table. */
  label: string;
  columns: MultiGroupColumn[];
}

export interface MultiGroupInput {
  /** The columns that have values, in the order of the table (those of every family, for a grouped table). */
  columns: MultiGroupColumn[];
  /** The families tested: one for a column table, one for each category with at least 2 series with values for a grouped table. */
  families: MultiGroupFamily[];
  /** True for a grouped table: the request has families. */
  grouped: boolean;
  /** The names of the columns that have no value left (not tested). */
  empty: string[];
  /** The categories of a grouped table that have fewer than 2 series with values (not tested). */
  skipped: string[];
  /** Why this table cannot be tested; null when it can. */
  refusal: string | null;
}

const refusedGroups = (refusal: string): MultiGroupInput => ({ columns: [], families: [], grouped: false, empty: [], skipped: [], refusal });

const columnsOf = (table: DataTable): MultiGroupColumn[] =>
  table.groups.map((g): MultiGroupColumn => {
    const { cells, missing, excluded } = scanColumn(g);
    return { id: g.id, label: g.name, values: cells.filter((v): v is number => v !== null), missing, excluded };
  });

export function multiGroupInput(table: DataTable): MultiGroupInput {
  if (table.kind === 'grouped') {
    const g = groupedAsColumns(table);
    if (g.refusal || !g.table) return refusedGroups(g.refusal ?? 'This grouped table cannot be tested.');
    const all = columnsOf(g.table);
    const per = g.series.length;
    const families: MultiGroupFamily[] = [];
    const skipped: string[] = [];
    g.categories.forEach((c, i) => {
      const columns = all.slice(i * per, (i + 1) * per).filter((x) => x.values.length > 0);
      if (columns.length >= 2) families.push({ id: c.id, label: c.label, columns });
      else skipped.push(c.label);
    });
    const empty = all.filter((x) => x.values.length === 0).map((x) => x.label);
    const columns = families.flatMap((f) => f.columns);
    if (families.length === 0) return { columns, families, grouped: true, empty, skipped, refusal: 'A test of three or more groups of a grouped table needs a category with values in at least 2 series (or 3 for three or more).' };
    return { columns, families, grouped: true, empty, skipped, refusal: null };
  }
  if (table.kind !== 'column') return refusedGroups('A test of three or more groups needs a column table (each column holds the values of one group) or a grouped table (the series of each category are the groups).');
  const all = columnsOf(table);
  const columns = all.filter((c) => c.values.length > 0);
  const empty = all.filter((c) => c.values.length === 0).map((c) => c.label);
  if (columns.length < 2) return { columns, families: [], grouped: false, empty, skipped: [], refusal: 'A test of groups needs at least 2 columns with values to compare.' };
  return { columns, families: [{ id: 'groups', label: '', columns }], grouped: false, empty, skipped: [], refusal: null };
}

/** What is sent: one family of groups (a column table), or a family for each category (a grouped table). */
type MultiGroupSent = { design: 'multi-group'; groups: Array<{ id: Id; values: number[] }> } | { design: 'multi-group'; families: Array<{ id: Id; groups: Array<{ id: Id; values: number[] }> }> };

/** The request of protocol 1 (null when there is nothing to test). */
export function multiGroupRequest(test: MultiGroupTest, level: number, input: MultiGroupInput, normality: boolean, lognormality: boolean, estimationSeed: number | null = null) {
  if (input.refusal) return null;
  const sent: MultiGroupSent = input.grouped
    ? { design: 'multi-group', families: input.families.map((f) => ({ id: f.id, groups: f.columns.map((c) => ({ id: c.id, values: c.values })) })) }
    : { design: 'multi-group', groups: input.columns.map((c) => ({ id: c.id, values: c.values })) };
  return {
    protocol: STATS_PROTOCOL,
    procedure: test.procedure,
    options: { level, normality, lognormality, postHoc: test.postHoc, ...(estimationSeed !== null && !input.grouped ? { estimation: true as const, seed: estimationSeed } : {}), ...(test.procedure === 'anova' ? { variances: test.variances } : {}) },
    input: sent,
  };
}
export type MultiGroupRequest = NonNullable<ReturnType<typeof multiGroupRequest>>;
