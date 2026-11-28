import { useMemo, useState } from 'react';
import { analysesOf } from '../../model/project/analysis';
import { twoGroupComparisons, twoGroupHeading, twoGroupInput, twoGroupRequest, twoGroupTestOf } from '../../model/inference/twoGroup';
import { readTwoGroupReply } from '../../model/inference/twoGroupReply';
import { twoGroupInterpretation, twoGroupNotes, twoGroupSheet, type TwoGroupLeft } from '../../model/inference/twoGroupText';
import { twoGroupRScript } from '../../model/inference/rScript';
import { useCommands, useHistory, useNavigation, usePreferences, useProject } from '../../state/AppContext';
import { composeCommands, patchAnalysis, setTwoGroupTest } from '../../state/commands';
import { displayPatch, normalityOf, precisionOf, starsOf } from '../../model/inference/display';
import { TwoGroupOptionsDialog } from './TwoGroupOptionsDialog';
import { useRRun } from './useRRun';
import { RAnalysisView, type RContent } from './RAnalysisView';

/**
 * A test of two groups, calculated by R like the other analyses: whenever its table or its options change, it is run again
 * and the results follow. The options are asked for in a window before the first run; Options… (at the top, and in the
 * Analyze menu) opens it again. The tabs and the commands are the shared RAnalysisView. Nothing of a run is stored in the project.
 */
export function TwoGroupView({ analysisId }: { analysisId: string }) {
  const { project } = useProject();
  const { run } = useCommands();
  const { undo } = useHistory();
  const { setView } = useNavigation();
  const { settings } = usePreferences();
  const analysis = analysesOf(project).find((a) => a.id === analysisId);
  const table = analysis ? project.dataTables.find((t) => t.id === analysis.dataTableId) : undefined;
  const configured = analysis?.twoGroup !== undefined;
  const [optionsOpen, setOptionsOpen] = useState(!configured);
  const test = analysis ? twoGroupTestOf(analysis) : null;
  const normality = analysis ? normalityOf(analysis) : false;
  const convention = analysis ? starsOf(analysis, settings) : 'three';
  const precision = analysis ? precisionOf(analysis, settings) : settings.statsPrecision;

  const input = useMemo(() => (table ? twoGroupInput(table) : null), [table]);
  // The options are compared by value: twoGroupTestOf makes a new object at each render.
  const comparisons = useMemo(
    () => (input && !input.refusal && test ? twoGroupComparisons(input, test) : []),
    [input, test?.paired, test?.comparisons],
  );
  const request = useMemo(
    () => (configured && test && analysis ? twoGroupRequest(test, analysis.level, comparisons, normality) : null),
    [configured, test?.procedure, test?.paired, test?.variances, test?.hedges, test?.sides, test?.adjust, analysis?.level, normality, comparisons],
  );
  const r = useRRun(request);
  const shown = r.status === 'done' ? r.reply : r.status === 'running' ? r.previous : undefined;
  const read = useMemo(() => (shown === undefined ? null : readTwoGroupReply(shown)), [shown]);
  const labels = useMemo(() => Object.fromEntries((input?.columns ?? []).map((c) => [c.id, c.label])), [input]);
  const left = useMemo<TwoGroupLeft>(() => Object.fromEntries(comparisons.map((c) => [c.id, c])), [comparisons]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !test) return null;
    const reply = read.reply;
    return {
      sheet: twoGroupSheet(reply, labels, left, convention, precision),
      interpretation: twoGroupInterpretation(reply, labels, twoGroupHeading({ procedure: reply.procedure, paired: reply.options.paired, variances: reply.options.variances }), test.comparisons, precision),
      rInput: request && table ? twoGroupRScript(request, labels, table.name) : '',
      rOutput: reply.results.map((g) => `# ${labels[g.a.id] ?? g.a.id} vs ${labels[g.b.id] ?? g.b.id}\n${g.output.trim()}`).join('\n\n'),
      banner: reply.status === 'failed' ? 'R could not test any comparison. The notes below say why.' : undefined,
      notes: reply.results.flatMap((g) => twoGroupNotes(g).map((text) => ({ id: g.id, label: `${labels[g.a.id] ?? g.a.id} vs ${labels[g.b.id] ?? g.b.id}`, text }))),
    };
  }, [read, labels, left, convention, precision, request, table, test?.comparisons]);

  if (!analysis || !test) return <div className="empty">This analysis no longer exists.</div>;
  if (!table || !input) return <div className="empty">The table of this test is gone.</div>;
  const openOptions = () => setOptionsOpen(true);

  return (
    <RAnalysisView
      name={analysis.name}
      className="one-sample-view"
      blocked={
        input.refusal ? (
          <div className="field-error test-message">{input.refusal}</div>
        ) : !configured ? (
          <div className="test-message">
            <p>Choose the options, and the test runs in R.</p>
            <button onClick={openOptions}>Options…</button>
          </div>
        ) : undefined
      }
      run={r}
      readError={read && !read.ok ? read.error : undefined}
      content={content}
      onOptions={openOptions}
      dialog={
        optionsOpen && (
          <TwoGroupOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display) => {
              run('Test options', composeCommands(setTwoGroupTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={() => {
              setOptionsOpen(false);
              // Cancelled before the options were ever chosen: the analysis was just made and has nothing in it, so it is taken back (no empty page is left) and the table is shown again.
              if (!configured) {
                undo();
                setView({ kind: 'table', id: table.id });
              }
            }}
          />
        )
      }
    />
  );
}
