import { newId } from '../../model/ids';
import { xySeries, tableSeriesWidth } from '../../model/table/tableLayout';
import type { DataTable, Id, Project } from '../../model/types';
import { addDataTable, composeCommands, replaceTableData, type Command } from '../commands';
import type { PrismItem } from './toTables';

/** A name no table of the project has: the name itself, or "name (2)", "name (3)", ... */
function uniqueName(name: string, taken: readonly string[]): string {
  const base = name.trim() === '' ? 'Imported table' : name;
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base} (${i})`)) return `${base} (${i})`;
}

/** The table with the title of each series on the first column of its block (a table of sub-columns names a series by that title). */
function withSeriesTitles(table: DataTable, titles: readonly string[]): DataTable {
  if (tableSeriesWidth(table) <= 1) return table;
  const first = new Map(xySeries(table).map((s, i) => [s.id, titles[i] ?? '']));
  return { ...table, groups: table.groups.map((g) => (first.has(g.id) && first.get(g.id)!.trim() !== '' ? { ...g, title: first.get(g.id)! } : g)) };
}

/**
 * Adds the tables of a Prism file to the project, after the ones it has, as one command (one undo step). Each is made as a new table of its kind
 * and layout and then filled the way a CSV import fills one, so the values, the row titles, the excluded cells and the type of the X column
 * come in by the one route. A name the project already has gets " (2)", " (3)", ...; the ids of the new tables are returned for the caller.
 */
export function addImportedTables(items: readonly PrismItem[]): { command: Command; ids: Id[] } {
  const ids = items.map(() => newId('table'));
  const commands = items.map((item, i): Command => (p: Project) => {
    const id = ids[i];
    let q = addDataTable(id, item.kind, item.layout ? { layout: item.layout } : {})(p);
    q = replaceTableData(id, item.data)(q);
    const name = uniqueName(item.name, p.dataTables.map((t) => t.name));
    return { ...q, dataTables: q.dataTables.map((t) => (t.id === id ? withSeriesTitles({ ...t, name }, item.seriesNames ?? []) : t)) };
  });
  return { command: composeCommands(...commands), ids };
}
