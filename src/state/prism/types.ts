/** What the readers of GraphPad Prism files (.prism, .pzfx, .pzf) hand over, before it is made into OctavaPlot tables (toTables.ts). */

export interface PrismIssue {
  severity: 'error' | 'warning';
  message: string;
}

/** The table types a Prism file can hold, as the readers name them. */
export type PrismTableType = 'column' | 'xy' | 'grouped' | 'contingency' | 'survival' | 'parts-of-whole';

/** How the sub-columns of a Y data set hold values already calculated elsewhere (Prism's "enter mean, SD or SEM, N"). */
export type PrismSummaryFormat = 'mean-sd-n' | 'mean-sem-n' | 'mean-cv-n' | 'mean-sd' | 'mean-sem' | 'mean-cv' | 'mean-plus-minus' | 'mean-upper-lower';

/** One Y data set of an XY or grouped table: its title, how many columns it spans, and its summary format when it has one. */
export interface PrismSeries {
  name: string;
  width: number;
  summary?: PrismSummaryFormat;
}

export interface PrismTableData {
  /** "Title" (the row titles) first, then the data columns. */
  columns: string[];
  /** One entry per row: the row title, then one cell per data column, as the file wrote it. */
  rows: (string | null)[][];
  /** The Y data sets of an XY or grouped table, in order, when the file says how its columns are grouped. */
  series?: PrismSeries[];
  /** An XY table whose X column holds dates or elapsed times: the cells are the typed text. */
  xFormat?: 'date' | 'elapsed';
  /** "row,column" of each struck-through cell; the column counts the title column as 0. */
  excluded?: string[];
}

export interface PrismTable {
  name: string;
  tableType: PrismTableType;
  data: PrismTableData;
}

/** What is in the file that was not read, so the dialog can say so. */
interface PrismNotImported {
  graphs: number;
  layouts: number;
  analyses: number;
  infoSheets: number;
}

export interface PrismParse {
  format: 'prism' | 'pzfx' | 'pzf';
  source: string;
  /** Prism's own version, when the file says. */
  prismVersion?: string;
  tables: PrismTable[];
  issues: PrismIssue[];
  notImported: PrismNotImported;
}
