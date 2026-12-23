import { useMemo } from 'react';
import { nestedRequest } from '../../../model/inference/nested/nested';
import { readNestedReply } from '../../../model/inference/nested/nestedReply';
import { nestedInterpretation, nestedNotes, nestedSheet, nestedSummary } from '../../../model/inference/nested/nestedText';
import { nestedRScript } from '../../../model/inference/nested/nestedScript';
import { twoWayInput, twoWayTestOf } from '../../../model/inference/twoway/twoway';
import { summarised } from '../../../model/inference/summary/summary';
import { withSoftware } from '../../../model/inference/rReply';
import { displayPatch } from '../../../model/inference/display';
import { composeCommands, patchAnalysis, setTwoWayTest } from '../../../state/commands';
import { useContentOut, type ContentOut } from '../useContentOut';
import { TwoWayOptionsDialog } from '../TwoWayOptionsDialog';
import { GoneNotice } from '../GoneNotice';
import { useAnalysisBase, blockedMessage } from '../useAnalysisBase';
import { useStoredRun } from '../useStoredRun';
import { RAnalysisView, type RContent } from '../RAnalysisView';

/**
 * The nested-replicates model of a grouped table (a choice of the two-way ANOVA's Options): the categories are experiments, the series groups, and the values
 * of a cell the wells of one plate. Calculated by R like the other analyses, run again whenever its table or options change; the tabs and the commands are
 * the shared RAnalysisView. Nothing of a run is stored in the project.
 */
export function NestedView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? twoWayTestOf(analysis) : null;

  const input = useMemo(() => (table ? twoWayInput(table) : null), [table]);
  const request = useMemo(() => (configured && input && analysis ? nestedRequest(analysis.level, input) : null), [configured, analysis?.level, input]);
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readNestedReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries([...(input?.cells ?? []).map((c) => [c.id, c.label]), ...(input?.rows ?? []).map((x) => [x.id, x.label]), ...(input?.columns ?? []).map((x) => [x.id, x.label])]), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table) return null;
    const reply = read.reply;
    const rInput = request ? nestedRScript(request, labels, table.name) : '';
    return {
      sheet: nestedSheet(reply, labels, convention, precision),
      ...summarised(nestedInterpretation(reply, labels, 'Nested replicates', precision), nestedSummary(reply, labels, precision)),
      rInput,
      rOutput: withSoftware(reply.results[0]?.output ?? '', reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not run the analysis. The notes below say why.' : undefined,
      notes: nestedNotes(reply.results[0], input ?? { notes: [] }, labels),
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
