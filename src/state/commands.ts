import { BLAND_PLOT_KINDS, dropOrphanResults, hasResultTexts, pruneResults, RESIDUAL_PLOT_KINDS, ROC_PLOT_KINDS, RESULT_PT_DEFAULT, sanitizeResults } from '../model/project/layoutResults';
import { MAX_EXTRA_TICKS, sanitizeAxis } from '../model/graph/axis';
import { sanitizeBarLabels, sanitizeBars } from '../model/options/columnOptions';
import { sanitizeDistribution } from '../model/options/distributionOptions';
import { sanitizeLayerStyles, clearPartStyles, layerKindOf, layersOf, layerStylesAvailable, lookKeysOf, ORDERABLE_LAYER_KINDS } from '../model/graph/layers';
import { sanitizeLook } from '../model/graph/look';
import { sanitizeLegendLayout, withoutLegendColumns, withoutLegendOffset, withoutLegendOrder } from '../model/graph/legendEntries';
import { sanitizeOrder } from '../model/table/groupOrder';
import { type ChartStart, createChart, createColumnTable, createContingencyTable, createGroupedTable, createSurvivalTable, createGroup, createXyTable, defaultSummaryFor, nextGroupName, PRESET_KEYS, TYPE_PRESETS } from '../model/defaults';
import { kindChangeEffects } from '../model/table/tableKind';
import { analysisKindApplies, analysisTypeInfo } from '../model/project/analysis';
import { normalRandom } from '../model/inference/nlmixed/nlmixed';
import { comparedCurve, irlsNonlinear, NEW_NONLINEAR_TEST, NONLINEAR_INFO, normalConstraints } from '../model/inference/nonlinear/nonlinear';
import { normalWeighting } from '../model/inference/models/weighting';
import { normalUnknowns } from '../model/inference/unknowns/unknowns';
import { normalPotency } from '../model/inference/potency/potency';
import { normalArea } from '../model/inference/area/area';
import { normalQuantities } from '../model/inference/quantities/quantities';
import { normalNlBootstrap } from '../model/inference/bootstrap/bootstrap';
import { normalRout } from '../model/inference/rout/rout';
import { normalRocTest, sameRocTest } from '../model/inference/roc/roc';
import { normalBlandTest, sameBlandTest } from '../model/inference/bland/bland';
import { NEW_REGRESSION_TEST, normalRegressionTest, regressionTestOf, regressionTestWritten } from '../model/inference/regression';
import { normalMultipleTest } from '../model/inference/multiple/multiple';
import { inheritChart } from '../model/graph/chartLink';
import { clampFrame, defaultLayout, FREE_MAX, framesOf, newFrame, resizePanels, sanitizeLayout, turnFrames } from '../model/project/layout';
import { effectiveTable } from '../model/table/chartTable';
import { defaultSeriesName, layoutOf, seriesSlotOf, seriesWidth, subLabels, tableSeriesWidth, withSeriesSlots, xySeries } from '../model/table/tableLayout';

/** Chart types whose series colour is the colour of symbols, lines and error bars (not of filled bars). */
import { startChart, type ChartVariant, variantFits } from '../model/graph/chartVariant';
import { chartTypeSuits, leadingColumns, usesSeriesBlocks } from '../model/graph/chartTypes';
import { defaultChartTypeFor } from '../model/graph/chartGallery';
import { newId } from '../model/ids';
import { type Palette } from '../model/graph/palettes';
import { canonicalObservationId, canonicalRowId, createRows, freshId, MAX_PROJECT_CELLS, MAX_TABLE_CELLS, MAX_TABLE_ROWS, sanitizeRowTitle } from '../model/table/rows';
import { clearGroupSummary, clearGroupSummaryKeys, patchAllSummary, patchGroupSummary, validateSummaryPatch } from '../model/graph/summary';
import { folderItems, nudge, reorder, sortedByName } from '../model/project/folderItems';
import type { StyleScope } from '../model/selection';
import type { TimeColumn } from '../util/timeColumn';
import { followThresholds, sanitizeVolcano, withVolcanoLines } from '../model/options/volcanoOptions';
import { LABEL_STYLE_KEYS, clearGroupKeys, clearObjectKeys, groupObjectIds, patchAllGroups, patchGroup, patchObject, resetGroupStyle, dataLayer } from '../model/graph/style';
import { highlightOf } from '../model/project/highlight';
import type { HighlightColor, ImportedTable, Drawing, LayerStyle, Analysis, AnalysisKind, RegressionTest, OneSampleTest, TwoGroupTest, MultiGroupTest, CorrelationTest, ContingencyTest, MatchedTest, LogRankTest, NonlinearTest, LogisticTest, MultipleTest, AucTest, RocTest, BlandTest, OutliersTest, RepeatedTest, AssumptionsTest, TwoWayTest, StoredResult, LayoutResult, ResultPart, Annotation, AxisConfig, BarLabels, BarLayout, DistributionOptions, GridStyle, Chart, ChartLayer, ChartStyle, ChartType, DataRow, DataTable, Group, Id, Observation, JitterConfig, VolcanoOptions, Layout, LegendConfig, FolderKey, Project, ReferenceLine, ShadedRegion, ReplicateLayout, SummarySpec, SurvivalOptions, TableKind } from '../model/types';

/** A command is a pure project -> project function; the history reducer applies it. */
export type Command = (p: Project) => Project;

/** Apply fn to one table; the same project when fn returns the same table. */
const mapTable = (p: Project, tableId: Id, fn: (t: DataTable) => DataTable): Project => {
  const table = p.dataTables.find((t) => t.id === tableId);
  if (!table) return p;
  const next = fn(table);
  if (next === table) return p;
  return { ...p, dataTables: p.dataTables.map((t) => (t === table ? next : t)) };
};

/**
 * A command that makes tables larger does nothing when a table, or the project, would pass the cells the file reader accepts: the project could
 * be saved and then not opened again. A file that is over already can still be changed in ways that do not make it larger.
 */
const withinCells = (command: Command): Command => (p) => {
  const next = command(p);
  if (next === p) return p;
  const size = (t: DataTable | undefined) => (t ? t.rowCount * t.groups.length : 0);
  const total = (q: Project) => q.dataTables.reduce((sum, t) => sum + size(t), 0);
  const tooLarge = next.dataTables.some((t) => size(t) > MAX_TABLE_CELLS && size(t) > size(p.dataTables.find((x) => x.id === t.id)));
  return tooLarge || (total(next) > MAX_PROJECT_CELLS && total(next) > total(p)) ? p : next;
};

/** Run several commands in order as one command, so they form one undo step. */
export const composeCommands = (...commands: Command[]): Command => (p) => commands.reduce((acc, c) => c(acc), p);

/** Apply fn to one chart; the same project when nothing changed (so no empty undo step is made). */
const mapChart = (p: Project, chartId: Id, fn: (c: Chart) => Chart): Project => {
  const chart = p.charts.find((c) => c.id === chartId);
  if (!chart) return p;
  const next = fn(chart);
  if (next === chart) return p;
  return { ...p, charts: p.charts.map((c) => (c === chart ? next : c)) };
};

/** Apply fn to the first layer only; the same project when nothing changed. */
const mapLayer0 = (p: Project, chartId: Id, fn: (l: ChartLayer) => ChartLayer): Project => {
  const found = p.charts.find((c) => c.id === chartId);
  const layer = found ? dataLayer(found) : undefined;
  if (!layer) return p;
  const next = fn(layer);
  if (next === layer) return p;
  return mapChart(p, chartId, (c) => ({ ...c, layers: c.layers.map((l, i) => (i === 0 ? next : l)) }));
};

// ---------------------------------------------------------------- data

export interface CellEdit {
  row: number;
  col: number;
  value: number | null;
}

function growRows(table: DataTable, rowCount: number): DataTable {
  if (rowCount <= table.rowCount) return table;
  return {
    ...table,
    rowCount,
    rows: [...table.rows, ...createRows(rowCount - table.rowCount, table.rowCount, new Set(table.rows.map((r) => r.id)))],
    groups: table.groups.map((g) => {
      const taken = new Set(g.observations.map((o) => o.id));
      return {
        ...g,
        observations: [
          ...g.observations,
          ...Array.from({ length: rowCount - table.rowCount }, (_, i) => ({ id: freshId(canonicalObservationId(g.id, table.rowCount + i), 'obs', taken), value: null })),
        ],
      };
    }),
  };
}

function applyEdits(table: DataTable, edits: CellEdit[]): DataTable {
  const byCol = new Map<number, CellEdit[]>();
  for (const e of edits) {
    if (e.row < 0 || e.row >= table.rowCount || e.col < 0 || e.col >= table.groups.length) continue;
    const list = byCol.get(e.col);
    if (list) list.push(e);
    else byCol.set(e.col, [e]);
  }
  if (byCol.size === 0) return table;
  let changed = false;
  const groups = table.groups.map((g, col) => {
    const list = byCol.get(col);
    if (!list) return g;
    const observations = g.observations.slice();
    let colChanged = false;
    for (const e of list) {
      if (observations[e.row].value !== e.value) {
        observations[e.row] = { ...observations[e.row], value: e.value };
        colChanged = true;
      }
    }
    if (!colChanged) return g;
    changed = true;
    return { ...g, observations };
  });
  return changed ? { ...table, groups } : table;
}

export const setCells = (tableId: Id, edits: CellEdit[]): Command => (p) =>
  mapTable(p, tableId, (t) => applyEdits(t, edits));

interface RowTitleEdit {
  row: number;
  title: string;
}

/** Sanitised title edits; rows outside the table are ignored; the same table when nothing changed. */
function applyRowTitles(t: DataTable, edits: RowTitleEdit[]): DataTable {
  let rows: DataRow[] | null = null;
  for (const e of edits) {
    if (!Number.isInteger(e.row) || e.row < 0 || e.row >= t.rowCount) continue;
    const title = sanitizeRowTitle(e.title);
    if ((rows ?? t.rows)[e.row].title === title) continue;
    rows = rows ?? t.rows.slice();
    rows[e.row] = { ...rows[e.row], title };
  }
  return rows ? { ...t, rows } : t;
}

export const setRowTitles = (tableId: Id, edits: RowTitleEdit[]): Command => (p) =>
  mapTable(p, tableId, (t) => applyRowTitles(t, edits));

/**
 * Paste a rectangular block at (row0, col0); grows rows and adds groups as needed.
 * titles (optional) are row titles for rows row0, row0 + 1, ...; a titles-only paste adds no group.
 */
export const pasteMatrix = (
  tableId: Id,
  row0: number,
  col0: number,
  matrix: Array<Array<number | null>>,
  titles?: string[],
): Command => withinCells((p) =>
  mapTable(p, tableId, (t0) => {
    const height = Math.max(matrix.length, titles?.length ?? 0);
    const width = matrix.reduce((m, r) => Math.max(m, r.length), 0);
    // A table that passes the limit could not be opened again from its file.
    if (row0 + height > MAX_TABLE_ROWS) return t0;
    let t = growRows(t0, Math.max(t0.rowCount, row0 + height));
    if (width > 0 && col0 + width > t.groups.length) {
      const groups = t.groups.slice();
      if (usesSeriesBlocks(t.kind)) {
        // Whole series at a time, so a paste past the last column never leaves half a block.
        while (groups.length < col0 + width) groups.push(...newSeriesColumns(t, groups));
      } else {
        let nextPalette = Math.max(-1, ...groups.map((g) => g.paletteIndex)) + 1;
        while (groups.length < col0 + width) {
          groups.push(createGroup(nextGroupName(groups.map((g) => g.name)), nextPalette++, t.rowCount));
        }
      }
      t = { ...t, groups };
    }
    const edits: CellEdit[] = [];
    matrix.forEach((r, i) => r.forEach((value, j) => edits.push({ row: row0 + i, col: col0 + j, value })));
    t = applyEdits(t, edits);
    return titles ? applyRowTitles(t, titles.map((title, i) => ({ row: row0 + i, title }))) : t;
  }));

export const addRows = (tableId: Id, count: number): Command => withinCells((p) =>
  mapTable(p, tableId, (t) => growRows(t, t.rowCount + count)));

export { MAX_TABLE_ROWS };

/** How many more rows the table can take. */
export const rowRoom = (t: Pick<DataTable, 'rowCount'>): number => Math.max(0, MAX_TABLE_ROWS - t.rowCount);

/** Where a row of a rebuilt table comes from: an old row (kept as it is), a copy of an old row, or nothing (blank). */
type RowSource = number | { copy: number } | null;

