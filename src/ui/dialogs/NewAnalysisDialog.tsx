import { Fragment, useState } from 'react';
import { useRoving } from '../inspector/common/roving';
import { ANALYSIS_ENTRIES, analysisKindApplies, analysisTypeInfo, entryApplies } from '../../model/project/analysis';
import { tableTypeInfo } from '../../model/graph/chartTypes';
import type { AnalysisKind, DataTable, Id, TableKind } from '../../model/types';
import { ANALYSIS_ICONS, KIND_ICONS } from '../components/icons';
import { Modal } from './DialogShell';

/**
 * A new analysis: which analysis, and of which table. The analyses that do not suit the table the window was opened from (`contextKind`)
 * are not listed at all; only tables of a kind the analysis applies to are offered. Analyses that belong together (the tests of groups, the
 * regressions ...) are one entry, a family, which asks which of them next; none is chosen for the user unless the menu already chose it
 * (`initialKind`).
 */
export function NewAnalysisDialog({ tables, initialTableId, contextKind, initialEntry, initialKind, onCreate, onClose }: { tables: DataTable[]; initialTableId: Id; contextKind?: TableKind; initialEntry?: string; initialKind?: AnalysisKind; onCreate: (tableId: Id, kind: AnalysisKind) => void; onClose: () => void }) {
  const entries = ANALYSIS_ENTRIES.filter((e) => contextKind === undefined || entryApplies(e, contextKind));
  // The regressions are offered first for an XY table; otherwise descriptive statistics (the analyses of counts for a contingency table).
  const initialTable = tables.find((t) => t.id === initialTableId);
  const first = initialTable?.kind === 'xy' ? 'regressions' : initialTable?.kind === 'contingency' ? 'proportions' : initialTable?.kind === 'survival' ? 'logrank' : 'descriptive';
  const [chosenEntry, setEntry] = useState<string>(initialEntry ?? first);
  const entry = entries.find((e) => e.id === chosenEntry) ?? entries.find((e) => e.id === first) ?? entries[0];
  // Under a family none is chosen for the user (the menu may have chosen): the analysis is made when one is picked (kind stays null until then).
  const [groupKind, setGroupKind] = useState<AnalysisKind | null>(initialKind ?? null);
  const family = entry.kinds.length > 1;
  // The members of the family that suit the table the window was opened from.
  const members = family ? entry.kinds.filter((k) => contextKind === undefined || analysisKindApplies(k, contextKind)) : entry.kinds;
  const kind: AnalysisKind | null = family ? (groupKind !== null && members.includes(groupKind) ? groupKind : null) : entry.kinds[0];
  // The tables that suit the chosen analysis; while none is chosen under a family, those that suit any of them.
  const applicable = tables.filter((t) => (kind === null ? members : [kind]).some((k) => analysisKindApplies(k, t.kind)));
  const [chosen, setTableId] = useState<Id>(applicable.find((t) => t.id === initialTableId)?.id ?? applicable[0]?.id ?? '');
  // Changing the kind may leave the chosen table out (a curve fit needs an XY table): the first that suits is taken.
  const tableId = applicable.some((t) => t.id === chosen) ? chosen : (applicable[0]?.id ?? '');
  const info = analysisTypeInfo(kind ?? members[0] ?? entry.kinds[0]);
  const shownKind: AnalysisKind = kind ?? members[0] ?? entry.kinds[0];
  const roving = useRoving(entries.map(() => true), entries.findIndex((e) => e.id === entry.id), (i) => setEntry(entries[i].id), 'both');
  const subKinds = family ? members.map(analysisTypeInfo) : [];
  const subRoving = useRoving(subKinds.map(() => true), Math.max(0, subKinds.findIndex((a) => a.kind === kind)), (i) => setGroupKind(subKinds[i].kind), 'both');
  return (
    <Modal title="New analysis" confirmLabel="Create analysis" onConfirm={() => tableId && kind && onCreate(tableId, kind)} onClose={onClose} confirmDisabled={!tableId || kind === null}>
      <div className="choice-grid choice-list" role="radiogroup" aria-label="Analysis" {...roving.groupProps}>
        {entries.map((a, i) => (
          <Fragment key={a.id}>
            <button className={`choice-card with-icon${entry.id === a.id ? ' selected' : ''}`} role="radio" aria-checked={entry.id === a.id} {...roving.itemProps(i)} onClick={() => setEntry(a.id)}>
              {ANALYSIS_ICONS[a.id] && <span className="choice-icon">{ANALYSIS_ICONS[a.id]()}</span>}
              <strong>{a.label}</strong>
              <span className="muted">{a.description}</span>
            </button>
            {entry.id === a.id && subKinds.length > 0 && (
              <div className="choice-sub" role="group" aria-label={`${entry.label}: ${entry.ask}`}>
                <p className="muted small">{entry.ask}</p>
                <div className="choice-grid choice-list" role="radiogroup" aria-label={`${entry.label}: which`} {...subRoving.groupProps}>
                  {subKinds.map((s, j) => (
                    <button key={s.kind} className={`choice-card with-icon${kind === s.kind ? ' selected' : ''}`} role="radio" aria-checked={kind === s.kind} {...subRoving.itemProps(j)} onClick={() => setGroupKind(s.kind)}>
                      {KIND_ICONS[s.kind] && <span className="choice-icon">{KIND_ICONS[s.kind]()}</span>}
                      <strong>{s.label}</strong>
                      <span className="muted">{s.description}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Fragment>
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
      {applicable.length === 0 && <div className="field-error">{shownKind === 'regression' ? 'There is no XY table to fit a line to.' : shownKind === 'nonlinear' || shownKind === 'logistic' ? 'There is no XY table to fit a curve to.' : shownKind === 'auc' ? 'There is no XY table to measure the area of.' : shownKind === 'roc' ? 'There is no XY table to draw a ROC curve of.' : shownKind === 'bland' ? 'There is no XY table to compare two methods of.' : shownKind === 'multiple' ? 'There is no column or XY table. A multiple regression needs a column for each variable and a row for each case.' : shownKind === 'onesample' ? 'There is no column or grouped table to test. A one-sample test needs a column table (one sample in each column) or a grouped table with values or replicates (each category and series is a sample).' : shownKind === 'twogroup' ? 'There is no column or grouped table to compare. A test of two groups needs a column table (one group in each column) or a grouped table with values or replicates (the first two series are compared in each category).' : shownKind === 'multigroup' ? 'There is no column or grouped table to compare. A test of three or more groups needs a column table (one group in each column) or a grouped table with values or replicates (the series are the groups in each category).' : shownKind === 'matched' ? 'There is no table to analyse. Matched binary outcomes need a column table of 0 and 1 (each column a condition, each row a subject), or a contingency table of pair counts for McNemar\'s test.' : shownKind === 'contingency' ? 'There is no contingency table to analyse. This analysis needs a contingency table: the rows are the outcomes, the columns are the groups, and the cells are counts.' : shownKind === 'twoway' ? 'There is no grouped table to analyse. A two-way ANOVA needs a grouped table with replicates: the categories (rows) and the series are the two factors.' : shownKind === 'assumptions' ? 'There is no column table to check. The assumption checks need a column table: each column is a group of values.' : shownKind === 'outliers' ? 'There is no column table to search. The outlier tests need a column table: each column is a group of values.' : shownKind === 'repeated' ? 'There is no column table to analyse. A repeated-measures analysis needs a column table: each column a condition, each row a subject.' : shownKind === 'logrank' ? 'There is no survival table to analyse. A log-rank test needs a survival table: the time in the first column and a column for each group, with 1 for an event and 0 for a censored subject.' : shownKind === 'correlation' ? 'There is no table to correlate. A correlation needs an XY table (X and Y series), or a column or grouped table to correlate every column, or series, with every other.' : 'There is no table this analysis applies to. It needs a column, XY or grouped table.'}</div>}
      {tables.length > applicable.length && applicable.length > 0 && <p className="muted small">{shownKind === 'regression' ? 'A linear regression needs the X and Y values of an XY table.' : shownKind === 'nonlinear' || shownKind === 'logistic' || shownKind === 'auc' ? 'It needs the X and Y values of an XY table.' : shownKind === 'roc' ? 'A ROC curve needs an XY table: the score in the X column, and a Y series of 0 (no event) and 1 (an event).' : shownKind === 'bland' ? 'An agreement analysis needs an XY table: the first method in the X column, and a Y series for each second method, the same samples in the same rows.' : shownKind === 'multiple' ? 'A multiple regression needs a column table (or an XY table): a column for each variable, a row for each case.' : shownKind === 'onesample' ? 'A one-sample test needs a column table (one sample in each column) or a grouped table with values or replicates; one value per independent unit.' : shownKind === 'twogroup' ? 'A test of two groups needs a column table (one group in each column) or a grouped table with values or replicates.' : shownKind === 'multigroup' ? 'A test of three or more groups needs a column table (one group in each column) or a grouped table with values or replicates.' : shownKind === 'matched' ? 'Matched binary outcomes need a column table of 0 and 1 (each column a condition, each row a subject), or a contingency table of pair counts for McNemar\'s test.' : shownKind === 'contingency' ? 'A contingency analysis needs a contingency table: rows are outcomes, columns are groups, cells are counts.' : shownKind === 'twoway' ? 'A two-way ANOVA needs a grouped table with replicates (the categories and the series are the factors); the other tables hold other kinds of data.' : shownKind === 'assumptions' ? 'The assumption checks need a column table (each column a group of values); the other tables hold other kinds of data.' : shownKind === 'outliers' ? 'The outlier tests need a column table (each column a group of values); the other tables hold other kinds of data.' : shownKind === 'repeated' ? 'A repeated-measures analysis needs a column table (each column a condition, each row a subject); the other tables hold other kinds of data.' : shownKind === 'logrank' ? 'A log-rank test needs a survival table (the time and a column for each group); the other tables hold values or counts.' : shownKind === 'correlation' ? 'A correlation needs the values of an XY, column or grouped table; the other tables hold counts or flags.' : `Contingency and survival tables hold counts and event flags, so ${info.label.toLowerCase()} does not apply to them.`}</p>}
    </Modal>
  );
}
