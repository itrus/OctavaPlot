import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { useMemo } from 'react';
import { fittedInput, logTransforms, nonlinearInput, nonlinearRequest, nonlinearTestOf } from '../../model/inference/nonlinear/nonlinear';
import { readNonlinearReply } from '../../model/inference/nonlinear/nonlinearReply';
import { nonlinearInterpretation, nonlinearNotes, nonlinearPlotFits, nonlinearPointsSheets, nonlinearSheet } from '../../model/inference/nonlinear/nonlinearText';
import { predictTables } from '../../model/inference/predict/predictText';
import { areaNotes, areaTables } from '../../model/inference/area/areaText';
import { quantitiesNotes, quantitiesTables } from '../../model/inference/quantities/quantitiesText';
import { bootstrapNotes, bootstrapTables } from '../../model/inference/bootstrap/bootstrapText';
import { potencyNotes, potencyTables } from '../../model/inference/potency/potencyText';
import { unknownsNotes, unknownsTables } from '../../model/inference/unknowns/unknownsText';
import { nonlinearRScript } from '../../model/inference/rScript';
import { irlsContent, routNotes, routTables } from '../../model/inference/rout/routText';
import { addChart, composeCommands, patchAnalysis, patchLook, setNonlinearTest } from '../../state/commands';
import { newId } from '../../model/ids';
import { useCommands, useNavigation } from '../../state/AppContext';
import { newChartStart } from '../../state/settings';
import { useCommand } from '../components/appCommands';
import { displayPatch } from '../../model/inference/display';
import { NonlinearOptionsDialog } from './NonlinearOptionsDialog';
import { GoneNotice } from './GoneNotice';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useStoredRun } from './useStoredRun';
import { RAnalysisView, type RContent } from './RAnalysisView';
import { NlMixedView } from './nlmixed/NlMixedView';

/**
 * The nonlinear regression of an XY table, calculated by R like the other analyses (stats::nls): a curve fitted to each Y series, with its
 * coefficients, what is derived from them (EC50, span, ECx, half-life), R squared and, for two or more series, the F tests of the parameters.
 * Whenever its table or its options change, it is run again and the results follow. The options are asked for in a window before the first run;
 * Options… opens it again. The tabs and the commands are the shared RAnalysisView. A graph can draw the fitted curve (see useFitRun).
 */
export function NonlinearView(props: { analysisId: string; onContent?: ContentOut }) {
  // A mixed-effects model (a choice in Options) has a view of its own, with another reply.
  const { analysis } = useAnalysisBase(props.analysisId);
  return analysis?.nonlinear?.mixed !== undefined ? <NlMixedView {...props} /> : <ClassicNonlinearView {...props} />;
}

