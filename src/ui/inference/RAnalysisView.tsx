import { useMemo, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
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
import { residualPlots } from '../../chart/export/residualPlots';
import type { ResidualPlotFit } from '../../model/inference/diagnostics/residualPlotData';
import type { PointsTable } from '../../model/inference/diagnostics/diagnosticsText';
import { rocPlot } from '../../chart/export/rocPlot';
import { blandPlot } from '../../chart/export/blandPlot';
import { comparisonPlot } from '../../chart/export/comparisonPlot';
import { quantilePlot } from '../../chart/export/quantilePlot';
import { smoothPlot } from '../../chart/export/smoothPlot';
import { segmentedPlot } from '../../chart/export/segmentedPlot';
import { calibrationPlot } from '../../chart/export/calibrationPlot';
import { dosePlot } from '../../chart/export/dosePlot';
import type { DosePlotFit } from '../../model/inference/logistic/doseText';
import type { CalibrationPlotFit } from '../../model/inference/multiple/multipleLogisticText';
import type { SegmentedPlotFit } from '../../model/inference/segmented/segmentedText';
import type { SmoothPlotFit } from '../../model/inference/smooth/smoothText';
import type { QuantilePlotFit } from '../../model/inference/quantile/quantileText';
import type { RocPlotFit } from '../../model/inference/roc/rocReply';
import type { BlandPlotFit, ComparisonPlotFit } from '../../model/inference/bland/blandReply';
import { PlotFigure } from '../components/PlotFigure';
import { InterpretationPanel, ResultTabBar, resultTabId, RText, type ResultTab } from './ResultTabs';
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
  /** The estimation plot of a test of groups of a column table, drawn above the sheet of the Results tab (and offered to a page of a layout). */
  estimation?: EstimationData;
  /** More tables, each a tab of its own right after Results, named by `label` (the cleaned data and the outliers of the outlier search), with a note under it. */
  tables?: Array<{ label: string; sheet: Sheet; note?: string }>;
  /** The number-at-risk table of a survival analysis: a tab of its own after Results. */
  risk?: Sheet;
  /** The residuals and the influence of each point of a regression: a tab for each fit (each data set) after Results. */
  residuals?: PointsTable[];
  /** What the Residuals tab shows, when it is not the residuals and influence of a linear fit (a nonlinear fit has its leverage only). */
  residualsNote?: string;
  /** The plots of the residuals of each fit of a regression: a tab for each fit after the Residuals tabs. */
  residualPlots?: ResidualPlotFit[];
  /** The ROC curve of each series of a ROC analysis: a tab for each series after the Residual plots tabs. */
  rocPlots?: RocPlotFit[];
  /** The Bland-Altman plot of each series of an agreement analysis: a tab for each series after the ROC curve tabs. */
  blandPlots?: BlandPlotFit[];
  /** The comparison plot (B against A with the lines asked for) of each series of an agreement analysis: a tab for each series after the Bland-Altman plot tabs. */
  comparisonPlots?: ComparisonPlotFit[];
  /** The plot of a quantile regression (the points and a line at each percentile) of each series: a tab for each series after the comparison plot tabs. */
  quantilePlots?: QuantilePlotFit[];
  /** The plot of a smooth trend (the points, the curve and its confidence band) of each series: a tab for each series after the quantile plot tabs. */
  smoothPlots?: SmoothPlotFit[];
  /** The plot of a segmented regression (the points, the two lines and the breakpoint with its interval) of each series: a tab for each series after the smooth trend plot tabs. */
  segmentedPlots?: SegmentedPlotFit[];
  /** The calibration plot of a logistic regression (the groups of rows against the diagonal): a tab after the segmented plot tabs. */
  calibrationPlots?: CalibrationPlotFit[];
  /** The dose-response curve of proportions (the groups, the fitted curve and band, the ED values): a tab after the calibration plot. */
  dosePlots?: DosePlotFit[];
  /** What was analysed, the conclusion in plain words and the checks of the conditions, over the sheet of the Results tab. */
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

/** The tab each analysis (by its name) was left on, and which data set's tab of the residuals, so that coming back to it shows the same tab. Not stored in the project. */
const LAST_TAB = new Map<string, { tab: ResultTab; part: number }>();

/**
 * The body of every analysis calculated by R: the tab bar (Options…, Copy, Results · Interpretation · R input · R output),
 * the panel of the tab chosen, the state of the run (running dimmed, failed with Try again) and the commands Export CSV,
 * Copy results and Options… of the menus. The views of the tests only make their content and their Options window.
 */
export function RAnalysisView({ name, blocked, run, readError, content, onOptions, dialog, onGraph }: Props) {
  const { setStatus } = useCommands();
  const { settings } = usePreferences();
  const { resultsZoom } = useResultsViewport();
  const [chosen, setChosen] = useState(() => LAST_TAB.get(name) ?? { tab: 'results' as ResultTab, part: 0 });
  const setTab = (tab: ResultTab, part = 0) => {
    LAST_TAB.set(name, { tab, part });
    setChosen({ tab, part });
  };
  const chosenTab = chosen.tab;
  // The plot tab exists only while the content has a plot (switched off in Options, or no result yet: back to Results).
  const hasPlot = content?.estimation !== undefined;
  const hasRisk = content?.risk !== undefined;
  // The residuals and their plots: a tab for each fit (each data set).
  const extraTables = content?.tables ?? [];
  const residualTables = content?.residuals ?? [];
  const residualPictures = useMemo(() => (content?.residualPlots ?? []).flatMap((fit) => {
    const picture = residualPlots([fit]);
    return picture ? [{ label: fit.label, picture }] : [];
  }), [content?.residualPlots]);
  const rocPictures = useMemo(() => (content?.rocPlots ?? []).flatMap((fit) => {
    const picture = rocPlot([fit]);
    return picture ? [{ label: fit.label, picture }] : [];
  }), [content?.rocPlots]);
  const hasRoc = rocPictures.length > 0;
  const blandPictures = useMemo(() => (content?.blandPlots ?? []).flatMap((fit) => {
    const picture = blandPlot(fit);
    return picture ? [{ label: fit.label, picture }] : [];
  }), [content?.blandPlots]);
  const hasBland = blandPictures.length > 0;
  const comparisonPictures = useMemo(() => (content?.comparisonPlots ?? []).flatMap((fit) => {
    const picture = comparisonPlot(fit);
    return picture ? [{ label: fit.label, picture }] : [];
  }), [content?.comparisonPlots]);
  const hasComparison = comparisonPictures.length > 0;
  const quantilePictures = useMemo(() => (content?.quantilePlots ?? []).flatMap((fit) => {
    const picture = quantilePlot(fit);
    return picture ? [{ label: fit.label, picture }] : [];
  }), [content?.quantilePlots]);
  const hasQuantile = quantilePictures.length > 0;
  const smoothPictures = useMemo(() => (content?.smoothPlots ?? []).flatMap((fit) => {
    const picture = smoothPlot(fit);
    return picture ? [{ label: fit.label, picture }] : [];
  }), [content?.smoothPlots]);
  const hasSmooth = smoothPictures.length > 0;
  const segmentedPictures = useMemo(() => (content?.segmentedPlots ?? []).flatMap((fit) => {
    const picture = segmentedPlot(fit);
    return picture ? [{ label: fit.label, picture }] : [];
  }), [content?.segmentedPlots]);
  const hasSegmented = segmentedPictures.length > 0;
  const calibrationPictures = useMemo(() => (content?.calibrationPlots ?? []).flatMap((fit) => {
    const picture = calibrationPlot(fit);
    return picture ? [{ label: fit.label, picture }] : [];
  }), [content?.calibrationPlots]);
  const hasCalibration = calibrationPictures.length > 0;
  const dosePictures = useMemo(() => (content?.dosePlots ?? []).flatMap((fit) => {
    const picture = dosePlot(fit);
    return picture ? [{ label: fit.label, picture }] : [];
  }), [content?.dosePlots]);
  const hasDose = dosePictures.length > 0;
  const hasResiduals = residualTables.length > 0;
  const hasResidualPlots = residualPictures.length > 0;
  const tab: ResultTab = chosenTab === 'table' && extraTables.length === 0 ? 'results' : chosenTab === 'plot' && !hasPlot ? 'results' : chosenTab === 'risk' && !hasRisk ? 'results' : chosenTab === 'residuals' && !hasResiduals ? 'results' : chosenTab === 'residualPlots' && !hasResidualPlots ? 'results' : chosenTab === 'rocPlots' && !hasRoc ? 'results' : chosenTab === 'blandPlots' && !hasBland ? 'results' : chosenTab === 'comparisonPlots' && !hasComparison ? 'results' : chosenTab === 'quantilePlots' && !hasQuantile ? 'results' : chosenTab === 'smoothPlots' && !hasSmooth ? 'results' : chosenTab === 'segmentedPlots' && !hasSegmented ? 'results' : chosenTab === 'calibrationPlots' && !hasCalibration ? 'results' : chosenTab === 'dosePlots' && !hasDose ? 'results' : chosenTab;
  // The data set of a Residuals or Residual plots tab; the first when there are fewer data sets than before.
  const count = tab === 'table' ? extraTables.length : tab === 'residuals' ? residualTables.length : tab === 'residualPlots' ? residualPictures.length : tab === 'rocPlots' ? rocPictures.length : tab === 'blandPlots' ? blandPictures.length : tab === 'comparisonPlots' ? comparisonPictures.length : tab === 'quantilePlots' ? quantilePictures.length : tab === 'smoothPlots' ? smoothPictures.length : tab === 'segmentedPlots' ? segmentedPictures.length : tab === 'calibrationPlots' ? calibrationPictures.length : tab === 'dosePlots' ? dosePictures.length : 1;
  const part = chosen.part < count ? chosen.part : 0;
  const extraTable = extraTables[part];
  const residualTable = residualTables[part];
  const residualPicture = residualPictures[part];
  const rocPicture = rocPictures[part];
  const blandPicture = blandPictures[part];
  const comparisonPicture = comparisonPictures[part];
  const quantilePicture = quantilePictures[part];
  const smoothPicture = smoothPictures[part];
  const segmentedPicture = segmentedPictures[part];
  const calibrationPicture = calibrationPictures[part];
  const dosePicture = dosePictures[part];
  // The tabs that show a sheet: its cells can be selected and copied.
  const sheetTab = tab === 'results' || tab === 'table' || tab === 'risk' || tab === 'residuals';
  const shown = tab === 'table' ? extraTable?.sheet : tab === 'risk' ? content?.risk : tab === 'residuals' ? residualTable?.sheet : content?.sheet;
  const selection = useSheetSelection(shown ?? EMPTY_SHEET, setStatus);

  // While R calculates, the results on screen are those of the request before (dimmed): they are not copied or exported beside the new data.
  const pending = run.status === 'running';
  const wait = () => setStatus('R is still calculating this result: try again in a moment.');
  const exportCsv = () => {
    if (!content) return;
    if (pending) return wait();
    downloadBlob(new Blob([sheetText(shown ?? content.sheet, ',') + '\r\n'], { type: 'text/csv;charset=utf-8' }), exportFileName(name, 'csv', settings.timestampExports));
    setStatus(`Exported ${name} as CSV.`);
  };
  // What the tab chosen shows, for Copy (and Edit → Copy results).
  const copy = async () => {
    if (!content) return;
    if (pending) return wait();
    const [text, done] =
      tab === 'plot' ? [estimationPlot(content.estimation?.groups ?? [], content.estimation?.results ?? [], '', content.estimation?.reference, content.estimation?.ranked)?.svg ?? '', 'The plot was copied to the clipboard as SVG text.']
      : tab === 'residualPlots' ? [residualPicture?.picture.svg ?? '', 'The plots were copied to the clipboard as SVG text.']
      : tab === 'rocPlots' ? [rocPicture?.picture.svg ?? '', 'The ROC curve was copied to the clipboard as SVG text.']
      : tab === 'blandPlots' ? [blandPicture?.picture.svg ?? '', 'The Bland-Altman plot was copied to the clipboard as SVG text.']
      : tab === 'comparisonPlots' ? [comparisonPicture?.picture.svg ?? '', 'The comparison plot was copied to the clipboard as SVG text.']
      : tab === 'quantilePlots' ? [quantilePicture?.picture.svg ?? '', 'The quantile plot was copied to the clipboard as SVG text.']
      : tab === 'smoothPlots' ? [smoothPicture?.picture.svg ?? '', 'The smooth trend plot was copied to the clipboard as SVG text.']
      : tab === 'segmentedPlots' ? [segmentedPicture?.picture.svg ?? '', 'The segmented regression plot was copied to the clipboard as SVG text.']
      : tab === 'calibrationPlots' ? [calibrationPicture?.picture.svg ?? '', 'The calibration plot was copied to the clipboard as SVG text.']
      : tab === 'dosePlots' ? [dosePicture?.picture.svg ?? '', 'The dose-response curve was copied to the clipboard as SVG text.']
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
    if (sheetTab) {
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
    if (!(sheetTab && selection.hasSelection) && selectedTextOnPage()) return;
    e.preventDefault();
    void copy();
  };
  useCommand('export-csv', exportCsv);
  useCommand('copy-results', () => void copy());
  useCommand('analysis-options', () => onOptions?.());

  return (
    <div className="analysis-view" onKeyDown={onViewKey}>
      <ResultTabBar hasPlot={hasPlot} hasRisk={hasRisk} tables={extraTables.map((t) => t.label)} residuals={residualTables.map((r) => r.label)} residualPlots={residualPictures.map((r) => r.label)} rocPlots={rocPictures.map((r) => r.label)} blandPlots={blandPictures.map((r) => r.label)} comparisonPlots={comparisonPictures.map((r) => r.label)} quantilePlots={quantilePictures.map((r) => r.label)} smoothPlots={smoothPictures.map((r) => r.label)} segmentedPlots={segmentedPictures.map((r) => r.label)} calibrationPlots={calibrationPictures.map((r) => r.label)} dosePlots={dosePictures.map((r) => r.label)} tab={tab} part={part} onTab={setTab} onOptions={onOptions} onCopy={() => void copy()} canCopy={content !== null && !pending} onRecalculate={run.recalculate} onGraph={content ? onGraph : undefined} />
      <div className="results-scroller" id="result-tab-panel" role="tabpanel" aria-labelledby={resultTabId(tab, part)} tabIndex={0} onKeyDown={onScrollerKey} onCopy={sheetTab ? selection.onCopy : undefined} onMouseUp={selection.release} onMouseLeave={selection.release}>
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
                    <div style={{ '--z': resultsZoom } as CSSProperties}><SheetTable sheet={content.sheet} selection={selection} /></div>
                    {content.notes && content.notes.length > 0 && (
                      <ul className="test-notes" aria-label="Notes">
                        {content.notes.map((note) => <li key={`${note.id}:${note.text}`}><strong>{note.label}:</strong> {note.text}</li>)}
                      </ul>
                    )}
                    {content.footnote && <p className="muted small results-note">{content.footnote}</p>}
                  </>
                )}
                {tab === 'table' && extraTable && (
                  <>
                    {extraTable.sheet.rows.length > 0 ? <div style={{ '--z': resultsZoom } as CSSProperties}><SheetTable sheet={extraTable.sheet} selection={selection} /></div> : <p className="empty">No values.</p>}
                    {extraTable.note && <p className="muted small results-note">{extraTable.note}</p>}
                  </>
                )}
                {tab === 'risk' && content.risk && (
                  <>
                    <div style={{ '--z': resultsZoom } as CSSProperties}><SheetTable sheet={content.risk} selection={selection} /></div>
                    <p className="muted small results-note">Subjects still followed at each time (their time is at or after it), and the events and censorings before it, counted from the table.</p>
                  </>
                )}
                {tab === 'residuals' && residualTable && (
                  <>
                    <div style={{ '--z': resultsZoom } as CSSProperties}><SheetTable sheet={residualTable.sheet} selection={selection} /></div>
                    <p className="muted small results-note">{content.residualsNote ?? 'Each point with its residual (Y − fitted), the residual divided by its standard error (standardised) and by the standard error without the point (studentised), its leverage, and how much the fit changes without it (Cook\'s distance, DFFITS, the covariance ratio, DFBETAS). "Influential by" names the measures past the rules of R\'s influence.measures.'}</p>
                  </>
                )}
                {tab === 'residualPlots' && residualPicture && (
                  <>
                    <PlotFigure plot={residualPicture.picture} name={residualPictures.length > 1 ? `${name} ${residualPicture.label}` : name} />
                    <p className="muted small results-note">Left: the standardised residuals along the fit; a curve means the shape of the model is wrong, a funnel that the scatter grows with the value. Right: the normal Q-Q plot; standardised residuals of normal errors lie near the line y = x. Point at a mark for its values.</p>
                  </>
                )}
                {tab === 'rocPlots' && rocPicture && (
                  <>
                    <PlotFigure plot={rocPicture.picture} name={rocPictures.length > 1 ? `${name} ${rocPicture.label}` : name} />
                    <p className="muted small results-note">The true positive rate against the false positive rate at every cutoff of the score; the dashed line is a score that tells nothing. The diamond is the best cutoff by Youden's J{content.rocPlots?.some((g) => g.chosen) ? ', the square the cutoff chosen in Options' : ''}. Point at a mark for its values.</p>
                  </>
                )}
                {tab === 'blandPlots' && blandPicture && (
                  <>
                    <PlotFigure plot={blandPicture.picture} name={blandPictures.length > 1 ? `${name} ${blandPicture.label}` : name} />
                    <p className="muted small results-note">The difference of each pair against the mean of the pair. The solid line is the bias, the dashed lines the limits of agreement, each with the shaded band of its confidence interval; a dotted grey line shows a proportional bias when there is one. Point at a mark for its values.</p>
                  </>
                )}
                {tab === 'comparisonPlots' && comparisonPicture && (
                  <>
                    <PlotFigure plot={comparisonPicture.picture} name={comparisonPictures.length > 1 ? `${name} ${comparisonPicture.label}` : name} />
                    <p className="muted small results-note">Method B against method A for each pair, on axes of the same range. The thin dashed line is identity (B = A); the solid lines are the regressions asked for in Options. Agreement means a line on the diagonal: its slope near 1 and its intercept near 0, which the intervals in the Results tab say. Point at a mark for its values.</p>
                  </>
                )}
                {tab === 'quantilePlots' && quantilePicture && (
                  <>
                    <PlotFigure plot={quantilePicture.picture} name={quantilePictures.length > 1 ? `${name} ${quantilePicture.label}` : name} />
                    <p className="muted small results-note">The points and the line fitted at each percentile (quantile regression). The heavier line is the median; lines for the lower and upper percentiles that fan out show that the spread of Y grows with X.</p>
                  </>
                )}
                {tab === 'smoothPlots' && smoothPicture && (
                  <>
                    <PlotFigure plot={smoothPicture.picture} name={smoothPictures.length > 1 ? `${name} ${smoothPicture.label}` : name} />
                    <p className="muted small results-note">The points, the smooth trend (a penalised spline, with the amount of smoothing chosen from the data) and the shaded confidence band of the mean curve. A band that holds a flat line all along means no trend is shown.</p>
                  </>
                )}
                {tab === 'segmentedPlots' && segmentedPicture && (
                  <>
                    <PlotFigure plot={segmentedPicture.picture} name={segmentedPictures.length > 1 ? `${name} ${segmentedPicture.label}` : name} />
                    <p className="muted small results-note">The points, the line before and the line after the breakpoint, and the breakpoint (dashed) with its profile interval shaded. An interval that runs to an edge of the plot means the data do not pin the breakpoint on that side.</p>
                  </>
                )}
                {tab === 'calibrationPlots' && calibrationPicture && (
                  <>
                    <PlotFigure plot={calibrationPicture.picture} name={name} />
                    <p className="muted small results-note">The groups of rows by fitted probability: the mean fitted probability against the observed rate of events, with its exact interval. Points on the dashed diagonal are well calibrated; points below it are over-predicted (the model says more events than happen), points above under-predicted.</p>
                  </>
                )}
                {tab === 'dosePlots' && dosePicture && (
                  <>
                    <PlotFigure plot={dosePicture.picture} name={dosePictures.length > 1 ? `${name} ${dosePicture.label}` : name} />
                    <p className="muted small results-note">The observed proportion of responders at each dose with its exact interval (open circles), the fitted curve with its confidence band, and each ED (the dose at a response) with its Fieller interval as a bar on the dashed lines.</p>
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
