import { useMemo, useState } from 'react';
import { newId } from '../../model/ids';
import { regressionTestOf } from '../../model/inference/regression';
import { readRegressionReply } from '../../model/inference/regressionReply';
import { regressionInterpretation, regressionNotes, regressionSheet } from '../../model/inference/regressionText';
import { regressionRScript } from '../../model/inference/rScript';
import { displayPatch, lognormalityOf, normalityOf, precisionOf, starsOf } from '../../model/inference/display';
import { useCommands, useNavigation, usePreferences } from '../../state/AppContext';
import { addChart, composeCommands, patchAnalysis, patchLook, setRegressionTest } from '../../state/commands';
import { newChartStart } from '../../state/settings';
import { useCommand } from '../components/appCommands';
import { RegressionOptionsDialog } from './RegressionOptionsDialog';
import { RAnalysisView, type RContent } from './RAnalysisView';
import { GoneNotice } from './GoneNotice';
import { useRegressionRun } from './useRegressionRun';
import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';

/**
 * The linear regression of an XY table: `lm` of each Y series on X, calculated by R like the other analyses (whenever its table or its
 * level change it is run again, and the results are kept with the analysis). A graph of the table draws the line, with its band,
 * from the same result. The tabs and the commands are the shared RAnalysisView.
 */
export function RegressionView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, setStatus } = useCommands();
  const { setView } = useNavigation();
  const { settings } = usePreferences();
  const { analysis, table, input, request, run: r } = useRegressionRun(analysisId);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const read = useMemo(() => (r.shown === undefined ? null : readRegressionReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.series ?? []).map((s) => [s.id, s.label])), [input]);
  const convention = analysis ? starsOf(analysis, settings) : 'three';
  const precision = analysis ? precisionOf(analysis, settings) : settings.statsPrecision;
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !input) return null;
    const reply = read.reply;
    const rInput = request && table ? regressionRScript(request, labels, table.name, input.xLabel) : '';
    return {
      sheet: regressionSheet(reply, labels, convention, precision),
      interpretation: regressionInterpretation(reply, labels, 'Linear regression', input.xLabel, input.pooled, precision),
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not fit a line to any series. The notes below say why.' : undefined,
      notes: [
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Series', text: `Not fitted: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no pair of X and Y values.` }] : []),
        ...reply.results.flatMap((g) => regressionNotes(g, labels, input)),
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

  return (
    <RAnalysisView
      name={analysis.name}
      blocked={input.refusal ? <div className="field-error test-message">{input.refusal}</div> : undefined}
      run={r}
      readError={read && !read.ok ? read.error : undefined}
      content={content}
      onOptions={openOptions}
      onGraph={makeGraph}
      dialog={
        optionsOpen && (
          <RegressionOptionsDialog
            level={analysis.level}
            origin={regressionTestOf(analysis).origin}
            tableName={table.name}
            display={{ normality: normalityOf(analysis), lognormality: lognormalityOf(analysis), stars: convention, precision }}
            onApply={(level, origin, display) => {
              run('Regression options', composeCommands(setRegressionTest(analysis.id, { origin }, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={() => setOptionsOpen(false)}
          />
        )
      }
    />
  );
}
