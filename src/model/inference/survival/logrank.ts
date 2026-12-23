import type { Analysis, DataTable, Id, LogRankTest, LogRankWeights } from '../../types';
import { STATS_PROTOCOL } from '../rReply';

/**
 * The input of the log-rank test of a survival table, and the request sent to R (protocol 1). A survival table has the time in its first
 * column and one column for each group; a subject is one row: its time, and a 1 (the event) or a 0 (censored) in the column of its group,
 * the other group columns of the row staying empty.
 * - a row with a time and no value (or a value and no time) is not a subject: it is left out, and counted;
 * - a row with a value in more than one group column, a value other than 0 or 1, or a negative time is refused with its place, never guessed;
 * - a group column with no subject is not used, and is said in the notes; at least two groups with subjects are needed.
 */

export const DEFAULT_LOGRANK_TEST: LogRankTest = { weights: 'logrank' };

/** The weights: what each is about (a card of the Options window). */
export const LOGRANK_INFO: Record<LogRankWeights, { label: string; about: string }> = {
  logrank: {
    label: 'Log-rank test (Mantel-Cox)',
    about: 'Every event counts the same: the usual test of whether the survival curves differ, most powerful when the hazards of the groups are in proportion',
  },
  peto: {
    label: 'Peto-Peto test (Fleming-Harrington, rho = 1)',
    about: 'Events early in the follow-up count more than late ones (the weight is the survival estimate): more sensitive to differences early on, like a Wilcoxon test of survival times',
  },
  gehan: {
    label: 'Gehan-Breslow-Wilcoxon test',
    about: 'Each event time is weighted by the number of subjects still at risk, so early events count most: more sensitive to early differences than the log-rank test, but less so when many are censored early',
  },
  trend: {
    label: 'Log-rank test for trend',
    about: 'Tests whether survival gets steadily better or worse over the groups in the order of the table (3 or more groups, taken as equally spaced, for example doses or stages)',
  },
};

/** The test in a sentence. */
export const LOGRANK_TEST_NAME: Record<LogRankWeights, string> = { logrank: 'Log-rank test', peto: 'Peto-Peto test', gehan: 'Gehan-Breslow-Wilcoxon test', trend: 'Log-rank test for trend' };

/** The settings of a log-rank analysis, with the defaults where it has none (an analysis of another kind has none). */
export const logRankTestOf = (analysis: Pick<Analysis, 'logRank'>): LogRankTest => ({ ...DEFAULT_LOGRANK_TEST, ...analysis.logRank });

/** One group: its subjects' times and events (1) or censorings (0). */
interface LogRankGroup {
  id: Id;
  label: string;
  times: number[];
  events: number[];
}

export interface LogRankInput {
  /** The groups used, in the order of the table. */
  groups: LogRankGroup[];
  /** What the browser decided that the user should know, one line each. */
  notes: string[];
  /** Why this table cannot be analysed; null when it can. */
  refusal: string | null;
}

const refused = (refusal: string, notes: string[] = []): LogRankInput => ({ groups: [], notes, refusal });

export function logRankInput(table: DataTable): LogRankInput {
  if (table.kind !== 'survival') return refused('A log-rank test needs a survival table: the time in the first column and a column for each group, with 1 for an event and 0 for a censored subject.');
  const [time, ...columns] = table.groups;
  if (!time || columns.length < 2) return refused('A log-rank test needs a time column and at least 2 group columns.');
  const used = columns.map((g) => ({ id: g.id, label: g.name, times: [] as number[], events: [] as number[] }));
  let noValue = 0;
  let noTime = 0;
  const rows = Math.max(time.observations.length, ...columns.map((g) => g.observations.length));
  for (let i = 0; i < rows; i += 1) {
    const t = time.observations[i];
    const hasTime = t !== undefined && t.value !== null && !t.excluded && Number.isFinite(t.value);
    const cells = columns.map((g) => g.observations[i]).map((o) => (o !== undefined && o.value !== null && !o.excluded && Number.isFinite(o.value) ? o.value : null));
    const filled = cells.map((v, k) => (v === null ? -1 : k)).filter((k) => k >= 0);
    if (!hasTime && filled.length === 0) continue;
    if (!hasTime) { noTime += 1; continue; }
    if (filled.length === 0) { noValue += 1; continue; }
    if (filled.length > 1) return refused(`Row ${i + 1} has a value in more than one group column (${filled.map((k) => columns[k].name).join(', ')}); a subject belongs to one group, with 1 (event) or 0 (censored) in its column only.`);
    const k = filled[0];
    const v = cells[k] as number;
    if (v !== 0 && v !== 1) return refused(`The cell of ${columns[k].name} in row ${i + 1} holds ${v}; a subject is 1 (the event) or 0 (censored).`);
    const at = (t as { value: number }).value;
    if (at < 0) return refused(`The time in row ${i + 1} is ${at}; a time cannot be negative.`);
    used[k].times.push(at);
    used[k].events.push(v);
  }
  const notes: string[] = [];
  if (noValue > 0) notes.push(`${noValue} ${noValue === 1 ? 'row has' : 'rows have'} a time and no 1 or 0 in any group column, and ${noValue === 1 ? 'was' : 'were'} left out.`);
  if (noTime > 0) notes.push(`${noTime} ${noTime === 1 ? 'row has' : 'rows have'} a 1 or 0 and no time, and ${noTime === 1 ? 'was' : 'were'} left out.`);
  const groups = used.filter((g) => g.times.length > 0);
  const empty = used.filter((g) => g.times.length === 0).map((g) => g.label);
  if (empty.length > 0) notes.push(`Not used: ${empty.length === 1 ? 'the column' : 'the columns'} ${empty.join(', ')} ${empty.length === 1 ? 'has' : 'have'} no subject.`);
  if (groups.length < 2) return refused('A log-rank test needs at least 2 groups with subjects.', notes);
  if (groups.every((g) => g.events.every((e) => e === 0))) return refused('No subject has the event (every time is censored), so the groups cannot be compared.', notes);
  return { groups, notes, refusal: null };
}

/** The request of protocol 1 (null when there is nothing to analyse). */
export function logRankRequest(test: LogRankTest, level: number, input: LogRankInput) {
  if (input.refusal) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'logrank' as const,
    options: {
      level,
      weights: test.weights,
      ...(test.rmstTau === undefined ? {} : { tau: test.rmstTau }),
      // A reference that is no longer a group of the table (the column was removed) is left out: the first group is the reference.
      ...(test.reference !== undefined && input.groups.some((g) => g.id === test.reference) ? { reference: test.reference } : {}),
      ...(test.parametric === undefined ? {} : { parametric: test.parametric }),
    },
    input: { design: 'survival' as const, groups: input.groups.map((g) => ({ id: g.id, times: g.times, events: g.events })) },
  };
}
export type LogRankRequest = NonNullable<ReturnType<typeof logRankRequest>>;
