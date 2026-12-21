import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { isCommitEnter } from '../components/appShortcuts';
import { newId } from '../../model/ids';
import { chartBadge, TABLE_BADGE, type Badge } from '../../model/graph/badges';
import { FOLDER_TITLE } from '../../model/project/folderItems';
import type { AnalysisKind, ChartType, FolderKey, HighlightColor, Id, TableKind } from '../../model/types';
import type { ViewRef } from '../../model/selection';
import type { ChartVariant } from '../../model/graph/chartVariant';
import { useCommands, useNavigation, usePreferences, useProject } from '../../state/AppContext';
import { newChartStart } from '../../state/settings';
import { addAnalysis, addChart, addChartLike, addDataTable, addLayout, duplicateAnalysis, duplicateChart, duplicateLayout, duplicateTable, removeChart, removeLayout, removeTable, renameItem, setHighlight, unlinkChart, removeAnalysis, type NewTableOptions, deletionEffects, noEffects, type DeletionEffects } from '../../state/commands';
import { useCommand } from '../components/appCommands';
import { ConfirmDeleteDialog } from '../dialogs/ConfirmDeleteDialog';
import { GraphNavIcon, LayoutNavIcon, TableNavIcon } from './navIcons';
import { highlightBackground, highlightOf } from '../../model/project/highlight';
import { navFold, navStep } from './navKeys';
import { NewAnalysisDialog } from '../dialogs/NewAnalysisDialog';
import { NewLayoutDialog, type NewLayoutOptions } from '../dialogs/NewLayoutDialog';
import { NewGraphDialog } from '../dialogs/NewGraphDialog';
import { analysesOf, analysisKindApplies, entryOfKind, isAnalysisKind, ANALYSIS_ENTRIES } from '../../model/project/analysis';
import { markFreshAnalysis } from '../../state/freshAnalyses';
import { NewTableDialog } from '../dialogs/NewTableDialog';

const sameView = (a: ViewRef, b: ViewRef) => a.kind === b.kind && a.id === b.id;

/** Sections that are not finished yet: shown with a lock and not reachable. */
const LOCKED_SECTIONS: readonly string[] = [];
/** Folders still being tested: they carry a "beta" label. */
const BETA_FOLDERS: readonly FolderKey[] = ['results'];

