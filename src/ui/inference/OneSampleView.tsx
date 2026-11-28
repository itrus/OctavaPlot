import { useMemo, useState } from 'react';
import { analysesOf } from '../../model/project/analysis';
import { oneSampleInput, oneSampleRequest, oneSampleTestOf } from '../../model/inference/oneSample';
import { readOneSampleReply } from '../../model/inference/oneSampleReply';
import { interpretation, notesOf, oneSampleSheet } from '../../model/inference/oneSampleText';
import { oneSampleRScript } from '../../model/inference/rScript';
import { useCommands, useHistory, useNavigation, usePreferences, useProject } from '../../state/AppContext';
import { composeCommands, patchAnalysis, setOneSampleTest } from '../../state/commands';
import { displayPatch, normalityOf, precisionOf, starsOf } from '../../model/inference/display';
import { OneSampleOptionsDialog } from './OneSampleOptionsDialog';
import { useRRun } from './useRRun';
import { RAnalysisView, type RContent } from './RAnalysisView';

/**
 * A one-sample test, calculated by R like the other analyses are calculated here: whenever its table or its options
 * change, it is run again and the results follow. The options are asked for in a window before the first run; Options…
 * (at the top, and in the Analyze menu) opens it again. The tabs and the commands are the shared RAnalysisView. Nothing
 * of a run is stored in the project.
 */
export function OneSampleView({ analysisId }: { analysisId: string }) {
  const { project } = useProject();
  const { run } = useCommands();
  const { undo } = useHistory();
  const { setView } = useNavigation();
  const { settings } = usePreferences();
  const analysis = analysesOf(project).find((a) => a.id === analysisId);
  const table = analysis ? project.dataTables.find((t) => t.id === analysis.dataTableId) : undefined;
  const configured = analysis?.test !== undefined;
  const [optionsOpen, setOptionsOpen] = useState(!configured);
  const test = analysis ? oneSampleTestOf(analysis) : null;
  const normality = analysis ? normalityOf(analysis) : false;
  const convention = analysis ? starsOf(analysis, settings) : 'three';
  const precision = analysis ? precisionOf(analysis, settings) : settings.statsPrecision;

  const input = useMemo(() => (table ? oneSampleInput(table) : null), [table]);
  // The options are compared by value: oneSampleTestOf makes a new object at each render.
  const request = useMemo(
    () => (configured && test && input && !input.refusal && analysis ? oneSampleRequest(test, analysis.level, input, normality) : null),
    [configured, test?.procedure, test?.mu, test?.sides, test?.adjust, analysis?.level, normality, input],
  );
  const r = useRRun(request);
  const shown = r.status === 'done' ? r.reply : r.status === 'running' ? r.previous : undefined;
  const read = useMemo(() => (shown === undefined ? null : readOneSampleReply(shown)), [shown]);
  const labels = useMemo(() => Object.fromEntries((input?.columns ?? []).map((c) => [c.id, c.label])), [input]);
  const counts = useMemo(() => Object.fromEntries((input?.columns ?? []).map((c) => [c.id, { missing: c.missing, excluded: c.excluded }])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok) return null;
    const reply = read.reply;
    return {
      sheet: oneSampleSheet(reply, labels, counts, convention, precision),
      interpretation: interpretation(reply, labels, precision),
      rInput: request && table ? oneSampleRScript(request, labels, table.name) : '',
      rOutput: reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'),
      banner: reply.status === 'failed' ? 'R could not test any column. The notes below say why.' : undefined,
      notes: reply.results.flatMap((g) => notesOf(g).map((text) => ({ id: g.id, label: labels[g.id] ?? g.id, text }))),
    };
  }, [read, labels, counts, convention, precision, request, table]);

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
          <OneSampleOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display) => {
              run('Test options', composeCommands(setOneSampleTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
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
