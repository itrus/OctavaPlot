import { useMemo, useState } from 'react';
import { withSoftware } from '../../model/inference/rReply';
import { aucInput, aucRequest, aucTestOf } from '../../model/inference/auc/auc';
import { readAucReply } from '../../model/inference/auc/aucReply';
import { aucFootnote, aucInterpretation, aucNotes, aucSheet } from '../../model/inference/auc/aucText';
import { aucRScript } from '../../model/inference/rScript';
import { displayPatch } from '../../model/inference/display';
import type { AucTest } from '../../model/types';
import { composeCommands, patchAnalysis, setAucTest } from '../../state/commands';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { OptionTabs } from './OptionTabs';
import { RAnalysisView, type RContent } from './RAnalysisView';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useContentOut, type ContentOut } from './useContentOut';
import { useStoredRun } from './useStoredRun';

/**
 * The area under the curve of each Y series of an XY table, calculated by R (the trapezoidal rule on the mean Y at each X, from a baseline): the net
 * area, the areas above and below the baseline, its standard error when every X has replicates, and the highest and lowest points. Whenever its
 * table or its options change, it is run again. The options are asked for in a window before the first run; Options… opens it again.
 */
export function AucView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? aucTestOf(analysis) : null;
  const input = useMemo(() => (table ? aucInput(table) : null), [table]);
  const request = useMemo(
    // The options are compared by value: aucTestOf makes a new object at each render.
    () => (configured && test && input && analysis ? aucRequest(test, analysis.level, input) : null),
    [configured, test?.baseline, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readAucReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.series ?? []).map((s) => [s.id, s.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table || !input) return null;
    const reply = read.reply;
    const rInput = request ? aucRScript(request, labels, table.name, input.xLabel) : '';
    return {
      sheet: aucSheet(reply, labels, precision),
      interpretation: aucInterpretation(reply, labels, 'Area under the curve', input, precision),
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not measure the area of any series. The notes below say why.' : undefined,
      notes: [
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Series', text: `Not measured: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no pair of X and Y values.` }] : []),
        ...reply.results.flatMap((g) => aucNotes(g, labels)),
      ],
      footnote: aucFootnote,
    };
  }, [read, labels, precision, request, table, input]);

  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content);
  if (onContent) return null;
  if (!analysis || !test) return <div className="empty">This analysis no longer exists.</div>;
  if (!table || !input) return <div className="empty">The table of this analysis is gone, or is not an XY table.</div>;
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
          <AucOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality: false, lognormality: false, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setAucTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}

/** A finite number as typed ("0", "-2,5"): null when it is not one (empty is 0, the usual baseline). */
const parseBaseline = (text: string): number | null => {
  const t = text.trim().replace(',', '.');
  if (t === '') return 0;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
};

/** The options of the area under the curve: the baseline, the confidence level of the interval of the area, and the digits of the results. */
function AucOptionsDialog({ test, level, display, tableName, onApply, onClose }: {
  test: AucTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: AucTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [baselineText, setBaselineText] = useState(String(test.baseline));
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const baseline = parseBaseline(baselineText);
  const apply = () => chosenLevel !== null && baseline !== null && onApply({ baseline }, chosenLevel, shown);
  return (
    <Modal title="Area under the curve" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={chosenLevel === null || baseline === null}>
      <p className="muted">
        The area between each Y series of {tableName} and a baseline is measured by the trapezoidal rule, joining the mean Y at each X in the order of X; area below the baseline counts as negative. With two or more values at every X the area also gets a standard error and a confidence interval.
      </p>
      <OptionTabs more={
        <div className="test-options">
          <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
        </div>
      }>
        <div className="test-options">
          <label className="choice-label">
            <span>Baseline: Y =</span>
            <input type="text" inputMode="decimal" className="test-value" aria-label="Baseline Y" value={baselineText} onChange={(e) => setBaselineText(e.target.value)} aria-invalid={baseline === null} />
          </label>
          {baseline === null && <div className="field-error">The baseline must be a number.</div>}
          <LevelInput text={levelField.text} onChange={levelField.setText} />
        </div>
      </OptionTabs>
    </Modal>
  );
}