/**
 * Rebuild a table from a list of row sources. Kept rows keep their row and observation objects, so their ids, titles and
 * exclusions travel with them; copies get new ids and keep title, value and exclusion; blank rows are empty. A row
 * the table never stored (ragged rows or observations) comes out blank, so the result always has aligned rows.
 */
function reshapeRows(t: DataTable, plan: RowSource[]): DataTable {
  const blankRow = (): DataRow => ({ id: newId('row'), title: '' });
  const blankObs = (): Observation => ({ id: newId('obs'), value: null });
  const row = (s: RowSource): DataRow =>
    s === null ? blankRow() : typeof s === 'number' ? (t.rows[s] ?? blankRow()) : { ...(t.rows[s.copy] ?? blankRow()), id: newId('row') };
  const obs = (g: Group, s: RowSource): Observation => {
    if (s === null) return blankObs();
    const o = g.observations[typeof s === 'number' ? s : s.copy];
    if (!o) return blankObs();
    return typeof s === 'number' ? o : { ...o, id: newId('obs') };
  };
  return { ...t, rowCount: plan.length, rows: plan.map(row), groups: t.groups.map((g) => ({ ...g, observations: plan.map((s) => obs(g, s)) })) };
}

/** The valid, distinct rows of a table among `rows`, in table order. */
const validRows = (t: DataTable, rows: readonly number[]): number[] =>
  [...new Set(rows.filter((r) => Number.isInteger(r) && r >= 0 && r < t.rowCount))].sort((a, b) => a - b);

const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);

/** Insert `count` blank rows so the first of them is row `at` (clamped to the table). Refused when the table would pass MAX_TABLE_ROWS. */
export const insertRows = (tableId: Id, at: number, count = 1): Command => withinCells((p) =>
  mapTable(p, tableId, (t) => {
    if (!Number.isInteger(count) || count < 1 || count > rowRoom(t)) return t;
    const i = Math.max(0, Math.min(t.rowCount, Math.floor(at)));
    return reshapeRows(t, [...range(0, i), ...Array.from({ length: count }, () => null), ...range(i, t.rowCount)]);
  }));

/** Remove rows with everything in them. The last remaining row is never removed: that would leave a table with no rows. */
export const deleteRows = (tableId: Id, rows: readonly number[]): Command => (p) => {
  const table = p.dataTables.find((t) => t.id === tableId);
  if (!table) return p;
  const gone = new Set(validRows(table, rows));
  if (gone.size === 0 || gone.size >= table.rowCount) return p;
  // What the graphs keep by the id of a removed cell or row goes too. A canonical id (a place in the table) is given to the next cell
  // that is made there, and a style or a summary mark left behind would attach to it.
  const goneIds = new Set<Id>();
  gone.forEach((r) => {
    if (table.rows[r]) goneIds.add(table.rows[r].id);
    table.groups.forEach((g) => g.observations[r] && goneIds.add(g.observations[r].id));
  });
  const next = mapTable(p, tableId, (t) => reshapeRows(t, range(0, t.rowCount).filter((r) => !gone.has(r))));
  return {
    ...next,
    charts: next.charts.map((c) => {
      // A graph of another table that shows a data set of this one holds styles of its points too.
      if (c.dataTableId !== tableId && !c.extraGroups.some((e) => e.tableId === tableId)) return c;
      const summaryRows = c.summaryRows?.filter((id) => !goneIds.has(id));
      return {
        ...c,
        ...(summaryRows ? { summaryRows } : {}),
        layers: c.layers.map((l) => ({ ...l, objectOverrides: Object.fromEntries(Object.entries(l.objectOverrides).filter(([id]) => !goneIds.has(id))) })),
      };
    }),
  };
};

/** Copy rows (title, values, exclusions) as one block placed right after the last of them. Refused past MAX_TABLE_ROWS. */
export const duplicateRows = (tableId: Id, rows: readonly number[]): Command => withinCells((p) =>
  mapTable(p, tableId, (t) => {
    const copied = validRows(t, rows);
    if (copied.length === 0 || copied.length > rowRoom(t)) return t;
    const last = copied[copied.length - 1];
    return reshapeRows(t, [...range(0, last + 1), ...copied.map((copy) => ({ copy })), ...range(last + 1, t.rowCount)]);
  }));

/** Add `count` blank rows at the end: as many as fit under MAX_TABLE_ROWS. */
export const appendRows = (tableId: Id, count: number): Command => withinCells((p) =>
  mapTable(p, tableId, (t) => {
    const n = Math.min(count, rowRoom(t));
    return Number.isInteger(count) && n >= 1 ? reshapeRows(t, [...range(0, t.rowCount), ...Array.from({ length: n }, () => null)]) : t;
  }));

/**
 * The columns of one new series of a block table (XY, grouped, contingency, survival): a single column, or a whole
 * block of replicate / summary sub-columns whose first column carries the series name. `existing` are the columns
 * already in the table; the name is one no series has yet.
 */
function newSeriesColumns(t: DataTable, existing: Group[]): Group[] {
  const width = tableSeriesWidth(t);
  const labels = subLabels(layoutOf(t)).slice(0, width);
  const current = { ...t, groups: existing };
  const used = new Set(xySeries(current).map((s) => s.name));
  existing.forEach((g) => used.add(g.name));
  let i = xySeries(current).length;
  while (used.has(defaultSeriesName(i, t.kind)) && i < 1000) i++;
  const name = defaultSeriesName(i, t.kind);
  const paletteIndex = Math.max(-1, ...existing.map((x) => x.paletteIndex)) + 1;
  // The colour of the new series is the next slot after those of the others, whatever their places are now.
  const slot = Math.max(-1, ...xySeries(current).map((s) => seriesSlotOf(t.kind, s))) + 1;
  return labels.map((label, k) => {
    const g = createGroup(width === 1 ? name : label, paletteIndex + k, t.rowCount);
    if (width > 1 && k === 0) g.title = name;
    if (k === 0) g.slot = slot;
    return g;
  });
}

export const addGroup = (tableId: Id): Command => withinCells((p) =>
  mapTable(p, tableId, (t) => {
    // A new series: one column, or a whole block of sub-columns.
    if (usesSeriesBlocks(t.kind)) return { ...t, groups: [...t.groups, ...newSeriesColumns(t, t.groups)] };
    const paletteIndex = Math.max(-1, ...t.groups.map((g) => g.paletteIndex)) + 1;
    return {
      ...t,
      groups: [...t.groups, createGroup(nextGroupName(t.groups.map((g) => g.name)), paletteIndex, t.rowCount)],
    };
  }));

const mapGroup = (t: DataTable, groupId: Id, fn: (g: Group) => Group): DataTable => ({
  ...t,
  groups: t.groups.map((g) => (g.id === groupId ? fn(g) : g)),
});

export const renameGroup = (tableId: Id, groupId: Id, name: string): Command => (p) =>
  mapTable(p, tableId, (t) => mapGroup(t, groupId, (g) => ({ ...g, name })));

/** Remove a Y series of an XY table: all of its columns. The X column and the last series stay. */
export const removeSeries = (tableId: Id, seriesId: Id): Command => (p) => {
  const t = p.dataTables.find((x) => x.id === tableId);
  const series = t && xySeries(t);
  const target = series?.find((s) => s.id === seriesId);
  if (!t || !series || !target || series.length <= 1) return p;
  // The slots are written once, before the first column goes: the series that are left keep their colours.
  return target.columns.reduce((acc, g) => dropGroup(tableId, g.id)(acc), keepSlots(tableId)(p));
};

/** Rename a Y series: its column when a series is one column, otherwise the title of its first column. */
export const renameSeries = (tableId: Id, seriesId: Id, name: string): Command => (p) =>
  mapTable(p, tableId, (t) => {
    const single = seriesWidth(layoutOf(t)) === 1;
    return mapGroup(t, seriesId, (g) => (single ? { ...g, name } : { ...g, title: name }));
  });

/** Writes the slot of every series of a table of series on its first column, as it is drawn now (see Group.slot). */
const keepSlots = (tableId: Id): Command => (p) => mapTable(p, tableId, (t) => (usesSeriesBlocks(t.kind) ? withSeriesSlots(t) : t));

export const removeGroup = (tableId: Id, groupId: Id): Command => (p) => dropGroup(tableId, groupId)(keepSlots(tableId)(p));

const dropGroup = (tableId: Id, groupId: Id): Command => (p) => {
  const removed = p.dataTables.find((t) => t.id === tableId)?.groups.find((g) => g.id === groupId);
  const next = mapTable(p, tableId, (t) => ({ ...t, groups: t.groups.filter((g) => g.id !== groupId) }));
  // Drop style overrides and display names that referenced the group.
  return {
    ...next,
    charts: next.charts.map((c) => {
      const borrowed = c.extraGroups.some((e) => e.groupId === groupId);
      if (c.dataTableId !== tableId && !borrowed) return c;
      const displayNames = { ...c.displayNames };
      delete displayNames[groupId];
      return {
        ...c,
        displayNames,
        ...(borrowed ? { extraGroups: c.extraGroups.filter((e) => e.groupId !== groupId) } : {}),
        layers: c.layers.map((l) => {
          const groupOverrides = { ...l.groupOverrides };
          delete groupOverrides[groupId];
          const objectOverrides = { ...l.objectOverrides };
          for (const id of removed ? groupObjectIds(removed) : []) delete objectOverrides[id];
          return { ...clearGroupSummary(l, groupId), groupOverrides, objectOverrides };
        }),
      };
    }),
  };
};

// ---------------------------------------------------------------- chart

export const patchChart = (chartId: Id, patch: Partial<Chart>): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, ...patch }));

/** Axes a patch can target; y2Axis is the secondary (right) Y axis. */
export type AxisKey = 'xAxis' | 'yAxis' | 'y2Axis';

export const patchAxis = (chartId: Id, which: AxisKey, patch: Partial<AxisConfig>): Command => (p) =>
  mapChart(p, chartId, (c) => {
    const wanted = { ...c[which], ...patch };
    const next = sanitizeAxis(wanted, c[which]);
    // An edit that would make breaks overlap or ticks repeat is refused as a whole (a file may be repaired by dropping one; an edit
    // must not delete the entry the user did not touch). An edit that changes nothing is not an edit: no empty undo step.
    const usableBreaks = wanted.breaks.filter((b) => Number.isFinite(b.from) && Number.isFinite(b.to) && b.from < b.to).length;
    const usableTicks = (wanted.extraTicks ?? []).filter((t) => Number.isFinite(t.value)).length;
    if (next.breaks.length < usableBreaks || (next.extraTicks?.length ?? 0) < Math.min(usableTicks, MAX_EXTRA_TICKS)) return c;
    return JSON.stringify(next) === JSON.stringify(c[which]) ? c : { ...c, [which]: next };
  });

/** Apply to all axes (shared line width and font size controls). */
export const patchBothAxes = (chartId: Id, patch: Partial<AxisConfig>): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, xAxis: { ...c.xAxis, ...patch }, yAxis: { ...c.yAxis, ...patch }, y2Axis: { ...c.y2Axis, ...patch } }));

export const patchLegend = (chartId: Id, patch: Partial<LegendConfig>): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, legend: { ...c.legend, ...patch } }));

/** The order of the legend entries (series ids); an empty list puts them back in series order. The marks stay where they are. */
export const setLegendOrder = (chartId: Id, order: readonly Id[]): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, legend: { ...withoutLegendOrder(c.legend), ...sanitizeLegendLayout({ order }) } }));

/** The number of columns of the legend (1 to 6; 1 is the usual layout). */
export const setLegendColumns = (chartId: Id, columns: number): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, legend: { ...withoutLegendColumns(c.legend), ...sanitizeLegendLayout({ columns }) } }));

/** Move the legend from its place by this many pt (right and down are positive); 0 and 0 puts it back. */
export const setLegendOffset = (chartId: Id, x: number, y: number): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, legend: { ...withoutLegendOffset(c.legend), ...sanitizeLegendLayout({ offsetXPt: x, offsetYPt: y }) } }));

/** Show or hide one data set in the legend, leaving the others as they are. */
export const setLegendItemVisible = (chartId: Id, groupId: Id, visible: boolean): Command => (p) =>
  mapChart(p, chartId, (c) => {
    const hidden = c.legend.hiddenGroupIds.filter((id) => id !== groupId);
    if (!visible) hidden.push(groupId);
    return { ...c, legend: { ...c.legend, hiddenGroupIds: hidden } };
  });

/**
 * Put a data set on the graph or take it off. A data set of the chart's own table is hidden or shown again;
 * one from another table is added to or removed from the graph.
 */
