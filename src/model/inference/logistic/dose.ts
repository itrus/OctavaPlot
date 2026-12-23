import type { DataTable, Id, LogisticTest } from '../../types';
import type { CorrelationVariable } from '../correlation';
import { multipleInput } from '../multiple/multiple';
import { STATS_PROTOCOL } from '../rReply';

/**
 * The dose-response of proportions (since 22 December 2026, contract 66): an XY table whose X column is the dose and whose Y series are the responders and the size of the group at each dose
 * ("responders out of n"), fitted by R as a binomial regression with a logit, probit or complementary log-log link (procedure "dose_proportion"). The values are read as the multiple regression reads
 * them (a row with a value empty or excluded is left out by R, and counted); a table with replicates is refused, because the counts of a group are one value each.
 */

export interface DoseInput {
  dose: CorrelationVariable | null;
  /** The Y series, in the order of the table: the candidates for the responders and the group size. */
  series: CorrelationVariable[];
  refusal: string | null;
}

export function doseInput(table: DataTable): DoseInput {
  const m = multipleInput(table);
  const none = (refusal: string): DoseInput => ({ dose: null, series: [], refusal });
  if (table.kind !== 'xy') return none('Responders out of n at each dose need an XY table: the dose in the X column, the responders and the group size as two Y series.');
  if (m.refusal) return none(m.refusal.replace('A multiple regression', 'A dose-response of proportions'));
  if (m.averaged) return none('A dose-response of proportions needs the responders and the group size as single values at each dose: this table has replicates, which are averaged here. Enter one value for each dose.');
  const [dose, ...series] = m.variables;
  if (!dose || series.length < 2) return none('A dose-response of proportions needs the dose in the X column and at least two Y series with values: the responders and the group size.');
  return { dose, series, refusal: null };
}

/** The series the settings choose, as they are in the table now (the first two series when none are chosen), or why they cannot be used. */
export function doseChoice(test: Pick<LogisticTest, 'grouped'>, input: DoseInput): { dose: CorrelationVariable; responders: CorrelationVariable; total: CorrelationVariable } | { problem: string } {
  if (!input.dose) return { problem: input.refusal ?? 'The table has no dose.' };
  const responders = input.series.find((s) => s.id === (test.grouped?.responders ?? input.series[0]?.id));
  const total = input.series.find((s) => s.id === (test.grouped?.total ?? input.series[1]?.id));
  if (!responders || !total || responders.id === total.id) return { problem: 'The responders or the group size is not in the table any more: choose them in Options.' };
  return { dose: input.dose, responders, total };
}

/** The first settings of grouped data: the first Y series are the responders and the second the group size. */
export const defaultGrouped = (input: DoseInput): { responders: Id; total: Id } | null => (input.series.length >= 2 ? { responders: input.series[0].id, total: input.series[1].id } : null);

/** The request of protocol 1 (null when the table is refused or the series are not there). */
export function doseRequest(test: LogisticTest, level: number, input: DoseInput) {
  if (input.refusal) return null;
  const c = doseChoice(test, input);
  if ('problem' in c) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'dose_proportion' as const,
    options: { level, dose: c.dose.id, responders: c.responders.id, total: c.total.id, ...(test.link && test.link !== 'logit' ? { link: test.link } : {}), ...(test.quasi === true ? { quasi: true as const } : {}), ...(test.xAt !== undefined ? { xAt: test.xAt } : {}) },
    input: { design: 'variables' as const, variables: [c.dose, c.responders, c.total].map((v) => ({ id: v.id, values: v.values })) },
  };
}
export type DoseRequest = NonNullable<ReturnType<typeof doseRequest>>;
