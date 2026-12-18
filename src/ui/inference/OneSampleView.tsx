import { oneSampleSummary } from '../../model/inference/summary/groupsSummary';
import { summarised } from '../../model/inference/summary/summary';
import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { useMemo } from 'react';
import { oneSampleInput, oneSampleRequest, oneSampleTestOf } from '../../model/inference/oneSample';
import { readOneSampleReply } from '../../model/inference/oneSampleReply';
import { interpretation, notesOf, oneSampleSheet } from '../../model/inference/oneSampleText';
import { estimationNotes, estimationOutput, withEstimation } from '../../model/inference/estimation/estimationText';
import { seedOf, withRanks, type EstimationData } from '../../model/inference/estimation/estimationReply';
import { estimationRScript, oneSampleRScript } from '../../model/inference/rScript';
import { composeCommands, patchAnalysis, setOneSampleTest } from '../../state/commands';
import { displayPatch } from '../../model/inference/display';
import { OneSampleOptionsDialog } from './OneSampleOptionsDialog';
import { useAnalysisSeed } from './SeedField';
import { GoneNotice } from './GoneNotice';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useStoredRun } from './useStoredRun';
import { RAnalysisView, type RContent } from './RAnalysisView';

/**
 * A one-sample test, calculated by R like the other analyses are calculated here: whenever its table or its options
 * change, it is run again and the results follow. The options are asked for in a window before the first run; Options…
 * (at the top, and in the Analyze menu) opens it again. The tabs and the commands are the shared RAnalysisView. Nothing
 * of a run is stored in the project.
 */
export function OneSampleView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, normality, lognormality, convention, precision } = useAnalysisBase(analysisId);
  const [seed, chooseOwnSeed] = useAnalysisSeed(analysisId, settings.estimationSeed);
  const test = analysis ? oneSampleTestOf(analysis) : null;

  const input = useMemo(() => (table ? oneSampleInput(table) : null), [table]);
  // The options are compared by value: oneSampleTestOf makes a new object at each render.
  const request = useMemo(
    () => (configured && test && input && !input.refusal && analysis ? oneSampleRequest(test, analysis.level, input, normality, lognormality, table?.kind === 'column' && test.estimation !== false && test.procedure !== 'sign_test' ? seed : null) : null),
    [configured, test?.procedure, test?.mu, test?.sides, test?.adjust, test?.estimation, seed, analysis?.level, normality, lognormality, input, table?.kind],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readOneSampleReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.columns ?? []).map((c) => [c.id, c.label])), [input]);
  const counts = useMemo(() => Object.fromEntries((input?.columns ?? []).map((c) => [c.id, { missing: c.missing, excluded: c.excluded }])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok) return null;
    const reply = read.reply;
    const est = reply.results.flatMap((g) => (g.estimation ? [g.estimation] : []));
    const data: EstimationData | undefined = est.length > 0 && input ? { groups: input.columns.filter((c) => est.some((e) => e.group.id === c.id)).map((c) => ({ id: c.id, label: c.label, values: c.values })), results: est, reference: reply.options.mu } : undefined;
    const testScript = request && table ? oneSampleRScript(request, labels, table.name) : '';
    const rInput = data && table ? `${testScript}\n${estimationRScript(data.groups, reply.options.level, labels, table.name, reply.options.mu, false, seedOf(est), est.find((g) => g.ranked)?.ranked)}` : testScript;
    return {
      sheet: oneSampleSheet(reply, labels, counts, convention, precision),
      ...summarised(withEstimation(interpretation(reply, labels, precision), est, labels, precision), oneSampleSummary(reply, labels, counts, precision)),
      estimation: data && withRanks(data),
      rInput,
      rOutput: withSoftware([reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), estimationOutput(est, labels)].filter((x) => x !== '').join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not test any column. The notes below say why.' : undefined,
      notes: [...estimationNotes(est, labels).map((n) => ({ ...n, id: `estimation:${n.id}` })), ...reply.results.flatMap((g) => notesOf(g).map((text) => ({ id: g.id, label: labels[g.id] ?? g.id, text })))],
    };
  }, [read, labels, counts, convention, precision, request, table, input]);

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
          <OneSampleOptionsDialog
            grouped={table.kind === 'grouped'}
            test={test}
            level={analysis.level}
            seed={seed}
            globalSeed={settings.estimationSeed}
            display={{ normality, lognormality, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display, chosenSeed) => {
              chooseOwnSeed(chosenSeed);
              run('Test options', composeCommands(setOneSampleTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}