export const setGroupOnGraph = (chartId: Id, tableId: Id, groupId: Id, on: boolean): Command => (p) =>
  mapChart(p, chartId, (c) => {
    if (tableId === c.dataTableId) {
      const hidden = c.hiddenGroupIds.filter((id) => id !== groupId);
      if (!on) hidden.push(groupId);
      return { ...c, hiddenGroupIds: hidden };
    }
    const extra = c.extraGroups.filter((e) => e.groupId !== groupId);
    if (on) {
      // The lowest colour slot no other added data set holds: it stays with this one while the others come and go.
      const taken = new Set(extra.map((e, i) => e.slot ?? i));
      let slot = 0;
      while (taken.has(slot)) slot++;
      extra.push({ tableId, groupId, slot });
    }
    return { ...c, extraGroups: extra };
  });

/**
 * Give the data sets the palette's colours: the chart takes the palette, and the colours that were set by hand (on the layer, on a data set or on a part)
 * are taken away, so that every data set is coloured by its own place in the palette, as on a new chart. Colours are not written per data set by
 * position: a data set hidden when the palette is chosen would be given another one's colour.
 */
export const applyPalette = (chartId: Id, palette: Palette): Command => (p) => {
  const chart = p.charts.find((c) => c.id === chartId);
  if (!chart) return p;
  const KEYS = ['barFill', 'symbolColor', 'symbolBorderColor', 'lineColor', 'errorColor'] as const;
  const strip = <T extends Partial<ChartStyle>>(style: T): T => {
    const out = { ...style };
    for (const k of KEYS) delete out[k];
    return out;
  };
  return mapChart(p, chartId, (c) => ({
    ...c,
    paletteId: palette.id,
    // The palette sets the colour of every series, so a colour that a part was given of its own is replaced like a manual one.
    layerStyles: clearPartStyles(c.layerStyles, 'all', [...KEYS]),
    layers: c.layers.map((l, i) =>
      i !== 0
        ? l
        : {
            ...l,
            style: strip(l.style),
            groupOverrides: Object.fromEntries(Object.entries(l.groupOverrides).flatMap(([id, o]) => { const s = strip(o); return Object.keys(s).length > 0 ? [[id, s]] : []; })),
          },
    ),
  }));
};

/** Edit the survival options (confidence band, at-risk table) of a survival chart. */
export const patchSurvival = (chartId: Id, patch: Partial<SurvivalOptions>): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, survival: { ...c.survival, ...patch } }));

/** Change the settings of a volcano plot; the lines at its thresholds follow a changed threshold (for as long as they exist). */
export const patchVolcano = (chartId: Id, patch: Partial<VolcanoOptions>): Command => (p) =>
  mapChart(p, chartId, (c) => {
    const volcano = sanitizeVolcano({ ...c.volcano, ...patch }, c.volcano);
    return { ...c, volcano, referenceLines: followThresholds(c.referenceLines, volcano) };
  });

export const patchJitter = (chartId: Id, patch: Partial<JitterConfig>): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, jitter: { ...c.jitter, ...patch } }));

export const setDisplayName = (chartId: Id, groupId: Id, name: string): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, displayNames: { ...c.displayNames, [groupId]: name } }));

/**
 * Switch chart type. Only the visibility flags owned by the preset change;
 * colours, sizes, error settings, axes and data are preserved. Per-group
 * overrides of those flags are cleared so the preset takes effect everywhere.
 */
export const setChartType = (chartId: Id, type: ChartType): Command => (p) =>
  mapChart(p, chartId, (c) => {
    // Only a chart type that suits the chart's table type can be chosen.
    const tableKind = p.dataTables.find((t) => t.id === c.dataTableId)?.kind;
    if (tableKind !== undefined && !chartTypeSuits(type, tableKind)) return c;
    const strip = (o: Record<Id, Partial<ChartStyle>>) => {
      const out: Record<Id, Partial<ChartStyle>> = {};
      for (const [id, v] of Object.entries(o)) {
        const copy = { ...v };
        for (const k of PRESET_KEYS) delete copy[k];
        if (Object.keys(copy).length > 0) out[id] = copy;
      }
      return out;
    };
    // The settings a type starts with (the spread of its error bars, the dots of a violin) are those of a new chart of it: one still at the
    // default of the old type moves to the default of the new (a bar chart made from a mean with error bars has none; a mean made from
    // a bar chart has the SD). One that was chosen on purpose is kept.
    const startSpread = defaultSummaryFor(type).spread;
    const oldSpread = defaultSummaryFor(c.type).spread;
    const dotsOf = (t: ChartType) => (t === 'violin' || t === 'groupedViolin' ? 'all' : 'none');
    const next: Chart = {
      ...c,
      type,
      distribution: c.distribution.points === dotsOf(c.type) && dotsOf(type) !== dotsOf(c.type) ? { ...c.distribution, points: dotsOf(type) } : c.distribution,
      layers: c.layers.map((l) => ({
        ...l,
        // The three point-and-line types differ in the individual values of replicates too: each sets it, so a switch between them is complete.
        style: { ...l.style, ...TYPE_PRESETS[type], ...(type === 'xyScatter' || type === 'xyLine' || type === 'xyLineSymbols' ? { showRawPoints: TYPE_PRESETS[type].showRawPoints ?? false } : {}) },
        summary: l.summary.spread === oldSpread && startSpread !== oldSpread ? { ...l.summary, spread: startSpread } : l.summary,
        groupOverrides: strip(l.groupOverrides),
        objectOverrides: strip(l.objectOverrides),
      })),
    };
    // A chart that becomes a volcano plot gets the lines at its thresholds, as a new one has (once: a chart that has had them keeps what it has).
    return type === 'xyVolcano' && c.volcano.lineIds.length === 0 ? withVolcanoLines(next) : next;
  });

/** Style edit for all groups ('all') or one group. */
/** The data sets of a scope that is not 'all': one, or several. */
const idsOf = (scope: Exclude<StyleScope, 'all'>): readonly Id[] => (typeof scope === 'string' ? [scope] : scope);

/** Part styles taken back for every data set of the scope (see clearPartStyles). */
const clearParts = (styles: Record<Id, Partial<LayerStyle>>, scope: StyleScope, changed: ReadonlyArray<keyof ChartStyle> | 'every'): Record<Id, Partial<LayerStyle>> =>
  scope === 'all' ? clearPartStyles(styles, 'all', changed) : idsOf(scope).reduce((acc, id) => clearPartStyles(acc, id, changed), styles);

/** Style edit for all data sets ('all'), one, or several together (one history step either way). */
export const patchStyle = (chartId: Id, scope: StyleScope, patch: Partial<ChartStyle>): Command => (p) =>
  mapChart(p, chartId, (c) => ({
    ...c,
    // A line colour chosen for every data set of a before-and-after plot is the colour of the lines that join the rows: they stop taking the palette's colours.
    ...(c.type === 'paired' && scope === 'all' && patch.lineColor !== undefined && c.pairs.lineColour === 'subject' ? { pairs: { ...c.pairs, lineColour: 'one' as const } } : {}),
    // The latest edit wins: a part (line, error bars, points ...) that was given its own setting takes the series' again.
    layerStyles: clearParts(c.layerStyles, scope, Object.keys(patch) as Array<keyof ChartStyle>),
    layers: c.layers.map((l, i) =>
      i !== 0 ? l : scope === 'all' ? patchAllGroups(l, patch) : idsOf(scope).reduce((layer, id) => patchGroup(layer, id, patch), l),
    ),
  }));

/** Style edit for one point (an observation ID); the same project when nothing changes. */
export const patchPointStyle = (chartId: Id, pointId: Id, patch: Partial<ChartStyle>): Command => (p) =>
  mapLayer0(p, chartId, (l) => patchObject(l, pointId, patch));

/** Drop a point's overrides of the given keys (default: the 12 label keys); the same project when none is set. */
export const clearPointStyle = (
  chartId: Id,
  pointId: Id,
  keys: ReadonlyArray<keyof ChartStyle> = LABEL_STYLE_KEYS,
): Command => (p) => mapLayer0(p, chartId, (l) => clearObjectKeys(l, pointId, keys));

/**
 * Put the graph back to the settings a new graph of its type starts with: data set styles at every level, palette, axes, grid,
 * legend, fonts, colours, size and shape, and the options of the chart type. What the graph shows is kept: its name, table, type,
 * the title and axis titles, which data sets are on it and in what order, annotations, drawing objects and the curve fit (the regression, its band, the extension and the parameters). Reference lines are
 * dropped (a new volcano plot gets its three threshold lines again).
 */
export const resetAllDataSets = (chartId: Id): Command => (p) =>
  mapChart(p, chartId, (c) => {
    const fresh = createChart(c.dataTableId, undefined, c.type);
    const axis = (key: 'xAxis' | 'yAxis' | 'y2Axis') => ({ ...fresh[key], title: c[key].title });
    return {
      ...fresh,
      id: c.id,
      name: c.name,
      title: c.title,
      hiddenGroupIds: c.hiddenGroupIds,
      groupOrder: c.groupOrder,
      extraGroups: c.extraGroups,
      displayNames: c.displayNames,
      annotations: c.annotations,
      ...(c.drawings ? { drawings: c.drawings } : {}),
      referenceLines: fresh.referenceLines,
      regions: c.regions,
      fit: c.fit,
      xAxis: axis('xAxis'),
      yAxis: axis('yAxis'),
      y2Axis: axis('y2Axis'),
      layers: c.layers.map((l, i) => (i !== 0 ? l : dataLayer(fresh))),
    };
  });

export const resetStyle = (chartId: Id, scope: StyleScope, table: DataTable): Command => (p) =>
  mapChart(p, chartId, (c) => ({
    ...c,
    // Back to the look of the series: what its parts were given of their own goes too.
    layerStyles: clearParts(c.layerStyles, scope, 'every'),
    layers: c.layers.map((l, i) => {
      if (i !== 0) return l;
      const groups = scope === 'all' ? table.groups : table.groups.filter((g) => idsOf(scope).includes(g.id));
      return groups.reduce((layer, g) => resetGroupStyle(layer, g), l);
    }),
  }));

/**
 * Summary calculation edit for all data sets ('all') or one. An invalid patch
 * returns the same project. A centre change never rewrites the stored spread.
 */
export const patchSummary = (chartId: Id, scope: StyleScope, patch: Partial<SummarySpec>): Command => (p) =>
  validateSummaryPatch(patch)
    ? mapLayer0(p, chartId, (l) => (scope === 'all' ? patchAllSummary(l, patch) : idsOf(scope).reduce((layer, id) => patchGroupSummary(layer, id, patch), l)))
    : p;

/** Reset single settings of one data set (the dot beside an overridden field): its own value goes and the graph's shows again. Nothing else of the data set changes. */
export const clearGroupStyleSettings = (chartId: Id, groupIds: Id | readonly Id[], keys: ReadonlyArray<keyof ChartStyle>): Command => (p) =>
  mapLayer0(p, chartId, (l) => idsOf(groupIds).reduce((layer, id) => clearGroupKeys(layer, id, keys), l));

/** Reset single summary settings of one data set; the graph's value shows again. */
export const clearGroupSummarySettings = (chartId: Id, groupIds: Id | readonly Id[], keys: ReadonlyArray<keyof SummarySpec>): Command => (p) =>
  mapLayer0(p, chartId, (l) => idsOf(groupIds).reduce((layer, id) => clearGroupSummaryKeys(layer, id, keys), l));

/** Drop the data set summary overrides ('all' or one data set); layer values stay. */
export const clearSummaryOverrides = (chartId: Id, scope: StyleScope): Command => (p) =>
  mapLayer0(p, chartId, (l) => {
    if (scope !== 'all') return idsOf(scope).reduce((layer, id) => clearGroupSummary(layer, id), l);
    return Object.keys(l.groupSummary).length === 0 ? l : { ...l, groupSummary: {} };
  });

// ---------------------------------------------------------------- annotations

export const addAnnotation = (chartId: Id, annotation: Annotation): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, annotations: [...c.annotations, annotation] }));

/** The same change to several annotations at once (one history step). */
export const patchAnnotations = (chartId: Id, annotationIds: readonly Id[], patch: Partial<Annotation>): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, annotations: c.annotations.map((a) => (annotationIds.includes(a.id) ? { ...a, ...patch } : a)) }));

export const patchAnnotation = (chartId: Id, annotationId: Id, patch: Partial<Annotation>): Command => patchAnnotations(chartId, [annotationId], patch);

