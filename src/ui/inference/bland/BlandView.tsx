import { useMemo, useState } from 'react';
import { withSoftware } from '../../../model/inference/rReply';
import { blandInput, blandRequest, blandTestOf, normalBlandTest } from '../../../model/inference/bland/bland';
import { readBlandReply, type BlandPlotFit, type BlandResult, type ComparisonPlotFit } from '../../../model/inference/bland/blandReply';
import { blandInterpretation, blandNotes, blandSheet } from '../../../model/inference/bland/blandText';
import { blandRScript } from '../../../model/inference/rScript';
import { displayPatch } from '../../../model/inference/display';
import type { BlandTest } from '../../../model/types';
import { composeCommands, patchAnalysis, setBlandTest } from '../../../state/commands';
import { typedNumber } from '../../../util/typedNumber';
import { AnalysisOptionsDialog, CheckChoice, TypedField } from '../AnalysisOptions';
import type { DisplayChoice } from '../DisplayOptions';
import { GoneNotice } from '../GoneNotice';
import { LevelInput, useLevelField } from '../LevelInput';
import { RAnalysisView, type RContent } from '../RAnalysisView';
import { useAnalysisBase, blockedMessage } from '../useAnalysisBase';
import { useContentOut, type ContentOut } from '../useContentOut';
import { useStoredRun } from '../useStoredRun';

/** The plot of a series from its result: null when there is no analysis or an interval is missing. */
function plotOf(g: BlandResult, label: string): BlandPlotFit[] {
  const pair = (v: BlandResult['biasInterval']): [number, number] | null => (v && Number.isFinite(v[0].value) && Number.isFinite(v[1].value) ? [v[0].value, v[1].value] : null);
  const bi = pair(g.biasInterval), lo = pair(g.lowerInterval), up = pair(g.upperInterval);
  if (!g.points || !g.bias || !g.lower || !g.upper || !bi || !lo || !up) return [];
  const ratio = g.scale === 'ratio';
  // On the ratio scale the lines are drawn on the logarithms the points are on.
  const t = (v: number) => (ratio ? Math.log(v) : v);
  const trend = g.slope && g.slopeP && g.intercept && g.slopeP.value < 0.05 && Number.isFinite(g.slope.value) && Number.isFinite(g.intercept.value) ? { intercept: g.intercept.value, slope: g.slope.value } : undefined;
  return [{ label, mean: g.points.mean, difference: g.points.difference, bias: t(g.bias.value), biasInterval: [t(bi[0]), t(bi[1])], lower: t(g.lower.value), lowerInterval: [t(lo[0]), t(lo[1])], upper: t(g.upper.value), upperInterval: [t(up[0]), t(up[1])], trend, ratio }];
}

/** The comparison plot of a series: B against A with the lines asked for; none when the series has no pairs to draw. */
function comparisonOf(g: BlandResult, label: string): ComparisonPlotFit[] {
  if (!g.pairs || (!g.deming && !g.passingBablok)) return [];
  const line = (l: { slope?: { value: number }; intercept?: { value: number }; unavailable?: string } | undefined) =>
    l && l.unavailable === undefined && l.slope && l.intercept && Number.isFinite(l.slope.value) && Number.isFinite(l.intercept.value) ? { intercept: l.intercept.value, slope: l.slope.value } : undefined;
  const deming = line(g.deming), passingBablok = line(g.passingBablok);
  return [{ label, a: g.pairs.a, b: g.pairs.b, ...(deming ? { deming } : {}), ...(passingBablok ? { passingBablok } : {}) }];
}

/**
 * The Bland-Altman agreement of each Y series of an XY table with the X column, calculated by R: the bias, the limits of agreement with their intervals, the proportional bias and the plot
 * of the difference against the mean. Whenever its table or its options change, it is run again.
 */
