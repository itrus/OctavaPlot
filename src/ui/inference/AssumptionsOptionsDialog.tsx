import { useState } from 'react';
import { LEVENE_CENTER_INFO } from '../../model/inference/assumptions/assumptions';
import type { AssumptionsTest, LeveneCenter } from '../../model/types';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { OptionTabs } from './OptionTabs';

/**
 * The options of the assumption checks of a column table: what Levene's test of equal variances is centred on, and the confidence level of the ratio
 * of two variances. Run applies them (Options… at the top opens this window again), and the analysis runs in R with them.
 */
export function AssumptionsOptionsDialog({ test, level, display, tableName, onApply, onClose }: {
  test: AssumptionsTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: AssumptionsTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [center, setCenter] = useState<LeveneCenter>(test.center);
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const apply = () => chosenLevel !== null && onApply({ center }, chosenLevel, shown);
  return (
    <Modal title="Assumption checks" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={chosenLevel === null}>
      <p className="muted">
        Every column of {tableName} with values is checked: the Shapiro-Wilk test of normality and the outliers (values beyond 1.5 times the interquartile range from the quartiles; beyond 3 times, extreme). The columns with two values or more are compared for equal variances; two columns also by the F test of the ratio of their variances and the Kolmogorov-Smirnov test of whether they have one distribution.
      </p>
      <OptionTabs more={
        <div className="test-options">
          <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
        </div>
      }>
        <div className="test-options">
          <label className="choice-label">
            <span>Levene's test about the</span>
            <select value={center} onChange={(e) => setCenter(e.target.value as LeveneCenter)} aria-label="Levene's test about the">
              {(Object.keys(LEVENE_CENTER_INFO) as LeveneCenter[]).map((c) => <option key={c} value={c}>{LEVENE_CENTER_INFO[c].label}</option>)}
            </select>
          </label>
          <LevelInput text={levelField.text} onChange={levelField.setText} />
        </div>
      </OptionTabs>
    </Modal>
  );
}