export const removeAnnotation = (chartId: Id, annotationId: Id): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, annotations: c.annotations.filter((a) => a.id !== annotationId) }));

// ---------------------------------------------------------------- drawing objects

/** What a drawing object belongs to: a chart, or a layout page. */
export type DrawingOwner = { chartId: Id } | { layoutId: Id };

/** The objects of a chart or page changed by `fn`; the list is left out when it is empty. The same project when nothing changes. */
const mapDrawings = (p: Project, owner: DrawingOwner, fn: (list: Drawing[]) => Drawing[]): Project => {
  const apply = <T extends { drawings?: Drawing[] }>(o: T): T => {
    const was = o.drawings ?? [];
    const next = fn(was);
    if (next === was) return o;
    const { drawings: _old, ...rest } = o;
    return (next.length > 0 ? { ...rest, drawings: next } : rest) as T;
  };
  return 'chartId' in owner ? mapChart(p, owner.chartId, apply) : mapLayout(p, owner.layoutId, apply);
};

export const addDrawing = (owner: DrawingOwner, drawing: Drawing): Command => (p) => mapDrawings(p, owner, (list) => [...list, drawing]);

/** The same change to one object or several (one history step); a key set to undefined is taken off. */
export const patchDrawings = (owner: DrawingOwner, ids: readonly Id[], patch: Partial<Drawing>): Command => (p) =>
  mapDrawings(p, owner, (list) =>
    list.some((d) => ids.includes(d.id))
      ? list.map((d) => {
          if (!ids.includes(d.id)) return d;
          const next: Record<string, unknown> = { ...d, ...patch };
          for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
          return next as unknown as Drawing;
        })
      : list,
  );

export const removeDrawings = (owner: DrawingOwner, ids: readonly Id[]): Command => (p) =>
  mapDrawings(p, owner, (list) => (list.some((d) => ids.includes(d.id)) ? list.filter((d) => !ids.includes(d.id)) : list));

// ---------------------------------------------------------------- reference lines

export const addReferenceLine = (chartId: Id, line: ReferenceLine): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, referenceLines: [...c.referenceLines, line] }));

export const patchReferenceLine = (chartId: Id, lineId: Id, patch: Partial<Omit<ReferenceLine, 'id'>>): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, referenceLines: c.referenceLines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)) }));

export const removeReferenceLine = (chartId: Id, lineId: Id): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, referenceLines: c.referenceLines.filter((l) => l.id !== lineId) }));

/** Shaded regions between two values of an axis (XY charts): added, changed and removed one at a time. */
export const addRegion = (chartId: Id, region: ShadedRegion): Command => (p) => mapChart(p, chartId, (c) => ({ ...c, regions: [...c.regions, region] }));

export const patchRegion = (chartId: Id, regionId: Id, patch: Partial<Omit<ShadedRegion, 'id'>>): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, regions: c.regions.map((r) => (r.id === regionId ? { ...r, ...patch } : r)) }));

export const removeRegion = (chartId: Id, regionId: Id): Command => (p) => mapChart(p, chartId, (c) => ({ ...c, regions: c.regions.filter((r) => r.id !== regionId), hiddenLayerIds: c.hiddenLayerIds.filter((id) => id !== `${regionId}:region`) }));

// ---------------------------------------------------------------- project items

/** "Data 1", "Data 2", ... (or "XY 1", ...): the lowest number not yet used with this prefix. */
const nextName = (prefix: string, existing: string[]): string => {
  const used = new Set(existing);
  let i = 1;
  while (used.has(`${prefix} ${i}`)) i++;
  return `${prefix} ${i}`;
};

/** New empty data table with the same column count as the first table (min 4). */
export interface NewTableOptions {
  /** Start with sample data instead of an empty table. */
  sample?: boolean;
  /** XY tables: how each Y series is entered. */
  layout?: ReplicateLayout;
}

/** Prefix of the names of new tables of each kind: "Data 1", "XY 1", "Grouped 1", ... */
const TABLE_NAME_PREFIX: Record<TableKind, string> = { column: 'Data', xy: 'XY', grouped: 'Grouped', contingency: 'Contingency', survival: 'Survival' };

export const addDataTable = (id: Id, kind: TableKind = 'column', options: NewTableOptions = {}): Command => withinCells((p) => {
  const sample = options.sample === true;
  const name = nextName(TABLE_NAME_PREFIX[kind], p.dataTables.map((t) => t.name));
  const table =
    kind === 'xy' ? createXyTable(name, sample, options.layout)
    : kind === 'grouped' ? createGroupedTable(name, sample, options.layout)
    : kind === 'contingency' ? createContingencyTable(name, sample)
    : kind === 'survival' ? createSurvivalTable(name, sample)
    : createColumnTable(name, sample, Math.max(4, p.dataTables.find((t) => t.kind === 'column')?.groups.length ?? 4));
  return { ...p, dataTables: [...p.dataTables, { ...table, id }] };
});

/**
 * Replace a table's rows and group values (CSV import) as one command. Groups keep their IDs, and so their chart
 * styling, by position; extra groups are added and missing ones dropped. Row titles are kept when the file has none.
 */
export const replaceTableData = (tableId: Id, data: ImportedTable): Command => withinCells((p) => withoutLostDataSets(tableId,
  mapTable(p, tableId, (t) => {
    const rowCount = Math.max(1, data.values.length);
    const width = usesSeriesBlocks(t.kind) ? tableSeriesWidth(t) : 1;
    const lead = leadingColumns(t.kind);
    const subs = subLabels(layoutOf(t));
    const groups: Group[] = data.names.map((name, i) => {
      const old = t.groups[i];
      // In a table of sub-columns the headings (Y1, Mean, SD, ...) and the series names belong to the table, not to the file.
      const sub = width > 1 && i >= lead;
      const k = (i - lead) % width;
      const fresh = createGroup(sub ? subs[k] : name, i, rowCount);
      return {
        ...fresh,
        id: old?.id ?? fresh.id,
        name: sub ? (old?.name ?? subs[k]) : name,
        title: sub ? (old?.title ?? (k === 0 ? defaultSeriesName((i - lead) / width, t.kind) : '')) : (old?.title ?? ''),
        paletteIndex: old?.paletteIndex ?? i,
        ...(old?.slot !== undefined ? { slot: old.slot } : {}),
        // The factor of a series: the file's when it has factor columns, else the one the table had at that place.
        ...((data.factors ? (data.factors[i] ?? '') : (old?.factor ?? '')) !== '' ? { factor: data.factors ? (data.factors[i] ?? '') : old!.factor } : {}),
        // The type of the X column: the one the import chose when it chose, else the one the table had at that place (the numbers it reads are in its unit).
        ...((data.times ? data.times[i] : old?.time) && i === 0 && t.kind === 'xy' ? { time: (data.times ? data.times[i] : old?.time)! } : {}),
        observations: fresh.observations.map((o, r) => {
          const ex = data.excluded?.[r]?.[i];
          // Named after the group's kept ID (as a new group's are), so the file writes them without IDs and overrides of the old cells still apply.
          return { ...o, id: canonicalObservationId(old?.id ?? fresh.id, r), value: data.values[r]?.[i] ?? null, ...(ex ? { excluded: true as const, ...(ex.reason !== '' ? { excludedReason: ex.reason } : {}) } : {}) };
        }),
      };
    });
    const rows = createRows(rowCount).map((row, r) => ({ ...row, title: data.titles ? (data.titles[r] ?? '') : (t.rows[r]?.title ?? '') }));
    return { ...t, rowCount, rows, groups };
  })));

/** The data sets other graphs took from columns the table no longer has, dropped from them. */
const withoutLostDataSets = (tableId: Id, p: Project): Project => {
  const has = new Set(p.dataTables.find((t) => t.id === tableId)?.groups.map((g) => g.id));
  const lost = (e: { tableId: Id; groupId: Id }) => e.tableId === tableId && !has.has(e.groupId);
  if (!p.charts.some((c) => c.extraGroups.some(lost))) return p;
  return { ...p, charts: p.charts.map((c) => (c.extraGroups.some(lost) ? { ...c, extraGroups: c.extraGroups.filter((e) => !lost(e)) } : c)) };
};

/** Add an analysis of a table to the Results section. */
export const addAnalysis = (id: Id, tableId: Id, kind: AnalysisKind = 'descriptive'): Command => (p) => {
  const table = p.dataTables.find((t) => t.id === tableId);
  if (!table || !analysisKindApplies(kind, table.kind)) return p;
  const existing = p.analyses ?? [];
  const base = `${analysisTypeInfo(kind).label} of ${table.name}`;
  let name = base;
  for (let i = 2; existing.some((a) => a.name === name); i++) name = `${base} (${i})`;
  // A one-sample test or a test of two groups starts without settings: its view asks for them before the first run.
  return { ...p, analyses: [...existing, { id, name, kind, dataTableId: tableId, level: 0.95 }] };
};

/** Whether two settings objects hold the same values, an absent optional field counting as absent on both sides (so a field turned off and then left out is a change). */
const sameSettings = (a: object | undefined, b: object): boolean => {
  if (a === undefined) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => x[k] === y[k]);
};

/**
 * The settings of a one-sample test, from its settings window: the test and the confidence level in one step. The same
 * settings again make no undo step, except the first time (the test has none until then); a test value that is not a
 * finite number is refused.
 */
export const setOneSampleTest = (id: Id, test: OneSampleTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'onesample' || !Number.isFinite(test.mu) || !(level > 0 && level < 1)) return a;
    const same = a.level === level && sameSettings(a.test, test);
    return same ? a : { ...a, test: { ...test }, level };
  });

/**
 * The settings of a test of two groups, from its settings window: the test and the confidence level in one step. The same
 * settings again make no undo step, except the first time (the test has none until then).
 */
export const setTwoGroupTest = (id: Id, test: TwoGroupTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'twogroup' || !(level > 0 && level < 1)) return a;
    const same = a.level === level && sameSettings(a.twoGroup, test);
    return same ? a : { ...a, twoGroup: { ...test }, level };
  });

/**
 * The settings of a test of three or more groups, from its settings window: the test and the confidence level in one step. The
 * same settings again make no undo step, except the first time (the test has none until then).
 */
export const setMultiGroupTest = (id: Id, test: MultiGroupTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'multigroup' || !(level > 0 && level < 1)) return a;
    const same = a.level === level && sameSettings(a.multiGroup, test);
    return same ? a : { ...a, multiGroup: { ...test }, level };
  });

/**
 * Files the result of a run of R with its analysis: the request and the reply. The same request with the same reply changes nothing; another replaces
 * the result (a new request, or a recalculation). It is filed without an undo step of its own (see history.ts, `attach`): it is the answer to the settings and the data
 * as they are.
 */
export const setAnalysisResult = (id: Id, result: StoredResult): Command => (p) =>
  mapAnalysis(p, id, (a) => ((a.result?.key === result.key && a.result.reply === result.reply) ? a : { ...a, result }));

/**
 * The settings of a nonlinear regression, from its settings window: the curve, the scale of X, the ECx, the curve to compare with (kept only when it is another
 * curve) and the confidence level in one step. The same settings again make no undo step, except the first time.
 */
export const setNonlinearTest = (id: Id, test: NonlinearTest, level: number): Command => (p) => {
  const had = p.analyses?.find((a) => a.id === id)?.nonlinear?.logX === true;
  const next = setNonlinearSettings(id, test, level)(p);
  const has = next.analyses?.find((a) => a.id === id)?.nonlinear?.logX === true;
  if (had === has) return next;
  // The graphs that draw this curve follow: a log X axis when it is asked for, linear again when it no longer is.
  return { ...next, charts: next.charts.map((c) => (c.fit.analysisId === id ? withXScale(c, has ? 'log10' : 'linear') : c)) };
};

const withXScale = (c: Chart, scale: 'log10' | 'linear'): Chart => (c.xAxis.scale === scale ? c : { ...c, xAxis: { ...c.xAxis, scale } });

/** A graph that is given the curve of an analysis with a log X axis gets that axis. */
const withFitAxis = (p: Project, c: Chart): Chart => (p.analyses?.find((a) => a.id === c.fit.analysisId)?.nonlinear?.logX ? withXScale(c, 'log10') : c);

