import type { Analysis, DataTable, Id, MultipleTest } from '../../types';
import { correlationInput, type CorrelationVariable } from '../correlation';
import { STATS_PROTOCOL } from '../rReply';
import { Y_POWERS } from '../regression';

/**
 * The input of a multiple linear regression, and the request sent to R (protocol 1, procedure "multiple_lm"): the variables are those of a
 * correlation matrix (the columns of a column table; X and the series of an XY table, the replicates of a row averaged), a value for each row
 * (null when the cell is empty or excluded). One of them is explained by the others chosen; R fits it on the rows where all of them have a
 * value. A table of another kind, or one that holds means and spreads, is refused with a reason, never guessed.
 */

export interface MultipleInput {
  /** The variables with at least one value, in the order of the table. */
  variables: CorrelationVariable[];
  /** The names of the variables with no value. */
  empty: string[];
  /** The replicates of a series were averaged, for one value in each row. */
  averaged: boolean;
  /** Why this table cannot be fitted; null when it can. */
  refusal: string | null;
}

export function multipleInput(table: DataTable): MultipleInput {
  if (table.kind !== 'column' && table.kind !== 'xy') return { variables: [], empty: [], averaged: false, refusal: 'A multiple regression needs a column table (a column for each variable, a row for each case), or an XY table.' };
  const c = correlationInput(table, 'all');
  const refusal = c.refusal === null
    ? null
    : c.refusal
        .replace('A correlation of every variable with every other needs at least 2 columns, or series, with values.', 'A multiple regression needs at least 2 columns with values: the variable explained and a predictor.')
        .replace('A correlation of every variable with every other takes at most', 'A multiple regression takes at most')
        .replace('A correlation needs', 'A multiple regression needs');
  return { variables: c.variables, empty: c.empty, averaged: c.averaged, refusal };
}

/** The first settings of a table: the first column explained by the others (in an XY table the first Y series, by X and the other series). */
export function defaultMultipleTest(input: MultipleInput, table: Pick<DataTable, 'kind'>): MultipleTest | null {
  const first = input.variables[table.kind === 'xy' && input.variables.length > 1 ? 1 : 0];
  return first ? { dependent: first.id } : null;
}

/** The power of the variable explained: 1 (as it is) unless one of the powers is given and the fit is not through the origin. */
export const multiplePower = (test: Pick<MultipleTest, 'origin' | 'power'> | null): number => (test && test.origin !== true && test.power !== undefined && Y_POWERS.includes(test.power) ? test.power : 1);

/** The settings as they are kept: the predictors when some are chosen, the origin when it is set, a power other than 1 (never with the origin). */
export function normalMultipleTest(test: MultipleTest): MultipleTest {
  const power = multiplePower(test);
  return { dependent: test.dependent, ...(test.predictors === undefined ? {} : { predictors: [...test.predictors] }), ...(test.origin === true ? { origin: true as const } : {}), ...(power !== 1 ? { power } : {}) };
}

/** The settings, or the first settings of the table when there are none. */
export const multipleTestOf = (analysis: Pick<Analysis, 'multiple'>, input: MultipleInput, table: Pick<DataTable, 'kind'>): MultipleTest | null => analysis.multiple ?? defaultMultipleTest(input, table);

/** The variables the settings choose, as they are in the table now, or why they cannot be used. */
export function multipleChoice(test: MultipleTest | null, input: MultipleInput): { dependent: CorrelationVariable; predictors: CorrelationVariable[] } | { problem: string } {
  const dependent = input.variables.find((v) => v.id === test?.dependent);
  if (!test || !dependent) return { problem: 'The variable to explain is not in the table any more, or has no values: choose one in Options.' };
  const others = input.variables.filter((v) => v.id !== dependent.id);
  const predictors = test.predictors === undefined ? others : others.filter((v) => test.predictors?.includes(v.id));
  if (predictors.length === 0) return { problem: 'No predictor with values is left: choose at least one in Options.' };
  return { dependent, predictors };
}

/** The request of protocol 1 (null when the table is refused or the settings choose nothing usable). */
export function multipleRequest(test: MultipleTest | null, level: number, input: MultipleInput) {
  if (input.refusal) return null;
  const chosen = multipleChoice(test, input);
  if ('problem' in chosen) return null;
  const used = [chosen.dependent, ...chosen.predictors];
  const power = multiplePower(test);
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'multiple_lm' as const,
    options: { level, dependent: chosen.dependent.id, predictors: chosen.predictors.map((v) => v.id), ...(test?.origin === true ? { origin: true } : {}), ...(power !== 1 ? { power } : {}) } as { level: number; dependent: Id; predictors: Id[]; origin?: boolean; power?: number },
    input: { design: 'variables' as const, variables: used.map((v) => ({ id: v.id, values: v.values })) },
  };
}
export type MultipleRequest = NonNullable<ReturnType<typeof multipleRequest>>;

/** The labels of the variables by ID. */
export const multipleLabels = (input: MultipleInput): Record<Id, string> => Object.fromEntries(input.variables.map((v) => [v.id, v.label]));
