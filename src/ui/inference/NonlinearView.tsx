import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { useMemo } from 'react';
import { nonlinearInput, nonlinearRequest, nonlinearTestOf } from '../../model/inference/nonlinear/nonlinear';
import { readNonlinearReply } from '../../model/inference/nonlinear/nonlinearReply';
import { nonlinearFootnote, nonlinearInterpretation, nonlinearNotes, nonlinearSheet } from '../../model/inference/nonlinear/nonlinearText';
import { nonlinearRScript } from '../../model/inference/rScript';
import { addChart, composeCommands, patchAnalysis, patchLook, setNonlinearTest } from '../../state/commands';
import { newId } from '../../model/ids';
import { useCommands, useNavigation } from '../../state/AppContext';
import { newChartStart } from '../../state/settings';
import { useCommand } from '../components/appCommands';
import { displayPatch } from '../../model/inference/display';
import { NonlinearOptionsDialog } from './NonlinearOptionsDialog';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useStoredRun } from './useStoredRun';
import { RAnalysisView, type RContent } from './RAnalysisView';

/**
 * The nonlinear regression of an XY table, calculated by R like the other analyses (stats::nls): a curve fitted to each Y series, with its
 * coefficients, what is derived from them (EC50, span, ECx, half-life), R squared and, for two or more series, the F tests of the parameters.
 * Whenever its table or its options change, it is run again and the results follow. The options are asked for in a window before the first run;
 * Options… opens it again. The tabs and the commands are the shared RAnalysisView. A graph can draw the fitted curve (see useFitRun).
 */
export function NonlinearView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? nonlinearTestOf(analysis) : null;

  const input = useMemo(() => (table ? nonlinearInput(table) : null), [table]);
  const request = useMemo(
    // The options are compared by value: nonlinearTestOf makes a new object at each render.
    () => (configured && test && input && analysis ? nonlinearRequest(test, analysis.level, input) : null),
    [configured, test?.model, test?.xScale, test?.ecx, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readNonlinearReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.series ?? []).map((s) => [s.id, s.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table || !input) return null;
    const reply = read.reply;
    const rInput = request ? nonlinearRScript(request, labels, table.name, input.xLabel) : '';
    return {
      sheet: nonlinearSheet(reply, labels, precision),
      interpretation: nonlinearInterpretation(reply, labels, 'Nonlinear regression', input, precision),
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not fit a curve to any series. The notes below say why.' : undefined,
      notes: [
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Series', text: `Not fitted: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no pair of X and Y values.` }] : []),
        ...reply.results.flatMap((g) => nonlinearNotes(g, labels, reply)),
      ],
      footnote: nonlinearFootnote,
    };
  }, [read, labels, precision, request, table, input]);

  const { setStatus } = useCommands();
  const { setView } = useNavigation();
  // Analyze → Make graph from regression: a new XY graph of the table that draws the curves with their confidence band.
  const makeGraph = () => {
    if (!analysis || !table) return;
    const id = newId('chart');
    run('New graph', composeCommands(addChart(id, table.id, newChartStart(settings), 'xyScatter'), patchLook(id, { fit: { analysisId: analysis.id, band: 'confidence', extend: false, showParameters: false } })));
    setView({ kind: 'chart', id });
    setStatus('Made a graph that draws the curve.');
  };
  // A probe (see ResultProbes) does not answer the menu's commands.
  useCommand('make-graph', () => { if (!onContent) makeGraph(); });
  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content);
  if (onContent) return null;
  if (!analysis || !test) return <div className="empty">This analysis no longer exists.</div>;
  if (!table || !input) return <div className="empty">The table of this analysis is gone, or is not an XY table.</div>;
  const openOptions = () => setOptionsOpen(true);

  return (
    <RAnalysisView
      name={analysis.name}
      blocked={blockedMessage(input.refusal, configured, openOptions)}
      run={r}
      readError={read && !read.ok ? read.error : undefined}
      content={content}
      onOptions={openOptions}
      onGraph={makeGraph}
      dialog={
        optionsOpen && (
          <NonlinearOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality: false, lognormality: false, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setNonlinearTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}