const setNonlinearSettings = (id: Id, test: NonlinearTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'nonlinear' || !(level > 0 && level < 1)) return a;
    if (test.mixed) {
      const mixed = { random: normalRandom(test.mixed.random, test.model, test.xScale) };
      const xScale = NONLINEAR_INFO[test.model].doseResponse ? test.xScale : ('conc' as const);
      return a.nonlinear?.mixed !== undefined && a.level === level && a.nonlinear.model === test.model && a.nonlinear.xScale === xScale && a.nonlinear.logX === test.logX && JSON.stringify(a.nonlinear.mixed) === JSON.stringify(mixed) ? a : { ...a, nonlinear: { model: test.model, xScale, ...(test.logX ? { logX: true as const } : {}), mixed }, level };
    }
    if (test.irls) test = irlsNonlinear(test);
    const other = comparedCurve(test);
    const constraints = normalConstraints(test);
    const unknowns = normalWeighting(test.weighting) ? undefined : normalUnknowns(test.unknowns);
    const potency = normalWeighting(test.weighting) || constraints || !NONLINEAR_INFO[test.model].doseResponse ? undefined : normalPotency(test.potency);
    const area = normalArea(test.area);
    const predict = normalUnknowns(test.predict);
    const quantities = normalQuantities(test.quantities);
    const bootstrap = normalWeighting(test.weighting) === 'power' ? undefined : normalNlBootstrap(test.bootstrap);
    const rout = normalWeighting(test.weighting) ? undefined : normalRout(test.rout);
    const same = a.nonlinear !== undefined && a.nonlinear.mixed === undefined && a.level === level && a.nonlinear.rout === rout && a.nonlinear.irls === test.irls && JSON.stringify(a.nonlinear.quantities) === JSON.stringify(quantities) && a.nonlinear.bootstrap === bootstrap && JSON.stringify(a.nonlinear.predict) === JSON.stringify(predict) && a.nonlinear.area?.from === area?.from && a.nonlinear.area?.to === area?.to && JSON.stringify(a.nonlinear.unknowns) === JSON.stringify(unknowns) && a.nonlinear.potency?.reference === potency?.reference && a.nonlinear.model === test.model && a.nonlinear.xScale === test.xScale && a.nonlinear.ecx === test.ecx && a.nonlinear.compareWith === other
      && JSON.stringify(a.nonlinear.constraints) === JSON.stringify(constraints) && (a.nonlinear.profile === true) === (test.profile === true) && normalWeighting(a.nonlinear.weighting) === normalWeighting(test.weighting) && a.nonlinear.logX === test.logX && a.nonlinear.compareSeries === test.compareSeries && a.nonlinear.irlsMax === test.irlsMax;
    const { compareWith: _c, constraints: _k, profile: _p, weighting: _w, unknowns: _u, potency: _po, area: _ar, predict: _pd, quantities: _qn, bootstrap: _bs, rout: _ro, ...rest } = test;
    return same ? a : { ...a, nonlinear: { ...rest, ...(other ? { compareWith: other } : {}), ...(constraints ? { constraints } : {}), ...(test.profile === true ? { profile: true } : {}), ...(normalWeighting(test.weighting) ? { weighting: normalWeighting(test.weighting) } : {}), ...(unknowns ? { unknowns } : {}), ...(potency ? { potency } : {}), ...(area ? { area } : {}), ...(quantities ? { quantities } : {}), ...(bootstrap !== undefined ? { bootstrap } : {}), ...(predict ? { predict } : {}), ...(rout !== undefined ? { rout } : {}) }, level };
  });

/** The settings of a logistic regression, from its settings window: the extra probability whose X is given and the confidence level in one step. The same settings again make no undo step, except the first time. */
export const setLogisticTest = (id: Id, test: LogisticTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'logistic' || !(level > 0 && level < 1) || (test.xAt !== undefined && !(test.xAt > 0 && test.xAt < 100)) || (test.grouped !== undefined && (!test.grouped.responders || !test.grouped.total || test.grouped.responders === test.grouped.total)) || (test.link !== undefined && test.grouped === undefined) || (test.quasi !== undefined && test.grouped === undefined) || (test.firth === true && test.grouped !== undefined)) return a;
    const next = normalLogisticTest(test);
    const same = a.logistic !== undefined && a.level === level && JSON.stringify(normalLogisticTest(a.logistic)) === JSON.stringify(next);
    return same ? a : { ...a, logistic: next, level };
  });

/** The settings as they are kept: the extra probability, and for grouped data the two series and a link other than logit. */
const normalLogisticTest = (test: LogisticTest): LogisticTest => ({
  ...(test.xAt !== undefined ? { xAt: test.xAt } : {}),
  ...(test.firth === true && !test.grouped ? { firth: true as const } : {}),
  ...(test.grouped ? { grouped: { responders: test.grouped.responders, total: test.grouped.total } } : {}),
  ...(test.grouped && test.link && test.link !== 'logit' ? { link: test.link } : {}),
  ...(test.grouped && test.quasi === true ? { quasi: true as const } : {}),
});

/** The settings of a multiple regression, from its settings window: the variable explained, the predictors, the origin, the power and the confidence level in one step. The same settings again make no undo step, except the first time. */
export const setMultipleTest = (id: Id, test: MultipleTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'multiple' || !(level > 0 && level < 1) || test.dependent === '' || test.predictors?.includes(test.dependent) || (test.offset !== undefined && (test.offset === test.dependent || test.predictors?.includes(test.offset))) || (test.offset !== undefined && test.poisson !== true) || (test.family !== undefined && test.poisson !== true) || (test.event !== undefined && (test.cox !== true || test.event === test.dependent || test.predictors?.includes(test.event))) || (test.reference !== undefined && (test.multinomial !== true || !Number.isFinite(test.reference)))) return a;
    const next = normalMultipleTest(test);
    const same = a.multiple !== undefined && a.level === level && JSON.stringify(normalMultipleTest(a.multiple)) === JSON.stringify(next);
    return same ? a : { ...a, multiple: next, level };
  });

/** The settings of the outliers, from their settings window: the method, its alpha or Q, and whether Grubbs' test is repeated. The same settings again make no undo step, except the first time. */
export const setOutliersTest = (id: Id, test: OutliersTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'outliers' || !(level > 0 && level < 1) || !(test.alpha > 0 && test.alpha <= 0.5) || !(test.q > 0 && test.q <= 50)) return a;
    const o = a.outliers;
    const same = o !== undefined && a.level === level && o.method === test.method && o.alpha === test.alpha && o.iterate === test.iterate && o.q === test.q;
    return same ? a : { ...a, outliers: { method: test.method, alpha: test.alpha, iterate: test.iterate, q: test.q }, level };
  });

/**
 * The settings of a linear regression, from its settings window: whether the line goes through the origin or is a polynomial of a degree, and the confidence
 * level, in one step. Only a line through the origin or a polynomial is written (a straight line with an intercept has no settings, as before); a degree
 * with the origin, or one that is not 2 to 10, is the straight line. The same settings again make no undo step.
 */
export const setRegressionTest = (id: Id, test: RegressionTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'regression' || !(level > 0 && level < 1)) return a;
    const next = normalRegressionTest(test);
    const same = JSON.stringify(normalRegressionTest(regressionTestOf(a))) === JSON.stringify(next);
    if (a.level === level && same) return a;
    const { regression: _old, ...rest } = a;
    // The usual line (no origin, degree 1, Y as it is) is not written.
    return { ...rest, level, ...(regressionTestWritten(next) ? { regression: next } : {}) };
  });

/** The settings of the area under the curve, from its settings window: the baseline and the confidence level in one step. The same settings again make no undo step, except the first time. */
export const setAucTest = (id: Id, test: AucTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'auc' || !(level > 0 && level < 1) || !Number.isFinite(test.baseline)) return a;
    const same = a.auc !== undefined && a.level === level && a.auc.baseline === test.baseline;
    return same ? a : { ...a, auc: { baseline: test.baseline }, level };
  });

/** The settings of a Bland-Altman analysis, from its settings window: the scale, the lines of the comparison and the confidence level in one step. The same settings again make no undo step, except the first time. */
export const setBlandTest = (id: Id, test: BlandTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'bland' || !(level > 0 && level < 1)) return a;
    const next = normalBlandTest(test);
    return a.bland !== undefined && a.level === level && sameBlandTest(a.bland, next) ? a : { ...a, bland: next, level };
  });

/** The settings of a ROC curve, from its settings window: the direction, the cutoff (optional) and the confidence level in one step. The same settings again make no undo step, except the first time. */
export const setRocTest = (id: Id, test: RocTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'roc' || !(level > 0 && level < 1) || (test.cutoff !== undefined && !Number.isFinite(test.cutoff))) return a;
    const next = normalRocTest(test);
    const same = a.roc !== undefined && a.level === level && sameRocTest(a.roc, next);
    return same ? a : { ...a, roc: next, level };
  });

/** The settings of a two-way ANOVA, from its settings window: the type of the sums of squares, the comparisons afterwards and the confidence level in one step. The same settings again make no undo step, except the first time. */
export const setTwoWayTest = (id: Id, test: TwoWayTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'twoway' || !(level > 0 && level < 1)) return a;
    const same = a.twoWay !== undefined && a.level === level && a.twoWay.ssType === test.ssType && a.twoWay.postHoc === test.postHoc && a.twoWay.repeated === test.repeated && (a.twoWay.keepMissing ?? false) === (test.keepMissing ?? false) && (a.twoWay.nested ?? false) === (test.nested ?? false);
    return same ? a : { ...a, twoWay: { ...test }, level };
  });

/** The settings of the assumption checks, from their settings window: what Levene's test is centred on and the confidence level in one step. The same settings again make no undo step, except the first time. */
export const setAssumptionsTest = (id: Id, test: AssumptionsTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'assumptions' || !(level > 0 && level < 1)) return a;
    const same = a.assumptions !== undefined && a.level === level && a.assumptions.center === test.center;
    return same ? a : { ...a, assumptions: { ...test }, level };
  });

/** The settings of a repeated-measures analysis, from its settings window: the procedure, the post-test and the confidence level in one step. The same settings again make no undo step, except the first time. */
export const setRepeatedTest = (id: Id, test: RepeatedTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'repeated' || !(level > 0 && level < 1)) return a;
    const same = a.repeated !== undefined && a.level === level && a.repeated.procedure === test.procedure && a.repeated.postHoc === test.postHoc && a.repeated.correlation === test.correlation && a.repeated.family === test.family;
    return same ? a : { ...a, repeated: { ...test }, level };
  });

/** The settings of a log-rank analysis, from its settings window: the weights and the confidence level in one step. The same settings again make no undo step, except the first time. */
export const setLogRankTest = (id: Id, test: LogRankTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'logrank' || !(level > 0 && level < 1)) return a;
    const same = a.logRank !== undefined && a.level === level && a.logRank.weights === test.weights && a.logRank.rmstTau === test.rmstTau && a.logRank.riskStep === test.riskStep && a.logRank.reference === test.reference && a.logRank.parametric === test.parametric;
    return same ? a : { ...a, logRank: { ...test }, level };
  });

/**
 * The settings of an analysis of matched binary outcomes, from its settings window: the test and the confidence level in one step. The
 * same settings again make no undo step, except the first time (the analysis has none until then).
 */
export const setMatchedTest = (id: Id, test: MatchedTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'matched' || !(level > 0 && level < 1)) return a;
    const same = a.matched !== undefined && a.level === level && (['procedure', 'test'] as const).every((k) => a.matched?.[k] === test[k]);
    return same ? a : { ...a, matched: { ...test }, level };
  });

/**
 * The settings of a contingency analysis, from its settings window: the analysis, the response, the interval and the confidence
 * level in one step. The same settings again make no undo step, except the first time (the analysis has none until then).
 */
export const setContingencyTest = (id: Id, test: ContingencyTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'contingency' || !(level > 0 && level < 1)) return a;
    const same = a.contingency !== undefined && a.level === level && (['procedure', 'response', 'interval', 'comparison'] as const).every((k) => a.contingency?.[k] === test[k]);
    return same ? a : { ...a, contingency: { ...test }, level };
  });

/**
 * The settings of a correlation, from its settings window: the method, the sides, Holm's adjustment and the confidence level in
 * one step. The same settings again make no undo step, except the first time (the correlation has none until then).
 */
export const setCorrelationTest = (id: Id, test: CorrelationTest, level: number): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    if (a.kind !== 'correlation' || !(level > 0 && level < 1)) return a;
    const same = a.correlation !== undefined && a.level === level && (Object.keys(test) as Array<keyof CorrelationTest>).every((k) => a.correlation?.[k] === test[k]);
    return same ? a : { ...a, correlation: { ...test }, level };
  });

