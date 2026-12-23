import { repeatedSummary } from '../../model/inference/summary/modelsSummary';
import { summarised } from '../../model/inference/summary/summary';
import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { useMemo } from 'react';
import { REPEATED_HEADING, repeatedInput, repeatedRequest, repeatedTestOf } from '../../model/inference/repeated/repeated';
import { readRepeatedReply } from '../../model/inference/repeated/repeatedReply';
import { repeatedInterpretation, repeatedNotes, repeatedSheet } from '../../model/inference/repeated/repeatedText';
import { repeatedRScript } from '../../model/inference/rScript';
import { mixedComparisonTables } from '../../model/inference/repeated/mixedComparison';
import { composeCommands, patchAnalysis, setRepeatedTest } from '../../state/commands';
import { displayPatch } from '../../model/inference/display';
import { RepeatedOptionsDialog } from './RepeatedOptionsDialog';
import { GoneNotice } from './GoneNotice';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useStoredRun } from './useStoredRun';
import { RAnalysisView, type RContent } from './RAnalysisView';

/**
 * A repeated-measures analysis of a column table (each column a condition, each row a subject), calculated by R like the other analyses: the one-way
 * repeated-measures ANOVA or the Friedman test, with every pair of conditions tested. Whenever its table or its options change, it is run again and the
 * results follow. The options are asked for in a window before the first run; Options… opens it again. The tabs and the commands are the shared
 * RAnalysisView. Nothing of a run is stored in the project.
 */
export function RepeatedView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? repeatedTestOf(analysis) : null;

  const input = useMemo(() => (table ? repeatedInput(table, test?.procedure) : null), [table, test?.procedure]);
  const request = useMemo(
    // The options are compared by value: repeatedTestOf makes a new object at each render.
    () => (configured && test && input && analysis ? repeatedRequest(test, analysis.level, input) : null),
    [configured, test?.procedure, test?.postHoc, test?.correlation, test?.family, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readRepeatedReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.conditions ?? []).map((c) => [c.id, c.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table) return null;
    const reply = read.reply;
    const rInput = request ? repeatedRScript(request, labels, table.name) : '';
    return {
      sheet: repeatedSheet(reply, labels, convention, precision),
      ...summarised(repeatedInterpretation(reply, labels, REPEATED_HEADING[reply.procedure], precision), repeatedSummary(reply, labels, precision)),
      tables: mixedComparisonTables(reply.results[0]?.model?.comparison, precision),
      rInput,
      rOutput: withSoftware(reply.results[0]?.output ?? '', reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not run the analysis. The notes below say why.' : undefined,
      notes: repeatedNotes(reply.results[0], input ?? { notes: [] }, labels),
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
          <RepeatedOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality: false, lognormality: false, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setRepeatedTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}
