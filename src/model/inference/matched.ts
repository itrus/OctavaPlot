import type { Analysis, DataTable, Id, MatchedProcedure, MatchedTest, MatchedTestKind } from '../types';
import { scanColumn } from './columns';
import { STATS_PROTOCOL } from './rReply';

/**
 * The input of an analysis of matched binary outcomes, and the request sent to R (protocol 1). The data are read from a column table
 * at the level of the subject: each column is a condition (for example before and after, or three drugs given to the same subjects),
 * each row a subject, each value 0 (no outcome) or 1 (the outcome).
 * - McNemar's test compares the first two columns; Cochran's Q test every column with values (two or more);
 * - a subject needs a value under every condition used: a row with an empty or excluded cell in one of them is left out, and counted;
 * - a value other than 0 or 1 is refused with its place, never guessed;
 * - a column with no value is not used and is said in the notes.
 * McNemar's test can also be given the counts of the four kinds of pair as a 2 × 2 table in a contingency table (the first two rows and
 * the first two columns: the rows are the result under the first condition, the columns under the second; the first row and the first
 * column are the outcome), without the subjects. Cochran's Q test needs the subjects.
 */

export const DEFAULT_MATCHED_TEST: MatchedTest = { procedure: 'mcnemar', test: 'chisq' };

/** The analyses: what each is about (a card of the Options window). */
export const MATCHED_INFO: Record<MatchedProcedure, { label: string; about: string }> = {
  mcnemar: {
    label: "McNemar's test (two conditions)",
    about: 'Whether the outcome changes between two conditions, from the subjects whose outcomes differ (the discordant pairs), with the odds ratio of the discordant pairs: the first two columns of a column table, or a 2 × 2 table of pair counts',
  },
  cochran_q: {
    label: "Cochran's Q test (two or more conditions)",
    about: 'Whether the proportion with the outcome differs among the conditions, for the same subjects in every column',
  },
};

/** The two forms of McNemar's test. */
export const MCNEMAR_TEST_INFO: Record<MatchedTestKind, { label: string }> = {
  chisq: { label: "Chi-squared test (with R's continuity correction)" },
  exact: { label: 'Exact binomial test of the discordant pairs' },
};

/** The settings of an analysis of matched outcomes, with the defaults where it has none (an analysis of another kind has none). */
export const matchedTestOf = (analysis: Pick<Analysis, 'matched'>): MatchedTest => ({ ...DEFAULT_MATCHED_TEST, ...analysis.matched });

/** One condition: a column with a 0 or 1 for each subject kept. */
interface MatchedCondition {
  id: Id;
  label: string;
  values: number[];
}

/** The counts of the four kinds of pair: the outcome under both conditions, under the first only, under the second only, under neither. */
interface PairCounts {
  both: number;
  firstOnly: number;
  secondOnly: number;
  neither: number;
}

export interface MatchedInput {
  /** Counts of pairs typed as a 2 × 2 table (a contingency table), instead of the values of the subjects (then `conditions` is empty). */
  pairs?: PairCounts;
  /** The names of the two conditions of a table of pair counts, by their IDs (first, second). */
  labels?: Record<Id, string>;
  /** The conditions used, in the order of the table; each has one value for each subject kept. */
  conditions: MatchedCondition[];
  /** The subjects kept (rows with a value under every condition used). */
  subjects: number;
  /** What the browser decided that the user should know, one line each. */
  notes: string[];
  /** Why this table cannot be analysed; null when it can. */
  refusal: string | null;
}

const refused = (refusal: string): MatchedInput => ({ conditions: [], subjects: 0, notes: [], refusal });

/** A cell of a table of pair counts, for a message. */
const cellOf = (column: string, row: string) => `the cell of ${column} in the row ${row}`;

/** McNemar's test from a contingency table read as a 2 × 2 table of pair counts. */
function pairCountsInput(table: DataTable, test: MatchedTest): MatchedInput {
  if (test.procedure !== 'mcnemar') return refused("Cochran's Q test needs a column table of 0 and 1: each column a condition, each row a subject. A table of counts has no subjects.");
  if (table.rows.length < 2 || table.groups.length < 2) return refused('A table of pair counts needs 2 rows and 2 columns: the result under the first condition in the rows, under the second condition in the columns.');
  const title = (i: number) => (table.rows[i].title.trim() === '' ? `Row ${i + 1}` : table.rows[i].title.trim());
  const cells = [[0, 0], [0, 0]];
  let empty = 0;
  for (let i = 0; i < 2; i += 1) {
    for (let j = 0; j < 2; j += 1) {
      const o = table.groups[j].observations[i];
      if (o === undefined || o.value === null) {
        empty += 1;
        continue;
      }
      if (o.excluded) return refused(`${cellOf(table.groups[j].name, title(i))} is excluded; a count cannot be left out of a table of pair counts. Include it, or empty it.`);
      if (!Number.isInteger(o.value) || o.value < 0) return refused(`${cellOf(table.groups[j].name, title(i))} holds ${o.value}; a count must be a whole number of 0 or more.`);
      cells[i][j] = o.value;
    }
  }
  const total = cells[0][0] + cells[0][1] + cells[1][0] + cells[1][1];
  if (total === 0) return refused('The four counts are all 0 or empty: there is no pair.');
  const notes = ['Read as a table of pairs: the rows are the result under the first condition, the columns under the second; the first row and the first column are the outcome, the second row and the second column are no outcome.'];
  const beyond = table.rows.some((_, i) => i >= 2 && (table.rows[i].title.trim() !== '' || table.groups.some((g) => g.observations[i]?.value != null))) || table.groups.some((g, j) => j >= 2 && g.observations.some((o) => o.value != null));
  if (beyond) notes.push('Only the first two rows and the first two columns are used.');
  if (empty > 0) notes.push(`${empty} empty ${empty === 1 ? 'cell was' : 'cells were'} counted as 0.`);
  return {
    pairs: { both: cells[0][0], firstOnly: cells[0][1], secondOnly: cells[1][0], neither: cells[1][1] },
    labels: { first: `Rows: ${title(0)} / ${title(1)}`, second: `Columns: ${table.groups[0].name} / ${table.groups[1].name}` },
    conditions: [],
    subjects: total,
    notes,
    refusal: null,
  };
}

