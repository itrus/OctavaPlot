import { useMemo, useState } from 'react';
import { newId } from '../../model/ids';
import { regressionTestOf } from '../../model/inference/regression';
import { readRegressionReply } from '../../model/inference/regressionReply';
import { fitsCurve, regressionInterpretation, regressionNotes, regressionPlotFits, regressionPointsSheets, regressionSheet } from '../../model/inference/regressionText';
import { regressionRScript } from '../../model/inference/rScript';
import { segmentedNotes, segmentedPlotFits, segmentedTables } from '../../model/inference/segmented/segmentedText';
import { lineComparisonNotes, lineComparisonTables } from '../../model/inference/lines/lineCompare';
import { smoothNotes, smoothPlotFits, smoothTables } from '../../model/inference/smooth/smoothText';
import { quantileNotes, quantilePlotFits, quantileTables } from '../../model/inference/quantile/quantileText';
import { robustNotes, robustTables } from '../../model/inference/robust/robustText';
import { irlsContent, routNotes, routTables } from '../../model/inference/rout/routText';
import { unknownsNotes, unknownsTables } from '../../model/inference/unknowns/unknownsText';
import { displayPatch, lognormalityOf, normalityOf, precisionOf, starsOf } from '../../model/inference/display';
import { useCommands, useHistory, useNavigation, usePreferences, useProject } from '../../state/AppContext';
import { analysesOf } from '../../model/project/analysis';
import { GrowthView } from './growth/GrowthView';
import { isFreshAnalysis, settleFreshAnalysis } from '../../state/freshAnalyses';
import { addChart, composeCommands, patchAnalysis, patchLook, setRegressionTest } from '../../state/commands';
import { newChartStart } from '../../state/settings';
import { useCommand } from '../components/appCommands';
import { RegressionOptionsDialog } from './RegressionOptionsDialog';
import { RAnalysisView, type RContent } from './RAnalysisView';
import { GoneNotice } from './GoneNotice';
import { useRegressionRun } from './useRegressionRun';
import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { blockedMessage } from './useAnalysisBase';

/**
 * The linear regression of an XY table: `lm` of each Y series on X, calculated by R like the other analyses (whenever its table or its
 * level change it is run again, and the results are kept with the analysis). A graph of the table draws the line, with its band,
 * from the same result. The tabs and the commands are the shared RAnalysisView.
 */
export function RegressionView(props: { analysisId: string; onContent?: ContentOut }) {
  // Growth curves (a choice in Options) have a view of their own, with another reply.
  const { project } = useProject();
  const growth = analysesOf(project).find((a) => a.id === props.analysisId)?.regression?.growth !== undefined;
  return growth ? <GrowthView {...props} /> : <ClassicRegressionView {...props} />;
}

