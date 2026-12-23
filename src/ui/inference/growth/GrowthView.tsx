import { useMemo, useState } from 'react';
import { growthInput, growthRequest } from '../../../model/inference/growth/growth';
import { readGrowthReply } from '../../../model/inference/growth/growthReply';
import { growthInterpretation, growthNotes, growthSheet, growthTables } from '../../../model/inference/growth/growthText';
import { growthRScript } from '../../../model/inference/growth/growthScript';
import { regressionTestOf } from '../../../model/inference/regression';
import { withSoftware } from '../../../model/inference/rReply';
import { displayPatch, lognormalityOf, normalityOf } from '../../../model/inference/display';
import { composeCommands, patchAnalysis, setRegressionTest } from '../../../state/commands';
import { useContentOut, type ContentOut } from '../useContentOut';
import { RegressionOptionsDialog } from '../RegressionOptionsDialog';
import { GoneNotice } from '../GoneNotice';
import { useAnalysisBase, blockedMessage } from '../useAnalysisBase';
import { useStoredRun } from '../useStoredRun';
import { RAnalysisView, type RContent } from '../RAnalysisView';

/**
 * Growth curves with random slopes (a choice of the linear regression's Options): an XY table whose X is the time, every Y series a group and every replicate
 * column a subject, analysed by a mixed-effects model (lme4) in R like the other analyses, run again whenever its table or options change; the tabs and the
 * commands are the shared RAnalysisView. Nothing of a run is stored in the project.
 */
export function GrowthView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, convention, precision } = useAnalysisBase(analysisId);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const test = analysis ? regressionTestOf(analysis) : null;

  const input = useMemo(() => (table ? growthInput(table) : null), [table]);
  const random = test?.growth?.random;
  const request = useMemo(
    // The options are compared by value: regressionTestOf makes a new object at each render.
    () => (test && input && analysis ? growthRequest(test, analysis.level, input) : null),
    [random, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readGrowthReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.groups ?? []).map((g) => [g.id, g.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table || !input) return null;
    const reply = read.reply;
    const rInput = request ? growthRScript(request, labels, table.name) : '';
    return {
      sheet: growthSheet(reply, labels, convention, precision),
      interpretation: growthInterpretation(reply, labels, 'Growth curves', precision),
      tables: growthTables(reply, labels, precision),
      rInput,
      rOutput: withSoftware(reply.results[0]?.output ?? '', reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not fit the growth model. The notes below say why.' : undefined,
      notes: [
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Series', text: `Not used: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no pair of time and value.` }] : []),
        ...growthNotes(reply.results[0], labels),
      ],
    };
  }, [read, labels, convention, precision, request, table, input]);

  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content, r.status === 'running');
  if (onContent) return null;
  if (!analysis || !test) return <GoneNotice what="analysis" />;
  if (!table || !input) return <GoneNotice what="table" xy />;
  const openOptions = () => setOptionsOpen(true);

  return (
    <RAnalysisView
      name={analysis.name}
      blocked={blockedMessage(input.refusal, true, openOptions)}
      run={r}
      readError={read && !read.ok ? read.error : undefined}
      content={content}
      onOptions={openOptions}
      dialog={
        optionsOpen && (
          <RegressionOptionsDialog
            level={analysis.level}
            test={test}
            tableName={table.name}
            display={{ normality: normalityOf(analysis), lognormality: lognormalityOf(analysis), stars: convention, precision }}
            onApply={(level, next, display) => {
              run('Regression options', composeCommands(setRegressionTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={() => setOptionsOpen(false)}
          />
        )
      }
    />
  );
}
