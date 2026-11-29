import { useMemo } from 'react';
import { multiGroupHeading, multiGroupInput, multiGroupRequest, multiGroupTestOf } from '../../model/inference/multiGroup';
import { readMultiGroupReply } from '../../model/inference/multiGroupReply';
import { multiGroupInterpretation, multiGroupNotes, multiGroupSheet, type MultiGroupLeft } from '../../model/inference/multiGroupText';
import { multiGroupRScript } from '../../model/inference/rScript';
import { composeCommands, patchAnalysis, setMultiGroupTest } from '../../state/commands';
import { displayPatch } from '../../model/inference/display';
import { MultiGroupOptionsDialog } from './MultiGroupOptionsDialog';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useRRun } from './useRRun';
import { RAnalysisView, type RContent } from './RAnalysisView';

/**
 * A test of three or more groups, calculated by R like the other analyses: whenever its table or its options change, it is run
 * again and the results follow. The options are asked for in a window before the first run; Options… (at the top, and in the
 * Analyze menu) opens it again. The tabs and the commands are the shared RAnalysisView. Nothing of a run is stored in the project.
 */
export function MultiGroupView({ analysisId }: { analysisId: string }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, normality, lognormality, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? multiGroupTestOf(analysis) : null;

  const input = useMemo(() => (table ? multiGroupInput(table) : null), [table]);
  const request = useMemo(
    () => (configured && test && input && analysis ? multiGroupRequest(test, analysis.level, input, normality, lognormality) : null),
    // The options are compared by value: multiGroupTestOf makes a new object at each render.
    [configured, test?.procedure, test?.variances, test?.postHoc, analysis?.level, normality, lognormality, input],
  );
  const r = useRRun(request);
  const read = useMemo(() => (r.shown === undefined ? null : readMultiGroupReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.columns ?? []).map((c) => [c.id, c.label])), [input]);
  const left = useMemo<MultiGroupLeft>(() => Object.fromEntries((input?.columns ?? []).map((c) => [c.id, c])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok) return null;
    const reply = read.reply;
    const result = reply.results[0];
    return {
      sheet: multiGroupSheet(reply, labels, left, convention, precision),
      interpretation: multiGroupInterpretation(reply, labels, multiGroupHeading({ procedure: reply.procedure, variances: reply.options.variances }), precision),
      rInput: request && table ? multiGroupRScript(request, labels, table.name) : '',
      rOutput: result?.output ?? '',
      banner: reply.status === 'failed' ? 'R could not test these groups. The notes below say why.' : undefined,
      notes: result ? multiGroupNotes(result, labels, input?.empty).map((text) => ({ id: result.id, label: 'Groups', text })) : [],
    };
  }, [read, labels, left, convention, precision, request, table, input]);

  if (!analysis || !test) return <div className="empty">This analysis no longer exists.</div>;
  if (!table || !input) return <div className="empty">The table of this test is gone.</div>;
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
          <MultiGroupOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality, lognormality, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display) => {
              run('Test options', composeCommands(setMultiGroupTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}
