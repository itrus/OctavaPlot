import { correlationSummary } from '../../model/inference/summary/modelsSummary';
import { summarised } from '../../model/inference/summary/summary';
import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { useMemo } from 'react';
import { correlationInput, correlationRequest, correlationTestOf } from '../../model/inference/correlation';
import { readCorrelationReply } from '../../model/inference/correlationReply';
import { correlationFootnote, correlationInterpretation, correlationNotes, correlationSheet, type CorrelationLeft } from '../../model/inference/correlationText';
import { correlationRScript } from '../../model/inference/rScript';
import { composeCommands, patchAnalysis, setCorrelationTest } from '../../state/commands';
import { displayPatch } from '../../model/inference/display';
import { CorrelationOptionsDialog } from './CorrelationOptionsDialog';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useStoredRun } from './useStoredRun';
import { RAnalysisView, type RContent } from './RAnalysisView';

/**
 * A correlation of the X column of an XY table with each Y series, calculated by R like the other analyses: whenever its table
 * or its options change, it is run again and the results follow. The options are asked for in a window before the first run;
 * Options… (at the top, and in the Analyze menu) opens it again. The tabs and the commands are the shared RAnalysisView.
 * Nothing of a run is stored in the project.
 */
export function CorrelationView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, normality, lognormality, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? correlationTestOf(analysis) : null;

  const input = useMemo(() => (table ? correlationInput(table, test?.pairs) : null), [table, test?.pairs]);
  const request = useMemo(
    // The options are compared by value: correlationTestOf makes a new object at each render.
    () => (configured && test && input && analysis ? correlationRequest(test, analysis.level, input) : null),
    [configured, test?.method, test?.sides, test?.adjust, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readCorrelationReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries([...(input?.series ?? []), ...(input?.variables ?? [])].map((s) => [s.id, s.label])), [input]);
  const left = useMemo<CorrelationLeft>(() => Object.fromEntries((input?.series ?? []).map((s) => [s.id, s])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !input) return null;
    const reply = read.reply;
    const rInput = request && table ? correlationRScript(request, labels, table.name, input.xLabel) : '';
    return {
      sheet: correlationSheet(reply, labels, left, convention, precision, input.variables),
      ...summarised(correlationInterpretation(reply, labels, input.xLabel, input.pooled, precision, input.averaged), correlationSummary(reply, labels, input.xLabel, precision)),
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not correlate any series or pair. The notes below say why.' : undefined,
      notes: [
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Series', text: `Not tested: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no ${input.design === 'matrix' ? 'values' : 'pair of X and Y values'}.` }] : []),
        ...reply.results.flatMap((g) => correlationNotes(g, labels).map((text) => ({ id: g.id, label: g.a !== undefined && g.b !== undefined ? `${labels[g.a] ?? g.a} vs ${labels[g.b] ?? g.b}` : labels[g.id] ?? g.id, text }))),
      ],
      footnote: correlationFootnote(reply.options.method, reply.options.design),
    };
  }, [read, labels, left, convention, precision, request, table, input]);

  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content);
  if (onContent) return null;
  if (!analysis || !test) return <div className="empty">This analysis no longer exists.</div>;
  if (!table || !input) return <div className="empty">The table of this correlation is gone.</div>;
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
          <CorrelationOptionsDialog
            test={test}
            tableKind={table.kind}
            level={analysis.level}
            display={{ normality, lognormality, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display) => {
              run('Test options', composeCommands(setCorrelationTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}
