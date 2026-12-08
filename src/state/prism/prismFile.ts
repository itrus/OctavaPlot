// Reads a Prism 10 `.prism` file (a ZIP of JSON and CSV files): the data tables, with their values, formats and excluded cells.
// Graphs, layouts, analyses and info sheets are counted, not read. The reader refuses what it cannot lay out without guessing and says
// so in `issues`; it never fills a gap with a guess. The source file is only read, never written.
//
// Clean-room: written from files Prism wrote, never from Prism's program. Ported from the GPL-3.0 reader of the Helix importer.

import { openZip, type ZipArchive } from "../../util/unzip";
import { parseCsv } from "./csv";
import { parseDateCell, parseElapsedCell } from "./dateTime";
import type { PrismIssue, PrismParse, PrismSeries, PrismSummaryFormat, PrismTable, PrismTableData, PrismTableType } from "./types";

type ConvertIssue = PrismIssue;
type SummaryFormat = PrismSummaryFormat;

/** Columns each summary format spans (Mean, then its errors). */
const SUMMARY_WIDTH: Record<SummaryFormat, number> = {
  "mean-sd-n": 3,
  "mean-sem-n": 3,
  "mean-cv-n": 3,
  "mean-sd": 2,
  "mean-sem": 2,
  "mean-cv": 2,
  "mean-plus-minus": 3,
  "mean-upper-lower": 3,
};

// ── Prism document shapes (only the fields the converter reads) ─────────

interface PrismDocument {
  createdBy?: { version?: string };
  formatVersion?: string;
  sheets?: {
    graphs?: string[];
    layouts?: string[];
    analyses?: string[];
    info?: string[];
    data?: string[];
  };
  sheetAttributesMap?: Record<string, { title?: string | { string?: string } }>;
}

interface PrismDataSheet {
  /** Sheet title — a plain string, or a rich-text object (see PrismDataSet). */
  title?: string | { string?: string };
  table?: {
    uid?: string;
    format?: string;
    dataFormat?: string;
    replicatesCount?: number;
    dataSets?: string[];
    xDataSet?: string;
    rowTitlesDataSet?: string;
  };
}

interface PrismDataSet {
  /**
   * The dataset's title. Usually a plain string — but Prism sometimes
   * writes a rich-text object `{ string, version, formatting }` (seen in
   * real files: dose-curve, dilution, ELISA). `plainTitle` unwraps it.
   */
  title?: string | { string?: string };
  format?: string;
  replicates?: { cellAttributes?: PrismCellAttributes[] }[];
  /** `y_replicates` datasets carry this instead of `replicates`: a list of
   *  ranges, each covering one or more replicate subcolumns ("0~1" = two,
   *  "2" = one). */
  "replicate ranges"?: { range?: string; replicate?: { cellAttributes?: PrismCellAttributes[] } }[];
  /** Survival X datasets carry this: how their dates become durations. */
  dateTimeConversion?: { units?: string; zeroDate?: string };
}

/** One `cellAttributes` entry on a Prism replicate: the rows it covers
 *  ("8", or an inclusive range "9~10") and the attributes those cells
 *  carry. An entry whose attributes include `"EXCLUDED"` is a
 *  struck-through cell (BUG-10) — real Prism stores exclusions here, in
 *  the dataset JSON; `data.csv` still holds the excluded values as plain
 *  numbers. Entries with empty attributes are formatting runs, not
 *  exclusions. */
interface PrismCellAttributes {
  rows?: string;
  attributes?: string[];
}

/**
 * The pure helpers below are exported for the unit tests
 * (tests/unit-helpers.ts) — the converter only uses them internally, and
 * nothing else should import them. They are the abstract layer: given a
 * known input shape, their output is pinned by tests so any file Prism
 * sends in behaves the same way.
 */
function replicateCount(set: PrismDataSet, table: PrismDataSheet["table"]): number {
  if (Array.isArray(set.replicates)) return set.replicates.length;
  const ranges = set["replicate ranges"];
  if (Array.isArray(ranges)) {
    return ranges.reduce((n, r) => {
      const m = /^(\d+)(?:~(\d+))?$/.exec(r.range ?? "");
      if (!m) return n;
      return n + (m[2] === undefined ? 1 : Number(m[2]) - Number(m[1]) + 1);
    }, 0);
  }
  return table?.replicatesCount ?? 0;
}

/**
 * Problems with a dataset's "replicate ranges": strings that don't parse
 * as a range, and reversed ranges ("2~0"). A dataset with problems has an
 * UNKNOWN subcolumn count — the layout step infers it from the file's
 * dims or refuses the table; it must never silently count 0 and shift
 * the next dataset. `replicateCount` above still skips bad ranges when
 * called directly (its unit pin says so), but the converter never calls
 * it on a dataset with problems — it checks this first.
 */
function replicateRangeProblems(set: PrismDataSet): string[] {
  const problems: string[] = [];
  const ranges = set["replicate ranges"];
  if (!Array.isArray(ranges)) return problems;
  for (const r of ranges) {
    const raw = r.range ?? "";
    const m = /^(\d+)(?:~(\d+))?$/.exec(raw);
    if (!m) {
      problems.push(`“${raw}” isn't a replicate range`);
      continue;
    }
    if (m[2] !== undefined && Number(m[2]) < Number(m[1])) {
      problems.push(`“${raw}” is reversed (start after end)`);
    }
  }
  return problems;
}

/**
 * Parse a Prism `cellAttributes` `rows` value: a single row ("8") or an
 * inclusive range ("9~10"). Null when it doesn't parse, is reversed, or
 * spans an absurd range (a corrupt entry must never allocate a huge array).
 */
