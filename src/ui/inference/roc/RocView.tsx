import { useMemo, useState } from 'react';
import { withSoftware } from '../../../model/inference/rReply';
import { normalRocTest, validPartialRange, rocInput, rocRequest, rocTestOf } from '../../../model/inference/roc/roc';
import { readRocReply, type RocMeasures, type RocPlotFit } from '../../../model/inference/roc/rocReply';
import { rocInterpretation, rocNotes, rocSheet } from '../../../model/inference/roc/rocText';
import { rocRScript } from '../../../model/inference/rScript';
import { displayPatch } from '../../../model/inference/display';
import type { RocTest } from '../../../model/types';
import { composeCommands, patchAnalysis, setRocTest } from '../../../state/commands';
import { typedNumber } from '../../../util/typedNumber';
import { AnalysisOptionsDialog, CheckChoice, TypedField } from '../AnalysisOptions';
import type { DisplayChoice } from '../DisplayOptions';
import { GoneNotice } from '../GoneNotice';
import { LevelInput, useLevelField } from '../LevelInput';
import { RAnalysisView, type RContent } from '../RAnalysisView';
import { useAnalysisBase, blockedMessage } from '../useAnalysisBase';
import { useContentOut, type ContentOut } from '../useContentOut';
import { useStoredRun } from '../useStoredRun';

const point = (m: RocMeasures | undefined) => {
  const cut = m?.cutoff?.value;
  if (!m || cut === undefined || !Number.isFinite(cut)) return undefined;
  return { fpr: 1 - m.specificity.value.value, tpr: m.sensitivity.value.value, cutoff: cut };
};

/**
 * The ROC curve of each Y series of an XY table, calculated by R: X is the score and each series the outcome (1 = event, 0 = not). The area under the curve
 * with DeLong's standard error and interval, the best cutoff by Youden's J, and the sensitivity, specificity and predictive values at it and at a cutoff of
 * your choice. Whenever its table or its options change, it is run again.
 */
export function RocView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? rocTestOf(analysis) : null;
  const input = useMemo(() => (table ? rocInput(table) : null), [table]);
  const request = useMemo(
    () => (configured && test && input && analysis ? rocRequest(test, analysis.level, input) : null),
    [configured, test?.direction, test?.cutoff, test?.partialAuc?.from, test?.partialAuc?.to, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readRocReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.series ?? []).map((s) => [s.id, s.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table || !input) return null;
    const reply = read.reply;
    const rInput = request ? rocRScript(request, labels, table.name, input.xLabel) : '';
    const rocPlots: RocPlotFit[] = reply.results.flatMap((g) =>
      g.curve && g.auc ? [{ label: labels[g.id] ?? g.id, ...g.curve, auc: g.auc.value, best: point(g.youden), chosen: point(g.atCutoff) }] : []);
    return {
      sheet: rocSheet(reply, labels, precision),
      interpretation: rocInterpretation(reply, labels, 'ROC curve', input, precision),
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not draw the ROC curve of any series. The notes below say why.' : undefined,
      rocPlots,
      notes: [
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Series', text: `No ROC curve: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no pair of score and outcome.` }] : []),
        ...reply.results.flatMap((g) => rocNotes(g, labels)),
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
          <RocOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality: false, lognormality: false, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setRocTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}

/** The cutoff as typed: null when empty (none), NaN-free; `undefined` when what was typed is not a number. */
const parseCutoff = (text: string): number | null | undefined => (text.trim() === '' ? null : (typedNumber(text) ?? undefined));

/** The options of a ROC curve: which direction of the score goes with the event, an optional cutoff to measure, the confidence level, and the digits. */
function RocOptionsDialog({ test, level, display, tableName, onApply, onClose }: {
  test: RocTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: RocTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [direction, setDirection] = useState(test.direction);
  const [cutoffText, setCutoffText] = useState(test.cutoff === undefined ? '' : String(test.cutoff));
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const cutoff = parseCutoff(cutoffText);
  const [partialOn, setPartialOn] = useState(test.partialAuc !== undefined);
  const [fromText, setFromText] = useState(String(test.partialAuc?.from ?? 0));
  const [toText, setToText] = useState(String(test.partialAuc?.to ?? 0.2));
  const from = typedNumber(fromText), to = typedNumber(toText);
  const range = from !== null && from !== undefined && to !== null && to !== undefined ? { from, to } : undefined;
  const rangeOk = !partialOn || validPartialRange(range);
  const apply = () => chosenLevel !== null && cutoff !== undefined && rangeOk && onApply(normalRocTest({ direction, ...(cutoff === null ? {} : { cutoff }), ...(partialOn && validPartialRange(range) ? { partialAuc: range } : {}) }), chosenLevel, shown);
  return (
    <AnalysisOptionsDialog
      title="ROC curve" onRun={apply} onClose={onClose} ready={chosenLevel !== null && cutoff !== undefined && rangeOk} display={shown} onDisplay={setShown}
      more={<LevelInput text={levelField.text} onChange={levelField.setText} />}
      about={`In ${tableName} the X column is the score and each Y series the outcome of its points: 1 for the event, 0 for none. The ROC curve shows the sensitivity and the specificity at every cutoff of the score; the area under it (AUC) is the chance that an event scores higher than a non-event, with DeLong's standard error and interval. The best cutoff maximises Youden's J (sensitivity + specificity − 1) and is chosen on the same data, so its figures are optimistic.`}
    >
      <div className="test-options">
        <label className="field">
          <span>Events have</span>
          <select aria-label="Direction of the score" value={direction} onChange={(e) => setDirection(e.target.value === 'lower' ? 'lower' : 'higher')}>
            <option value="higher">higher scores</option>
            <option value="lower">lower scores</option>
          </select>
        </label>
        <TypedField label="Cutoff to measure (optional):" name="Cutoff" text={cutoffText} onChange={setCutoffText} error={cutoff === undefined ? 'The cutoff must be a number, or empty for none.' : null} />
        <CheckChoice checked={partialOn} onChange={setPartialOn}>Partial area under the curve (a range of the false positive rate, with bootstrap intervals)</CheckChoice>
        {partialOn && (
          <>
            <TypedField label="False positive rate from (0 or more):" name="Partial AUC from" text={fromText} onChange={setFromText} error={rangeOk ? null : 'Both must be numbers, from at least 0 and below to, to at most 1.'} />
            <TypedField label="to (at most 1):" name="Partial AUC to" text={toText} onChange={setToText} error={null} />
          </>
        )}
      </div>
    </AnalysisOptionsDialog>
  );
}