/** The project with one analysis changed by `fn`; the same project when there is no such analysis or nothing changed (no undo step). */
const mapAnalysis = (p: Project, id: Id, fn: (a: Analysis) => Analysis): Project => {
  const analysis = p.analyses?.find((a) => a.id === id);
  if (!analysis) return p;
  const next = fn(analysis);
  return next === analysis ? p : { ...p, analyses: p.analyses!.map((a) => (a === analysis ? next : a)) };
};

export const patchAnalysis = (id: Id, patch: Partial<Pick<Analysis, 'name' | 'level' | 'normality' | 'lognormality' | 'stars' | 'geometric'>>): Command => (p) =>
  mapAnalysis(p, id, (a) => {
    const next: Record<string, unknown> = { ...a, ...patch };
    return Object.keys(next).every((k) => next[k] === (a as unknown as Record<string, unknown>)[k]) ? a : (next as unknown as Analysis);
  });

export const removeAnalysis = (id: Id): Command => (p) => {
  if (!p.analyses?.some((a) => a.id === id)) return p;
  const analyses = p.analyses.filter((a) => a.id !== id);
  return withoutOrphanResults({
    ...p,
    analyses: analyses.length > 0 ? analyses : undefined,
    // A graph that drew this curve fit draws none now.
    charts: p.charts.map((c) => (c.comparisons?.analysisId === id ? { ...c, comparisons: undefined } : c)).map((c) => (c.fit.analysisId === id ? { ...c, fit: { ...c.fit, analysisId: null } } : c)),
  });
};

/** The project with the parts of analyses that are gone taken off the pages (their panels are emptied). */
const withoutOrphanResults = (p: Project): Project => {
  if (!(p.layouts ?? []).some((l) => (l.results ?? []).length > 0)) return p;
  const layouts = dropOrphanResults(p.layouts ?? [], new Set((p.analyses ?? []).map((a) => a.id)));
  return { ...p, layouts };
};

export const setProjectName = (name: string): Command => (p) => (p.name === name ? p : { ...p, name });

/** New graph of a data table; named after the table, like the original's linked graph. */
export const addChart = (chartId: Id, tableId: Id, size?: ChartStart, type?: ChartType, variant?: ChartVariant): Command => (p) => {
  const table = p.dataTables.find((t) => t.id === tableId);
  if (!table) return p;
  // A type that does not suit the table's type is ignored: the table's default chart type is used.
  const suited = type !== undefined && chartTypeSuits(type, table.kind) ? type : defaultChartTypeFor(table.kind);
  const chart = { ...createChart(tableId, size, suited), id: chartId, name: table.name, title: table.name };
  const made = startChart(chart, table, variant);
  if (!variant?.fit || !variantFits(made, variant)) return { ...p, charts: [...p.charts, made] };
  // A chart with a fit draws a regression of the Results: the one the table has of the kind asked for (what was fitted is what is drawn), or, when it
  // has none, a new one made here (the nonlinear regression with the settings it starts with).
  const kind = variant.fit.kind ?? 'regression';
  const found = p.analyses?.find((a) => a.kind === kind && a.dataTableId === tableId);
  const analysisId = found?.id ?? `fit-of-${chartId}`;
  let withFit = p;
  if (!found) {
    withFit = addAnalysis(analysisId, tableId, kind)(p);
    if (kind === 'nonlinear') withFit = setNonlinearTest(analysisId, NEW_NONLINEAR_TEST, 0.95)(withFit);
    else withFit = setRegressionTest(analysisId, NEW_REGRESSION_TEST, 0.95)(withFit);
  }
  return { ...withFit, charts: [...withFit.charts, withFitAxis(withFit, { ...made, fit: { ...made.fit, analysisId, ...(kind === 'nonlinear' ? { extend: false } : {}) } })] };
};

/** New graph of a data table that takes its format from an existing graph (see model/graph/chartFormat.ts). */
export const addChartLike = (chartId: Id, tableId: Id, sourceChartId: Id, linked = true): Command => (p) => {
  const table = p.dataTables.find((t) => t.id === tableId);
  const source = p.charts.find((c) => c.id === sourceChartId);
  const sourceTable = source && p.dataTables.find((t) => t.id === source.dataTableId);
  if (!table || !source || !sourceTable) return p;
  const made = inheritChart(source, sourceTable, table, chartId);
  return { ...p, charts: [...p.charts, linked ? { ...made, linkedTo: source.id } : made] };
};

/** Stop a graph following the graph it is linked to; it keeps all its settings as they are. */
export const unlinkChart = (chartId: Id): Command => (p) => (p.charts.some((c) => c.id === chartId && c.linkedTo !== undefined) ? mapChart(p, chartId, ({ linkedTo: _gone, ...c }) => c) : p);

/** Colours, frame and gridline style of the chart (see model/graph/axis.ts: sanitizeLook). */
export const patchLook = (chartId: Id, patch: Partial<Pick<Chart, 'summaryRows' | 'sizeLegend' | 'origin' | 'lineOrder' | 'lineConnect' | 'traceOffset' | 'volcano' | 'groupedBy' | 'heatmap' | 'histogram' | 'fit' | 'pie' | 'orientation' | 'bars' | 'axisColor' | 'axisOpacity' | 'plotColor' | 'pageColor' | 'frame' | 'fontFamily' | 'textColor' | 'titleBold' | 'titleOffsetPt'>> & { grid?: Partial<GridStyle>; pairs?: Partial<Chart['pairs']> }): Command => (p) =>
  mapChart(p, chartId, (c) => {
    const { grid, ...rest } = patch;
    const patched = { ...c, ...sanitizeLook({ ...c, ...rest, grid: { ...c.grid, ...grid } }, c) };
    const next = patched.fit.analysisId === c.fit.analysisId ? patched : withFitAxis(p, patched);
    // The order of the parts that was set by moving them overrides the drawing order of the type, so a new choice of "Lines and error bars go" starts again from the type's order.
    return rest.lineOrder !== undefined && rest.lineOrder !== c.lineOrder && next.layerOrder.length > 0 ? { ...next, layerOrder: [] } : next;
  });

/** Column spacing and baseline of a column chart. */
export const patchBars = (chartId: Id, patch: Partial<BarLayout>): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, bars: sanitizeBars({ ...c.bars, ...patch }, c.bars) }));

/** Put the data sets of a column chart in this order (ids not listed follow in their own order). */
export const setGroupOrder = (chartId: Id, order: Id[]): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, groupOrder: sanitizeOrder(order) }));

/** Labels above the bars of a column chart. */
export const patchBarLabels = (chartId: Id, patch: Partial<BarLabels>): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, barLabels: sanitizeBarLabels({ ...c.barLabels, ...patch }, c.barLabels) }));

/** Settings of box plots and violins. */
export const patchDistribution = (chartId: Id, patch: Partial<DistributionOptions>): Command => (p) =>
  mapChart(p, chartId, (c) => ({ ...c, distribution: sanitizeDistribution({ ...c.distribution, ...patch }, c.distribution) }));

/** The project with the items of a folder replaced by `change` of them (the lists of results and layouts are absent when empty). */
function withFolder(p: Project, folder: FolderKey, change: <T extends { id: Id; name: string }>(list: T[]) => T[]): Project {
  switch (folder) {
    case 'tables':
      return { ...p, dataTables: change(p.dataTables) };
    case 'graphs':
      return { ...p, charts: change(p.charts) };
    case 'results': {
      const list = change(p.analyses ?? []);
      return withoutOrphanResults({ ...p, analyses: list.length > 0 ? list : undefined });
    }
    case 'layouts': {
      const list = change(p.layouts ?? []);
      return { ...p, layouts: list.length > 0 ? list : undefined };
    }
  }
}

/** Put the items of a folder that are in `ids` together before the item `before` (the end when null): the order of the navigator. */
export const moveItems = (folder: FolderKey, ids: ReadonlyArray<Id>, before: Id | null): Command => (p) => {
  const next = withFolder(p, folder, (list) => reorder(list, ids, before));
  return folderItems(next, folder).every((x, i) => x.id === folderItems(p, folder)[i]?.id) ? p : next;
};

/** Move the items of a folder that are in `ids` one place earlier or later. */
export const nudgeItems = (folder: FolderKey, ids: ReadonlyArray<Id>, step: 1 | -1): Command => (p) => {
  const next = withFolder(p, folder, (list) => nudge(list, ids, step));
  return folderItems(next, folder).every((x, i) => x.id === folderItems(p, folder)[i]?.id) ? p : next;
};

/** Put the items of a folder in the order of their names, A to Z. */
export const sortItemsByName = (folder: FolderKey): Command => (p) => {
  const next = withFolder(p, folder, (list) => sortedByName(list));
  return folderItems(next, folder).every((x, i) => x.id === folderItems(p, folder)[i]?.id) ? p : next;
};

/** Delete several items of a folder in one step (one undo). A table takes its graphs and results with it; the last table stays. */
export const removeItems = (folder: FolderKey, ids: ReadonlyArray<Id>): Command =>
  composeCommands(...ids.map((id) => (folder === 'tables' ? removeTable(id) : folder === 'graphs' ? removeChart(id) : folder === 'results' ? removeAnalysis(id) : removeLayout(id))));

/** Copy several items of a folder in one step; `copies` pairs each item with the ID its copy gets. */
export const duplicateItems = (folder: FolderKey, copies: ReadonlyArray<readonly [Id, Id]>): Command =>
  composeCommands(...copies.map(([id, copyId]) => (folder === 'tables' ? duplicateTable(id, copyId) : folder === 'graphs' ? duplicateChart(id, copyId) : folder === 'results' ? duplicateAnalysis(id, copyId) : duplicateLayout(id, copyId))));

/**
 * Rename a data table, a graph, an analysis or a page from the navigator; a blank name is ignored. The name goes downwards: a table's graphs take it as name and title,
 * a graph's title and a page's title follow its name; each stops following once the user gives it a text of its own.
 */
export const renameItem = (kind: 'table' | 'chart' | 'analysis' | 'layout', id: Id, name: string): Command => (p) => {
  const next = name.trim();
  if (next === '') return p;
  if (kind === 'table') {
    const old = p.dataTables.find((t) => t.id === id)?.name;
    if (old === undefined || old === next) return p;
    const renamed = mapTable(p, id, (t) => ({ ...t, name: next }));
    // The graphs of the table follow it: a graph name or title that still equals the old table name takes the new one.
    // One the user has changed to something else is left alone.
    return {
      ...renamed,
      charts: renamed.charts.map((c) => (c.dataTableId === id && (c.name === old || c.title === old)
        ? { ...c, name: c.name === old ? next : c.name, title: c.title === old ? next : c.title }
        : c)),
    };
  }
  // The title of a graph or a page follows its name for as long as it equals it; one the user has changed to something else is left alone.
  if (kind === 'chart') return mapChart(p, id, (c) => (c.name === next ? c : { ...c, name: next, title: c.title === c.name ? next : c.title }));
  if (kind === 'layout') return mapLayout(p, id, (l) => (l.name === next ? l : { ...l, name: next, title: l.title === l.name ? next : l.title }));
  return mapAnalysis(p, id, (a) => (a.name === next ? a : { ...a, name: next }));
};

/** Mark a table, graph, result or layout with a colour in the navigator, or clear the mark (null). Unknown colours are ignored. */
export const setHighlight = (kind: 'table' | 'chart' | 'analysis' | 'layout', id: Id, color: HighlightColor | null): Command => (p) => {
  const next = color === null ? undefined : highlightOf(color);
  if (color !== null && next === undefined) return p;
  const apply = <T extends { highlight?: HighlightColor }>(x: T): T => {
    if (x.highlight === next) return x;
    const { highlight: _old, ...rest } = x;
    return (next ? { ...rest, highlight: next } : rest) as T;
  };
  if (kind === 'table') return mapTable(p, id, apply);
  if (kind === 'chart') return mapChart(p, id, apply);
  if (kind === 'layout') return mapLayout(p, id, apply);
  return mapAnalysis(p, id, apply);
};

// ---------------------------------------------------------------------------------------------------------------
// Duplicating and deleting the items of the project. Every one is a command, so it can be undone.

/** A name for a copy: "Name (copy)", then "Name (copy 2)" ... that no other item of the list has. */
const copyName = (name: string, existing: string[]): string => {
  const used = new Set(existing);
  let candidate = `${name} (copy)`;
  for (let i = 2; used.has(candidate); i++) candidate = `${name} (copy ${i})`;
  return candidate;
};

