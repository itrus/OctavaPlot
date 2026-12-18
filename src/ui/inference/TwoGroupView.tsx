import { twoGroupSummary } from '../../model/inference/summary/groupsSummary';
import { summarised } from '../../model/inference/summary/summary';
import { estimationNotes, estimationOutput, withEstimation } from '../../model/inference/estimation/estimationText';
import { seedOf, withRanks, type EstimationData } from '../../model/inference/estimation/estimationReply';
import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { useMemo } from 'react';
import { twoGroupComparisons, twoGroupHeading, twoGroupInput, twoGroupRequest, twoGroupTestOf } from '../../model/inference/twoGroup';
import { readTwoGroupReply } from '../../model/inference/twoGroupReply';
import { twoGroupInterpretation, twoGroupNotes, twoGroupSheet, type TwoGroupLeft } from '../../model/inference/twoGroupText';
import { estimationRScript, twoGroupRScript } from '../../model/inference/rScript';
import { composeCommands, patchAnalysis, setTwoGroupTest } from '../../state/commands';
import { displayPatch } from '../../model/inference/display';
import { TwoGroupOptionsDialog } from './TwoGroupOptionsDialog';
import { useAnalysisSeed } from './SeedField';
import { GoneNotice } from './GoneNotice';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useStoredRun } from './useStoredRun';
import { RAnalysisView, type RContent } from './RAnalysisView';

/**
 * A test of two groups, calculated by R like the other analyses: whenever its table or its options change, it is run again
 * and the results follow. The options are asked for in a window before the first run; Options… (at the top, and in the
 * Analyze menu) opens it again. The tabs and the commands are the shared RAnalysisView. Nothing of a run is stored in the project.
 */
export function TwoGroupView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, normality, lognormality, convention, precision } = useAnalysisBase(analysisId);
  const [seed, chooseOwnSeed] = useAnalysisSeed(analysisId, settings.estimationSeed);
  const test = analysis ? twoGroupTestOf(analysis) : null;

  const input = useMemo(() => (table ? twoGroupInput(table) : null), [table]);
  // The options are compared by value: twoGroupTestOf makes a new object at each render.
  const comparisons = useMemo(
    () => (input && !input.refusal && test ? twoGroupComparisons(input, test) : []),
    [input, test?.paired],
  );
  const request = useMemo(
    () => (configured && test && analysis ? twoGroupRequest(test, analysis.level, comparisons, normality, lognormality, table?.kind === 'column' && test.estimation !== false && test.procedure !== 'paired_sign_test' ? seed : null) : null),
    [configured, test?.procedure, test?.paired, test?.variances, test?.hedges, test?.sides, test?.adjust, analysis?.level, normality, lognormality, comparisons, table?.kind, test?.estimation, seed],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readTwoGroupReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.columns ?? []).map((c) => [c.id, c.label])), [input]);
  const left = useMemo<TwoGroupLeft>(() => Object.fromEntries(comparisons.map((c) => [c.id, c])), [comparisons]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !test) return null;
    const reply = read.reply;
    // Independent groups of a column table: the second against the first, the estimation plot.
    const est = reply.results.flatMap((g) => (g.estimation ? [g.estimation] : []));
    const pair = comparisons.length === 1 && est.length === 1 ? comparisons[0] : undefined;
    const data: EstimationData | undefined = pair ? { groups: [pair.a, pair.b].map((c) => ({ id: c.id, label: c.label, values: c.values })), results: est, ...(reply.options.paired ? { paired: true } : {}) } : undefined;
    const testScript = request && table ? twoGroupRScript(request, labels, table.name) : '';
    const rInput = data && table ? `${testScript}
${estimationRScript(data.groups, reply.options.level, labels, table.name, undefined, reply.options.paired, seedOf(est), est.find((g) => g.ranked)?.ranked)}` : testScript;
    const estimationOut = estimationOutput(est, labels);
    return {
      sheet: twoGroupSheet(reply, labels, left, convention, precision),
      ...summarised(withEstimation(twoGroupInterpretation(reply, labels, twoGroupHeading({ procedure: reply.procedure, paired: reply.options.paired, variances: reply.options.variances }), precision), est, labels, precision), twoGroupSummary(reply, labels, left, precision)),
      estimation: data && withRanks(data),
      rInput,
      rOutput: withSoftware([(reply.results.map((g) => `# ${labels[g.a.id] ?? g.a.id} vs ${labels[g.b.id] ?? g.b.id}\n${g.output.trim()}`).join('\n\n')), estimationOut].filter((t) => t !== '').join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not test any comparison. The notes below say why.' : undefined,
      notes: [
        ...estimationNotes(est, labels).map((n) => ({ ...n, id: `estimation:${n.id}` })),
        ...(input?.unusedNote ? [{ id: 'unused', label: table?.kind === 'grouped' ? 'Series' : 'Columns', text: input.unusedNote }] : []),
        ...reply.results.flatMap((g) => twoGroupNotes(g).map((text) => ({ id: g.id, label: `${labels[g.a.id] ?? g.a.id} vs ${labels[g.b.id] ?? g.b.id}`, text }))),
      ],
    };
  }, [read, labels, left, convention, precision, request, table, input]);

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
          <TwoGroupOptionsDialog
            grouped={table.kind === 'grouped'}
            test={test}
            level={analysis.level}
            seed={seed}
            globalSeed={settings.estimationSeed}
            display={{ normality, lognormality, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display, chosenSeed) => {
              chooseOwnSeed(chosenSeed);
              run('Test options', composeCommands(setTwoGroupTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}