function ClassicNonlinearView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? nonlinearTestOf(analysis) : null;

  const input = useMemo(() => (table ? nonlinearInput(table) : null), [table]);
  const request = useMemo(
    // The options are compared by value: nonlinearTestOf makes a new object at each render.
    () => (configured && test && input && analysis ? nonlinearRequest(test, analysis.level, input) : null),
    [configured, test?.model, test?.xScale, test?.logX, test?.ecx, test?.compareWith, JSON.stringify(test?.constraints), test?.profile, test?.weighting, test?.rout, test?.irls, test?.irlsMax, JSON.stringify(test?.unknowns), test?.potency?.reference, test?.area?.from, test?.area?.to, JSON.stringify(test?.quantities), test?.bootstrap, JSON.stringify(test?.predict), analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readNonlinearReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.series ?? []).map((s) => [s.id, s.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table || !input) return null;
    // With log10 of X taken here, R never sees the rows with no logarithm: they are counted here, and positions are those of the rows it got.
    const used = test ? fittedInput(test, input) : input;
    const unused = (id: string) => (input.series.find((s) => s.id === id)?.x.length ?? 0) - (used.series.find((s) => s.id === id)?.x.length ?? 0);
    const reply = { ...read.reply, results: read.reply.results.map((g) => (unused(g.id) > 0 ? { ...g, dropped: unused(g.id), droppedByLog: true } : g)) };
    const noLog = input.series.filter((s) => !used.series.some((u) => u.id === s.id)).map((s) => s.label);
    const compareSeries = test?.compareSeries === true;
    const rInput = request ? nonlinearRScript(request, labels, table.name, input.xLabel, compareSeries) : '';
    if (request && 'irls' in request.options) {
      const robust = irlsContent(reply.results, labels, 'Nonlinear regression', rInput, reply.provenance, precision, test !== null && logTransforms(test) ? 'log10 X' : 'X');
      const left = [
        ...reply.results.filter((g) => unused(g.id) > 0).map((g) => ({ id: g.id, label: labels[g.id] ?? g.id, text: `Left out, having an X of 0 or less and so no logarithm: ${unused(g.id)}.` })),
        ...(noLog.length > 0 ? [{ id: 'nolog', label: 'Series', text: `Not fitted, having no X above 0: ${noLog.join(', ')}.` }] : []),
      ];
      return { ...robust, notes: [...left, ...(robust.notes ?? [])] };
    }
    const plots = nonlinearPlotFits(reply, labels, used.series, precision);
    // R always compares the series; it is shown only when asked for.
    const asked = compareSeries ? reply : { ...reply, comparison: [] };
    return {
      sheet: nonlinearSheet(asked, labels, precision),
      interpretation: nonlinearInterpretation(asked, labels, 'Nonlinear regression', used, precision),
      residuals: nonlinearPointsSheets(reply, labels, used.series, precision),
      // A result from before contract 40 flags points by their leverage only; since then by the influence measures of the tangent plane.
      residualsNote: reply.results.some((g) => g.diagnostics?.outlier !== undefined)
        ? 'Each point with its residual (Y − fitted), the residual divided by its standard error (standardised) and by the standard error without the point (studentised), its leverage, and how much the curve changes without it (Cook\'s distance, DFFITS, the covariance ratio, DFBETAS), all on the tangent plane of the curve: approximations. "Influential by" names the measures past the rules of R\'s influence.measures.'
        : 'Each point with its residual (Y − fitted), the residual divided by its standard error (standardised, with the leverage of the tangent plane) and its leverage: how much the curve at the point depends on its own Y. "High leverage" marks a leverage above 3k/n (k parameters, n points).',
      residualPlots: plots.fits.length > 0 ? plots.fits : undefined,
      tables: [...routTables(reply.results, table, test !== null && logTransforms(test)), ...predictTables(reply.results, labels, reply.options.level, reply.options.weighting !== undefined, precision), ...areaTables(reply.results, labels, reply.options.level, precision), ...quantitiesTables(reply.results, labels, reply.options.level, precision), ...bootstrapTables(reply.results, labels, reply.options.level, precision), ...potencyTables(reply.potency, labels, reply.options.level, precision), ...unknownsTables(reply.results, labels, reply.options.level, false, precision)],
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not fit a curve to any series. The notes below say why.' : undefined,
      notes: [
        ...(noLog.length > 0 ? [{ id: 'nolog', label: 'Series', text: `Not fitted, having no X above 0: ${noLog.join(', ')}.` }] : []),
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Series', text: `Not fitted: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no pair of X and Y values.` }] : []),
        ...reply.results.flatMap((g) => nonlinearNotes(g, labels, asked)),
        ...plots.notes,
        ...routNotes(reply.results, labels, request !== null && 'rout' in request.options),
        ...unknownsNotes(reply.results, labels),
        ...potencyNotes(reply.potency, labels),
        ...areaNotes(reply.results, labels),
        ...quantitiesNotes(reply.results, labels),
        ...bootstrapNotes(reply.results, labels),
      ],
    };
  }, [read, labels, precision, request, table, input, test?.compareSeries]);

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
  useContentOut(onContent, content, r.status === 'running');
  if (onContent) return null;
  if (!analysis || !test) return <GoneNotice what="analysis" />;
  if (!table || !input) return <GoneNotice what="table" xy />;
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
            isNew={analysis.nonlinear === undefined}
            level={analysis.level}
            display={{ normality: false, lognormality: false, stars: convention, precision }}
            tableName={table.name}
            series={input.series.map((s) => ({ id: s.id, label: s.label }))}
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
