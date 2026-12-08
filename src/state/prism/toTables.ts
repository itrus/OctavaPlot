import { MAX_REPLICATES, MIN_REPLICATES, seriesWidth, subLabels } from '../../model/table/tableLayout';
import { MAX_TABLE_ROWS, sanitizeRowTitle } from '../../model/table/rows';
import type { ImportedTable, ReplicateLayout, SummaryFormat, TableKind } from '../../model/types';
import { timeColumn, type TimeColumn } from '../../util/timeColumn';
import { MS_PER_DAY, parseDateCell, parseElapsedCell } from './dateTime';
import type { PrismIssue, PrismParse, PrismSummaryFormat, PrismTable } from './types';

/**
 * One table of a Prism file as OctavaPlot would make it: what the dialog lists and what the command adds. Everything that could not be carried
 * over exactly is in `notes`, in words; nothing is changed without saying so.
 */
export interface PrismItem {
  /** Position in the file's list of tables: the identity the dialog selects by (names may repeat). */
  key: number;
  name: string;
  kind: TableKind;
  /** The Prism table type as the file names it, for the list ("XY", "Grouped", ...). */
  prismType: string;
  /** XY and grouped tables: how each Y series is entered; absent = one column per series. */
  layout?: ReplicateLayout;
  /** XY and grouped tables with a layout of sub-columns: the title of each series. */
  seriesNames?: string[];
  data: ImportedTable;
  rowCount: number;
  columnCount: number;
  notes: string[];
}

/** What the dialog shows of a file. */
export interface PrismImport {
  format: PrismParse['format'];
  source: string;
  prismVersion?: string;
  items: PrismItem[];
  /** What the readers said about the file as a whole (and about tables whose name could not be matched). */
  issues: PrismIssue[];
  notImported: PrismParse['notImported'];
}

const KIND_OF: Record<PrismTable['tableType'], TableKind> = {
  column: 'column',
  xy: 'xy',
  grouped: 'grouped',
  contingency: 'contingency',
  survival: 'survival',
  'parts-of-whole': 'contingency',
};

const TYPE_LABEL: Record<PrismTable['tableType'], string> = {
  column: 'Column',
  xy: 'XY',
  grouped: 'Grouped',
  contingency: 'Contingency',
  survival: 'Survival',
  'parts-of-whole': 'Parts of whole',
};

/** The summary formats whose sub-columns are the same ones here (Prism's plus/minus error has two columns where this has one). */
const SUMMARY_OF: Partial<Record<PrismSummaryFormat, SummaryFormat>> = {
  'mean-sd-n': 'mean-sd-n',
  'mean-sem-n': 'mean-sem-n',
  'mean-cv-n': 'mean-cv-n',
  'mean-sd': 'mean-sd',
  'mean-sem': 'mean-sem',
  'mean-cv': 'mean-cv',
  'mean-upper-lower': 'mean-limits',
};

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const isBlank = (c: string | null | undefined): boolean => c === null || c === undefined || c.trim() === '';

/** A cell's number; null for a blank cell or one that is not a number (`bad` counts those). */
function readNumber(cell: string | null | undefined, bad: { n: number }): number | null {
  if (isBlank(cell)) return null;
  const s = (cell as string).trim();
  const v = NUMBER.test(s) ? Number(s) : Number.NaN;
  if (Number.isFinite(v)) return v;
  bad.n++;
  return null;
}

/** How the Y series of an XY or grouped table are laid out here, and what to say when they cannot be laid out as the file has them. */
function layoutOf(
  t: PrismTable,
  dataColumns: number,
  expectedPrefix: number,
  notes: string[],
): { layout?: ReplicateLayout; seriesNames?: string[]; prefix: number } {
  const series = t.data.series;
  const flat = (why: string) => {
    notes.push(`${why} Every column was imported as its own series.`);
    return { prefix: expectedPrefix };
  };
  if (!series || series.length === 0) return flat('The file does not say how the columns are grouped into series.');
  const total = series.reduce((n, s) => n + s.width, 0);
  const prefix = dataColumns - total;
  // An XY table with no X column: the first series starts at the first column, and X is made (below).
  if (prefix === 0 && expectedPrefix === 1) return layoutFrom(series, 0, notes, flat);
  if (prefix !== expectedPrefix) return flat('The columns of this table do not match its series (an X error or date column was kept as a column).');
  return layoutFrom(series, expectedPrefix, notes, flat);
}

