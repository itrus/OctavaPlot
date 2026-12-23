import type { Analysis, DataTable, Id, RepeatedProcedure, RepeatedTest } from '../../types';
import { scanColumn } from '../columns';
import { STATS_PROTOCOL } from '../rReply';

/**
 * The input of a repeated-measures analysis, and the request sent to R (protocol 1). The data are read from a column table at the level of the
 * subject: each column is a condition (for example three times, or three doses given to the same subjects), each row a subject.
 * - every column with a value is a condition (at least two); a subject needs a value under every condition: a row with an empty or excluded
 *   cell in one of them is left out, and counted; except for the mixed-effects model, which keeps every subject with a value and sends a gap as null;
 * - a column with no value is not used and is said in the notes; at least two subjects are needed;
 * - the pairs of conditions (post-tests) are for three or more conditions.
 */

export const DEFAULT_REPEATED_TEST: RepeatedTest = { procedure: 'rm_anova', postHoc: 'pairwise' };

/** The analyses: what each is about (a card of the Options window). */
export const REPEATED_INFO: Record<RepeatedProcedure, { label: string; about: string }> = {
  rm_anova: {
    label: 'Repeated-measures ANOVA (one way)',
    about: 'Whether the mean differs among the conditions, for the same subjects: F with Mauchly\'s test of sphericity and the Greenhouse-Geisser and Huynh-Feldt corrections, generalized and partial eta squared; the pairs by paired t tests',
  },
  rm_mixed: {
    label: 'Mixed-effects model (subjects with missing values)',
    about: 'The same question as the repeated-measures ANOVA, but a subject with a missing value is kept: a random intercept for each subject, fitted by REML (lme4), with the Kenward-Roger F test (pbkrtest); the model mean of each condition, and the pairs by Kenward-Roger t tests. Assumes compound symmetry (or, in the options, AR(1) correlation: conditions nearer in the order are more alike); equals the ANOVA when no value is missing',
  },
  friedman: {
    label: 'Friedman test',
    about: 'The rank version, for values that are not normal: the conditions are ranked within each subject; chi-squared with Kendall\'s W as the effect size, the mean rank of each condition; the pairs by paired Wilcoxon signed-rank tests',
  },
};

/** The heading of the results of each analysis. */
export const REPEATED_HEADING: Record<RepeatedProcedure, string> = { rm_anova: 'Repeated-measures ANOVA', friedman: 'Friedman test', rm_mixed: 'Mixed-effects model' };

/** The settings of a repeated-measures analysis, with the defaults where it has none (an analysis of another kind has none). */
export const repeatedTestOf = (analysis: Pick<Analysis, 'repeated'>): RepeatedTest => ({ ...DEFAULT_REPEATED_TEST, ...analysis.repeated });

/** One condition: a column with a value for each subject kept. */
interface RepeatedCondition {
  id: Id;
  label: string;
  /** null: the subject has no value here (the mixed-effects model only). */
  values: Array<number | null>;
}

export interface RepeatedInput {
  /** The conditions used, in the order of the table; each has one value for each subject kept. */
  conditions: RepeatedCondition[];
  /** The subjects kept (rows with a value under every condition used; for the mixed-effects model, rows with a value under any). */
  subjects: number;
  /** What the browser decided that the user should know, one line each. */
  notes: string[];
  /** Why this table cannot be analysed; null when it can. */
  refusal: string | null;
}

const refused = (refusal: string, notes: string[] = []): RepeatedInput => ({ conditions: [], subjects: 0, notes, refusal });

export function repeatedInput(table: DataTable, procedure: RepeatedProcedure = 'rm_anova'): RepeatedInput {
  if (table.kind !== 'column') return refused('A repeated-measures analysis needs a column table: each column is a condition, each row a subject.');
  const scanned = table.groups.map((g) => ({ id: g.id, label: g.name, ...scanColumn(g) }));
  const used = scanned.filter((c) => !c.cells.every((v) => v === null));
  const empty = scanned.filter((c) => c.cells.every((v) => v === null)).map((c) => c.label);
  const notes: string[] = [];
  if (empty.length > 0) notes.push(`Not used: ${empty.length === 1 ? 'the column' : 'the columns'} ${empty.join(', ')} ${empty.length === 1 ? 'has' : 'have'} no values.`);
  if (used.length < 2) return refused('A repeated-measures analysis needs at least 2 columns with values: the same subjects under each condition.', notes);
  const rows = Math.max(...used.map((c) => c.cells.length));
  // A row with no value at all is not a subject; one with some values is incomplete.
  const started = Array.from({ length: rows }, (_, i) => used.some((c) => (c.cells[i] ?? null) !== null));
  if (procedure === 'rm_mixed') {
    const subjects = started.flatMap((s, i) => (s ? [i] : []));
    const gaps = subjects.reduce((sum, i) => sum + used.filter((c) => (c.cells[i] ?? null) === null).length, 0);
    if (gaps > 0) notes.push(`${gaps} ${gaps === 1 ? 'value is' : 'values are'} empty or excluded: the mixed-effects model keeps the other values of ${gaps === 1 ? 'that subject' : 'those subjects'}.`);
    if (subjects.length < 2) return refused('At least 2 subjects need values.', notes);
    if (!subjects.some((i) => used.filter((c) => (c.cells[i] ?? null) !== null).length >= 2)) return refused('No subject has values under two conditions: nothing is matched (use a test of independent groups).', notes);
    return { conditions: used.map((c) => ({ id: c.id, label: c.label, values: subjects.map((i) => c.cells[i] ?? null) })), subjects: subjects.length, notes, refusal: null };
  }
  const kept: number[] = [];
  for (let i = 0; i < rows; i += 1) if (used.every((c) => (c.cells[i] ?? null) !== null)) kept.push(i);
  const complete = new Set(kept);   // a set: `kept.includes` for every row made this scan quadratic
  const incomplete = started.filter((s, i) => s && !complete.has(i)).length;
  if (incomplete > 0) notes.push(`${incomplete} ${incomplete === 1 ? 'subject' : 'subjects'} with an empty or excluded value under some condition ${incomplete === 1 ? 'was' : 'were'} left out.`);
  if (kept.length < 2) return refused('At least 2 subjects need a value under every condition.', notes);
  return { conditions: used.map((c) => ({ id: c.id, label: c.label, values: kept.map((i) => c.cells[i] as number) })), subjects: kept.length, notes, refusal: null };
}

/** The request of protocol 1 (null when there is nothing to analyse). */
export function repeatedRequest(test: RepeatedTest, level: number, input: RepeatedInput) {
  if (input.refusal) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: test.procedure,
    options: { level, postHoc: test.postHoc, ...(test.procedure === 'rm_mixed' && test.correlation === 'ar1' && test.family === undefined ? { correlation: 'ar1' as const } : {}), ...(test.procedure === 'rm_mixed' && test.family !== undefined ? { family: test.family } : {}) },
    input: { design: 'repeated' as const, conditions: input.conditions.map((c) => ({ id: c.id, values: c.values })) },
  };
}
export type RepeatedRequest = NonNullable<ReturnType<typeof repeatedRequest>>;