/** A copy of a data table with new IDs throughout (so its graphs and styling are not shared with the original). */
export const duplicateTable = (tableId: Id, copyId: Id): Command => withinCells((p) => {
  const t = p.dataTables.find((x) => x.id === tableId);
  if (!t) return p;
  const copy: DataTable = {
    ...t,
    id: copyId,
    name: copyName(t.name, p.dataTables.map((x) => x.name)),
    rows: t.rows.map((r, i) => ({ ...r, id: canonicalRowId(i) })),
    groups: t.groups.map((g) => {
      const id = newId('grp');
      return { ...g, id, observations: g.observations.map((o, i) => ({ ...o, id: canonicalObservationId(id, i) })) };
    }),
  };
  return { ...p, dataTables: [...p.dataTables, copy] };
});

/**
 * Delete a data table together with what depends on it: its graphs and results, and the data sets other graphs took from it.
 * The last table of a project cannot be deleted.
 */
export const removeTable = (tableId: Id): Command => (p) => {
  if (p.dataTables.length <= 1 || !p.dataTables.some((t) => t.id === tableId)) return p;
  const goneAnalyses = new Set((p.analyses ?? []).filter((a) => a.dataTableId === tableId).map((a) => a.id));
  const analyses = (p.analyses ?? []).filter((a) => !goneAnalyses.has(a.id));
  const goneCharts = new Set(p.charts.filter((c) => c.dataTableId === tableId).map((c) => c.id));
  return withoutOrphanResults(clearPanels(
    {
      ...p,
      dataTables: p.dataTables.filter((t) => t.id !== tableId),
      charts: p.charts
        .filter((c) => c.dataTableId !== tableId)
        .map((c) => ({
          ...c,
          extraGroups: c.extraGroups.filter((e) => e.tableId !== tableId),
          fit: c.fit.analysisId !== null && goneAnalyses.has(c.fit.analysisId) ? { ...c.fit, analysisId: null } : c.fit,
        })),
      ...(analyses.length > 0 ? { analyses } : { analyses: undefined }),
    },
    goneCharts,
  ));
};

/**
 * Empties the layout panels that held a graph that is gone (they stay as placeholders). A layout that held a graph and is left with none
 * is deleted with it when the page would be blank (no text or drawing on it); one that was already empty is not touched.
 */
const clearPanels = (p: Project, gone: ReadonlySet<Id>): Project => {
  if (gone.size === 0 || !(p.layouts ?? []).some((l) => l.panels.some((id) => id !== null && gone.has(id)))) return p;
  const cleared = (p.layouts ?? []).map((l) => ({ held: l.panels.some((id) => id !== null && gone.has(id)), layout: { ...l, panels: l.panels.map((id) => (id !== null && gone.has(id) ? null : id)) } }));
  const layouts = cleared.filter(({ held, layout }) => !(held && layout.panels.every((id) => id === null) && !layout.annotations?.length && !layout.drawings?.length)).map(({ layout }) => layout);
  return { ...p, layouts: layouts.length > 0 ? layouts : undefined };
};

/**
 * The layers of a graph that belong to the graph as a whole (the at-risk table, the titles, the pair lines, the cells of a heat map)
 * have IDs that begin with the graph's own ID (see model/graph/layers.ts). In a copy those keys must name the copy's layers: this
 * is the one place that owns the old-to-new map, for everything the chart keeps by layer ID.
 */
const withChartIdOf = (c: Chart, copyId: Id): Pick<Chart, 'hiddenLayerIds' | 'rangeExcludedLayerIds' | 'layerOrder' | 'layerStyles'> => {
  const prefix = `${c.id}:`;
  const map = (id: Id): Id => (id.startsWith(prefix) ? `${copyId}:${id.slice(prefix.length)}` : id);
  return {
    hiddenLayerIds: c.hiddenLayerIds.map(map),
    rangeExcludedLayerIds: c.rangeExcludedLayerIds.map(map),
    layerOrder: c.layerOrder.map(map),
    layerStyles: Object.fromEntries(Object.entries(c.layerStyles).map(([id, style]) => [map(id), style])),
  };
};

/** A copy of a graph (same data table, same settings) with a new ID. */
export const duplicateChart = (chartId: Id, copyId: Id): Command => (p) => {
  const c = p.charts.find((x) => x.id === chartId);
  if (!c) return p;
  const copy: Chart = { ...c, ...withChartIdOf(c, copyId), id: copyId, name: copyName(c.name, p.charts.map((x) => x.name)) };
  return { ...p, charts: [...p.charts, copy] };
};

export const removeChart = (chartId: Id): Command => (p) => (p.charts.some((c) => c.id === chartId) ? clearPanels({ ...p, charts: p.charts.filter((c) => c.id !== chartId) }, new Set([chartId])) : p);

// ---------------------------------------------------------------------------------------------------------------
// Layouts: A4 pages of graphs.

/** Add a layout. `fillFrom` puts the graphs of the project in the panels, in order, starting with that graph. */
export const addLayout = (id: Id, over: Parameters<typeof defaultLayout>[2] = {}, fillFrom?: Id): Command => (p) => {
  const existing = p.layouts ?? [];
  let name = 'Layout';
  for (let i = 2; existing.some((l) => l.name === name); i++) name = `Layout ${i}`;
  const layout = defaultLayout(id, name, over);
  // A page with a title starts with the name of the layout as its title (it is the text drawn on top of the page, and can be edited).
  if (layout.showTitle) layout.title = name;
  if (fillFrom !== undefined) {
    const start = Math.max(0, p.charts.findIndex((c) => c.id === fillFrom));
    layout.panels = layout.panels.map((_, i) => p.charts[start + i]?.id ?? null);
  }
  return { ...p, layouts: [...existing, layout] };
};

const mapLayout = (p: Project, id: Id, fn: (l: Layout) => Layout): Project => {
  const layout = p.layouts?.find((l) => l.id === id);
  if (!layout) return p;
  const next = fn(layout);
  return next === layout ? p : { ...p, layouts: p.layouts!.map((l) => (l === layout ? next : l)) };
};

/** Change the settings of a layout (page, arrangement, scaling, labels). A new arrangement keeps the graphs of the slots that remain. */
export const patchLayout = (id: Id, patch: Partial<Omit<Layout, 'id' | 'panels'>>): Command => (p) =>
  mapLayout(p, id, (l) => {
    // Turning the page carries the boxes of a free layout with it.
    const a = l.arrangement;
    const turned = patch.orientation !== undefined && patch.orientation !== l.orientation && a.kind === 'free' && patch.arrangement === undefined;
    const next = sanitizeLayout({ ...l, ...patch, ...(turned && a.kind === 'free' ? { arrangement: { kind: 'free' as const, frames: turnFrames(a.frames, l.orientation, patch.orientation!) } } : {}) }, l);
    // A patch that changes nothing (the orientation already chosen) is no edit: no undo step, no autosave. A layout is small.
    return JSON.stringify(next) === JSON.stringify(l) ? l : next;
  });

/** Make the panels free boxes, starting where the arrangement put them. */
export const freeLayout = (id: Id): Command => (p) =>
  mapLayout(p, id, (l) => (l.arrangement.kind === 'free' ? l : { ...l, arrangement: { kind: 'free', frames: framesOf(l) } }));

/** Move or resize the box of a panel of a free layout. */
export const setFrame = (id: Id, slot: number, frame: { x: number; y: number; w: number; h: number }): Command => (p) =>
  mapLayout(p, id, (l) => {
    const a = l.arrangement;
    if (a.kind !== 'free' || slot < 0 || slot >= a.frames.length) return l;
    return { ...l, arrangement: { kind: 'free', frames: a.frames.map((f, i) => (i === slot ? clampFrame(frame, l.orientation) : f)) } };
  });

/** Add an empty panel to a free layout. */
export const addFreePanel = (id: Id): Command => (p) =>
  mapLayout(p, id, (l) => {
    const a = l.arrangement;
    if (a.kind !== 'free' || a.frames.length >= FREE_MAX) return l;
    return { ...l, arrangement: { kind: 'free', frames: [...a.frames, newFrame(a.frames, l.orientation)] }, panels: [...l.panels, null] };
  });

/** Remove a panel of a free layout (the last one cannot be removed); later panels move up. */
export const removeFreePanel = (id: Id, slot: number): Command => (p) =>
  mapLayout(p, id, (l) => {
    const a = l.arrangement;
    if (a.kind !== 'free' || a.frames.length <= 1 || slot < 0 || slot >= a.frames.length) return l;
    // A result the panel held is gone with it (otherwise the page would go on asking R for it).
    return pruneResults({ ...l, arrangement: { kind: 'free', frames: a.frames.filter((_, i) => i !== slot) }, panels: l.panels.filter((_, i) => i !== slot) });
  });

/** Put a graph in a panel (null empties it). A graph already in another panel of the layout swaps places with it. */
export const setLayoutPanel = (id: Id, slot: number, chartId: Id | null): Command => (p) =>
  mapLayout(p, id, (l) => {
    if (slot < 0 || slot >= l.panels.length || (chartId !== null && !p.charts.some((c) => c.id === chartId))) return l;
    const panels = [...l.panels];
    const from = chartId === null ? -1 : panels.indexOf(chartId);
    if (from >= 0) panels[from] = panels[slot];
    panels[slot] = chartId;
    // A result the slot held is gone with it.
    return pruneResults({ ...l, panels: resizePanels(panels, l.arrangement) });
  });

/**
 * Put a part of an analysis in a panel (what the panel held is replaced: a graph leaves the page, a result is dropped). `resultId` is the
 * ID the part will have in the layout. A missing analysis is refused. The page offers the table (`part: 'table'`).
 */
export const setLayoutResult = (id: Id, slot: number, resultId: Id, analysisId: Id, part: ResultPart, title: string): Command => (p) =>
  mapLayout(p, id, (l) => {
    const analysis = (p.analyses ?? []).find((a) => a.id === analysisId);
    if (!analysis || !hasResultTexts(analysis.kind) || (part === 'plot' && analysis.kind !== 'twogroup' && analysis.kind !== 'multigroup' && analysis.kind !== 'onesample') || (part === 'residualPlots' && !RESIDUAL_PLOT_KINDS.includes(analysis.kind)) || (part === 'rocPlots' && !ROC_PLOT_KINDS.includes(analysis.kind)) || (part === 'blandPlots' && !BLAND_PLOT_KINDS.includes(analysis.kind)) || slot < 0 || slot >= l.panels.length || (l.results ?? []).some((r) => r.id === resultId)) return l;
    const panels = [...l.panels];
    panels[slot] = resultId;
    return pruneResults({ ...l, panels, results: [...(l.results ?? []), { id: resultId, analysisId, part, title: title.slice(0, 200), fontSizePt: RESULT_PT_DEFAULT }] });
  });

/** Change the part, the title or the largest text size of a result on a page (the analysis stays the same). */
export const patchLayoutResult = (id: Id, resultId: Id, patch: Partial<Pick<LayoutResult, 'part' | 'title' | 'fontSizePt'>>): Command => (p) =>
  mapLayout(p, id, (l) => {
    const current = (l.results ?? []).find((r) => r.id === resultId);
    if (!current) return l;
    const [next] = sanitizeResults([{ ...current, ...patch }]);
    if (!next || (next.part === current.part && next.title === current.title && next.fontSizePt === current.fontSizePt)) return l;
    return { ...l, results: (l.results ?? []).map((r) => (r.id === resultId ? next : r)) };
  });

export const removeLayout = (id: Id): Command => (p) => {
  if (!p.layouts?.some((l) => l.id === id)) return p;
  const layouts = p.layouts.filter((l) => l.id !== id);
  return { ...p, layouts: layouts.length > 0 ? layouts : undefined };
};

/** A copy of a layout (same graphs and settings). */
export const duplicateLayout = (layoutId: Id, copyId: Id): Command => (p) => {
  const l = (p.layouts ?? []).find((x) => x.id === layoutId);
  if (!l) return p;
  return { ...p, layouts: [...(p.layouts ?? []), { ...l, id: copyId, name: copyName(l.name, (p.layouts ?? []).map((x) => x.name)), panels: [...l.panels], arrangement: l.arrangement.kind === 'free' ? { kind: 'free', frames: l.arrangement.frames.map((f) => ({ ...f })) } : l.arrangement }] };
};

/** A copy of an analysis (same table and settings). */
export const duplicateAnalysis = (analysisId: Id, copyId: Id): Command => (p) => {
  const a = (p.analyses ?? []).find((x) => x.id === analysisId);
  if (!a) return p;
  return { ...p, analyses: [...(p.analyses ?? []), { ...a, id: copyId, name: copyName(a.name, (p.analyses ?? []).map((x) => x.name)) }] };
};

