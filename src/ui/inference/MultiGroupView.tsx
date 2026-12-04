import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { useMemo } from 'react';
import { multiGroupHeading, multiGroupInput, multiGroupRequest, multiGroupTestOf } from '../../model/inference/multiGroup';
import { readMultiGroupReply } from '../../model/inference/multiGroupReply';
import { multiGroupInterpretation, multiGroupNotes, multiGroupSheet, type MultiGroupLeft } from '../../model/inference/multiGroupText';
import { multiGroupRScript } from '../../model/inference/rScript';
import { composeCommands, patchAnalysis, setMultiGroupTest } from '../../state/commands';
import { displayPatch } from '../../model/inference/display';
import { MultiGroupOptionsDialog } from './MultiGroupOptionsDialog';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useStoredRun } from './useStoredRun';
import { RAnalysisView, type RContent } from './RAnalysisView';

/**
 * A test of three or more groups, calculated by R like the other analyses: whenever its table or its options change, it is run
 * again and the results follow. The options are asked for in a window before the first run; Options… (at the top, and in the
 * Analyze menu) opens it again. The tabs and the commands are the shared RAnalysisView. Nothing of a run is stored in the project.
 */
export function MultiGroupView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, normality, lognormality, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? multiGroupTestOf(analysis) : null;

  const input = useMemo(() => (table ? multiGroupInput(table) : null), [table]);
  const request = useMemo(
    () => (configured && test && input && analysis ? multiGroupRequest(test, analysis.level, input, normality, lognormality) : null),
    // The options are compared by value: multiGroupTestOf makes a new object at each render.
    [configured, test?.procedure, test?.variances, test?.postHoc, analysis?.level, normality, lognormality, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readMultiGroupReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.columns ?? []).map((c) => [c.id, c.label])), [input]);
  // The categories of a grouped table, by the ID of their family.
  const familyLabels = useMemo(() => Object.fromEntries((input?.families ?? []).map((f) => [f.id, f.label])), [input]);
  const left = useMemo<MultiGroupLeft>(() => Object.fromEntries((input?.columns ?? []).map((c) => [c.id, c])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok) return null;
    const reply = read.reply;
    const result = reply.results[0];
    const grouped = reply.results.length > 1 || input?.grouped === true;
    const rInput = request && table ? multiGroupRScript(request, labels, table.name, familyLabels) : '';
    return {
      sheet: multiGroupSheet(reply, labels, left, convention, precision, familyLabels),
      interpretation: multiGroupInterpretation(reply, labels, multiGroupHeading({ procedure: reply.procedure, variances: reply.options.variances }), precision, familyLabels),
      rInput,
      rOutput: withSoftware(grouped ? reply.results.map((g) => `# ${familyLabels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n') : (result?.output ?? ''), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not test these groups. The notes below say why.' : undefined,
      notes: [
        ...(input && input.skipped.length > 0 ? [{ id: 'skipped', label: 'Categories', text: `No test for ${input.skipped.join(', ')}: a category needs values in at least 2 series.` }] : []),
        ...reply.results.flatMap((g) => multiGroupNotes(g, labels, g === result ? input?.empty : []).map((text) => ({ id: g.id, label: familyLabels[g.id] ?? 'Groups', text }))),
      ],
    };
  }, [read, labels, left, familyLabels, convention, precision, request, table, input]);

  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content);
  if (onContent) return null;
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
            grouped={table.kind === 'grouped'}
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