function layoutFrom(
  series: NonNullable<PrismTable['data']['series']>,
  prefix: number,
  notes: string[],
  flat: (why: string) => { prefix: number },
): { layout?: ReplicateLayout; seriesNames?: string[]; prefix: number } {
  const w = series[0].width;
  if (series.some((s) => s.width !== w)) return { ...flat('The series have different numbers of columns, which one table cannot hold.'), prefix };
  const summaries = new Set(series.map((s) => s.summary ?? ''));
  const names = series.map((s) => s.name);
  if (summaries.size === 1 && !summaries.has('')) {
    const mapped = SUMMARY_OF[series[0].summary as PrismSummaryFormat];
    if (mapped === undefined) return { ...flat('Mean with a plus and a minus error has no counterpart here.'), prefix };
    const layout: ReplicateLayout = { kind: 'summary', format: mapped };
    if (seriesWidth(layout) !== w) return { ...flat('The sub-columns do not match the summary format.'), prefix };
    if (mapped === 'mean-cv' || mapped === 'mean-cv-n') notes.push('The CV was taken as a percentage (not verified).');
    return { layout, seriesNames: names, prefix };
  }
  if (summaries.size > 1) return { ...flat('The series mix summary formats.'), prefix };
  if (w === 1) return { seriesNames: names, prefix };
  if (w >= MIN_REPLICATES && w <= MAX_REPLICATES) return { layout: { kind: 'replicates', n: w }, seriesNames: names, prefix };
  return { ...flat(`A series of ${w} replicates is more than a table here holds (${MAX_REPLICATES}).`), prefix };
}

/** The X cells of an XY table that holds dates or elapsed times, as numbers and the type that says what they mean. */
function readTimes(cells: (string | null)[], format: 'date' | 'elapsed', notes: string[]): { values: (number | null)[]; time: TimeColumn } {
  let bad = 0;
  if (format === 'elapsed') {
    const values = cells.map((c) => {
      if (isBlank(c)) return null;
      const s = parseElapsedCell(c);
      if (s === null) bad++;
      return s;
    });
    if (bad > 0) notes.push(`${bad} X value${bad === 1 ? '' : 's'} could not be read as an elapsed time and ${bad === 1 ? 'was' : 'were'} left empty.`);
    return { values, time: timeColumn('duration', 's') };
  }
  const ms = cells.map((c) => {
    if (isBlank(c)) return null;
    const v = parseDateCell(c);
    if (v === null) bad++;
    return v;
  });
  const whole = ms.every((v) => v === null || v % MS_PER_DAY === 0);
  if (bad > 0) notes.push(`${bad} X value${bad === 1 ? '' : 's'} could not be read as a date and ${bad === 1 ? 'was' : 'were'} left empty.`);
  return { values: ms.map((v) => (v === null ? null : whole ? v / MS_PER_DAY : v / 1000)), time: whole ? timeColumn('date') : timeColumn('datetime') };
}

