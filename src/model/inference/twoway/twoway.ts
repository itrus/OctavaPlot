import type { Analysis, DataTable, Id, TwoWayPostHoc, TwoWaySs, TwoWayTest } from '../../types';
import { CELL_SEP, groupedAsColumns } from '../groupedGroups';
import { scanColumn } from '../columns';
import { STATS_PROTOCOL } from '../rReply';

/**
 * The input of a two-way ANOVA of a grouped table, and the request sent to R (protocol 1). The two factors are the categories (the rows) and the
 * series (the columns), and the replicates of a series in a category are the values of that cell. The table must hold the values themselves
 * (replicates, not means and spreads); every category needs a value in every series, so that every cell of the design has data (an empty cell is
 * refused, named); some cell needs two values or more, for the error; at least two categories and two series. Unequal numbers of replicates are fine.
 */

export const DEFAULT_TWO_WAY_TEST: TwoWayTest = { ssType: 'III', postHoc: 'series', repeated: false };

/** The sums of squares: what each is about (a choice in the Options window). */
export const TWO_WAY_SS_INFO: Record<TwoWaySs, { label: string }> = {
  III: { label: 'Type III (each effect adjusted for all the others; the usual choice)' },
  II: { label: 'Type II (main effects adjusted for each other, not for the interaction)' },
};

/** The comparisons after the ANOVA; with repeated measures the groups are compared by Welch t tests and the categories by paired t tests, and Tukey's test is not offered. */
export const TWO_WAY_POST_HOC_INFO: Record<TwoWayPostHoc, { label: string; repeatedLabel: string }> = {
  series: { label: 'The series compared within each category (t tests, Holm adjustment)', repeatedLabel: 'The groups (series) compared in each category (Welch t tests, Holm adjustment)' },
  categories: { label: 'The categories compared within each series (t tests, Holm adjustment)', repeatedLabel: 'The categories compared within each group (paired t tests, Holm adjustment)' },
  tukey: { label: "Tukey's test of the main effects (the categories, and the series)", repeatedLabel: 'Not offered with repeated measures' },
  none: { label: 'None', repeatedLabel: 'None' },
};

/** The settings of a two-way ANOVA, with the defaults where it has none (an analysis of another kind has none). */
export const twoWayTestOf = (analysis: Pick<Analysis, 'twoWay'>): TwoWayTest => ({ ...DEFAULT_TWO_WAY_TEST, ...analysis.twoWay });

/** One cell of the design: a category and a series, with the values of its replicates. */
interface TwoWayCell {
  id: Id;
  /** The ID of the category (the row) and of the series. */
  row: Id;
  column: Id;
  label: string;
  values: number[];
}

/** A subject of a design with repeated measures: a replicate of a series, with its value in every category (in the order of the categories). */
interface TwoWaySubject {
  id: Id;
  /** The ID of its series (its group). */
  column: Id;
  label: string;
  /** In the order of the categories; null where the subject has no value (only when the subjects with missing values are kept). */
  values: Array<number | null>;
}

export interface TwoWayInput {
  /** The cells, category by category. */
  cells: TwoWayCell[];
  /** Repeated measures on the categories: the subjects kept, each with its value in every category. */
  subjects?: TwoWaySubject[];
  /** The categories and the series, in the order of the table, with their names. */
  rows: Array<{ id: Id; label: string }>;
  columns: Array<{ id: Id; label: string }>;
  notes: string[];
  /** Why this table cannot be analysed; null when it can. */
  refusal: string | null;
}

const refused = (refusal: string, notes: string[] = []): TwoWayInput => ({ cells: [], rows: [], columns: [], notes, refusal });

export function twoWayInput(source: DataTable, repeated = false, keepMissing = false): TwoWayInput {
  if (source.kind !== 'grouped') return refused('A two-way ANOVA needs a grouped table: the categories (rows) are one factor, the series the other, and the replicates the values.');
  const g = groupedAsColumns(source);
  if (g.refusal || !g.table) return refused(g.refusal ?? 'This grouped table cannot be analysed.');
  const rows: TwoWayInput['rows'] = [];
  const columns: TwoWayInput['columns'] = [];
  const cells: TwoWayCell[] = [];
  const seriesNames = g.series;
  for (const group of g.table.groups) {
    const [rowId, columnId] = group.id.split(CELL_SEP);
    if (!rows.some((r) => r.id === rowId)) rows.push({ id: rowId, label: g.categories.find((c) => c.id === rowId)?.label ?? rowId });
    if (!columns.some((c) => c.id === columnId)) columns.push({ id: columnId, label: seriesNames[columns.length] ?? columnId });
    cells.push({ id: group.id, row: rowId, column: columnId, label: group.name, values: scanColumn(group).cells.filter((v): v is number => v !== null) });
  }
  if (rows.length < 2) return refused('A two-way ANOVA needs at least 2 categories (rows).');
  if (columns.length < 2) return refused('A two-way ANOVA needs at least 2 series.');
  const empty = cells.filter((c) => c.values.length === 0);
  if (empty.length > 0) return refused(`Every category needs values in every series for a two-way ANOVA; ${empty.length === 1 ? 'this cell has none' : 'these cells have none'}: ${empty.slice(0, 5).map((c) => c.label).join('; ')}${empty.length > 5 ? '; …' : ''}.`);
  if (!repeated && cells.every((c) => c.values.length < 2)) return refused('A two-way ANOVA needs replicates: at least one cell must have 2 or more values to estimate the error.');
  if (repeated) return repeatedInput(g.table.groups, cells, rows, columns, keepMissing);
  const notes: string[] = [];
  const sizes = new Set(cells.map((c) => c.values.length));
  if (sizes.size > 1) notes.push('The cells have different numbers of values (an unbalanced design): the sums of squares depend on their type, set in Options.');
  return { cells, rows, columns, notes, refusal: null };
}

