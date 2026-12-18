import { useMemo, useState } from 'react';
import { withSoftware } from '../../model/inference/rReply';
import { logisticInput, logisticRequest, logisticTestOf, parsePercent } from '../../model/inference/logistic/logistic';
import { readLogisticReply } from '../../model/inference/logistic/logisticReply';
import { logisticFootnote, logisticInterpretation, logisticNotes, logisticSheet } from '../../model/inference/logistic/logisticText';
import { logisticRScript } from '../../model/inference/rScript';
import { displayPatch } from '../../model/inference/display';
import type { LogisticTest } from '../../model/types';
import { composeCommands, patchAnalysis, setLogisticTest } from '../../state/commands';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { OptionTabs } from './OptionTabs';
import { RAnalysisView, type RContent } from './RAnalysisView';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useContentOut, type ContentOut } from './useContentOut';
import { useStoredRun } from './useStoredRun';

/**
 * The simple logistic regression of an XY table (every Y 0 or 1), calculated by R like the other analyses (stats::glm, binomial): the coefficients,
 * the odds ratio, the X at a probability, the likelihood-ratio test and Tjur's R squared of each series. Whenever its table or its options change, it is
 * run again. The options are asked for in a window before the first run; Options… opens it again. The tabs and the commands are the shared RAnalysisView.
 */
export function LogisticView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? logisticTestOf(analysis) : null;
  const input = useMemo(() => (table ? logisticInput(table) : null), [table]);
  const request = useMemo(
    // The options are compared by value: logisticTestOf makes a new object at each render.
    () => (configured && test && input && analysis ? logisticRequest(test, analysis.level, input) : null),
    [configured, test?.xAt, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readLogisticReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.series ?? []).map((s) => [s.id, s.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table || !input) return null;
    const reply = read.reply;
    const rInput = request ? logisticRScript(request, labels, table.name, input.xLabel) : '';
    return {
      sheet: logisticSheet(reply, labels, convention, precision),
      interpretation: logisticInterpretation(reply, labels, 'Logistic regression', input, precision),
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not fit a logistic curve to any series. The notes below say why.' : undefined,
      notes: [
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Series', text: `Not fitted: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no pair of X and Y values.` }] : []),
        ...reply.results.flatMap((g) => logisticNotes(g, labels)),
      ],
      footnote: logisticFootnote,
    };
  }, [read, labels, convention, precision, request, table, input]);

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
          <LogisticOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality: false, lognormality: false, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setLogisticTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}

/** The options of a logistic regression: one more probability whose X is given, the confidence level, and the asterisks and digits of the results. */
function LogisticOptionsDialog({ test, level, display, tableName, onApply, onClose }: {
  test: LogisticTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: LogisticTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [xAtText, setXAtText] = useState(test.xAt === undefined ? '' : String(test.xAt));
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const xAt = parsePercent(xAtText);
  const apply = () => chosenLevel !== null && xAt !== null && onApply(xAt === undefined ? {} : { xAt }, chosenLevel, shown);
  return (
    <Modal title="Logistic regression" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={chosenLevel === null || xAt === null}>
      <p className="muted">
        The probability that Y is 1 (an event) rather than 0 is fitted by maximum likelihood (glm in R) to each Y series of {tableName} on its X column: P = 1 / (1 + e^-(B0 + B1 X)). Every Y must be 0 or 1; every replicate is a point of its own, and rows with a missing X or Y are left out.
      </p>
      <OptionTabs more={
        <div className="test-options">
          <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
        </div>
      }>
        <div className="test-options">
          <label className="choice-label">
            <span>Besides 50%, also give the X at a probability of (percent, empty = none)</span>
            <input type="text" inputMode="decimal" className="test-value" aria-label="Probability for the X" value={xAtText} onChange={(e) => setXAtText(e.target.value)} aria-invalid={xAt === null} />
          </label>
          {xAt === null && <div className="field-error">The percent must be above 0 and below 100, or empty.</div>}
          <LevelInput text={levelField.text} onChange={levelField.setText} />
        </div>
      </OptionTabs>
    </Modal>
  );
}
