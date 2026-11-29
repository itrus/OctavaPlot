import type { Analysis, ContingencyComparisonTest, ContingencyInterval, ContingencyProcedure, ContingencyTest, DataTable, Id } from '../../types';
import { STATS_PROTOCOL } from '../rReply';

/**
 * The input of an analysis of a contingency table, and the request sent to R (protocol 1). The table is read with the outcomes
 * in the rows and the groups of subjects in the columns (a column is one whole, as in a pie chart); the cells are counts.
 * - the rows used are those up to the last one that has a count or a title; an empty cell in them is a count of 0 (and is said
 *   in the notes with the results); a cell that is not a whole number of 0 or more, or is excluded, is refused with its place;
 * - the response is one outcome (a row; the first when none is chosen); a group's n is the whole of its column, so the response
 *   rate is the count of that row over the column's total;
 * - a column with no subject (a total of 0) is not sent, and is said in the notes.
 * Other table kinds are refused with a reason, never guessed.
 */

/** The largest count of a cell: the largest whole number R holds (the server refuses more). */
const MAX_COUNT = 2147483647;

export const DEFAULT_CONTINGENCY_TEST: ContingencyTest = { procedure: 'response_rate', interval: 'clopper_pearson', comparison: 'fisher' };

/** The analyses of a contingency table: what each is about (a card of the Options window). */
export const CONTINGENCY_INFO: Record<ContingencyProcedure, { label: string; about: string }> = {
  response_rate: {
    label: 'Response rate of each group',
    about: 'The share of the subjects of each group that have one outcome (the response), with a confidence interval',
  },
  two_by_two: {
    label: 'Two groups: risk difference and odds ratio',
    about: 'The first two columns as a 2 × 2 table (the response against all other outcomes): the difference of the response rates and the odds ratio, with intervals, and a test of the two proportions',
  },
  table_test: {
    label: 'Whole table: chi-squared or Fisher',
    about: 'Whether the outcomes are distributed differently in the groups (all rows against all columns), with the effect size Cramér\'s V and the expected counts',
  },
  proportion_trend: {
    label: 'Trend of the response over the groups',
    about: 'Whether the response rate rises or falls along the groups, taken in the order of the columns (chi-squared test for trend in proportions)',
  },
};

/** The tests of the two proportions of a 2 × 2 comparison. */
export const COMPARISON_INFO: Record<ContingencyComparisonTest, { label: string }> = {
  fisher: { label: "Fisher's exact test" },
  chisq: { label: "Chi-squared test (with Yates' continuity correction)" },
};

/** The intervals of a proportion: what each is, and what R calls it. */
export const INTERVAL_INFO: Record<ContingencyInterval, { label: string; r: string }> = {
  clopper_pearson: { label: 'Clopper-Pearson (exact, conservative)', r: 'stats::binom.test' },
  wilson: { label: 'Wilson score (without continuity correction)', r: 'stats::prop.test(correct = FALSE)' },
  agresti_coull: { label: 'Agresti-Coull (adjusted Wald)', r: 'the adjusted proportion, in base R' },
};

/** The settings of a contingency analysis, with the defaults where it has none (an analysis of another kind has none). */
export const contingencyTestOf = (analysis: Pick<Analysis, 'contingency'>): ContingencyTest => ({ ...DEFAULT_CONTINGENCY_TEST, ...analysis.contingency });

/** An outcome: a row of the table used by the analysis. */
export interface ContingencyOutcome {
  id: Id;
  /** The row title, or "Row n" when it has none. */
  title: string;
}

/** One group: a column, its counts for each outcome (in the order of the rows used) and what is derived from them. */
interface ContingencyGroup {
  id: Id;
  label: string;
  counts: number[];
  /** The whole of the column. */
  n: number;
  /** The count of the response row. */
  events: number;
  /** Cells that were empty and counted as 0. */
  emptyCells: number;
}

