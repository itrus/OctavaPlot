import { useState } from 'react';
import { LOGRANK_INFO } from '../../model/inference/survival/logrank';
import type { LogRankTest, LogRankWeights } from '../../model/types';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { OptionTabs } from './OptionTabs';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';

/**
 * The options of a log-rank analysis of a survival table: the weights (the log-rank test or the Peto-Peto test) and the confidence level of the
 * median survival and the hazard ratio. Run applies them (Options… at the top opens this window again), and the analysis runs in R with them.
 */
export function LogRankOptionsDialog({ test, level, display, tableName, onApply, onClose }: {
  test: LogRankTest;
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
  const apply = () => chosenLevel !== null && onApply({ weights }, chosenLevel, shown);
  return (
    <Modal title="Log-rank test" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={chosenLevel === null}>
      <p className="muted">
        In {tableName} the time is the first column and each other column a group; each row is a subject, with 1 (the event) or 0 (censored) in the column of its group. Every group with subjects is compared; with two groups the hazard ratio is given, with three or more every pair of groups.
      </p>
      <OptionTabs more={
        <div className="test-options">
          <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
        </div>
      }>
        <ProcedurePicker info={LOGRANK_INFO} value={weights} onChange={setWeights} />
        <div className="test-options">
          <LevelInput text={levelField.text} onChange={levelField.setText} />
        </div>
      </OptionTabs>
    </Modal>
  );
}