/** One table of the file as an OctavaPlot table. */
function toItem(t: PrismTable, key: number): PrismItem {
  const notes: string[] = [];
  const kind = KIND_OF[t.tableType];
  if (t.tableType === 'parts-of-whole') notes.push('A parts-of-whole table was imported as a Contingency table (each column is one whole).');

  // Rows: the trailing rows with nothing in them are the file's padding.
  let rows = t.data.rows;
  let n = rows.length;
  while (n > 1 && rows[n - 1].every((c) => isBlank(c))) n--;
  if (n > MAX_TABLE_ROWS) {
    notes.push(`The table has ${n} rows; only the first ${MAX_TABLE_ROWS} were imported.`);
    n = MAX_TABLE_ROWS;
  }
  rows = rows.slice(0, n);
  const columnNames = t.data.columns.slice(1);

  const expectedPrefix = kind === 'xy' ? 1 : 0;
  const lay = kind === 'xy' || kind === 'grouped' ? layoutOf(t, columnNames.length, expectedPrefix, notes) : { prefix: expectedPrefix };
  const madeX = kind === 'xy' && lay.prefix === 0;

  const bad = { n: 0 };
  const cell = (r: number, c: number) => rows[r][c + 1];
  // The X of an XY table that holds dates or elapsed times is not read as numbers (it is read below).
  const timeX = kind === 'xy' && !madeX && t.data.xFormat !== undefined;
  const values: Array<Array<number | null>> = rows.map((_, r) => columnNames.map((__, c) => (timeX && c === 0 ? null : readNumber(cell(r, c), bad))));

  // An XY table's X: dates and elapsed times are read as such; one that was not given is 1, 2, 3, ...
  let times: Array<TimeColumn | undefined> | undefined;
  if (timeX && t.data.xFormat !== undefined) {
    const x = readTimes(rows.map((_, r) => cell(r, 0) ?? null), t.data.xFormat, notes);
    values.forEach((row, r) => (row[0] = x.values[r]));
    times = columnNames.map((_, i) => (i === 0 ? x.time : undefined));
  }
  if (madeX) {
    values.forEach((row, r) => row.unshift(r + 1));
    notes.push('The table has no X column; X was numbered 1, 2, 3, ...');
  }
  if (bad.n > 0) notes.push(`${bad.n} cell${bad.n === 1 ? ' was' : 's were'} not a number and ${bad.n === 1 ? 'was' : 'were'} left empty.`);

  const shown = madeX ? ['X', ...columnNames] : columnNames;
  // A grouped table of one column per series is named by its series (the file's column names carry the group and the sub-column).
  const names = lay.layout !== undefined ? namesFor(shown, lay.layout, expectedPrefix) : kind === 'grouped' && lay.seriesNames ? lay.seriesNames : shown;

  // Excluded cells: "row,column" with the title column as 0.
  let excluded: ImportedTable['excluded'];
  for (const key2 of t.data.excluded ?? []) {
    const [r, c] = key2.split(',').map(Number);
    const i = c - 1 + (madeX ? 1 : 0);
    if (!(r >= 0 && r < n && i >= 0 && i < names.length)) continue;
    excluded ??= rows.map(() => names.map(() => null as { reason: string } | null));
    excluded[r][i] = { reason: '' };
  }

  const titles = rows.map((r) => sanitizeRowTitle(r[0] ?? ''));
  const data: ImportedTable = {
    names,
    titles: titles.some((s) => s !== '') ? titles : null,
    values,
    ...(excluded ? { excluded } : {}),
    ...(times ? { times } : {}),
  };
  return {
    key,
    name: t.name,
    kind,
    prismType: TYPE_LABEL[t.tableType],
    ...(lay.layout ? { layout: lay.layout } : {}),
    ...(lay.layout && lay.seriesNames ? { seriesNames: lay.seriesNames } : {}),
    data,
    rowCount: Math.max(1, n),
    columnCount: names.length,
    notes,
  };
}

/** The names of a table of series: the columns before the series keep theirs; the sub-columns of every series have the headings of the layout. */
function namesFor(shown: string[], layout: ReplicateLayout, lead: number): string[] {
  const subs = subLabels(layout);
  return shown.map((name, i) => (i < lead ? name : subs[(i - lead) % subs.length]));
}

/** A parse made into what the dialog lists. Warnings that name a table are filed under it; the rest stay with the file. */
export function toItems(parse: PrismParse): PrismImport {
  const items = parse.tables.map((t, i) => toItem(t, i));
  const issues: PrismIssue[] = [];
  for (const issue of parse.issues) {
    const owners = issue.severity === 'warning' ? items.filter((it) => it.name !== '' && issue.message.includes(`“${it.name}”`)) : [];
    if (owners.length === 0) issues.push(issue);
    else for (const it of owners) it.notes.unshift(issue.message.replace(`“${it.name}”: `, '').replace(`“${it.name}” `, ''));
  }
  return { format: parse.format, source: parse.source, ...(parse.prismVersion !== undefined ? { prismVersion: parse.prismVersion } : {}), items, issues, notImported: parse.notImported };
}
