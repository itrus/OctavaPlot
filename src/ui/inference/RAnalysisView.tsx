import { useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import type { Interpretation } from '../../model/inference/methods';
import { interpretationText } from '../../model/inference/methods';
import type { Sheet } from '../../model/project/resultSheet';
import { useCommands, usePreferences, useResultsViewport } from '../../state/AppContext';
import { copyText, downloadBlob } from '../../util/download';
import { exportFileName } from '../../util/fileName';
import { useCommand } from '../components/appCommands';
import { SheetTable, sheetText, useSheetSelection } from '../views/ResultsSheet';
import type { EstimationData } from '../../model/inference/estimation/estimationReply';
import { estimationPlot } from '../../chart/export/estimationPlot';
import { EstimationPlotPanel } from './EstimationPlotPanel';
import { InterpretationPanel, ResultTabBar, RText, type ResultTab } from './ResultTabs';
import type { RRunState } from './useRRun';
import type { ResultSummary } from '../../model/inference/summary/summary';

const EMPTY_SHEET: Sheet = { corner: '', columns: [], rows: [] };

/**
 * What an analysis calculated by R gives the shared view, whatever the test: the sheet of numbers, the Interpretation, the
 * R script and what R printed, and, under the sheet, an optional banner, notes of R and a footnote. A new test makes one of
 * these from its reply (the same formatting: model/inference/report.ts) and the view does the rest.
 */
export interface RContent {
  sheet: Sheet;
  interpretation: Interpretation;
  rInput: string;
  rOutput: string;
  /** An error shown above the sheet (for example: R could not test any column). */
  banner?: string;
  /** What R said besides its numbers, one line each, with the name of the column in bold. */
  notes?: Array<{ id: string; label: string; text: string }>;
  /** A small note under the sheet. */
  footnote?: string;
  /** The estimation plot of a test of groups of a column table, drawn above the sheet of the Results tab (and offered to a page of a layout). */
  estimation?: EstimationData;
  /** The number-at-risk table of a survival analysis: a tab of its own after Results. */
  risk?: Sheet;
  /** What was analysed, the conclusion in plain words and the checks of the conditions, over the sheet of the Results tab. */
  summary?: ResultSummary | null;
}

interface Props {
  /** The name of the analysis, for the file of Export CSV. */
  name: string;
  /** Shown instead of the results when there is nothing to run (a refusal, options not chosen yet, no column). */
  blocked?: ReactNode;
  /** The state of the run in R and the results read from its reply (null until there is one). */
  run: RRunState & { retry: () => void; recalculate?: () => void };
  readError?: string;
  content: RContent | null;
  /** Opens the Options window; absent for an analysis that has no options (the estimation plot). */
  onOptions?: () => void;
  /** The Options window, when open. */
  dialog?: ReactNode;
  /** Makes a graph that draws the fitted line or curve (the regressions); absent for the other analyses. */
  onGraph?: () => void;
}

/** The tab each analysis (by its name) was left on, so that coming back to it shows the same tab. Not stored in the project. */
const LAST_TAB = new Map<string, ResultTab>();

/**
 * The body of every analysis calculated by R: the tab bar (Options…, Copy, Results · Interpretation · R input · R output),
 * the panel of the tab chosen, the state of the run (running dimmed, failed with Try again) and the commands Export CSV,
 * Copy results and Options… of the menus. The views of the tests only make their content and their Options window.
 */
export function RAnalysisView({ name, blocked, run, readError, content, onOptions, dialog, onGraph }: Props) {
  const { setStatus } = useCommands();
  const { settings } = usePreferences();
  const { resultsZoom } = useResultsViewport();
  const [chosenTab, setChosenTab] = useState<ResultTab>(() => LAST_TAB.get(name) ?? 'results');
  const setTab = (t: ResultTab) => {
    LAST_TAB.set(name, t);
    setChosenTab(t);
  };
  // The plot tab exists only while the content has a plot (switched off in Options, or no result yet: back to Results).
  const hasPlot = content?.estimation !== undefined;
  const hasRisk = content?.risk !== undefined;
  const tab: ResultTab = chosenTab === 'plot' && !hasPlot ? 'results' : chosenTab === 'risk' && !hasRisk ? 'results' : chosenTab;
  const shown = tab === 'risk' ? content?.risk : content?.sheet;
  const selection = useSheetSelection(shown ?? EMPTY_SHEET, setStatus);

  const exportCsv = () => {
    if (!content) return;
    downloadBlob(new Blob([sheetText(shown ?? content.sheet, ',') + '\r\n'], { type: 'text/csv;charset=utf-8' }), exportFileName(name, 'csv', settings.timestampExports));
    setStatus(`Exported ${name} as CSV.`);
  };
  // What the tab chosen shows, for Copy (and Edit → Copy results).
  const copy = async () => {
    if (!content) return;
    const [text, done] =
      tab === 'plot' ? [estimationPlot(content.estimation?.groups ?? [], content.estimation?.results ?? [], '', content.estimation?.reference, content.estimation?.ranked)?.svg ?? '', 'The plot was copied to the clipboard as SVG text.']
      : tab === 'interpretation' ? [interpretationText(content.interpretation), 'The interpretation was copied to the clipboard.']
      : tab === 'input' ? [content.rInput, 'The R script was copied to the clipboard.']
      : tab === 'output' ? [content.rOutput, 'What R printed was copied to the clipboard.']
      : [selection.hasSelection ? selection.selectedText() : sheetText(shown ?? content.sheet, '\t'), 'Results copied to the clipboard.'];
    setStatus((await copyText(text)) ? done : 'The browser did not allow copying to the clipboard.');
  };
  // Ctrl+C anywhere in the analysis: what is selected is copied as the browser or the sheet does it; with nothing selected the whole tab is
  // copied, as Copy does. Ctrl+A on a text tab selects the text of the tab (the sheet has its own selection of cells, on the Results tab only).
  const selectedTextOnPage = () => !(window.getSelection()?.isCollapsed ?? true);
  const onScrollerKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (tab === 'results' || tab === 'risk') {
      selection.onKeyDown(e);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      window.getSelection()?.selectAllChildren(e.currentTarget);
    }
  };
  const onViewKey = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'c' || e.altKey || e.shiftKey) return;
    // Text the user selected is copied by the browser; cells selected on the Results tab by Copy (from the sheet itself, which has already prevented the default; from the tab bar, here).
    if (!((tab === 'results' || tab === 'risk') && selection.hasSelection) && selectedTextOnPage()) return;
    e.preventDefault();
    void copy();
  };
  useCommand('export-csv', exportCsv);
  useCommand('copy-results', () => void copy());
  useCommand('analysis-options', () => onOptions?.());

  return (
    <div className="analysis-view" onKeyDown={onViewKey}>
      <ResultTabBar hasPlot={hasPlot} hasRisk={hasRisk} tab={tab} onTab={setTab} onOptions={onOptions} onCopy={() => void copy()} canCopy={content !== null} onRecalculate={run.recalculate} onGraph={content ? onGraph : undefined} />
      <div className="results-scroller" id="result-tab-panel" role="tabpanel" aria-labelledby={`result-tab-${tab}`} tabIndex={0} onKeyDown={onScrollerKey} onCopy={tab === 'results' || tab === 'risk' ? selection.onCopy : undefined} onMouseUp={selection.release} onMouseLeave={selection.release}>
        {blocked ? (
          blocked
        ) : run.status === 'error' ? (
          <div className="test-message">
            <div className="field-error" role="alert">{run.message}</div>
            <button onClick={run.retry}>Try again</button>
          </div>
        ) : (
          <>
            {run.status === 'running' && <p className="test-running" role="status">Running in R…</p>}
            {readError && <div className="field-error test-message">{readError}</div>}
            {content && (
              <div className={run.status === 'running' ? 'test-updating' : undefined}>
                {tab === 'plot' && content.estimation && <EstimationPlotPanel data={content.estimation} name={name} />}
                {tab === 'results' && (
                  <>
                    {content.banner && <div className="field-error test-message">{content.banner}</div>}
                    {content.summary && <SummaryBox summary={content.summary} />}
                    <div style={{ '--z': resultsZoom } as CSSProperties}><SheetTable sheet={content.sheet} selection={selection} /></div>
                    {content.notes && content.notes.length > 0 && (
                      <ul className="test-notes" aria-label="Notes">
                        {content.notes.map((note) => <li key={`${note.id}:${note.text}`}><strong>{note.label}:</strong> {note.text}</li>)}
                      </ul>
                    )}
                    {content.footnote && <p className="muted small results-note">{content.footnote}</p>}
                  </>
                )}
                {tab === 'risk' && content.risk && (
                  <>
                    <div style={{ '--z': resultsZoom } as CSSProperties}><SheetTable sheet={content.risk} selection={selection} /></div>
                    <p className="muted small results-note">Subjects still followed at each time (their time is at or after it), and the events and censorings before it, counted from the table.</p>
                  </>
                )}
                {tab === 'interpretation' && <InterpretationPanel value={content.interpretation} />}
                {tab === 'input' && <RText text={content.rInput} />}
                {tab === 'output' && <RText text={content.rOutput} />}
              </div>
            )}
          </>
        )}
      </div>
      {dialog}
    </div>
  );
}

/** The summary over the sheet: what was analysed, the conclusion of each result, and the conditions, each marked as holding or not (a check never blocks the test). */
function SummaryBox({ summary }: { summary: ResultSummary }) {
  return (
    <section className="result-summary" aria-label="Summary">
      <p className="result-analysed"><strong>Analysed:</strong> {summary.analysed}</p>
      {summary.conclusions.map((c, i) => (
        <p key={i} className="result-conclusion">{c.label && <strong>{c.label}: </strong>}{c.text}</p>
      ))}
      {summary.checks.length > 0 && (
        <ul className="result-checks" aria-label="Conditions">
          {summary.checks.map((c, i) => (
            <li key={i} className={c.ok ? 'check-ok' : 'check-warn'}>
              <span className="check-mark" aria-hidden="true">{c.ok ? '✓' : '!'}</span>
              <span><strong>{c.label}</strong>{c.ok ? '' : ' (may not hold)'}: {c.text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
