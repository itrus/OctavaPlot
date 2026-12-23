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

export const CALIBRATION_GROUPS_DEFAULT = 10;
/** A number of calibration groups that is kept: a whole number from 4 to 20 other than the default 10 (which is the absence of the setting). */
export const keptCalibrationGroups = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= 4 && v <= 20 && v !== CALIBRATION_GROUPS_DEFAULT ? v : undefined);

/** The settings as they are kept: the predictors when some are chosen, the origin when it is set, a power other than 1 (never with the origin), or a logistic regression (with neither). */
export function normalMultipleTest(test: MultipleTest): MultipleTest {
  const power = multiplePower(test);
  const predictors = test.predictors === undefined ? {} : { predictors: [...test.predictors] };
  if (test.logistic === true) { const cg = keptCalibrationGroups(test.calibrationGroups); return { dependent: test.dependent, ...predictors, logistic: true as const, ...(cg !== undefined ? { calibrationGroups: cg } : {}) }; }
  if (test.gamma === true) return { dependent: test.dependent, ...predictors, gamma: true as const };
  if (test.ordinal === true) return { dependent: test.dependent, ...predictors, ordinal: true as const };
  if (test.cox === true) return { dependent: test.dependent, ...predictors, cox: true as const, ...(test.event ? { event: test.event } : {}) };
  if (test.multinomial === true) return { dependent: test.dependent, ...predictors, multinomial: true as const, ...(test.reference !== undefined && Number.isFinite(test.reference) ? { reference: test.reference } : {}) };
  if (test.poisson === true) return { dependent: test.dependent, ...predictors, poisson: true as const, ...(test.offset ? { offset: test.offset } : {}), ...(test.family ? { family: test.family } : {}) };
  return { dependent: test.dependent, ...predictors, ...(test.origin === true ? { origin: true as const } : {}), ...(power !== 1 ? { power } : {}), ...(test.interactions === true && test.origin !== true ? { interactions: true as const } : {}) };
}

/** The settings, or the first settings of the table when there are none. */
export const multipleTestOf = (analysis: Pick<Analysis, 'multiple'>, input: MultipleInput, table: Pick<DataTable, 'kind'>): MultipleTest | null => analysis.multiple ?? defaultMultipleTest(input, table);

/** The variables the settings choose, as they are in the table now, or why they cannot be used. */
export function multipleChoice(test: MultipleTest | null, input: MultipleInput): { dependent: CorrelationVariable; predictors: CorrelationVariable[]; offset?: CorrelationVariable; event?: CorrelationVariable } | { problem: string } {
  const dependent = input.variables.find((v) => v.id === test?.dependent);
  if (!test || !dependent) return { problem: 'The variable to explain is not in the table any more, or has no values: choose one in Options.' };
  // The exposure of a Poisson regression is not a predictor; one that is no longer in the table is left out (the rates are then not offset, and the notes say so).
  const offset = test.poisson === true && test.offset ? input.variables.find((v) => v.id === test.offset && v.id !== dependent.id) : undefined;
  // The event variable of a Cox regression is not a predictor either.
  const event = test.cox === true && test.event ? input.variables.find((v) => v.id === test.event && v.id !== dependent.id) : undefined;
  if (test.cox === true && !event) return { problem: 'The variable that holds the event (1) or the censoring (0) is not in the table any more, or has no values: choose it in Options.' };
  const others = input.variables.filter((v) => v.id !== dependent.id && v.id !== offset?.id && v.id !== event?.id);
  const predictors = test.predictors === undefined ? others : others.filter((v) => test.predictors?.includes(v.id));
  if (predictors.length === 0) return { problem: 'No predictor with values is left: choose at least one in Options.' };
  return { dependent, predictors, ...(offset ? { offset } : {}), ...(event ? { event } : {}) };
}

/** The request of protocol 1 (null when the table is refused or the settings choose nothing usable). */
export function multipleRequest(test: MultipleTest | null, level: number, input: MultipleInput) {
  if (input.refusal) return null;
  const chosen = multipleChoice(test, input);
  if ('problem' in chosen) return null;
  const used = [chosen.dependent, ...chosen.predictors, ...(chosen.offset ? [chosen.offset] : []), ...(chosen.event ? [chosen.event] : [])];
  const logistic = test?.logistic === true;
  const poisson = !logistic && test?.poisson === true;
  const gamma = !logistic && !poisson && test?.gamma === true;
  const multinomial = !logistic && !poisson && !gamma && test?.multinomial === true;
  const ordinal = !logistic && !poisson && !gamma && !multinomial && test?.ordinal === true;
  const cox = !logistic && !poisson && !gamma && !multinomial && !ordinal && test?.cox === true;
  const power = logistic || poisson || gamma || multinomial || ordinal || cox ? 1 : multiplePower(test);
  return {
    protocol: STATS_PROTOCOL,
    procedure: (logistic ? 'multiple_logistic' : poisson ? 'multiple_poisson' : gamma ? 'multiple_gamma' : multinomial ? 'multiple_multinomial' : ordinal ? 'multiple_ordinal' : cox ? 'multiple_cox' : 'multiple_lm') as 'multiple_lm' | 'multiple_logistic' | 'multiple_poisson' | 'multiple_gamma' | 'multiple_multinomial' | 'multiple_ordinal' | 'multiple_cox',
    options: { level, dependent: chosen.dependent.id, predictors: chosen.predictors.map((v) => v.id), ...(!logistic && !poisson && !gamma && !multinomial && !ordinal && !cox && test?.origin === true ? { origin: true } : {}), ...(power !== 1 ? { power } : {}), ...(!logistic && !poisson && !gamma && !multinomial && !ordinal && !cox && test?.interactions === true && test.origin !== true && chosen.predictors.length >= 2 ? { interactions: true } : {}), ...(logistic && keptCalibrationGroups(test?.calibrationGroups) !== undefined ? { calibrationGroups: keptCalibrationGroups(test?.calibrationGroups) } : {}), ...(poisson && chosen.offset ? { offset: chosen.offset.id } : {}), ...(poisson && test?.family ? { family: test.family } : {}), ...(cox && chosen.event ? { event: chosen.event.id } : {}), ...(multinomial && test?.reference !== undefined && Number.isFinite(test.reference) ? { reference: test.reference } : {}) } as { level: number; dependent: Id; predictors: Id[]; origin?: boolean; power?: number; offset?: Id; event?: Id; family?: 'quasipoisson' | 'negbin'; reference?: number },
    input: { design: 'variables' as const, variables: used.map((v) => ({ id: v.id, values: v.values })) },
  };
}
export type MultipleRequest = NonNullable<ReturnType<typeof multipleRequest>>;

/** The labels of the variables by ID. */
export const multipleLabels = (input: MultipleInput): Record<Id, string> => Object.fromEntries(input.variables.map((v) => [v.id, v.label]));