export function BlandView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? blandTestOf(analysis) : null;
  const input = useMemo(() => (table ? blandInput(table) : null), [table]);
  const request = useMemo(
    () => (configured && test && input && analysis ? blandRequest(test, analysis.level, input) : null),
    [configured, test?.scale, test?.deming, test?.passingBablok, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readBlandReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.series ?? []).map((s) => [s.id, s.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table || !input) return null;
    const reply = read.reply;
    const rInput = request ? blandRScript(request, labels, table.name, input.xLabel) : '';
    return {
      sheet: blandSheet(reply, labels, precision),
      interpretation: blandInterpretation(reply, labels, 'Bland-Altman agreement', input, precision),
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not analyse the agreement of any series. The notes below say why.' : undefined,
      blandPlots: reply.results.flatMap((g) => plotOf(g, labels[g.id] ?? g.id)),
      comparisonPlots: reply.results.flatMap((g) => comparisonOf(g, labels[g.id] ?? g.id)),
      notes: [
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Series', text: `No analysis: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no pair of values.` }] : []),
        ...reply.results.flatMap((g) => blandNotes(g, labels)),
      ],
    };
  }, [read, labels, precision, request, table, input]);

  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content, r.status === 'running');
  if (onContent) return null;
  if (!analysis || !test) return <GoneNotice what="analysis" />;
  if (!table || !input) return <GoneNotice what="table" xy />;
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
          <BlandOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality: false, lognormality: false, stars: convention, precision }}
            tableName={table.name}
            xLabel={input.xLabel}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setBlandTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}

/** The options of the agreement analysis: the scale of the differences, the lines of the comparison (Deming with its error ratio, Passing-Bablok), the confidence level of the intervals, and the digits of the results. */
function BlandOptionsDialog({ test, level, display, tableName, xLabel, onApply, onClose }: {
  test: BlandTest;
  level: number;
  tableName: string;
  xLabel: string;
  display: DisplayChoice;
  onApply: (test: BlandTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [scale, setScale] = useState(test.scale);
  const [deming, setDeming] = useState(test.deming !== undefined);
  const [ratioText, setRatioText] = useState(String(test.deming ?? 1));
  const [passingBablok, setPassingBablok] = useState(test.passingBablok === true);
  const ratio = typedNumber(ratioText);
  const ratioError = deming && !(ratio !== null && ratio > 0) ? 'The error ratio must be a number above 0.' : null;
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const apply = () => chosenLevel !== null && ratioError === null && onApply(normalBlandTest({ scale, ...(deming && ratio !== null ? { deming: ratio } : {}), ...(passingBablok ? { passingBablok: true } : {}) }), chosenLevel, shown);
  return (
    <AnalysisOptionsDialog
      title="Bland-Altman agreement" onRun={apply} onClose={onClose} ready={chosenLevel !== null && ratioError === null} display={shown} onDisplay={setShown}
      about={`Each Y series of ${tableName} is a second method measuring the same samples as ${xLabel}, in the same rows. The bias is the mean difference (the Y series minus ${xLabel}); the limits of agreement are the bias ± 1.96 SD of the differences, between which about 95% of the differences fall. A slope of the difference on the mean means the disagreement grows with the size of the measurement; the ratio scale suits errors that grow with the size. The Deming and Passing-Bablok regressions fit the line of B on A for the comparison of two methods (a slope interval that holds 1 and an intercept interval that holds 0 mean no difference in proportion or by a constant); both use the values as they are, not the ratio scale.`}
    >
      <div className="test-options">
        <label className="field">
          <span>Compare by</span>
          <select aria-label="Scale of the differences" value={scale} onChange={(e) => setScale(e.target.value === 'ratio' ? 'ratio' : 'difference')}>
            <option value="difference">the difference (B − A)</option>
            <option value="ratio">the ratio (B / A; values above 0)</option>
          </select>
        </label>
        <CheckChoice checked={deming} onChange={setDeming}>Deming regression (error in both methods)</CheckChoice>
        {deming && <TypedField label="Error ratio (variance of the error of B / of A; 1 for equal):" name="Error ratio" text={ratioText} onChange={setRatioText} error={ratioError} />}
        <CheckChoice checked={passingBablok} onChange={setPassingBablok}>Passing-Bablok regression (median of the slopes of all pairs)</CheckChoice>
        <LevelInput text={levelField.text} onChange={levelField.setText} />
      </div>
    </AnalysisOptionsDialog>
  );
}