function parseExcludedRows(value: string): number[] | null {
  const m = /^(\d+)(?:~(\d+))?$/.exec(value.trim());
  if (!m) return null;
  const a = Number(m[1]);
  if (m[2] === undefined) return [a];
  const b = Number(m[2]);
  if (b < a || b - a > 1_000_000) return null;
  const rows: number[] = [];
  for (let r = a; r <= b; r++) rows.push(r);
  return rows;
}

/**
 * A dataset's excluded (struck-through) rows, per subcolumn — real
 * Prism's representation (BUG-10): `cellAttributes` entries whose
 * attributes include `"EXCLUDED"`, inside `replicates[i]` (one replicate
 * per subcolumn) or `replicate ranges[i].replicate` (one replicate per
 * run of subcolumns). An entry applies to EVERY subcolumn its replicate
 * covers — there is no per-subcolumn index in the entry, and Prism
 * splits ranges where per-subcolumn exclusion patterns differ (seen in
 * capsanoicids S7: range 3 EXCLUDED rows 9~10, range 4~5 row 10 only).
 * `count` is the dataset's resolved subcolumn count; rows past
 * `rowCount` can't be cells. Problems are human-readable reasons an
 * entry couldn't be used — the caller warns about them and the cells
 * stay live, never silently dropped.
 */
function excludedRowsBySubcolumn(
  set: PrismDataSet,
  count: number,
  rowCount: number,
): { excluded: Set<number>[]; problems: string[] } {
  const excluded = Array.from({ length: count }, () => new Set<number>());
  const problems: string[] = [];
  const apply = (subcolumns: number[], cellAttributes: PrismCellAttributes[] | undefined, where: string) => {
    for (const entry of cellAttributes ?? []) {
      if (!(entry.attributes ?? []).includes("EXCLUDED")) continue;
      const rows = typeof entry.rows === "string" ? parseExcludedRows(entry.rows) : null;
      if (rows === null) {
        problems.push(
          `excluded-cells entry “${entry.rows ?? ""}” (${where}) doesn't parse as a row or row range; those cells were left live`,
        );
        continue;
      }
      for (const r of rows) {
        if (r >= rowCount) {
          problems.push(
            `excluded-cells entry row ${r} (${where}) is past the table's ${rowCount} rows; it was left out`,
          );
          continue;
        }
        for (const s of subcolumns) excluded[s]?.add(r);
      }
    }
  };
  if (Array.isArray(set.replicates) && set.replicates.length > 0) {
    set.replicates.forEach((rep, i) => {
      if (i < count) apply([i], rep?.cellAttributes, `subcolumn ${i + 1}`);
    });
  } else if (Array.isArray(set["replicate ranges"])) {
    for (const entry of set["replicate ranges"]) {
      const m = /^(\d+)(?:~(\d+))?$/.exec(entry.range ?? "");
      if (!m) continue; // malformed ranges are already refused upstream
      const a = Number(m[1]);
      const b = m[2] === undefined ? a : Number(m[2]);
      const subs: number[] = [];
      for (let s = a; s <= b && s < count; s++) subs.push(s);
      apply(subs, entry.replicate?.cellAttributes, `replicate range “${entry.range ?? ""}”`);
    }
  }
  return { excluded, problems };
}

/** Subcolumns a Prism dataFormat spans when its shape is fixed — the
 *  count a MISSING dataset is skipped by (its JSON is gone, so no
 *  replicates/ranges can be read). `y_replicates` isn't here: its count
 *  varies, so it uses the table's replicatesCount instead; anything
 *  else is unknown and goes to the dims inference. */
const DATAFORMAT_SUBCOLUMNS: Record<string, number> = {
  y_single: 1,
  y_sd_n: 3,
  y_se_n: 3,
  y_cv_n: 3,
  y_sd: 2,
  y_se: 2,
  y_cv: 2,
  y_plus_minus: 3,
  y_high_low: 3,
};


// ── Column naming (same rules as the `.pzfx` importer, src/lib/pzfx.ts) ──

/** Summary subcolumns, by Prism dataFormat. `null` = raw replicates. */
const SUBCOLUMN_SUFFIXES: Record<string, string[] | null> = {
  y_replicates: null,
  y_single: [],
  y_sd_n: ["_MEAN", "_SD", "_N"],
  y_se_n: ["_MEAN", "_SEM", "_N"],
  y_cv_n: ["_MEAN", "_CV", "_N"],
  y_sd: ["_MEAN", "_SD"],
  y_se: ["_MEAN", "_SE"],
  y_cv: ["_MEAN", "_CV"],
  y_plus_minus: ["_MEAN", "_PLUSERROR", "_MINUSERROR"],
  y_high_low: ["_MEAN", "_PLUSERROR", "_MINUSERROR"],
};

/** Prism dataFormat → Project summary format, for grouped import: the
 *  labels a summary table's subcolumns carry ("Mean"/"SD"/"N" …). Only
 *  summary formats are here — y_replicates / y_single have no summary
 *  format — and y_high_low is its own format (upper/lower limits), even
 *  though the writer emits y_plus_minus for both. */
const SUMMARY_FORMAT_BY_PRISM_DATAFORMAT: Record<string, SummaryFormat> = {
  y_sd_n: "mean-sd-n",
  y_se_n: "mean-sem-n",
  y_cv_n: "mean-cv-n",
  y_sd: "mean-sd",
  y_se: "mean-sem",
  y_cv: "mean-cv",
  y_plus_minus: "mean-plus-minus",
  y_high_low: "mean-upper-lower",
};



