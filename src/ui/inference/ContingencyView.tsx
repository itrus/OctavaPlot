import { comparisonSummary, contingencySummary, tableSummary, trendSummary } from '../../model/inference/summary/countsSummary';
import { summarised } from '../../model/inference/summary/summary';
import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { useMemo } from 'react';
import { contingencyInput, contingencyRequest, contingencyTestOf, countTable } from '../../model/inference/contingency/contingency';
import { readComparisonReply, readContingencyReply, readTableReply, readTrendReply } from '../../model/inference/contingency/contingencyReply';
import { comparisonInterpretation, comparisonNotes, comparisonSheet } from '../../model/inference/contingency/contingencyComparisonText';
import { contingencyInterpretation, contingencyNotes, contingencySheet } from '../../model/inference/contingency/contingencyText';
import { tableInterpretation, tableNotes, tableSheet, trendInterpretation, trendNotes, trendSheet } from '../../model/inference/contingency/contingencyWholeText';
import { comparisonRScript, contingencyRScript, tableRScript, trendRScript } from '../../model/inference/rScript';
import { composeCommands, patchAnalysis, setContingencyTest } from '../../state/commands';
import { displayPatch } from '../../model/inference/display';
import { ContingencyOptionsDialog } from './ContingencyOptionsDialog';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useStoredRun } from './useStoredRun';
import { RAnalysisView, type RContent } from './RAnalysisView';

/**
 * The analysis of a contingency table, calculated by R like the other analyses: the response rate of each group, the first two
 * groups as a 2 × 2 table, the whole table, or the trend of the response over the groups. Whenever its table or its options
 * change, it is run again and the results follow. The options are asked for in a window before the first run; Options… (at the
 * top, and in the Analyze menu) opens it again. The tabs and the commands are the shared RAnalysisView. Nothing of a run is
 * stored in the project.
 */
export function ContingencyView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, normality, lognormality, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? contingencyTestOf(analysis) : null;

  const input = useMemo(() => (table && test ? contingencyInput(table, test) : null), [table, test?.response, test?.procedure]);
  const request = useMemo(
    // The options are compared by value: contingencyTestOf makes a new object at each render.
    () => (configured && test && input && analysis ? contingencyRequest(test, analysis.level, input) : null),
    [configured, test?.procedure, test?.interval, test?.comparison, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const procedure = test?.procedure;
  // The reply is read as the analysis of the settings now; a reply kept from another analysis (the settings changed and the new run has not answered yet) is an error of shape, not shown as results.
  const read = useMemo(() => {
    if (r.shown === undefined) return null;
    return procedure === 'two_by_two' ? readComparisonReply(r.shown) : procedure === 'table_test' ? readTableReply(r.shown) : procedure === 'proportion_trend' ? readTrendReply(r.shown) : readContingencyReply(r.shown);
  }, [r.shown, procedure]);
  const labels = useMemo(() => Object.fromEntries((input?.groups ?? []).map((g) => [g.id, g.label])), [input]);
  const outcomeTitles = useMemo(() => Object.fromEntries((input?.outcomes ?? []).map((o) => [o.id, o.title])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !input?.response || !table) return null;
    const response = input.response.title;
    const reply = read.reply;
    const script = (make: (req: NonNullable<typeof request>) => string) => (request ? make(request) : '');
    if (reply.procedure === 'two_by_two') {
      const rInput = script((q) => comparisonRScript(q, labels, table.name, response));
      return {
        sheet: comparisonSheet(reply, labels, response, convention, precision),
        ...summarised(comparisonInterpretation(reply, labels, response, 'Comparison', precision), comparisonSummary(reply, labels, response, precision)),
        rInput,
        rOutput: withSoftware(reply.results[0]?.output ?? '', reply.provenance, rInput),
        banner: reply.status === 'failed' ? 'R could not compare the two groups. The notes below say why.' : undefined,
        notes: comparisonNotes(reply.results[0], input),
      };
    }
    if (reply.procedure === 'table_test') {
      const rInput = script((q) => tableRScript(q, labels, outcomeTitles, table.name));
      return {
        sheet: tableSheet(reply, labels, outcomeTitles, countTable(input), convention, precision),
        ...summarised(tableInterpretation(reply, labels, 'Test of the table', precision, outcomeTitles), tableSummary(reply, labels, outcomeTitles, precision)),
        rInput,
        rOutput: withSoftware(reply.results[0]?.output ?? '', reply.provenance, rInput),
        banner: reply.status === 'failed' ? 'R could not test the table. The notes below say why.' : undefined,
        notes: tableNotes(reply.results[0], input, labels),
      };
    }
    if (reply.procedure === 'proportion_trend') {
      const rInput = script((q) => trendRScript(q, labels, table.name, response));
      return {
        sheet: trendSheet(reply, labels, response, convention, precision),
        ...summarised(trendInterpretation(reply, labels, response, 'Trend of the response', precision), trendSummary(reply, labels, response)),
        rInput,
        rOutput: withSoftware(reply.results[0]?.output ?? '', reply.provenance, rInput),
        banner: reply.status === 'failed' ? 'R could not test the trend. The notes below say why.' : undefined,
        notes: trendNotes(reply.results[0], input),
      };
    }
    const rInput = script((q) => contingencyRScript(q, labels, table.name, response));
    return {
      sheet: contingencySheet(reply, labels, response, precision),
      ...summarised(contingencyInterpretation(reply, labels, response, 'Response rate', precision), contingencySummary(reply, labels, response, precision)),
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not calculate any interval. The notes below say why.' : undefined,
      notes: contingencyNotes(reply, labels, input),
    };
  }, [read, labels, outcomeTitles, convention, precision, request, table, input]);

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
          <ContingencyOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality, lognormality, stars: convention, precision }}
            tableName={table.name}
            outcomes={input.outcomes}
            responseId={input.response?.id}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setContingencyTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}
