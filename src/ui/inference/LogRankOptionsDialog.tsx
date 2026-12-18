import { useState } from 'react';
import { LOGRANK_INFO } from '../../model/inference/survival/logrank';
import type { LogRankTest, LogRankWeights } from '../../model/types';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { OptionTabs } from './OptionTabs';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';

/** A positive number as typed ("12", "2,5"), undefined when empty (automatic), null when it is not one. */
const parsePositive = (text: string): number | undefined | null => {
  const t = text.trim().replace(',', '.');
  if (t === '') return undefined;
  const v = Number(t);
  return Number.isFinite(v) && v > 0 ? v : null;
};

/**
 * The options of a log-rank analysis of a survival table: the weights (the log-rank test or the Peto-Peto test) and the confidence level of the
 * median survival and the hazard ratio. Run applies them (Options… at the top opens this window again), and the analysis runs in R with them.
 */
export function LogRankOptionsDialog({ test, level, display, tableName, groups, onApply, onClose }: {
  test: LogRankTest;
  /** The groups of the table that have subjects, in its order. */
  groups: Array<{ id: string; label: string }>;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: LogRankTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [weights, setWeights] = useState<LogRankWeights>(test.weights);
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const [tauText, setTauText] = useState(test.rmstTau === undefined ? '' : String(test.rmstTau));
  const [stepText, setStepText] = useState(test.riskStep === undefined ? '' : String(test.riskStep));
  const [reference, setReference] = useState(test.reference !== undefined && groups.some((g) => g.id === test.reference) ? test.reference : (groups[0]?.id ?? ''));
  const tau = parsePositive(tauText);
  const step = parsePositive(stepText);
  const apply = () => chosenLevel !== null && tau !== null && step !== null && onApply({ weights, ...(reference !== '' && reference !== groups[0]?.id ? { reference } : {}), ...(tau === undefined ? {} : { rmstTau: tau }), ...(step === undefined ? {} : { riskStep: step }) }, chosenLevel, shown);
  return (
    <Modal title="Log-rank test" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={chosenLevel === null || tau === null || step === null}>
      <p className="muted">
        In {tableName} the time is the first column and each other column a group; each row is a subject, with 1 (the event) or 0 (censored) in the column of its group. Every group with subjects is compared; with two groups the hazard ratios are given, with three or more every pair of groups (the log-rank test for trend needs three or more).
      </p>
      <OptionTabs more={
        <div className="test-options">
          <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
        </div>
      }>
        <ProcedurePicker info={LOGRANK_INFO} value={weights} onChange={setWeights} />
        <div className="test-options">
          <LevelInput text={levelField.text} onChange={levelField.setText} />
          <label className="choice-label">
            <span>Reference group (the hazard ratios and the RMST differences are against it)</span>
            <select value={reference} onChange={(e) => setReference(e.target.value)} aria-label="Reference group">
              {groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
            </select>
          </label>
          <label className="choice-label">
            <span>RMST up to the time (empty = the shortest follow-up of the groups)</span>
            <input type="text" inputMode="decimal" className="test-value" aria-label="Time for the restricted mean survival time" value={tauText} onChange={(e) => setTauText(e.target.value)} aria-invalid={tau === null} />
          </label>
          {tau === null && <div className="field-error">The time must be a number above 0, or empty.</div>}
          <label className="choice-label">
            <span>Step of the number-at-risk table (empty = chosen from the longest time)</span>
            <input type="text" inputMode="decimal" className="test-value" aria-label="Step of the times of the number-at-risk table" value={stepText} onChange={(e) => setStepText(e.target.value)} aria-invalid={step === null} />
          </label>
          {step === null && <div className="field-error">The step must be a number above 0, or empty.</div>}
        </div>
      </OptionTabs>
    </Modal>
  );
}
