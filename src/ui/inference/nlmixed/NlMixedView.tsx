import { useMemo } from 'react';
import { nonlinearInput, nonlinearTestOf } from '../../../model/inference/nonlinear/nonlinear';
import { nlMixedRequest } from '../../../model/inference/nlmixed/nlmixed';
import { readNlMixedReply } from '../../../model/inference/nlmixed/nlmixedReply';
import { nlMixedInterpretation, nlMixedNotes, nlMixedSheet, nlMixedTables } from '../../../model/inference/nlmixed/nlmixedText';
import { nlMixedRScript } from '../../../model/inference/nlmixed/nlmixedScript';
import { withSoftware } from '../../../model/inference/rReply';
import { displayPatch } from '../../../model/inference/display';
import { composeCommands, patchAnalysis, setNonlinearTest } from '../../../state/commands';
import { useContentOut, type ContentOut } from '../useContentOut';
import { NonlinearOptionsDialog } from '../NonlinearOptionsDialog';
import { GoneNotice } from '../GoneNotice';
import { useAnalysisBase, blockedMessage } from '../useAnalysisBase';
import { useStoredRun } from '../useStoredRun';
import { RAnalysisView, type RContent } from '../RAnalysisView';

/**
 * The nonlinear mixed-effects model of an XY table (a choice of the nonlinear regression's Options): every Y series is a subject with the same curve, and the
 * parameters chosen as random vary between subjects (nlme). Calculated by R like the other analyses, run again whenever its table or options change; the tabs
 * and the commands are the shared RAnalysisView. Nothing of a run is stored in the project.
 */
export function NlMixedView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? nonlinearTestOf(analysis) : null;

  const input = useMemo(() => (table ? nonlinearInput(table) : null), [table]);
  const randomKey = JSON.stringify(test?.mixed?.random);
  const request = useMemo(
    () => (configured && test && input && analysis ? nlMixedRequest(test, analysis.level, input) : null),
    // The options are compared by value: nonlinearTestOf makes a new object at each render.
    [configured, test?.model, test?.xScale, test?.logX, randomKey, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readNlMixedReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.series ?? []).map((s) => [s.id, s.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table) return null;
    const reply = read.reply;
    const rInput = request ? nlMixedRScript(request, labels, table.name) : '';
    return {
      sheet: nlMixedSheet(reply, convention, precision),
      interpretation: nlMixedInterpretation(reply, labels, 'Nonlinear mixed-effects model', precision),
      tables: nlMixedTables(reply, labels, precision),
      rInput,
      rOutput: withSoftware(reply.results[0]?.output ?? '', reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not fit the mixed-effects model. The notes below say why.' : undefined,
      notes: nlMixedNotes(reply.results[0]),
    };
  }, [read, labels, convention, precision, request, table]);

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
      dialog={
        optionsOpen && (
          <NonlinearOptionsDialog
            test={test}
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