export function Navigator() {
  const [renaming, setRenaming] = useState<string | null>(null);
  const { project } = useProject();
  const { view, setView } = useNavigation();
  const { run, setStatus } = useCommands();
  const { settings } = usePreferences();
  const [open, setOpen] = useState<Record<FolderKey, boolean>>({ tables: true, results: true, graphs: true, layouts: true });

  // The table on screen, or the table of the graph or the result on screen.
  const currentTableId =
    view.kind === 'table' ? view.id : view.kind === 'analysis' ? analysesOf(project).find((a) => a.id === view.id)?.dataTableId : project.charts.find((c) => c.id === view.id)?.dataTableId;

  // The items tied to the one on screen are shown in bold: a table with its graphs, results and layouts, and back.
  const related = new Set<Id>();
  if (view.kind !== 'folder') {
    const layouts = project.layouts ?? [];
    const addTable = (tableId: Id) => {
      related.add(tableId);
      project.charts.filter((c) => c.dataTableId === tableId).forEach((c) => related.add(c.id));
      (project.analyses ?? []).filter((a) => a.dataTableId === tableId).forEach((a) => related.add(a.id));
    };
    if (view.kind === 'table') addTable(view.id);
    else if (view.kind === 'analysis') {
      const tableId = (project.analyses ?? []).find((a) => a.id === view.id)?.dataTableId;
      if (tableId) related.add(tableId);
    } else if (view.kind === 'chart') {
      if (currentTableId) related.add(currentTableId);
    } else {
      layouts.find((l) => l.id === view.id)?.panels.forEach((p) => {
        if (!p) return;
        related.add(p);
        const tableId = project.charts.find((c) => c.id === p)?.dataTableId;
        if (tableId) related.add(tableId);
      });
    }
    // Layouts holding any graph that is on screen or shown with a selected table.
    const graphs = new Set(project.charts.filter((c) => related.has(c.id) || (view.kind === 'chart' && c.id === view.id)).map((c) => c.id));
    layouts.forEach((l) => l.panels.some((p) => p && graphs.has(p)) && related.add(l.id));
  }

  // New items are made in two clear steps: the type of table first, then a chart type that suits that table.
  const [dialog, setDialog] = useState<'table' | 'graph' | 'analysis' | 'layout' | null>(null);
  const createLayout = (options: NewLayoutOptions, fillFrom?: Id) => {
    const id = newId('layout');
    run('New layout', addLayout(id, options, fillFrom));
    setView({ kind: 'layout', id });
    setDialog(null);
  };
  const createAnalysis = (tableId: Id, kind: AnalysisKind) => {
    const id = newId('analysis');
    markFreshAnalysis(id);
    run('New analysis', addAnalysis(id, tableId, kind));
    setView({ kind: 'analysis', id });
    setDialog(null);
  };
  const createTable = (kind: TableKind, options: NewTableOptions) => {
    const id = newId('table');
    run(`New ${kind} table`, addDataTable(id, kind, options));
    setView({ kind: 'table', id });
    setDialog(null);
  };
  const createGraphLike = (tableId: Id, sourceChartId: Id, linked: boolean) => {
    const id = newId('chart');
    run('New graph like another', addChartLike(id, tableId, sourceChartId, linked));
    setView({ kind: 'chart', id });
    setDialog(null);
  };
  const createGraph = (tableId: Id, type: ChartType, variant?: ChartVariant) => {
    const id = newId('chart');
    run('New graph', addChart(id, tableId, newChartStart(settings), type, variant));
    setView({ kind: 'chart', id });
    setDialog(null);
  };

  // Duplicate and delete act on the item on screen; both can be undone.
  const current = view.kind === 'table' ? project.dataTables.find((t) => t.id === view.id) : view.kind === 'chart' ? project.charts.find((c) => c.id === view.id) : view.kind === 'layout' ? (project.layouts ?? []).find((l) => l.id === view.id) : (project.analyses ?? []).find((a) => a.id === view.id);
  const duplicateCurrent = () => {
    if (!current) return;
    if (view.kind === 'table') {
      const id = newId('table');
      run('Duplicate table', duplicateTable(view.id, id));
      setView({ kind: 'table', id });
    } else if (view.kind === 'chart') {
      const id = newId('chart');
      run('Duplicate graph', duplicateChart(view.id, id));
      setView({ kind: 'chart', id });
    } else if (view.kind === 'layout') {
      const id = newId('layout');
      run('Duplicate layout', duplicateLayout(view.id, id));
      setView({ kind: 'layout', id });
    } else {
      const id = newId('analysis');
      run('Duplicate analysis', duplicateAnalysis(view.id, id));
      setView({ kind: 'analysis', id });
    }
    setStatus(`Duplicated ${current.name}.`);
  };
  // A deletion that takes more than was asked for (the graphs and results of a table, a layout left empty) is confirmed first.
  const [pendingDelete, setPendingDelete] = useState<{ what: string; effects: DeletionEffects; go: () => void } | null>(null);
  const deleteCurrent = () => {
    if (!current || view.kind === 'folder') return;
    if (view.kind === 'table' && project.dataTables.length <= 1) return;
    const folderOf = { table: 'tables', analysis: 'results', chart: 'graphs', layout: 'layouts' } as const;
    const effects = deletionEffects(project, folderOf[view.kind], [view.id]);
    if (noEffects(effects)) performDelete();
    else setPendingDelete({ what: `${view.kind === 'chart' ? 'graph' : view.kind === 'analysis' ? 'result' : view.kind} “${current.name}”`, effects, go: performDelete });
  };
  const performDelete = () => {
    if (!current) return;
    if (view.kind === 'table') {
      if (project.dataTables.length <= 1) return;
      const graphs = project.charts.filter((c) => c.dataTableId === view.id).length;
      const results = (project.analyses ?? []).filter((a) => a.dataTableId === view.id).length;
      run('Delete table', removeTable(view.id));
      setStatus(`Deleted ${current.name}${graphs + results > 0 ? ` with ${graphs} graph${graphs === 1 ? '' : 's'} and ${results} result${results === 1 ? '' : 's'} that used it` : ''}. Undo (Ctrl+Z) restores it.`);
    } else if (view.kind === 'chart') {
      run('Delete graph', removeChart(view.id));
      setStatus(`Deleted ${current.name}. Undo (Ctrl+Z) restores it.`);
    } else if (view.kind === 'layout') {
      run('Delete layout', removeLayout(view.id));
      setStatus(`Deleted ${current.name}. Undo (Ctrl+Z) restores it.`);
    } else {
      run('Delete analysis', removeAnalysis(view.id));
      setStatus(`Deleted ${current.name}. Undo (Ctrl+Z) restores it.`);
    }
  };

  // The triangle folds or unfolds the list; the name opens the overview of the folder: all its pages as thumbnails.
  const folder = (key: FolderKey) => (
    <div className={`nav-folder-row${view.kind === 'folder' && view.id === key ? ' active' : ''}`}>
      <button className="nav-chev" onClick={() => setOpen({ ...open, [key]: !open[key] })} aria-expanded={open[key]} aria-label={`${open[key] ? 'Fold' : 'Unfold'} ${FOLDER_TITLE[key]}`} title={open[key] ? 'Fold the list' : 'Unfold the list'}>
        <span className="chev">{open[key] ? '▾' : '▸'}</span>
      </button>
      <button className="nav-folder" data-folder={key} onClick={() => setView({ kind: 'folder', id: key })} title={`See all ${FOLDER_TITLE[key].toLowerCase()} as pictures: select, rename, reorder or delete several`} aria-current={view.kind === 'folder' && view.id === key ? 'page' : undefined}>
        {FOLDER_TITLE[key]}
        {BETA_FOLDERS.includes(key) && <span className="nav-badge nav-beta" title="Still in testing: it may change">beta</span>}
      </button>
    </div>
  );
  const finishRename = (ref: Exclude<ViewRef, { kind: 'folder' }>, name: string) => {
    setRenaming(null);
    run('Rename', renameItem(ref.kind, ref.id, name));
  };
  const item = (ref: Exclude<ViewRef, { kind: 'folder' }>, icon: ReactNode, name: string, badges: Badge[] = [], after?: ReactNode, highlight?: HighlightColor) => {
    const row =
    renaming === ref.id ? (
      <div key={ref.id} className="nav-item active">
        <span className="nav-icon">{icon}</span>
        <input
          className="nav-rename"
          aria-label="Name"
          autoFocus
          defaultValue={name}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => finishRename(ref, e.target.value)}
          onKeyDown={(e) => {
            if (isCommitEnter(e)) e.currentTarget.blur();
            else if (e.key === 'Escape') setRenaming(null);
          }}
        />
      </div>
    ) : (
      <button key={ref.id} className={`nav-item${sameView(view, ref) ? ' active' : related.has(ref.id) ? ' related' : ''}${highlight ? ' hl' : ''}`} style={highlight ? { background: highlightBackground(highlight) } : undefined} onClick={() => setView(ref)} onDoubleClick={() => setRenaming(ref.id)} onKeyDown={(e) => e.key === 'F2' && setRenaming(ref.id)} title="Double-click or press F2 to rename">
        <span className="nav-icon">{icon}</span> {name}
        {badges.map((badge) => (
          <span key={badge.text} className="nav-badge" title={badge.title}>{badge.text}</span>
        ))}
      </button>
    );
    // A graph that follows another has its Unlink beside the link symbol, in a row of its own so that the buttons are not nested.
    return after ? (
      <div key={ref.id} className="nav-row">
        {row}
        {after}
      </div>
    ) : (
      row
    );
  };
  // Up, Down, Home and End move between the folders and pages (the focus goes with them); Left and Right fold and unfold a folder.
  const onTreeKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || t.tagName === 'INPUT') return;
    const stops = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button.nav-folder, button.nav-item')];
    const folderKey = t.dataset.folder as FolderKey | undefined;
    const fold = folderKey ? navFold(e.key, open[folderKey]) : null;
    if (folderKey && fold !== null) {
      e.preventDefault();
      setOpen({ ...open, [folderKey]: fold });
      return;
    }
    const to = navStep(e.key, stops.indexOf(t as HTMLButtonElement), stops.length);
    if (to !== null && stops[to]) {
      e.preventDefault();
      stops[to].focus();
    }
  };
  // Rename starts on the item on screen: its folder is opened first so that its row is there to edit.
  const renameCurrent = () => {
    if (view.kind === 'folder') return;
    const folderOf = { table: 'tables', analysis: 'results', chart: 'graphs', layout: 'layouts' } as const;
    setOpen((o) => ({ ...o, [folderOf[view.kind]]: true }));
    setRenaming(view.id);
  };
  // The Edit, Data and Analyze menus act through these.
  useCommand('duplicate-item', duplicateCurrent);
  useCommand('rename-item', renameCurrent);
  useCommand('delete-item', deleteCurrent);
  useCommand('highlight-item', (detail) => {
    if (view.kind === 'folder') return;
    const color = highlightOf(detail) ?? null;
    run(color ? 'Highlight' : 'Remove highlight', setHighlight(view.kind, view.id, color));
  });
  useCommand('new-table', () => setDialog('table'));
  // Analyze → an analysis (the kind, chosen in the menu or its submenu): made at once of the current table when it applies; otherwise the window, with that analysis chosen.
  // An entry name that is not a kind (a family) opens the window on that family, with no analysis chosen.
  const [analysisEntry, setAnalysisEntry] = useState<{ entry?: string; kind?: AnalysisKind }>({});
  useCommand('new-analysis', (detail) => {
    const kind = isAnalysisKind(detail) ? detail : undefined;
    const entry = kind ? entryOfKind(kind) : ANALYSIS_ENTRIES.find((a) => a.id === detail);
    const table = project.dataTables.find((t) => t.id === currentTableId);
    if (kind && table && analysisKindApplies(kind, table.kind)) return createAnalysis(table.id, kind);
    setAnalysisEntry({ entry: entry?.id, kind });
    setDialog('analysis');
  });
  const newItem = (label: string, onClick: () => void) => (
    <button className="nav-item nav-new" onClick={onClick}>
      <span className="nav-icon">⊕</span> {label}
    </button>
  );
  // A thin line between the folders.
  const separator = <hr className="nav-sep" aria-hidden="true" />;

  return (
    <nav className="navigator" aria-label="Project navigator">
      <div className="nav-panel">
        <div className="nav-tree" onKeyDown={onTreeKey}>
          {folder('tables')}
          {open.tables && (
            <>
              {project.dataTables.map((t) => item({ kind: 'table', id: t.id }, <TableNavIcon />, t.name, [TABLE_BADGE[t.kind]], undefined, t.highlight))}
              {newItem('New Data Table…', () => setDialog('table'))}
            </>
          )}
          {separator}
          {folder('results')}
          {open.results && (
            <>
              {analysesOf(project).map((a) => item({ kind: 'analysis', id: a.id }, 'Σ', a.name, [], undefined, a.highlight))}
              {newItem('New Analysis…', () => { setAnalysisEntry({}); setDialog('analysis'); })}
            </>
          )}
          {separator}
          {folder('graphs')}
          {open.graphs && (
            <>
              {project.charts.map((c) =>
                item(
                  { kind: 'chart', id: c.id },
                  <GraphNavIcon type={c.type} />,
                  c.name,
                  [chartBadge(c.type), ...(c.linkedTo ? [{ text: '🔗', title: `Linked to ${project.charts.find((x) => x.id === c.linkedTo)?.name ?? 'another graph'}: it follows that graph's format` }] : [])],
                  c.linkedTo ? (
                    <button
                      className="nav-unlink"
                      title="Stop following the other graph: the settings stay as they are"
                      onClick={() => {
                        run('Unlink graph', unlinkChart(c.id));
                        setStatus(`Unlinked: ${c.name} no longer follows the format of the other graph.`);
                      }}
                    >
                      Unlink
                    </button>
                  ) : undefined,
                  c.highlight,
                ),
              )}
              {newItem('New Graph…', () => setDialog('graph'))}
            </>
          )}
          {separator}
          {folder('layouts')}
          {open.layouts && (
            <>
              {(project.layouts ?? []).map((l) => item({ kind: 'layout', id: l.id }, <LayoutNavIcon />, l.name, [], undefined, l.highlight))}
              {newItem('New Layout…', () => setDialog('layout'))}
            </>
          )}
          {LOCKED_SECTIONS.map((title) => (
            <button key={title} className="nav-folder nav-locked" disabled aria-disabled="true" title={`${title} is not available in this version`}>
              <span className="nav-icon" aria-hidden="true">🔒</span> {title}
            </button>
          ))}
        </div>
      </div>
      {pendingDelete && <ConfirmDeleteDialog what={pendingDelete.what} effects={pendingDelete.effects} project={project} onConfirm={() => { const go = pendingDelete.go; setPendingDelete(null); go(); }} onClose={() => setPendingDelete(null)} />}
      {dialog === 'table' && <NewTableDialog defaultSample={settings.newProjectSample} onCreate={createTable} onClose={() => setDialog(null)} />}
      {dialog === 'layout' && <NewLayoutDialog charts={project.charts} initialChartId={view.kind === 'chart' ? view.id : undefined} onCreate={createLayout} onClose={() => setDialog(null)} />}
      {dialog === 'analysis' && <NewAnalysisDialog initialEntry={analysisEntry.entry} initialKind={analysisEntry.kind} contextKind={project.dataTables.find((t) => t.id === currentTableId)?.kind} tables={project.dataTables} initialTableId={currentTableId ?? project.dataTables[0].id} onCreate={createAnalysis} onClose={() => setDialog(null)} />}
      {dialog === 'graph' && <NewGraphDialog tables={project.dataTables} charts={project.charts} initialTableId={currentTableId ?? project.dataTables[0].id} initialChartId={view.kind === 'chart' ? view.id : undefined} onCreate={createGraph} onCreateLike={createGraphLike} onClose={() => setDialog(null)} />}
    </nav>
  );
}
