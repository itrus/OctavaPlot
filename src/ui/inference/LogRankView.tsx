import { logRankSummary } from '../../model/inference/summary/modelsSummary';
import { summarised } from '../../model/inference/summary/summary';
import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { useMemo } from 'react';
import { LOGRANK_TEST_NAME, logRankInput, logRankRequest, logRankTestOf } from '../../model/inference/survival/logrank';
import { readLogRankReply } from '../../model/inference/survival/logrankReply';
import { logRankInterpretation, logRankNotes, logRankSheet } from '../../model/inference/survival/logrankText';
import { atRiskSheet } from '../../model/inference/survival/atRisk';
import { logRankRScript } from '../../model/inference/rScript';
import { composeCommands, patchAnalysis, setLogRankTest } from '../../state/commands';
import { displayPatch } from '../../model/inference/display';
import { LogRankOptionsDialog } from './LogRankOptionsDialog';
import { GoneNotice } from './GoneNotice';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useStoredRun } from './useStoredRun';
import { RAnalysisView, type RContent } from './RAnalysisView';

/**
 * The log-rank test of a survival table, calculated by R like the other analyses (survival::survdiff): the groups' survival curves compared, the
 * events and median survival of each group, the hazard ratio of two groups or every pair of three or more. Whenever its table or its options
 * change, it is run again and the results follow. The options are asked for in a window before the first run; Options… opens it again. The
 * tabs and the commands are the shared RAnalysisView. Nothing of a run is stored in the project.
 */
export function LogRankView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? logRankTestOf(analysis) : null;

  const input = useMemo(() => (table ? logRankInput(table) : null), [table]);
  const request = useMemo(
    // The options are compared by value: logRankTestOf makes a new object at each render.
    () => (configured && test && input && analysis ? logRankRequest(test, analysis.level, input) : null),
    [configured, test?.weights, test?.rmstTau, test?.reference, test?.parametric, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readLogRankReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.groups ?? []).map((g) => [g.id, g.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table) return null;
    const reply = read.reply;
    const rInput = request ? logRankRScript(request, labels, table.name) : '';
    return {
      sheet: logRankSheet(reply, labels, convention, precision),
      risk: input ? atRiskSheet(input, test?.riskStep, precision) : undefined,
      ...summarised(logRankInterpretation(reply, labels, LOGRANK_TEST_NAME[reply.options.weights], precision), logRankSummary(reply, labels, precision)),
      rInput,
      rOutput: withSoftware(reply.results[0]?.output ?? '', reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not run the log-rank test. The notes below say why.' : undefined,
      notes: logRankNotes(reply.results[0], input ?? { notes: [] }),
    };
  }, [read, labels, convention, precision, request, table, input, test?.riskStep]);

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
          <LogRankOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality: false, lognormality: false, stars: convention, precision }}
            tableName={table.name}
            groups={input.groups.map((g) => ({ id: g.id, label: g.label }))}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setLogRankTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}