/**
 * A Prism title as plain text. Usually a string — but Prism sometimes
 * writes a rich-text object `{ string, version, formatting }` (seen on
 * dataset and X titles in real files). Anything else is "" and the
 * caller's fallback applies. Never returns "[object Object]".
 * A title can also carry Prism's multi-line break — a carriage return
 * inside the string ("BACE-I \r& DOX", "Nonlin fit of 15-HEPE-d5\r A").
 * Project labels are single-line, so the break becomes one space (see
 * cleanText); the title is never left with a bare \r in it.
 */
function plainTitle(value: unknown): string {
  if (typeof value === "string") return cleanText(value);
  if (value !== null && typeof value === "object") {
    const s = (value as { string?: unknown }).string;
    if (typeof s === "string") return cleanText(s);
  }
  return "";
}

/**
 * Prism writes multi-line labels with a carriage return as the line break
 * — inside a quoted CSV field ("BACE-I \r& DOX") or in a JSON title
 * string — and sometimes with a lone newline. Project labels and cell
 * values are single-line: the break becomes one space, with surrounding
 * whitespace collapsed ("BACE-I & DOX", "WT (3 weeks)"). A value that is
 * only whitespace (a lone break, spaces) becomes "" — the caller turns
 * that into an empty cell, never a stray space. A bare \r anywhere else
 * would be a CSV line-ending leak, and the verifier's C8 check confirms
 * none survives.
 */
const cleanText = (value: string): string => {
  const collapsed = value.replace(/\s*(\r\n|\r|\n)\s*/g, " ");
  return collapsed.trim() === "" ? "" : collapsed;
};


/**
 * Parse a Prism date cell as UTC — one frame for every shape, so a
 * duration never depends on the machine's timezone. Prism writes naive
 * datetimes (no zone); reading them as UTC is the only reading that is
 * the same everywhere. The old code parsed ISO datetimes as local time
 * but date-only strings as UTC, so a 7-day span across a US DST change
 * came out 6.958 days under America/Los_Angeles.
 *
 * Shapes: ISO datetime ("2024-09-06 00:00:00", "2024-09-06T00:00:00",
 * optional seconds/fraction/trailing Z), date-only ("2024-09-06"), bare
 * year ("2024"), US "MM/DD/YYYY" ("12/17/2024"). A slash date whose
 * first component is over 12 can't be month-first, so it reads as
 * DD/MM ("13/02/2024" = 13 Feb); anything ambiguous stays month-first.
 * Anything else — including impossible dates like 2024-13-40 — is null.
 */
function parsePrismDate(value: string | null): number | null {
  if (value === null || value === "") return null;
  const s = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?(?:[Zz])?$/.exec(s);
  if (iso) {
    const y = Number(iso[1]);
    const mo = Number(iso[2]);
    const d = Number(iso[3]);
    const h = iso[4] === undefined ? 0 : Number(iso[4]);
    const mi = iso[5] === undefined ? 0 : Number(iso[5]);
    const sec = iso[6] === undefined ? 0 : Number(iso[6]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 59) return null;
    const ms = Date.UTC(y, mo - 1, d, h, mi, sec);
    const back = new Date(ms);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
    return ms;
  }
  const yearOnly = /^(\d{4})$/.exec(s);
  if (yearOnly) return Date.UTC(Number(yearOnly[1]), 0, 1);
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    const y = Number(slash[3]);
    const [mo, d] = a > 12 ? [b, a] : [a, b];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const ms = Date.UTC(y, mo - 1, d);
    const back = new Date(ms);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
    return ms;
  }
  return null;
}

/** Days between two Prism date cells, as Project stores numbers (text). */
function daysBetween(start: string | null, end: string | null): string | null {
  const a = parsePrismDate(start);
  const b = parsePrismDate(end);
  if (a === null || b === null) return null;
  const days = (b - a) / 86_400_000;
  return Number.isInteger(days) ? String(days) : String(Number(days.toFixed(6)));
}

/**
 * Number text → Project text. Which rule applies is decided once per file
 * (see the thousands-mode pre-pass in convertPrism): decimal mode reads
 * a single comma as a decimal point (`1,5` → `1.5`, including scientific
 * notation: `4,096e+007` → `4.096e+007`); thousands mode
 * strips commas from grouped numbers (`1,234,567` → `1234567`) and
 * leaves anything else — including a lone comma decimal like `45,5` —
 * as typed text, because in a thousands-locale file that comma is not a
 * decimal point the file means.
 */
const normalizeNumber = (value: string | null, thousandsMode = false): string | null => {
  if (value === null) return null;
  if (thousandsMode) {
    return /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?([eE][+-]?\d+)?$/.test(value) ? value.replace(/,/g, "") : value;
  }
  return /^[+-]?\d+,\d+([eE][+-]?\d+)?$/.test(value) ? value.replace(",", ".") : value;
};

function subcolumnNames(title: string, dataFormat: string, count: number): string[] {
  const base = title === "" ? "Y" : title;
  if (count === 1) return [base];
  const suffixes = SUBCOLUMN_SUFFIXES[dataFormat];
  if (suffixes && suffixes.length === count) return suffixes.map((s) => `${base}${s}`);
  if (suffixes === null) return Array.from({ length: count }, (_, i) => `${base}_${i + 1}`);
  return Array.from({ length: count }, (_, i) => `${base}_${i + 1}`);
}

/**
 * Whether a Prism dataFormat names summary subcolumns for a dataset this
 * wide — its suffix list exists and is exactly `count` long. `y_replicates`
 * (null) and `y_single` ([]) never fit a multi-column dataset; a summary
 * format fits only its own width.
 */