/** A cell of a table by its column (index into the groups) and row. */
interface CellRef {
  row: number;
  col: number;
}

/**
 * Exclude cells from every chart and calculation (with a reason), or include them again. The values stay in the table.
 * A cell that is empty, or already as asked, is left alone; the same table when nothing changes.
 */
export const setExcluded = (tableId: Id, cells: CellRef[], excluded: boolean, reason = ''): Command => (p) =>
  mapTable(p, tableId, (t) => {
    let changed = false;
    const groups = t.groups.map((g, ci) => {
      const rows = cells.filter((c) => c.col === ci && c.row >= 0 && c.row < t.rowCount).map((c) => c.row);
      if (rows.length === 0) return g;
      let observations: Observation[] | null = null;
      for (const r of rows) {
        const o = (observations ?? g.observations)[r];
        if (excluded ? o.value === null || (o.excluded === true && (o.excludedReason ?? '') === reason) : o.excluded !== true) continue;
        observations = observations ?? g.observations.slice();
        const { excluded: _e, excludedReason: _r, ...rest } = o;
        observations[r] = excluded ? { ...rest, excluded: true, ...(reason !== '' ? { excludedReason: reason } : {}) } : rest;
      }
      if (!observations) return g;
      changed = true;
      return { ...g, observations };
    });
    return changed ? { ...t, groups } : t;
  });

/**
 * Name the factor (the second grouping level) of series, or clear it with an empty text. `groupIds` are the first columns of the series
 * (`xySeries(table)[i].id`); a column that is not the first of a series is ignored. The same table when nothing changes.
 */
export const setFactor = (tableId: Id, groupIds: Id[], factor: string): Command => (p) =>
  mapTable(p, tableId, (t) => {
    const next = factor.trim();
    const firsts = new Set(xySeries(t).map((s) => s.id));
    let changed = false;
    const groups = t.groups.map((g) => {
      if (!groupIds.includes(g.id) || !firsts.has(g.id) || (g.factor ?? '') === next) return g;
      changed = true;
      const { factor: _f, ...rest } = g;
      return next === '' ? rest : { ...rest, factor: next };
    });
    return changed ? { ...t, groups } : t;
  });

/**
 * Say what the numbers of the X column of an XY table are: dates, times or durations (null = plain numbers). The numbers themselves are
 * never changed, only what they are read as. The same table for any other column or table, or when nothing changes.
 */
export const setColumnTime = (tableId: Id, time: TimeColumn | null): Command => (p) =>
  mapTable(p, tableId, (t) => {
    const first = t.groups[0];
    if (t.kind !== 'xy' || !first || (time === null ? first.time === undefined : first.time?.kind === time.kind && first.time.unit === time.unit && first.time.zone === time.zone)) return t;
    const { time: _t, ...rest } = first;
    return { ...t, groups: [time === null ? rest : { ...rest, time }, ...t.groups.slice(1)] };
  });

// ---------------------------------------------------------------- layers

/** Give a layer its own look, or take a setting back to the series' (null). A setting the layer's kind does not take is ignored. */
export const patchLayerStyle = (chartId: Id, layerId: Id, patch: { [K in keyof LayerStyle]?: LayerStyle[K] | null }): Command => (p) =>
  mapChart(p, chartId, (c) => {
    // Only the families that draw their parts in a look of their own take one.
    if (!layerStylesAvailable(c)) return c;
    const merged: Record<string, unknown> = { ...(c.layerStyles[layerId] ?? {}) };
    const kind = layerKindOf(layerId);
    const takes = kind ? lookKeysOf(c.type, kind) ?? [] : [];
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete merged[k];
      // A setting the drawing of this chart type does not honour is not stored.
      else if (v !== undefined && takes.includes(k as keyof LayerStyle)) merged[k] = v;
    }
    const { styles } = sanitizeLayerStyles({ [layerId]: merged });
    const next = { ...c.layerStyles };
    if (styles[layerId]) next[layerId] = styles[layerId];
    else delete next[layerId];
    return { ...c, layerStyles: next };
  });

/**
 * Put a data layer one place higher (+1: it is drawn over the layer above it) or lower (-1) among the data layers of the chart.
 * Nothing that is calculated changes. The same project when the layer cannot go that way.
 */
export const moveLayer = (chartId: Id, layerId: Id, step: 1 | -1): Command => (p) => {
  const chart = p.charts.find((c) => c.id === chartId);
  const table = chart && effectiveTable(p, chart);
  if (!chart || !table) return p;
  const ids = layersOf(chart, table).filter((l) => ORDERABLE_LAYER_KINDS.includes(l.kind)).map((l) => l.id);
  const at = ids.indexOf(layerId);
  const to = at + step;
  if (at < 0 || to < 0 || to >= ids.length) return p;
  [ids[at], ids[to]] = [ids[to], ids[at]];
  return mapChart(p, chartId, (c) => ({ ...c, layerOrder: ids }));
};

/** Go back to the order of the data layers that the chart type gives. */
export const resetLayerOrder = (chartId: Id): Command => (p) => mapChart(p, chartId, (c) => (c.layerOrder.length === 0 ? c : { ...c, layerOrder: [] }));

/** Take a layer's values out of what the axis range is fitted to (it is still drawn, and nothing that is calculated changes) or put them back. */
export const setLayerRange = (chartId: Id, layerId: Id, included: boolean): Command => (p) =>
  mapChart(p, chartId, (c) => {
    const out = c.rangeExcludedLayerIds.includes(layerId);
    if (included !== out) return c;
    return { ...c, rangeExcludedLayerIds: included ? c.rangeExcludedLayerIds.filter((id) => id !== layerId) : [...c.rangeExcludedLayerIds, layerId] };
  });

/** Hide a layer of the chart (take it out of the drawing; nothing that is calculated changes) or show it again. */
export const setLayerHidden = (chartId: Id, layerId: Id, hidden: boolean): Command => (p) =>
  mapChart(p, chartId, (c) => {
    const has = c.hiddenLayerIds.includes(layerId);
    if (hidden === has) return c;
    return { ...c, hiddenLayerIds: hidden ? [...c.hiddenLayerIds, layerId] : c.hiddenLayerIds.filter((id) => id !== layerId) };
  });

/**
 * The columns of a table after a change of type or of layout. The columns and their values stay, in the same order; what changes is
 * how they are read. The first column is the X or the time of an XY or a survival table. After it the columns come in series of the
 * layout's width: a series of one column is named by the column, a series of several has the series name as the title of its first
 * column and the headings of the layout (Y1, Y2, ... or Mean, SD, N) over its columns. Columns that were subcolumns and are now alone
 * are named after their series; a series the columns do not fill is completed with empty columns.
 */
function restructureGroups(t: DataTable, kind: TableKind, layout: ReplicateLayout): Group[] {
  const oldLead = leadingColumns(t.kind);
  const lead = leadingColumns(kind);
  const oldWidth = tableSeriesWidth(t);
  const hasBlocks = kind === 'xy' || kind === 'grouped';
  const width = hasBlocks ? seriesWidth(layout) : 1;
  const seriesName = (g: Group) => (g.title !== '' ? g.title : g.name);
  // Each column as a single one: a subcolumn is named after its series and its heading, the first of a series after the series.
  const flat = t.groups.map((g, i) => {
    if (i < oldLead || oldWidth === 1) return { group: g, label: g.name };
    const k = (i - oldLead) % oldWidth;
    const first = t.groups[i - k];
    return { group: g, label: k === 0 ? seriesName(first) : `${seriesName(first)} ${g.name}` };
  });
  const head = flat.slice(0, lead);
  const rest = flat.slice(lead);
  const rows = t.rowCount;
  if (!hasBlocks || width === 1) {
    // Single columns: each keeps its values and is named by its label (a column of the first type keeps its own title).
    return [...head, ...rest].map((c, i) => ({ ...c.group, name: c.label, title: i < lead ? c.group.title : '' }));
  }
  // Series of several columns. When the old width is the same the series keep their names and only the headings change.
  const labels = subLabels(layout);
  const sameWidth = oldWidth === width && oldLead === lead;
  const count = Math.ceil(rest.length / width);
  const out: Group[] = head.map((c) => ({ ...c.group, name: c.label }));
  for (let sIndex = 0; sIndex < count; sIndex++) {
    for (let k = 0; k < width; k++) {
      const c = rest[sIndex * width + k];
      const g = c ? c.group : createGroup('', out.length, rows);
      const name = sameWidth && k === 0 ? seriesName(rest[sIndex * width].group) : (rest[sIndex * width]?.label ?? defaultSeriesName(sIndex, kind));
      out.push({ ...g, name: labels[k], title: k === 0 ? (sameWidth ? name : (c ? c.label : defaultSeriesName(sIndex, kind))) : '' });
    }
  }
  return out;
}

/**
 * The slots of the series of a table (see Group.slot) on the series of the same table after a change of type or layout: the nth series keeps the slot of
 * the nth, so the colours stay; a table that is not one of series has none.
 */
function carrySlots(before: DataTable, after: DataTable): DataTable {
  const slots = usesSeriesBlocks(before.kind) ? xySeries(before).map((s) => seriesSlotOf(before.kind, s)) : [];
  const firsts = new Map(usesSeriesBlocks(after.kind) ? xySeries(after).map((s, i) => [s.id, slots[i]] as const) : []);
  return { ...after, groups: after.groups.map((g) => { const { slot: _slot, ...rest } = g; const slot = firsts.get(g.id); return slot === undefined ? rest : { ...rest, slot }; }) };
}

/**
 * Change the type of a table in place, or the way its series are entered (its subtype: single values, replicates, values already
 * calculated, and for XY tables sizes and errors of X). The rows, columns and values stay; only what they mean changes (see
 * restructureGroups). The graphs of the table whose type does not belong to the new one take the first graph type of it, and the
 * calculations that do not apply are removed.
 */
export const changeTableKind = (tableId: Id, kind: TableKind, layout: ReplicateLayout = { kind: 'single' }): Command => (p) => {
  const table = p.dataTables.find((t) => t.id === tableId);
  if (!table) return p;
  const hasLayout = kind === 'xy' || kind === 'grouped';
  const next: ReplicateLayout = hasLayout ? layout : { kind: 'single' };
  if (table.kind === kind && JSON.stringify(layoutOf(table)) === JSON.stringify(next)) return p;
  const { charts, analyses } = kindChangeEffects(p, tableId, kind);
  const changed = mapTable(p, tableId, (t) => {
    const { layout: _layout, ...rest } = t;
    // A type for the X column (dates, times) belongs to the X column of an XY table only.
    const groups = restructureGroups(t, kind, next).map((g, i) => {
      if (!g.time || (kind === 'xy' && i === 0)) return g;
      const { time: _time, ...others } = g;
      return others;
    });
    return carrySlots(t, { ...rest, kind, groups, ...(next.kind === 'single' ? {} : { layout: next }) });
  });
  const fallback = defaultChartTypeFor(kind);
  return composeCommands(...charts.map((c) => setChartType(c.id, fallback)), ...analyses.map((a) => removeAnalysis(a.id)))(changed);
};

/** What a deletion takes with the items asked for: the graphs and results that used a deleted table, and the layouts left with no graph. */
export interface DeletionEffects {
  charts: Array<{ id: Id; name: string }>;
  analyses: Array<{ id: Id; name: string }>;
  layouts: Array<{ id: Id; name: string }>;
}

/** Whether the deletion takes nothing but what was asked for. */
export const noEffects = (e: DeletionEffects): boolean => e.charts.length === 0 && e.analyses.length === 0 && e.layouts.length === 0;

/**
 * What deleting these items of a folder would also delete, found by making the deletion on a copy: the very command that is run afterwards,
 * so the notice says exactly what happens. A layout is also deleted when it is left with no graph at all (it had one before).
 */
export function deletionEffects(p: Project, folder: FolderKey, ids: ReadonlyArray<Id>): DeletionEffects {
  const after = removeItems(folder, ids)(p);
  const asked = new Set(ids);
  const gone = <T extends { id: Id; name: string }>(before: readonly T[], now: readonly T[], own: boolean): Array<{ id: Id; name: string }> => {
    const kept = new Set(now.map((x) => x.id));
    return before.filter((x) => !kept.has(x.id) && !(own && asked.has(x.id))).map((x) => ({ id: x.id, name: x.name }));
  };
  return {
    charts: gone(p.charts, after.charts, folder === 'graphs'),
    analyses: gone(p.analyses ?? [], after.analyses ?? [], folder === 'results'),
    layouts: gone(p.layouts ?? [], after.layouts ?? [], folder === 'layouts'),
  };
}
