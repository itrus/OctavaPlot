import type { TwoWayInput } from '../twoway/twoway';
import { STATS_PROTOCOL } from '../rReply';

/**
 * Nested replicates (contract 89, plan item 7.8): wells in plates in experiments, from the same grouped table as the two-way ANOVA. The categories (rows)
 * are experiments (random), the series (columns) the groups (fixed), and the replicates of a series in a category are the wells of one plate. The input is the
 * two-way ANOVA's (every experiment in every group, at least 2 of each, a plate with 2 wells or more somewhere); only the request differs.
 */

/** The request of protocol 1 (null when there is nothing to analyse). */
export function nestedRequest(level: number, input: TwoWayInput) {
  if (input.refusal) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'nested' as const,
    options: { level },
    input: { design: 'twoway' as const, cells: input.cells.map((c) => ({ id: c.id, row: c.row, column: c.column, values: c.values })) },
  };
}
export type NestedRequest = NonNullable<ReturnType<typeof nestedRequest>>;