/**
 * Repeated measures on the categories (a mixed design): the replicates of a series are its subjects, each measured in every category, so a subject is the
 * k-th replicate of a series in every category. A subject with a value missing in some category is left out (counted), or with keepMissing kept with the values it has
 * (the mixed-effects model); the series are the groups of subjects.
 */
function repeatedInput(groups: DataTable['groups'], cells: TwoWayCell[], rows: TwoWayInput['rows'], columns: TwoWayInput['columns'], keepMissing: boolean): TwoWayInput {
  const byCell = new Map(groups.map((g) => [g.id, scanColumn(g).cells]));
  const subjects: TwoWaySubject[] = [];
  let dropped = 0;
  let kept = 0;
  let absent = 0;
  for (const c of columns) {
    const replicates = Math.max(0, ...rows.map((r) => byCell.get(`${r.id}${CELL_SEP}${c.id}`)?.length ?? 0));
    for (let k = 0; k < replicates; k += 1) {
      const values = rows.map((r) => byCell.get(`${r.id}${CELL_SEP}${c.id}`)?.[k] ?? null);
      if (values.every((v) => v === null)) continue;
      if (values.some((v) => v === null)) {
        if (!keepMissing) {
          dropped += 1;
          continue;
        }
        kept += 1;
        absent += values.filter((v) => v === null).length;
      }
      subjects.push({ id: `${c.id}#${k + 1}`, column: c.id, label: `${c.label}: subject ${k + 1}`, values });
    }
  }
  const notes: string[] = [];
  if (dropped > 0) notes.push(`${dropped} ${dropped === 1 ? 'subject' : 'subjects'} with a value missing in some category ${dropped === 1 ? 'was' : 'were'} left out (every replicate of a series is a subject measured in every category).`);
  if (kept > 0) notes.push(`${kept} ${kept === 1 ? 'subject' : 'subjects'} with values missing ${kept === 1 ? 'was' : 'were'} kept with the values ${kept === 1 ? 'it has' : 'they have'} (${absent} ${absent === 1 ? 'value' : 'values'} missing in all), by a mixed-effects model.`);
  const none = columns.filter((c) => !subjects.some((s) => s.column === c.id)).map((c) => c.label);
  if (none.length > 0) return { ...refused(`Every series needs at least one subject ${keepMissing ? 'with a value' : 'measured in every category'}; ${none.join(', ')} ${none.length === 1 ? 'has' : 'have'} none.`, notes), rows, columns };
  if (subjects.length <= columns.length) return { ...refused('A mixed design needs more subjects than series: at least one series needs 2 subjects (replicates), each measured in every category.', notes), rows, columns };
  if (new Set(subjects.map((s) => s.column).map((c) => subjects.filter((x) => x.column === c).length)).size > 1) notes.push('The series have different numbers of subjects (an unbalanced design): the sums of squares are of type III.');
  return { cells, subjects, rows, columns, notes, refusal: null };
}

/** The request of protocol 1 (null when there is nothing to analyse). */
export function twoWayRequest(test: TwoWayTest, level: number, input: TwoWayInput) {
  if (input.refusal) return null;
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'twoway' as const,
    options: { level, ssType: test.ssType, postHoc: test.repeated && test.keepMissing ? ('none' as const) : test.postHoc, ...(test.repeated ? { repeated: true as const } : {}), ...(test.repeated && test.keepMissing ? { mixedModel: true as const } : {}) },
    input: test.repeated && input.subjects
      ? { design: 'mixed' as const, rows: input.rows.map((r) => r.id), columns: input.columns.map((c) => c.id), subjects: input.subjects.map((s) => ({ id: s.id, column: s.column, values: s.values })) }
      : { design: 'twoway' as const, cells: input.cells.map((c) => ({ id: c.id, row: c.row, column: c.column, values: c.values })) },
  };
}
export type TwoWayRequest = NonNullable<ReturnType<typeof twoWayRequest>>;