export interface ContingencyInput {
  /** The outcomes, in the order of the rows used (empty when the table is refused). */
  outcomes: ContingencyOutcome[];
  /** The outcome that counts as the response; null when the table is refused. */
  response: ContingencyOutcome | null;
  /** The columns that have subjects, in the order of the table. */
  groups: ContingencyGroup[];
  /** The names of the columns whose total is 0 (not tested). */
  empty: string[];
  /** What the browser decided that the user should know, one line each. */
  notes: string[];
  /** Why this table cannot be analysed; null when it can. */
  refusal: string | null;
}

const refused = (refusal: string): ContingencyInput => ({ outcomes: [], response: null, groups: [], empty: [], notes: [], refusal });

/** A cell as the table shows it: its column and row, for a message. */
const place = (column: string, outcome: string) => `the cell of ${column} in the row ${outcome}`;

export function contingencyInput(table: DataTable, test: ContingencyTest): ContingencyInput {
  if (table.kind !== 'contingency') return refused('This analysis needs a contingency table: the rows are the outcomes, the columns are the groups, and the cells are counts.');
  // The rows used: up to the last that has a count in any column, or a title.
  let last = -1;
  table.rows.forEach((row, i) => {
    if (row.title.trim() !== '' || table.groups.some((g) => g.observations[i]?.value != null)) last = i;
  });
  const outcomes: ContingencyOutcome[] = table.rows.slice(0, last + 1).map((row, i) => ({ id: row.id, title: row.title.trim() === '' ? `Row ${i + 1}` : row.title.trim() }));
  if (outcomes.length < 2) return refused('A contingency analysis needs at least 2 rows: the outcomes (for example Response and No response).');
  if (table.groups.length === 0) return refused('The table has no column: each column is a group of subjects.');
  const chosen = test.response === undefined ? undefined : outcomes.findIndex((o) => o.id === test.response);
  const responseAt = chosen !== undefined && chosen >= 0 ? chosen : 0;
  const notes: string[] = [];
  if (chosen !== undefined && chosen < 0 && test.procedure !== 'table_test') notes.push(`The outcome chosen as the response is no longer among the rows; ${outcomes[0].title} is used.`);

  const all: ContingencyGroup[] = [];
  for (const g of table.groups) {
    let emptyCells = 0;
    const counts: number[] = [];
    for (let i = 0; i < outcomes.length; i += 1) {
      const o = g.observations[i];
      if (o === undefined || o.value === null) {
        emptyCells += 1;
        counts.push(0);
        continue;
      }
      if (o.excluded) return refused(`${place(g.name, outcomes[i].title)} is excluded; a count cannot be left out of a contingency table. Include it, or empty it.`);
      if (!Number.isInteger(o.value) || o.value < 0) return refused(`${place(g.name, outcomes[i].title)} holds ${o.value}; a count must be a whole number of 0 or more.`);
      if (o.value > MAX_COUNT) return refused(`${place(g.name, outcomes[i].title)} holds ${o.value}; a count can be at most ${MAX_COUNT.toLocaleString('en-US')}.`);
      counts.push(o.value);
    }
    const n = counts.reduce((sum, c) => sum + c, 0);
    all.push({ id: g.id, label: g.name, counts, n, events: counts[responseAt], emptyCells });
  }
  if (test.procedure === 'two_by_two') {
    // Like the test of two groups, the first two columns are the groups; the others are not used.
    if (all.length < 2) return { outcomes, response: outcomes[responseAt], groups: [], empty: [], notes, refusal: 'A comparison of two groups needs at least 2 columns.' };
    const pair = all.slice(0, 2);
    const none = pair.filter((g) => g.n === 0).map((g) => g.label);
    if (none.length > 0) return { outcomes, response: outcomes[responseAt], groups: [], empty: none, notes, refusal: `A comparison needs subjects in both of the first two columns; ${none.join(' and ')} ${none.length === 1 ? 'has' : 'have'} none.` };
    if (all.length > 2) notes.push(`Only the first two columns are compared; ${all.slice(2).map((g) => g.label).join(', ')} ${all.length === 3 ? 'is' : 'are'} not used.`);
    const blank = pair.reduce((sum, g) => sum + g.emptyCells, 0);
    if (blank > 0) notes.push(`${blank} empty ${blank === 1 ? 'cell was' : 'cells were'} counted as 0.`);
    return { outcomes, response: outcomes[responseAt], groups: pair, empty: [], notes, refusal: null };
  }
  const groups = all.filter((g) => g.n > 0);
  const empty = all.filter((g) => g.n === 0).map((g) => g.label);
  const whole = test.procedure === 'table_test';
  const needed = whole || test.procedure === 'proportion_trend' ? 2 : 1;
  if (groups.length > 0 && groups.length < needed) {
    return { outcomes, response: outcomes[responseAt], groups, empty, notes, refusal: whole ? 'A test of the table needs at least 2 columns with subjects.' : 'A trend needs at least 2 columns with subjects, in the order of the trend.' };
  }
  if (whole && groups.length >= 2) {
    // A row with no subject in any group left in cannot be tested: it is left out (and said).
    const dropped = outcomes.filter((_, i) => groups.every((g) => g.counts[i] === 0));
    if (outcomes.length - dropped.length < 2) return { outcomes, response: outcomes[responseAt], groups, empty, notes, refusal: 'A test of the table needs at least 2 rows with subjects.' };
    if (dropped.length > 0) notes.push(`${dropped.map((o) => o.title).join(', ')} ${dropped.length === 1 ? 'has' : 'have'} no subject in any group and ${dropped.length === 1 ? 'is' : 'are'} left out of the test.`);
  }
  if (groups.length === 0) return { outcomes, response: outcomes[responseAt], groups, empty, notes, refusal: 'No column has a subject: every count is 0 or empty.' };
  const blank = groups.reduce((sum, g) => sum + g.emptyCells, 0);
  if (blank > 0) notes.push(`${blank} empty ${blank === 1 ? 'cell was' : 'cells were'} counted as 0.`);
  return { outcomes, response: outcomes[responseAt], groups, empty, notes, refusal: null };
}