function ClassicRegressionView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, setStatus } = useCommands();
  const { setView } = useNavigation();
  const { settings } = usePreferences();
  const { cancelNewAnalysis } = useHistory();
  // A regression the user has just made asks for its options first, and nothing is asked of R until they are applied (state/freshAnalyses.ts).
  const [pending, setPending] = useState(() => !onContent && isFreshAnalysis(analysisId));
  const { analysis, table, input, request, run: r } = useRegressionRun(analysisId, undefined, pending);
  const [optionsOpen, setOptionsOpen] = useState(pending);
  const read = useMemo(() => (r.shown === undefined ? null : readRegressionReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.series ?? []).map((s) => [s.id, s.label])), [input]);
  const convention = analysis ? starsOf(analysis, settings) : 'three';
  const precision = analysis ? precisionOf(analysis, settings) : settings.statsPrecision;
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !input) return null;
    const reply = read.reply;
    const rInput = request && table ? regressionRScript(request, labels, table.name, input.xLabel) : '';
    if (request && 'irls' in request.options) {
      const what = request.options.degree !== undefined ? 'Polynomial regression' : 'Linear regression';
      return irlsContent(reply.results, labels, what, rInput, reply.provenance, precision);
    }
    const plots = regressionPlotFits(reply, labels, input.series, precision);
    return {
      sheet: regressionSheet(reply, labels, convention, precision),
      interpretation: regressionInterpretation(reply, labels, reply.options.degree !== undefined ? 'Polynomial regression' : 'Linear regression', input.xLabel, input.pooled, precision, input.series),
      residuals: regressionPointsSheets(reply, labels, input.series, precision),
      residualPlots: plots.fits.length > 0 ? plots.fits : undefined,
      quantilePlots: quantilePlotFits(reply.results, labels),
      smoothPlots: smoothPlotFits(reply.results, labels, reply.options.level),
      segmentedPlots: segmentedPlotFits(reply.results, labels, reply.options.level),
      tables: [...(table ? routTables(reply.results, table) : []), ...lineComparisonTables(reply.lineComparison, labels, reply.options.level, precision), ...segmentedTables(reply.results, labels, reply.options.level, precision), ...smoothTables(reply.results, labels, reply.options.level, precision), ...quantileTables(reply.results, labels, reply.options.level, precision), ...robustTables(reply.results, labels, reply.options.level, precision), ...unknownsTables(reply.results, labels, reply.options.level, true, precision)],
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? `R could not fit ${fitsCurve(reply) ? 'a curve' : 'a line'} to any series. The notes below say why.` : undefined,
      notes: [
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Series', text: `Not fitted: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no pair of X and Y values.` }] : []),
        ...reply.results.flatMap((g) => regressionNotes(g, labels, input, fitsCurve(reply))),
        ...plots.notes,
        ...unknownsNotes(reply.results, labels),
        ...robustNotes(reply.results, labels),
        ...routNotes(reply.results, labels, request !== null && 'rout' in request.options),
        ...quantileNotes(reply.results, labels),
        ...lineComparisonNotes(reply.lineComparison),
        ...smoothNotes(reply.results, labels),
        ...segmentedNotes(reply.results, labels),
      ],
    };
  }, [read, labels, convention, precision, request, table, input]);

  // A graph of the table that draws this line with its confidence band.
  const makeGraph = () => {
    if (!analysis || !table) return;
    const id = newId('chart');
    run('New graph', composeCommands(addChart(id, table.id, newChartStart(settings), 'xyScatter'), patchLook(id, { fit: { analysisId: analysis.id, band: 'confidence', extend: false, showParameters: false } })));
    setView({ kind: 'chart', id });
    setStatus('Made a graph that draws the line.');
  };
  // A probe (see ResultProbes) does not answer the menu's commands.
  useCommand('make-graph', () => { if (!onContent) makeGraph(); });
  useContentOut(onContent, content, r.status === 'running');
  if (onContent) return null;

  if (!analysis) return <GoneNotice what="analysis" />;
  if (!table || !input) return <GoneNotice what="table" xy />;
  const openOptions = () => setOptionsOpen(true);
  /** Cancelled before the options were ever chosen: the new analysis is taken back and the table shown again, as for the other tests. */
  const closeOptions = () => {
    setOptionsOpen(false);
    if (!pending) return;
    settleFreshAnalysis(analysis.id);
    setPending(false);
    cancelNewAnalysis(analysis.id);
    setView({ kind: 'table', id: table.id });
  };

  return (
    <RAnalysisView
      name={analysis.name}
      blocked={input.refusal ? <div className="field-error test-message">{input.refusal}</div> : pending ? blockedMessage(null, false, openOptions) : undefined}
      run={r}
      readError={read && !read.ok ? read.error : undefined}
      content={content}
      onOptions={openOptions}
      onGraph={makeGraph}
      dialog={
        optionsOpen && (
          <RegressionOptionsDialog
            level={analysis.level}
            test={regressionTestOf(analysis)}
            isNew={pending}
            tableName={table.name}
            display={{ normality: normalityOf(analysis), lognormality: lognormalityOf(analysis), stars: convention, precision }}
            onApply={(level, test, display) => {
              run('Regression options', composeCommands(setRegressionTest(analysis.id, test, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              settleFreshAnalysis(analysis.id);
              setPending(false);
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}
