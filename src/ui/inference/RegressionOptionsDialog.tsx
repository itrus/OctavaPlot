import { useState } from 'react';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';

/**
 * The options of a linear regression: the confidence level of the intervals of the coefficients and of the bands of the line, and the
 * asterisks and digits of the results. The regression runs in R whenever they change.
 */
export function RegressionOptionsDialog({ level, display, tableName, onApply, onClose }: {
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const levelField = useLevelField(level);
  const chosen = levelField.level;
  const [shown, setShown] = useState(display);
  return (
    <Modal title="Linear regression" confirmLabel="Run" onConfirm={() => chosen !== null && onApply(chosen, shown)} onClose={onClose} confirmDisabled={chosen === null}>
      <p className="muted">
        A straight line is fitted by least squares (lm in R) to each Y series of {tableName} on its X column; every replicate is a point of its own, and rows with a missing X or Y are left out.
      </p>
      <div className="test-options">
        <LevelInput text={levelField.text} onChange={levelField.setText} />
        <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
      </div>
    </Modal>
  );
}
