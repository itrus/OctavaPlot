import { useState } from 'react';
import { Modal } from '../dialogs/DialogShell';
import { CheckChoice } from './AnalysisOptions';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';

/**
 * The options of a linear regression: whether the line is forced through the origin, the confidence level of the intervals of the coefficients
 * and of the bands of the line, and the asterisks and digits of the results. The regression runs in R whenever they change. The options are few,
 * so they are on one page (no tabs).
 */
export function RegressionOptionsDialog({ level, origin, display, tableName, onApply, onClose }: {
  level: number;
  origin: boolean;
  tableName: string;
  display: DisplayChoice;
  onApply: (level: number, origin: boolean, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const levelField = useLevelField(level);
  const chosen = levelField.level;
  const [throughOrigin, setThroughOrigin] = useState(origin);
  const [shown, setShown] = useState(display);
  return (
    <Modal title="Linear regression" confirmLabel="Run" onConfirm={() => chosen !== null && onApply(chosen, throughOrigin, shown)} onClose={onClose} confirmDisabled={chosen === null}>
      <p className="muted">
        A straight line is fitted by least squares (lm in R) to each Y series of {tableName} on its X column; every replicate is a point of its own, and rows with a missing X or Y are left out.
      </p>
      <div className="test-options">
        <CheckChoice checked={throughOrigin} onChange={setThroughOrigin}>Force the line through the origin (0, 0): no intercept</CheckChoice>
        {throughOrigin && <p className="muted small">The line is Y = Slope × X. R squared is then measured about 0, not about the mean of Y, so it is not comparable with that of a line with an intercept.</p>}
        <LevelInput text={levelField.text} onChange={levelField.setText} />
        <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
      </div>
    </Modal>
  );
}
