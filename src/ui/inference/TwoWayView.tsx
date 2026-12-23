import { twoWaySummary } from '../../model/inference/summary/modelsSummary';
import { summarised } from '../../model/inference/summary/summary';
import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { useMemo } from 'react';
import { twoWayInput, twoWayRequest, twoWayTestOf } from '../../model/inference/twoway/twoway';
import { readTwoWayReply } from '../../model/inference/twoway/twowayReply';
import { twoWayInterpretation, twoWayNotes, twoWaySheet } from '../../model/inference/twoway/twowayText';
import { twoWayRScript } from '../../model/inference/rScript';
import { composeCommands, patchAnalysis, setTwoWayTest } from '../../state/commands';
import { displayPatch } from '../../model/inference/display';
import { TwoWayOptionsDialog } from './TwoWayOptionsDialog';
import { GoneNotice } from './GoneNotice';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useStoredRun } from './useStoredRun';
import { RAnalysisView, type RContent } from './RAnalysisView';
import { NestedView } from './nested/NestedView';

/**
 * The two-way ANOVA of a grouped table, calculated by R like the other analyses: the effects of the categories and of the series and their interaction,
 * the assumptions and the comparisons afterwards. Whenever its table or its options change, it is run again and the results follow. The options are asked
 * for in a window before the first run; Options… opens it again. The tabs and the commands are the shared RAnalysisView. Nothing of a run is stored in
 * the project.
 */
export function TwoWayView(props: { analysisId: string; onContent?: ContentOut }) {
  // Nested replicates (a choice in Options) have a view of their own, with another reply.
  const { analysis } = useAnalysisBase(props.analysisId);
  return analysis?.twoWay?.nested === true ? <NestedView {...props} /> : <ClassicTwoWayView {...props} />;
}

function ClassicTwoWayView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? twoWayTestOf(analysis) : null;

  const input = useMemo(() => (table ? twoWayInput(table, test?.repeated ?? false, test?.keepMissing === true) : null), [table, test?.repeated, test?.keepMissing]);
  const request = useMemo(
    // The options are compared by value: twoWayTestOf makes a new object at each render.
    () => (configured && test && input && analysis ? twoWayRequest(test, analysis.level, input) : null),
    [configured, test?.ssType, test?.postHoc, test?.repeated, test?.keepMissing, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readTwoWayReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries([...(input?.cells ?? []).map((c) => [c.id, c.label]), ...(input?.rows ?? []).map((x) => [x.id, x.label]), ...(input?.columns ?? []).map((x) => [x.id, x.label])]), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table) return null;
    const reply = read.reply;
    const rInput = request ? twoWayRScript(request, labels, table.name) : '';
    return {
      sheet: twoWaySheet(reply, labels, convention, precision),
      ...summarised(twoWayInterpretation(reply, labels, 'Two-way ANOVA', precision), twoWaySummary(reply, labels)),
      rInput,
      rOutput: withSoftware(reply.results[0]?.output ?? '', reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not run the analysis. The notes below say why.' : undefined,
      notes: twoWayNotes(reply.results[0], input ?? { notes: [] }),
    };
  }, [read, labels, convention, precision, request, table, input]);

  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content, r.status === 'running');
  if (onContent) return null;
  if (!analysis || !test) return <GoneNotice what="analysis" />;
  if (!table || !input) return <GoneNotice what="table" />;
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
          <TwoWayOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality: false, lognormality: false, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setTwoWayTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}
