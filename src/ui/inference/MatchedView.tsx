import { cochranSummary, mcnemarSummary } from '../../model/inference/summary/countsSummary';
import { summarised } from '../../model/inference/summary/summary';
import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { useMemo } from 'react';
import { matchedInput, matchedRequest, matchedTestOf } from '../../model/inference/matched';
import { readCochranReply, readMcNemarReply } from '../../model/inference/matchedReply';
import { cochranInterpretation, cochranSheet, matchedNotes, mcnemarInterpretation, mcnemarSheet } from '../../model/inference/matchedText';
import { matchedRScript } from '../../model/inference/rScript';
import { composeCommands, patchAnalysis, setMatchedTest } from '../../state/commands';
import { displayPatch } from '../../model/inference/display';
import { MatchedOptionsDialog } from './MatchedOptionsDialog';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useStoredRun } from './useStoredRun';
import { RAnalysisView, type RContent } from './RAnalysisView';

/**
 * Matched binary outcomes of a column table of 0 and 1, calculated by R like the other analyses: McNemar's test of the first two
 * columns or Cochran's Q test of every column. Whenever its table or its options change, it is run again and the results follow.
 * The options are asked for in a window before the first run; Options… (at the top, and in the Analyze menu) opens it again. The
 * tabs and the commands are the shared RAnalysisView. Nothing of a run is stored in the project.
 */
export function MatchedView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, normality, lognormality, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? matchedTestOf(analysis) : null;

  const input = useMemo(() => (table && test ? matchedInput(table, test) : null), [table, test?.procedure]);
  const request = useMemo(
    // The options are compared by value: matchedTestOf makes a new object at each render.
    () => (configured && test && input && analysis ? matchedRequest(test, analysis.level, input) : null),
    [configured, test?.procedure, test?.test, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const procedure = test?.procedure;
  const read = useMemo(() => (r.shown === undefined ? null : procedure === 'cochran_q' ? readCochranReply(r.shown) : readMcNemarReply(r.shown)), [r.shown, procedure]);
  const labels = useMemo(() => input?.labels ?? Object.fromEntries((input?.conditions ?? []).map((c) => [c.id, c.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table) return null;
    const reply = read.reply;
    const rInput = request ? matchedRScript(request, labels, table.name) : '';
    if (reply.procedure === 'cochran_q') {
      return {
        sheet: cochranSheet(reply, labels, convention, precision),
        ...summarised(cochranInterpretation(reply, labels, "Cochran's Q test", precision), cochranSummary(reply, labels, precision)),
        rInput,
        rOutput: withSoftware(reply.results[0]?.output ?? '', reply.provenance, rInput),
        banner: reply.status === 'failed' ? "R could not run Cochran's Q test. The notes below say why." : undefined,
        notes: matchedNotes(reply.results[0], input ?? { notes: [] }, labels),
      };
    }
    return {
      sheet: mcnemarSheet(reply, labels, convention, precision),
      ...summarised(mcnemarInterpretation(reply, labels, "McNemar's test", precision, input?.pairs !== undefined), mcnemarSummary(reply, labels, precision)),
      rInput,
      rOutput: withSoftware(reply.results[0]?.output ?? '', reply.provenance, rInput),
      banner: reply.status === 'failed' ? "R could not run McNemar's test. The notes below say why." : undefined,
      notes: matchedNotes(reply.results[0], input ?? { notes: [] }, labels),
    };
  }, [read, labels, convention, precision, request, table, input]);

  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content);
  if (onContent) return null;
  if (!analysis || !test) return <div className="empty">This analysis no longer exists.</div>;
  if (!table || !input) return <div className="empty">The table of this analysis is gone.</div>;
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
          <MatchedOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality, lognormality, stars: convention, precision }}
            tableName={table.name}
            tableKind={table.kind}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setMatchedTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}