const summaryFits = (dataFormat: string, count: number): boolean => {
  const suffixes = SUBCOLUMN_SUFFIXES[dataFormat];
  return suffixes !== undefined && suffixes !== null && suffixes.length === count;
};

const isSummaryFormat = (dataFormat: string) => {
  const s = SUBCOLUMN_SUFFIXES[dataFormat];
  return s !== undefined && s !== null && s.length > 0;
};


// ── The converter ────────────────────────────────────────────────────────

/** Ceiling for a .prism content.json declaration used to size the import:
 *  rows padded for a short CSV, columns inferred for an unknown dataset —
 *  the tabular importer's MAX_IMPORT_ROWS ceiling, applied here too. A 1e9
 *  declaration would otherwise pad a billion empty rows or infer a
 *  billion columns (R2-60). */
const MAX_PRISM_DECLARED = 50_000;

/** A content.json row/column declaration, validated: a finite number >= 0,
 *  capped at MAX_PRISM_DECLARED — anything else is undefined, and the
 *  caller warns and ignores the declaration (R2-60). */
const cappedDeclaredCount = (value: unknown): number | undefined => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return Math.min(Math.floor(value), MAX_PRISM_DECLARED);
};


/** Open the ZIP, or throw the plain-language refusal. */
function loadPrismZip(data: Uint8Array, sourceName: string): ZipArchive {
  try {
    return openZip(data);
  } catch (err) {
    throw new Error(
      `“${sourceName}” isn't a Prism 10 .prism file — it can't be read as a ZIP archive (${err instanceof Error ? err.message : String(err)}). ` +
        `A .prism file is a ZIP holding JSON and CSV files.`,
    );
  }
}