export function matchedInput(table: DataTable, test: MatchedTest): MatchedInput {
  if (table.kind === 'contingency') return pairCountsInput(table, test);
  if (table.kind !== 'column') return refused('This analysis needs a column table of 0 and 1: each column is a condition, each row a subject.');
  const scanned = table.groups.map((g) => ({ id: g.id, label: g.name, ...scanColumn(g) }));
  const notes: string[] = [];
  const mcnemar = test.procedure === 'mcnemar';
  let used = scanned;
  if (mcnemar) {
    if (scanned.length < 2) return refused("McNemar's test needs 2 columns: the outcome of each subject under two conditions.");
    used = scanned.slice(0, 2);
    const none = used.filter((c) => c.cells.every((v) => v === null)).map((c) => c.label);
    if (none.length > 0) return refused(`McNemar's test needs values in both of the first two columns; ${none.join(' and ')} ${none.length === 1 ? 'has' : 'have'} none.`);
    if (scanned.length > 2) notes.push(`Only the first two columns are compared; ${scanned.slice(2).map((c) => c.label).join(', ')} ${scanned.length === 3 ? 'is' : 'are'} not used.`);
  } else {
    const empty = scanned.filter((c) => c.cells.every((v) => v === null)).map((c) => c.label);
    used = scanned.filter((c) => !c.cells.every((v) => v === null));
    if (used.length < 2) return refused("Cochran's Q test needs at least 2 columns with values: the outcome of each subject under each condition.");
    if (empty.length > 0) notes.push(`Not used: ${empty.length === 1 ? 'the column' : 'the columns'} ${empty.join(', ')} ${empty.length === 1 ? 'has' : 'have'} no values.`);
  }
  // Values must be 0 or 1, wherever they are.
  for (const c of used) {
    const at = c.cells.findIndex((v) => v !== null && v !== 0 && v !== 1);
    if (at >= 0) return refused(`The cell of ${c.label} in row ${at + 1} holds ${c.cells[at]}; a matched outcome must be 0 (no outcome) or 1 (the outcome).`);
  }
  const rows = Math.max(...used.map((c) => c.cells.length));
  const kept: number[] = [];
  for (let i = 0; i < rows; i += 1) if (used.every((c) => (c.cells[i] ?? null) !== null)) kept.push(i);
  // A row with no value at all (beyond the last subject, or an empty line) is not a subject; one with some values is incomplete.
  const started = Array.from({ length: rows }, (_, i) => used.some((c) => (c.cells[i] ?? null) !== null));
  const complete = new Set(kept);   // a set: `kept.includes` for every row made this scan quadratic
  const incomplete = started.filter((s, i) => s && !complete.has(i)).length;
  if (incomplete > 0) notes.push(`${incomplete} ${incomplete === 1 ? 'subject' : 'subjects'} with an empty or excluded value under some condition ${incomplete === 1 ? 'was' : 'were'} left out.`);
  if (kept.length === 0) return { conditions: [], subjects: 0, notes, refusal: 'No subject has a value under every condition.' };
  return {
    conditions: used.map((c) => ({ id: c.id, label: c.label, values: kept.map((i) => c.cells[i] as number) })),
    subjects: kept.length,
    notes,
    refusal: null,
  };
}

/** The request of protocol 1 (null when there is nothing to analyse). */
export function matchedRequest(test: MatchedTest, level: number, input: MatchedInput) {
  if (input.refusal) return null;
  const options = test.procedure === 'mcnemar' ? { level, test: test.test } : { level };
  if (input.pairs) {
    const pairsInput: { design: 'pairs' } & PairCounts = { design: 'pairs', ...input.pairs };
    return { protocol: STATS_PROTOCOL, procedure: test.procedure, options, input: pairsInput };
  }
  const valuesInput: { design: 'matched'; conditions: Array<{ id: Id; values: number[] }> } = { design: 'matched', conditions: input.conditions.map((c) => ({ id: c.id, values: c.values })) };
  return { protocol: STATS_PROTOCOL, procedure: test.procedure, options, input: valuesInput };
}
export type MatchedRequest = NonNullable<ReturnType<typeof matchedRequest>>;
