import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Interpretation } from '../../model/inference/methods';
import { interpretationText } from '../../model/inference/methods';
import type { Sheet } from '../../model/project/resultSheet';
import { useCommands, usePreferences, useResultsViewport } from '../../state/AppContext';
import { copyText, downloadBlob } from '../../util/download';
import { exportFileName } from '../../util/fileName';
import { useCommand } from '../components/appCommands';
import { SheetTable, sheetText, useSheetSelection } from '../views/ResultsSheet';
import { InterpretationPanel, ResultTabBar, RText, type ResultTab } from './ResultTabs';
import type { RRunState } from './useRRun';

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
}

interface Props {
  /** The name of the analysis, for the file of Export CSV. */
  name: string;
  className?: string;
  /** Shown instead of the results when there is nothing to run (a refusal, options not chosen yet, no column). */
  blocked?: ReactNode;
  /** The state of the run in R and the results read from its reply (null until there is one). */
  run: RRunState & { retry: () => void };
  readError?: string;
  content: RContent | null;
  onOptions: () => void;
  /** The Options window, when open. */
  dialog?: ReactNode;
}

/**
 * The body of every analysis calculated by R: the tab bar (Options…, Copy, Results · Interpretation · R input · R output),
 * the panel of the tab chosen, the state of the run (running dimmed, failed with Try again) and the commands Export CSV,
 * Copy results and Options… of the menus. The views of the tests only make their content and their Options window.
 */
export function RAnalysisView({ name, className, blocked, run, readError, content, onOptions, dialog }: Props) {
  const { setStatus } = useCommands();
  const { settings } = usePreferences();
  const { resultsZoom } = useResultsViewport();
  const [tab, setTab] = useState<ResultTab>('results');
  const selection = useSheetSelection(content?.sheet ?? EMPTY_SHEET, setStatus);

  const exportCsv = () => {
    if (!content) return;
    downloadBlob(new Blob([sheetText(content.sheet, ',') + '\r\n'], { type: 'text/csv;charset=utf-8' }), exportFileName(name, 'csv', settings.timestampExports));
    setStatus(`Exported ${name} as CSV.`);
  };
  // What the tab chosen shows, for Copy (and Edit → Copy results).
  const copy = async () => {
    if (!content) return;
    const [text, done] =
      tab === 'interpretation' ? [interpretationText(content.interpretation), 'The interpretation was copied to the clipboard.']
      : tab === 'input' ? [content.rInput, 'The R script was copied to the clipboard.']
      : tab === 'output' ? [content.rOutput, 'What R printed was copied to the clipboard.']
      : [selection.hasSelection ? selection.selectedText() : sheetText(content.sheet, '\t'), 'Results copied to the clipboard.'];
    setStatus((await copyText(text)) ? done : 'The browser did not allow copying to the clipboard.');
  };
  useCommand('export-csv', exportCsv);
  useCommand('copy-results', () => void copy());
  useCommand('analysis-options', onOptions);

  return (
    <div className={`analysis-view${className ? ` ${className}` : ''}`}>
      <ResultTabBar tab={tab} onTab={setTab} onOptions={onOptions} onCopy={() => void copy()} canCopy={content !== null} />
      <div className="results-scroller" id="result-tab-panel" role="tabpanel" aria-labelledby={`result-tab-${tab}`} tabIndex={0} onKeyDown={selection.onKeyDown} onCopy={selection.onCopy} onMouseUp={selection.release} onMouseLeave={selection.release}>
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
                {tab === 'results' && (
                  <>
                    {content.banner && <div className="field-error test-message">{content.banner}</div>}
                    <div style={{ '--z': resultsZoom } as CSSProperties}><SheetTable sheet={content.sheet} selection={selection} /></div>
                    {content.notes && content.notes.length > 0 && (
                      <ul className="test-notes" aria-label="Notes">
                        {content.notes.map((note) => <li key={`${note.id}:${note.text}`}><strong>{note.label}:</strong> {note.text}</li>)}
                      </ul>
                    )}
                    {content.footnote && <p className="muted small results-note">{content.footnote}</p>}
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
