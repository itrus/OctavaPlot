import { useState } from 'react';
import { useRoving } from '../inspector/common/roving';
import { ANALYSIS_TYPES, analysisKindApplies, analysisTypeInfo } from '../../model/project/analysis';
import { tableTypeInfo } from '../../model/graph/chartTypes';
import type { AnalysisKind, DataTable, Id } from '../../model/types';
import { Modal } from './DialogShell';

/** A new analysis: which analysis, and of which table. Only tables of a kind the analysis applies to are offered. */
export function NewAnalysisDialog({ tables, initialTableId, initialKind: chosenKind, onCreate, onClose }: { tables: DataTable[]; initialTableId: Id; initialKind?: AnalysisKind; onCreate: (tableId: Id, kind: AnalysisKind) => void; onClose: () => void }) {
  // A curve fit is offered first for an XY table and a survival summary for a survival table; otherwise descriptive statistics.
  const initialKind = tables.find((t) => t.id === initialTableId)?.kind;
  const [kind, setKind] = useState<AnalysisKind>(chosenKind ?? (initialKind === 'xy' ? 'curvefit' : initialKind === 'survival' ? 'survival' : 'descriptive'));
  const applicable = tables.filter((t) => analysisKindApplies(kind, t.kind));
  const [chosen, setTableId] = useState<Id>(applicable.find((t) => t.id === initialTableId)?.id ?? applicable[0]?.id ?? '');
  // Changing the kind may leave the chosen table out (a curve fit needs an XY table): the first that suits is taken.
  const tableId = applicable.some((t) => t.id === chosen) ? chosen : (applicable[0]?.id ?? '');
  const info = analysisTypeInfo(kind);
  const roving = useRoving(ANALYSIS_TYPES.map(() => true), ANALYSIS_TYPES.findIndex((a) => a.kind === kind), (i) => setKind(ANALYSIS_TYPES[i].kind), 'both');
  return (
    <Modal title="New analysis" confirmLabel="Create analysis" onConfirm={() => tableId && onCreate(tableId, kind)} onClose={onClose} confirmDisabled={!tableId}>
      <div className="choice-grid choice-list" role="radiogroup" aria-label="Analysis" {...roving.groupProps}>
        {ANALYSIS_TYPES.map((a, i) => (
          <button key={a.kind} className={`choice-card${kind === a.kind ? ' selected' : ''}`} role="radio" aria-checked={kind === a.kind} {...roving.itemProps(i)} onClick={() => setKind(a.kind)}>
            <strong>{a.label}</strong>
            <span className="muted">{a.description}</span>
          </button>
        ))}
      </div>
      <label className="choice-label">
        <span>Of table</span>
        <select value={tableId} onChange={(e) => setTableId(e.target.value)} aria-label="Data table" disabled={applicable.length === 0}>
          {applicable.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({tableTypeInfo(t.kind).label})
            </option>
          ))}
        </select>
      </label>
      {applicable.length === 0 && <div className="field-error">{kind === 'curvefit' ? 'There is no XY table to fit a curve to.' : kind === 'survival' ? 'There is no survival table to summarise.' : kind === 'onesample' ? 'There is no column table to test. A one-sample test needs a column table: one sample in each column.' : kind === 'twogroup' ? 'There is no column table to compare. A test of two groups needs a column table: one group in each column.' : kind === 'multigroup' ? 'There is no column table to compare. A test of three or more groups needs a column table: one group in each column.' : kind === 'correlation' ? 'There is no table to correlate. A correlation needs an XY table (X and Y series), or a column or grouped table to correlate every column, or series, with every other.' : 'There is no table this analysis applies to. It needs a column, XY or grouped table.'}</div>}
      {tables.length > applicable.length && applicable.length > 0 && <p className="muted small">{kind === 'curvefit' ? 'A curve fit needs the X and Y values of an XY table.' : kind === 'survival' ? 'A survival summary needs a survival table (times and event flags).' : kind === 'onesample' ? 'A one-sample test needs a column table: one sample in each column, one value per independent unit.' : kind === 'twogroup' ? 'A test of two groups needs a column table: one group in each column.' : kind === 'multigroup' ? 'A test of three or more groups needs a column table: one group in each column.' : kind === 'correlation' ? 'A correlation needs the values of an XY, column or grouped table; the other tables hold counts or flags.' : `Contingency and survival tables hold counts and event flags, so ${info.label.toLowerCase()} does not apply to them.`}</p>}
    </Modal>
  );
}
