import type { Analysis, DataTable, Id, MultiGroupProcedure, MultiGroupTest, PostHoc } from '../types';
import { scanColumn } from './columns';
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
    postHoc: ['dunn', 'none'],
  },
};

/** The post-tests of every pair of groups, with what each does and the rstatix function that runs it. */
export const POST_HOC_INFO: Record<PostHoc, { label: string; rstatix: string }> = {
  tukey: { label: "Tukey HSD (differences of means, with intervals; equal variances)", rstatix: 'tukey_hsd' },
  games_howell: { label: 'Games-Howell (differences of means, with intervals; unequal variances)', rstatix: 'games_howell_test' },
  pairwise_t: { label: 'Pairwise t tests (pooled SD, Holm)', rstatix: 'pairwise_t_test' },
  dunn: { label: "Dunn's test (mean ranks, Holm)", rstatix: 'dunn_test' },
  none: { label: 'None', rstatix: '' },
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

export interface MultiGroupInput {
  /** The columns that have values, in the order of the table. */
  columns: MultiGroupColumn[];
  /** The names of the columns that have no value left (not tested). */
  empty: string[];
  /** Why this table cannot be tested; null when it can. */
  refusal: string | null;
}

export function multiGroupInput(table: DataTable): MultiGroupInput {
  if (table.kind !== 'column') {
    return { columns: [], empty: [], refusal: 'A test of three or more groups needs a column table: each column holds the values of one group.' };
  }
  const all = table.groups.map((g): MultiGroupColumn => {
    const { cells, missing, excluded } = scanColumn(g);
    return { id: g.id, label: g.name, values: cells.filter((v): v is number => v !== null), missing, excluded };
  });
  const columns = all.filter((c) => c.values.length > 0);
  const empty = all.filter((c) => c.values.length === 0).map((c) => c.label);
  if (columns.length < 2) return { columns, empty, refusal: 'A test of groups needs at least 2 columns with values to compare.' };
  return { columns, empty, refusal: null };
}

/** The request of protocol 1 (null when there is nothing to test). */
export function multiGroupRequest(test: MultiGroupTest, level: number, input: MultiGroupInput, normality: boolean, lognormality: boolean) {
  if (input.refusal) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: test.procedure,
    options: { level, normality, lognormality, postHoc: test.postHoc, ...(test.procedure === 'anova' ? { variances: test.variances } : {}) },
    input: { design: 'multi-group', groups: input.columns.map((c) => ({ id: c.id, values: c.values })) },
  };
}
export type MultiGroupRequest = NonNullable<ReturnType<typeof multiGroupRequest>>;