export async function parsePrism(data: Uint8Array, sourceName: string): Promise<PrismParse> {
  const issues: ConvertIssue[] = [];
  const zip = loadPrismZip(data, sourceName);
  const readText = async (path: string): Promise<string | null> => (zip.has(path) ? zip.text(path) : null);
  const readJson = async <T>(path: string): Promise<T | null> => {
    const text = await readText(path);
    if (text === null) return null;
    try {
      return JSON.parse(text) as T;
    } catch {
      issues.push({ severity: "warning", message: `“${path}” isn't valid JSON; it was left out.` });
      return null;
    }
  };

  const docText = await readText("document.json");
  if (docText === null) {
    throw new Error(
      `“${sourceName}” isn't a Prism 10 .prism file — document.json is missing. ` +
        `A .prism file is a ZIP with document.json at its top level.`,
    );
  }
  let doc: PrismDocument;
  try {
    doc = JSON.parse(docText) as PrismDocument;
  } catch {
    throw new Error(`“${sourceName}” has a document.json that isn't valid JSON — the file may be corrupt.`);
  }
  // document.json is file data: a null document, or a list where an object
  // belongs, must refuse cleanly — never throw an uncaught TypeError
  // mid-import (R2-60).
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    throw new Error(
      `“${sourceName}” has a document.json that isn't a Prism document — it holds ${Array.isArray(doc) ? "a list" : typeof doc}, not an object. The file may be corrupt.`,
    );
  }
  const sheets = doc.sheets ?? {};
  const titles = doc.sheetAttributesMap ?? {};
  // A sheet list that isn't a list is left out with a warning; non-string
  // entries are dropped (a sheet uid is a string). Every loop below reads
  // these lists, never the raw document, so a malformed document.json
  // can't throw mid-import (R2-60).
  const sheetUids = (value: unknown, key: string): string[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      issues.push({
        severity: "warning",
        message: `document.json lists “${key}” as a ${typeof value}, not a list of sheets; it was left out.`,
      });
      return [];
    }
    return value.filter((v): v is string => typeof v === "string");
  };
  const dataSheets = sheetUids(sheets.data, "data");
  const graphSheets = sheetUids(sheets.graphs, "graphs");
  const layoutSheets = sheetUids(sheets.layouts, "layouts");
  const analysisSheets = sheetUids(sheets.analyses, "analyses");
  const infoSheets = sheetUids(sheets.info, "info");
  const titleOf = (uid: string, fallback: string) => {
    const t = plainTitle(titles[uid]?.title);
    return t !== "" ? t : fallback;
  };

  const tables: PrismTable[] = [];
  const tableNames: string[] = [];

  // ── File-level comma rule (m6) ──
  // Prism records no locale, so the file's own values decide: if any
  // data.csv cell holds a number with two or more comma digit-groups
  // ("1,234,567"), commas are thousands separators file-wide and are
  // stripped; otherwise a single comma is a decimal separator ("45,5"
  // → "45.5"). The scan runs on PARSED cells — raw CSV text can't tell
  // a field separator from a thousands separator ("0,100,100" as text
  // is three cells, not one number).
  let thousandsMode = false;
  let thousandsExample = "";
  for (const { name: path } of zip.files) {
    if (!/^data\/tables\/[^/]+\/data\.csv$/.test(path)) continue;
    const rows = parseCsv(await zip.text(path));
    for (const row of rows) {
      for (const cell of row) {
        if (/^[+-]?\d{1,3}(,\d{3}){2,}(\.\d+)?([eE][+-]?\d+)?$/.test(cell)) {
          thousandsMode = true;
          thousandsExample = cell;
          break;
        }
      }
      if (thousandsMode) break;
    }
    if (thousandsMode) break;
  }
  if (thousandsMode) {
    issues.push({
      severity: "warning",
      message: `Commas look like thousands separators in this file (e.g. “${thousandsExample}”), so commas were stripped from numbers rather than read as decimal points.`,
    });
  }

  // ── Data tables ──
  for (const sheetUid of dataSheets) {
    const sheet = await readJson<PrismDataSheet>(`data/sheets/${sheetUid}/sheet.json`);
    if (!sheet || !sheet.table?.uid) {
      issues.push({ severity: "warning", message: `Data sheet “${sheetUid}” has no table; it was left out.` });
      continue;
    }
    const table = sheet.table;
    const name = plainTitle(sheet.title) || titleOf(sheetUid, "Imported table");
    const displayName = `“${name}”`;
    const tableUid = table.uid as string;

    const content = await readJson<{ numberOfColumns?: number; numberOfRows?: number }>(
      `data/tables/${tableUid}/content.json`,
    );
    // A declared row/column count is file data, never trusted blindly: a
    // non-finite or negative count is ignored, and an over-large one is
    // capped — a 1e9 declaration would otherwise pad a billion empty rows,
    // and Infinity would loop forever (R2-60).
    const numberOfRows = cappedDeclaredCount(content?.numberOfRows);
    if (numberOfRows === undefined && content?.numberOfRows !== undefined) {
      issues.push({
        severity: "warning",
        message: `${displayName}: content.json declares numberOfRows as ${String(content.numberOfRows)} — not a usable count, so the declaration was ignored.`,
      });
    } else if (typeof content?.numberOfRows === "number" && content.numberOfRows > MAX_PRISM_DECLARED) {
      issues.push({
        severity: "warning",
        message: `${displayName}: content.json declares numberOfRows as ${content.numberOfRows}, over the ${MAX_PRISM_DECLARED.toLocaleString()} import ceiling — it was clamped to ${MAX_PRISM_DECLARED.toLocaleString()}.`,
      });
    }
    const numberOfColumns = cappedDeclaredCount(content?.numberOfColumns);
    if (numberOfColumns === undefined && content?.numberOfColumns !== undefined) {
      issues.push({
        severity: "warning",
        message: `${displayName}: content.json declares numberOfColumns as ${String(content.numberOfColumns)} — not a usable count, so the declaration was ignored.`,
      });
    } else if (typeof content?.numberOfColumns === "number" && content.numberOfColumns > MAX_PRISM_DECLARED) {
      issues.push({
        severity: "warning",
        message: `${displayName}: content.json declares numberOfColumns as ${content.numberOfColumns}, over the ${MAX_PRISM_DECLARED.toLocaleString()} import ceiling — it was clamped to ${MAX_PRISM_DECLARED.toLocaleString()}.`,
      });
    }
    const csvText = await readText(`data/tables/${tableUid}/data.csv`);
    if (csvText === null) {
      issues.push({ severity: "warning", message: `${displayName} has no data.csv; it was left out.` });
      continue;
    }
    let csv = parseCsv(csvText);
    if (numberOfRows !== undefined) {
      if (csv.length > numberOfRows) csv = csv.slice(0, numberOfRows);
      // A CSV shorter than the declared rows is padded with empty rows
      // (kept behaviour) — but say so, instead of inventing rows silently.
      if (csv.length < numberOfRows) {
        issues.push({
          severity: "warning",
          message: `${displayName}: the file holds ${csv.length} rows but content.json declares ${numberOfRows}; the missing rows were left empty.`,
        });
      }
      while (csv.length < numberOfRows) csv.push([]);
    }

    const format = table.format ?? "";
    const dataFormat = table.dataFormat ?? "";
    const setUids = Array.isArray(table.dataSets)
      ? table.dataSets.filter((u): u is string => typeof u === "string")
      : [];
    // ── Layout: resolve every dataset's subcolumn count BEFORE reading
    // any values (B1/B2/B3). A count is known from the dataset JSON
    // (replicates / replicate ranges / table replicatesCount); a missing
    // dataset is skipped by the table's replicatesCount (y_replicates)
    // or its dataFormat's fixed shape; anything still unknown is
    // inferred from content.json's numberOfColumns when it is the ONLY
    // unknown. Two or more unknowns, or an inference that doesn't fit
    // the declared width, refuses the table — never silently shift.
    const declaredCols = numberOfColumns ?? (csv[0]?.length ?? 0);
    // The CSV's first column holds row titles only when the table has a
    // row-titles dataset. Never assume it from the format: column tables
    // usually have none, and XY tables sometimes have one (empty titles).
    const hasTitleCol = table.rowTitlesDataSet != null;
    const titleCols = hasTitleCol ? 1 : 0;

    const xSet = table.xDataSet ? await readJson<PrismDataSet>(`data/sets/${table.xDataSet}.json`) : null;
    const setJsons: (PrismDataSet | null)[] = [];
    for (const setUid of setUids) {
      setJsons.push(await readJson<PrismDataSet>(`data/sets/${setUid}.json`));
    }
    if (setJsons.every((s) => s === null)) {
      issues.push({ severity: "warning", message: `${displayName} holds no data columns. It was left out.` });
      continue;
    }
    // A present dataset's count is known unless its replicate ranges are
    // malformed — then it is unknown, never 0.
    const knownCount = (set: PrismDataSet): number | null =>
      replicateRangeProblems(set).length > 0 ? null : replicateCount(set, table);
    // A missing dataset's skip count, when the table itself determines it.
    const missingCount = (): number | null => {
      if (dataFormat === "y_replicates" && typeof table.replicatesCount === "number") {
        return table.replicatesCount;
      }
      return DATAFORMAT_SUBCOLUMNS[dataFormat] ?? null;
    };

    let xTitle: string | null = null;
    let xCount: number | null = 0;
    let xFormat = "";
    // An XY table's date/elapsed X format, when the file carries one.
    let xDateFormat: "date" | "elapsed" | undefined;
    if (table.xDataSet) {
      if (xSet) {
        const t = plainTitle(xSet.title);
        xTitle = t !== "" ? t : "X";
        xCount = knownCount(xSet);
        xFormat = xSet.format ?? "";
      } else {
        // A missing X is always unknown: its count comes only from the
        // dims inference below, never from a 1-column guess.
        xTitle = "X";
        xCount = null;
      }
    }
    const counts: (number | null)[] = setJsons.map((s) => (s === null ? missingCount() : knownCount(s)));
    const knownSum = titleCols + (xCount ?? 0) + counts.reduce<number>((n, c) => n + (c ?? 0), 0);
    const unknownCount = (xCount === null ? 1 : 0) + counts.filter((c) => c === null).length;
    if (unknownCount >= 2) {
      issues.push({
        severity: "warning",
        message: `${displayName}: ${unknownCount} datasets have unknown column counts (missing JSON or malformed replicate ranges), so the table can't be laid out without guessing; it was left out.`,
      });
      continue;
    }
    if (unknownCount === 1) {
      const inferred = declaredCols - knownSum;
      if (inferred < 0) {
        issues.push({
          severity: "warning",
          message: `${displayName}: the known datasets already span ${knownSum} columns but the file declares only ${declaredCols}; the table was left out rather than guessing.`,
        });
        continue;
      }
      if (xCount === null) {
        xCount = inferred;
        issues.push({
          severity: "warning",
          message:
            inferred === 0
              ? `${displayName}: the X dataset “${table.xDataSet}” is missing; it spans no columns, so the table has no X column.`
              : `${displayName}: the X dataset “${table.xDataSet}” is missing; ${inferred} column(s) were read as X (inferred from the file's ${declaredCols} declared columns).`,
        });
      } else {
        const idx = counts.indexOf(null);
        counts[idx] = inferred;
        if (setJsons[idx] === null) {
          issues.push({
            severity: "warning",
            message:
              inferred === 0
                ? `${displayName}: dataset “${setUids[idx]}” is missing; it spans no columns, so nothing was skipped.`
                : `${displayName}: dataset “${setUids[idx]}” is missing; its ${inferred} column(s) were skipped (inferred from the file's ${declaredCols} declared columns).`,
          });
        } else {
          const problems = replicateRangeProblems(setJsons[idx] as PrismDataSet);
          issues.push({
            severity: "warning",
            message: `${displayName}: dataset “${setUids[idx]}” has malformed replicate ranges (${problems.join("; ")}); its column count was inferred from the file's ${declaredCols} declared columns (${inferred} column(s)).`,
          });
        }
      }
    } else {
      // No unknowns: warn about each missing dataset whose skip count
      // the table itself determined, so the skip is visible.
      setUids.forEach((uid, i) => {
        if (setJsons[i] !== null) return;
        const c = counts[i] as number;
        issues.push({
          severity: "warning",
          message: `${displayName}: dataset “${uid}” is missing; its ${c} column(s) were skipped (${dataFormat === "y_replicates" ? "the table's replicatesCount" : `the table's ${dataFormat} shape`}).`,
        });
      });
    }
    if (xCount === 0) xTitle = null;
    const hasXCol = xTitle !== null && (xCount as number) > 0;
    // Ordered layout entries (present or missing), each with its resolved
    // count — the emission loops walk this, advancing the CSV cursor by
    // every entry's count whether or not it becomes a Project column.
    interface LayoutSet {
      set: PrismDataSet | null;
      count: number;
    }
    const layoutSets: LayoutSet[] = setUids.map((_, i) => ({ set: setJsons[i], count: counts[i] as number }));

    // Project columns: [Title, ...data]. Each entry: name + values per row.
    interface ImportColumn {
      name: string;
      values: (string | null)[];
    }
    const columns: ImportColumn[] = [];
    // CSV column cursor: title col, then X subcolumns, then each dataset's
    // subcolumns. An empty CSV field is an empty cell (null in .hlx), not "".
    // A field that is only whitespace (or only a line break) is empty too.
    let cursor = 0;
    const csvCol = (i: number) =>
      csv.map((r) => {
        const v = r[i];
        if (v === "" || v === undefined) return null;
        const cleaned = cleanText(v);
        return cleaned === "" ? null : normalizeNumber(cleaned, thousandsMode);
      });
    if (hasTitleCol) cursor++; // row titles are read separately below
    if (hasXCol) {
      const xCols: (string | null)[][] = [];
      for (let i = 0; i < (xCount as number); i++) {
        xCols.push(csvCol(cursor));
        cursor++;
      }
      if ((xCount as number) === 1) {
        columns.push({ name: xTitle as string, values: xCols[0] });
      } else if (format === "survival" && xFormat.startsWith("date") && (xCount as number) >= 2) {
        // A survival table's X is time. With dates Prism stores start and
        // end dates; time is the gap between them, in days — exactly what
        // Prism's own survival analysis uses.
        const durations = xCols[0].map((start, r) => daysBetween(start, xCols[1][r] ?? null));
        const unparsed = xCols[0].filter(
          (v, r) => v !== null && v !== "" && durations[r] === null && xCols[1][r] !== null && xCols[1][r] !== "",
        ).length;
        columns.push({ name: xTitle as string, values: durations });
        issues.push({
          severity: "warning",
          message:
            `${displayName}: the X dates were converted to durations in days (end − start), which is what the survival analysis uses as time.` +
            (unparsed > 0 ? ` ${unparsed} row(s) had a date that couldn't be read, so their time is empty.` : ""),
        });
        // The durations are days only when the file says Days — anything
        // else (Hours, Weeks, …) is a different time scale, so say so.
        const xUnits = xSet?.dateTimeConversion?.units;
        if (xUnits !== undefined && xUnits !== "Days") {
          issues.push({
            severity: "warning",
            message: `${displayName}: the X dates use “${xUnits}” units, but the durations were converted to days; check the time scale before using them.`,
          });
        }
      } else {
        // Project tables hold one X column: keep the first subcolumn (the
        // value; for an error-bar X the second is the error) and say so.
        columns.push({ name: xTitle as string, values: xCols[0] });
        issues.push({
          severity: "warning",
          message: `${displayName}: the X dataset has ${xCount} subcolumns; only the first was imported as X.`,
        });
      }
      // An XY table whose X dataset says date/elapsed: the cells stay as typed and toTables.ts reads them. Only when at least one X value
      // actually reads as a date/elapsed time — a numeric X with a date format stays numbers. Survival X is handled above (durations in days).
      if (format === "xy" && xFormat.startsWith("date") && xCols[0]?.some((v) => parseDateCell(v) !== null)) {
        xDateFormat = "date";
      } else if (format === "xy" && xFormat === "elapsed" && xCols[0]?.some((v) => parseElapsedCell(v) !== null)) {
        xDateFormat = "elapsed";
      }
    }
    let replicates: number | undefined;
    // The Y data sets in order: their titles, widths and summary formats (an XY or grouped table's series).
    const series: PrismSeries[] = [];
    if (format === "grouped") {
      // A dataset may hold more subcolumns than the table's
      // replicatesCount declares — the group spans the widest dataset,
      // never fewer columns than a dataset actually has.
      replicates = Math.max(
        table.replicatesCount ?? 0,
        ...layoutSets.filter((e) => e.set !== null).map((e) => e.count),
      );
      // One group's summary format: the format whose subcolumn labels
      // span the group's full width — the table's format first (BUG-9
      // precedence: a y_cv_n table whose datasets say y_sd_n still means
      // Mean/CV/N), then the dataset's own — unless the dataset explicitly
      // says replicates (y_replicates), which stays Y1…Yn. A format that
      // doesn't span the width never mislabels columns.
      const groupFormat = (setFormat: string): SummaryFormat | undefined => {
        if (setFormat === "y_replicates") return undefined;
        const tableFmt = SUMMARY_FORMAT_BY_PRISM_DATAFORMAT[dataFormat];
        if (tableFmt !== undefined && SUMMARY_WIDTH[tableFmt] === replicates) return tableFmt;
        const own = SUMMARY_FORMAT_BY_PRISM_DATAFORMAT[setFormat];
        if (own !== undefined && SUMMARY_WIDTH[own] === replicates) return own;
        return undefined;
      };
      for (let li = 0; li < layoutSets.length; li++) {
        const entry = layoutSets[li];
        if (entry.set === null) {
          cursor += entry.count;
          continue;
        }
        // A group name must be colon-free — seriesKeyOf splits at the
        // first ":" (the .pzfx importer sanitizes the same way): a title
        // like "1:10" would become "1:10:Y1" and split into group "1".
        const group = (plainTitle(entry.set.title) || "Group").replace(/:/g, "-");
        const formatUsed = groupFormat(entry.set.format ?? "");
        const names = Array.from({ length: replicates as number }, (_, i) => `${group}:${formatUsed !== undefined ? "S" : "Y"}${i + 1}`);
        series.push({ name: plainTitle(entry.set.title) || "Group", width: replicates as number, ...(formatUsed !== undefined ? { summary: formatUsed } : {}) });
        // A ragged group is padded with empty subcolumns to `replicates`,
        // so the grid stays rectangular and leadOf sees a full group.
        for (let i = 0; i < (replicates as number); i++) {
          if (i < entry.count) {
            columns.push({ name: names[i], values: csvCol(cursor) });
            cursor++;
          } else {
            columns.push({ name: names[i], values: Array.from({ length: csv.length }, () => null) });
          }
        }
      }
    } else {
      for (let li = 0; li < layoutSets.length; li++) {
        const entry = layoutSets[li];
        if (entry.set === null) {
          cursor += entry.count;
          continue;
        }
        // Naming precedence (BUG-9): the table-level dataFormat wins when
        // it describes this dataset (its suffix list matches the
        // subcolumn count) — real Prism files store the specific
        // statistic there: a y_cv_n table whose datasets say y_sd_n
        // still means MEAN/CV/N, not MEAN/SD/N. When the table format
        // doesn't fit (a mixed table: an xy table's "XX error" dataset
        // is y_single beside y_sd_n Y datasets, so the table says
        // y_single), the dataset's own format carries the meaning —
        // Ya_MEAN/Ya_SD/Ya_N, not Ya_1/Ya_2/Ya_3. Anything else falls
        // back to _1/_2/_3 inside subcolumnNames.
        const setFormat = entry.set.format ?? "";
        const resolved = summaryFits(dataFormat, entry.count) ? dataFormat : summaryFits(setFormat, entry.count) ? setFormat : dataFormat;
        const names = subcolumnNames(plainTitle(entry.set.title), resolved, entry.count);
        const summary = summaryFits(resolved, entry.count) ? SUMMARY_FORMAT_BY_PRISM_DATAFORMAT[resolved] : undefined;
        series.push({ name: plainTitle(entry.set.title) || "Y", width: entry.count, ...(summary !== undefined ? { summary } : {}) });
        for (let i = 0; i < entry.count; i++) {
          columns.push({ name: names[i], values: csvCol(cursor) });
          cursor++;
        }
      }
    }

    const rowTitles = hasTitleCol
      ? csv.map((r) => (r[0] === "" || r[0] === undefined ? null : cleanText(r[0]) || null))
      : [];
    const hasRowTitles = rowTitles.some((v) => v !== null && v !== "");
    const rowCount = Math.max(0, ...columns.map((c) => c.values.length), rowTitles.length);
    if (rowCount === 0 || columns.length === 0) {
      issues.push({ severity: "warning", message: `${displayName} holds no data. It was left out.` });
      continue;
    }
    // CSV columns the converter consumed: title + every X subcolumn + every
    // dataset subcolumn — from the layout, not from the Project columns
    // (missing datasets consume CSV columns without becoming Project ones,
    // and multi-subcolumn X collapses into one Project column).
    const consumedCols = titleCols + (xCount as number) + layoutSets.reduce((n, e) => n + e.count, 0);
    if (numberOfColumns !== undefined && numberOfColumns > consumedCols) {
      issues.push({
        severity: "warning",
        message: `${displayName}: the file holds ${numberOfColumns} columns but only ${consumedCols} map to Project columns; the extra columns were left out.`,
      });
    }

    let tableType: PrismTableType;
    if (format === "xy") tableType = "xy";
    else if (format === "survival") tableType = "survival";
    else if (format === "grouped") tableType = "grouped";
    else if (format === "contingency") tableType = "contingency";
    else if (format === "column") tableType = "column";
    else if (format === "parts_of_whole") tableType = "parts-of-whole";
    else if (format === "nested") {
      // A Prism nested table has no counterpart here: it comes in as a Column table, one column for each subcolumn.
      tableType = "column";
      issues.push({
        severity: "warning",
        message: `${displayName}: Prism nested tables have no counterpart here; each subcolumn was imported as its own column of a Column table.`,
      });
    } else {
      tableType = "column";
      issues.push({
        severity: "warning",
        message: `${displayName}: table format “${format}” isn't one OctavaPlot knows; it was imported as a Column table.`,
      });
    }
    if (format === "survival") {
      issues.push({
        severity: "warning",
        message: `${displayName}: imported as a Survival table (time in the first column, 1 = event and 0 = censored in each group column).`,
      });
    }
    if (isSummaryFormat(dataFormat)) {
      issues.push({
        severity: "warning",
        message: `${displayName}: the values are summaries (${dataFormat}), not raw replicates — don't run group comparisons on them as if they were.`,
      });
    }

    const data: PrismTableData = {
      columns: ["Title", ...columns.map((c) => c.name)],
      rows: Array.from({ length: rowCount }, (_, r) => [
        hasRowTitles ? (rowTitles[r] ?? null) : null,
        ...columns.map((c) => c.values[r] ?? null),
      ]),
      ...(format === "xy" || format === "grouped" ? { series } : {}),
      ...(xDateFormat === undefined ? {} : { xFormat: xDateFormat }),
    };
    // Excluded cells (BUG-10): real Prism flags struck-through cells in
    // the dataset JSON (see excludedRowsBySubcolumn); the values stay in
    // data.csv, so the reader must restore the flag or the values come
    // back as live data. Keys are full-grid "row,col" (col 0 = row
    // titles, never excluded); the Project columns are [X?] + each present
    // dataset's subcolumns, in order — a missing dataset consumes CSV
    // columns but becomes no Project column, so the cursor below advances
    // only for present datasets.
    {
      const excludedKeys: string[] = [];
      const collect = (set: PrismDataSet | null, count: number, firstCol: number, label: string) => {
        if (!set) return;
        const { excluded, problems } = excludedRowsBySubcolumn(set, count, rowCount);
        for (const p of problems) {
          issues.push({ severity: "warning", message: `${displayName}: ${label} — ${p}.` });
        }
        excluded.forEach((rows, j) => {
          for (const r of rows) excludedKeys.push(`${r},${firstCol + j}`);
        });
      };
      if (hasXCol && xSet) collect(xSet, 1, 1, "the X dataset");
      let colCursor = 1 + (hasXCol ? 1 : 0);
      for (const entry of layoutSets) {
        if (entry.set === null) continue;
        collect(entry.set, entry.count, colCursor, `dataset “${plainTitle(entry.set.title) || "Y"}”`);
        // A grouped group occupies `replicates` Project columns (ragged
        // groups are padded), not just its own `entry.count` — advancing
        // by entry.count would file the next group's EXCLUDED cells onto
        // the padded columns.
        colCursor += format === "grouped" ? (replicates as number) : entry.count;
      }
      if (excludedKeys.length) {
        excludedKeys.sort((a, b) => {
          const [ar, ac] = a.split(",").map(Number);
          const [br, bc] = b.split(",").map(Number);
          return ar - br || ac - bc;
        });
        data.excluded = excludedKeys;
      }
    }
    tables.push({ name, tableType, data });
    tableNames.push(name);
  }


  // A file with no tables has nothing to import: refuse it plainly instead of showing an empty list.
  if (tables.length === 0) {
    throw new Error(
      `“${sourceName}” has no data tables that could be read — all ${dataSheets.length} data sheet(s) were left out (the reasons, if any: ${issues.map((i) => i.message).join(" ") || "none given"}).`,
    );
  }

  return {
    format: "prism",
    source: sourceName,
    prismVersion: doc.createdBy?.version ?? undefined,
    tables,
    issues,
    notImported: { graphs: graphSheets.length, layouts: layoutSheets.length, analyses: analysisSheets.length, infoSheets: infoSheets.length },
  };
}