/** The request of protocol 1 (null when there is nothing to analyse). */
export function contingencyRequest(test: ContingencyTest, level: number, input: ContingencyInput) {
  if (input.refusal) return null;
  const options: { level: number; interval?: ContingencyInterval; test?: ContingencyComparisonTest } =
    test.procedure === 'two_by_two' || test.procedure === 'table_test' ? { level, test: test.comparison } : test.procedure === 'proportion_trend' ? { level } : { level, interval: test.interval };
  if (test.procedure === 'table_test') {
    // The rows that have a subject in some group, with each group's count in them.
    const kept = input.outcomes.map((_, i) => i).filter((i) => input.groups.some((g) => g.counts[i] > 0));
    const tableInput: { design: 'table'; rows: string[]; groups: Array<{ id: Id; counts: number[] }> } = {
      design: 'table',
      rows: kept.map((i) => input.outcomes[i].id),
      groups: input.groups.map((g) => ({ id: g.id, counts: kept.map((i) => g.counts[i]) })),
    };
    return { protocol: STATS_PROTOCOL, procedure: test.procedure, options, input: tableInput };
  }
  const countsInput: { design: 'counts'; groups: Array<{ id: Id; events: number; n: number }> } = { design: 'counts', groups: input.groups.map((g) => ({ id: g.id, events: g.events, n: g.n })) };
  return { protocol: STATS_PROTOCOL, procedure: test.procedure, options, input: countsInput };
}

/** The groups of a request of the response rate, the comparison or the trend, each with the count of the response and its n (none for a whole table). */
export const countGroups = (request: ContingencyRequest): Array<{ id: Id; events: number; n: number }> => (request.input.design === 'counts' ? request.input.groups : []);
export type ContingencyRequest = NonNullable<ReturnType<typeof contingencyRequest>>;

/** The counts of the table as the groups and outcomes of a test of the whole table have them: the count of each group (by its ID) in each row (by its ID). */
export function countTable(input: Pick<ContingencyInput, 'outcomes' | 'groups'>): Record<Id, Record<Id, number>> {
  return Object.fromEntries(input.groups.map((g) => [g.id, Object.fromEntries(input.outcomes.map((o, i) => [o.id, g.counts[i]]))]));
}
