import { useMemo, useState } from 'react';
import { subLabels } from '../../model/table/tableLayout';
import type { PrismImport, PrismItem } from '../../state/prism/toTables';
import { Modal } from './DialogShell';

const PREVIEW_ROWS = 8;
const PREVIEW_COLUMNS = 8;
/** File-level notes listed in full up to this many; the count says how many more there are. */
const MAX_LISTED = 12;

const cellStyle = { border: '1px solid var(--border)', padding: '2px 6px', verticalAlign: 'top', whiteSpace: 'nowrap', textAlign: 'left', fontSize: 12 } as const;
const muted = { color: 'var(--muted)', fontSize: 11 } as const;

const FORMAT_TEXT: Record<PrismImport['format'], string> = {
  prism: 'Prism 10 file (.prism)',
  pzfx: 'Prism file (.pzfx)',
  pzf: 'Prism file in the older binary format (.pzf)',
};

const KIND_TEXT: Record<PrismItem['kind'], string> = { column: 'Column', xy: 'XY', grouped: 'Grouped', contingency: 'Contingency', survival: 'Survival' };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The heading of each column of the preview: the series and the sub-column when a series has sub-columns. */
function headings(item: PrismItem): string[] {
  if (!item.layout || !item.seriesNames) return item.data.names;
  const lead = item.kind === 'xy' ? 1 : 0;
  const width = subLabels(item.layout).length;
  return item.data.names.map((n, i) => (i < lead ? n : `${item.seriesNames?.[Math.floor((i - lead) / width)] ?? ''} · ${n}`));
}

/** What the file holds that is not carried over, in a sentence (empty when nothing is left out). */
function leftOut(r: PrismImport): string {
  const n = r.notImported;
  const parts = [
    n.graphs > 0 ? plural(n.graphs, 'graph') : '',
    n.layouts > 0 ? plural(n.layouts, 'layout') : '',
    n.analyses > 0 ? plural(n.analyses, 'analysis', 'analyses') : '',
    n.infoSheets > 0 ? plural(n.infoSheets, 'info sheet') : '',
  ].filter((s) => s !== '');
  const unreadable = r.format === 'prism' ? '' : 'Analyses, graphs and layouts are not stored in a form that can be read in this kind of file. ';
  return `${unreadable}${parts.length > 0 ? `Not imported: ${parts.join(', ')}. ` : ''}Only data tables come across; analyses and graphs are made again here.`;
}

/**
 * Shown after a Prism file is picked: the tables the file holds, as OctavaPlot would make them, each with its size, a preview and what could not
 * be carried over exactly. The tables ticked are added to the project; nothing changes until Import.
 */
export function ImportPrismDialog({ result, onImport, onClose }: { result: PrismImport; onImport: (items: PrismItem[]) => void; onClose: () => void }) {
  const { items } = result;
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set(items.map((i) => i.key)));
  const [filter, setFilter] = useState('');
  const [shown, setShown] = useState<number>(items[0]?.key ?? 0);
  const visible = useMemo(() => items.filter((i) => i.name.toLowerCase().includes(filter.trim().toLowerCase())), [items, filter]);
  const current = items.find((i) => i.key === shown) ?? items[0];
  const chosen = items.filter((i) => selected.has(i.key));
  const toggle = (key: number) => setSelected((s) => { const next = new Set(s); if (next.has(key)) next.delete(key); else next.add(key); return next; });
  const setVisible = (on: boolean) => setSelected((s) => { const next = new Set(s); for (const i of visible) { if (on) next.add(i.key); else next.delete(i.key); } return next; });
  const warnings = result.issues.filter((i) => i.severity === 'warning');

  return (
    <Modal
      title="Import from Prism"
      confirmLabel={chosen.length === 0 ? 'Import' : `Import ${plural(chosen.length, 'table')}`}
      confirmDisabled={chosen.length === 0}
      enterConfirms={false}
      wide
      onClose={onClose}
      onConfirm={() => {
        if (chosen.length > 0) onImport(chosen);
      }}
    >
      <div style={{ display: 'grid', gap: 8 }}>
        <div>
          <strong>{result.source}</strong>
          <span style={muted}> {FORMAT_TEXT[result.format]}{result.prismVersion ? `, written by Prism ${result.prismVersion}` : ''}: {plural(items.length, 'table')}</span>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {items.length > 6 && <input type="text" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by name" aria-label="Filter the tables by name" />}
          <button onClick={() => setVisible(true)}>Select all</button>
          <button onClick={() => setVisible(false)}>Select none</button>
          <span style={muted}>{chosen.length} of {items.length} selected</span>
        </div>
        <div style={{ overflow: 'auto', maxHeight: '28vh', border: '1px solid var(--border)' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%' }} aria-label="The tables of the file">
            <thead>
              <tr>
                <th style={cellStyle} />
                <th style={cellStyle}>Table</th>
                <th style={cellStyle}>Prism type</th>
                <th style={cellStyle}>Becomes</th>
                <th style={cellStyle}>Rows × columns</th>
                <th style={cellStyle}>Notes</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((it) => (
                <tr key={it.key} onClick={() => setShown(it.key)} aria-selected={it.key === current?.key} style={it.key === current?.key ? { background: 'var(--hover, rgba(127,127,127,0.15))' } : undefined}>
                  <td style={cellStyle}>
                    <input type="checkbox" checked={selected.has(it.key)} onChange={() => toggle(it.key)} onClick={(e) => e.stopPropagation()} aria-label={`Import ${it.name}`} />
                  </td>
                  <td style={cellStyle}>{it.name}</td>
                  <td style={cellStyle}>{it.prismType}</td>
                  <td style={cellStyle}>{KIND_TEXT[it.kind]}</td>
                  <td style={cellStyle}>{it.rowCount} × {it.columnCount}</td>
                  <td style={cellStyle}>{it.notes.length > 0 ? `${it.notes.length} note${it.notes.length === 1 ? '' : 's'}` : ''}</td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td style={{ ...cellStyle, ...muted }} colSpan={6}>No table has this name.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {current && (
          <>
            <div style={muted}>
              <strong>{current.name}</strong>: the first {Math.min(PREVIEW_ROWS, current.rowCount)} of {current.rowCount} rows
              {current.columnCount > PREVIEW_COLUMNS ? ` and ${PREVIEW_COLUMNS} of ${current.columnCount} columns` : ''}
            </div>
            <div style={{ overflow: 'auto', maxHeight: '22vh', border: '1px solid var(--border)' }}>
              <table style={{ borderCollapse: 'collapse', width: '100%' }} aria-label={`Preview of ${current.name}`}>
                <thead>
                  <tr>
                    {current.data.titles && <th style={cellStyle}>Row title</th>}
                    {headings(current).slice(0, PREVIEW_COLUMNS).map((h, i) => (
                      <th key={i} style={cellStyle}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {current.data.values.slice(0, PREVIEW_ROWS).map((row, r) => (
                    <tr key={r}>
                      {current.data.titles && <td style={cellStyle}>{current.data.titles[r]}</td>}
                      {row.slice(0, PREVIEW_COLUMNS).map((v, c) => (
                        <td key={c} style={{ ...cellStyle, ...(current.data.excluded?.[r]?.[c] ? { textDecoration: 'line-through' } : {}) }}>{v === null ? '' : String(v)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {current.notes.length > 0 && (
              <ul role="status" style={{ margin: 0, paddingLeft: 18, fontSize: 12 }}>
                {current.notes.map((n, i) => <li key={i}>{n}</li>)}
              </ul>
            )}
          </>
        )}
        {warnings.length > 0 && (
          <div role="status">
            <div style={muted}>About the file:</div>
            <ul style={{ margin: '2px 0 0', paddingLeft: 18, fontSize: 12, maxHeight: '14vh', overflow: 'auto' }}>
              {warnings.slice(0, MAX_LISTED).map((w, i) => <li key={i}>{w.message}</li>)}
              {warnings.length > MAX_LISTED && <li>and {warnings.length - MAX_LISTED} more</li>}
            </ul>
          </div>
        )}
        <div style={muted}>{leftOut(result)}</div>
        <div style={muted}>The tables are added to this project after the ones it has. Undo takes them out again.</div>
      </div>
    </Modal>
  );
}
