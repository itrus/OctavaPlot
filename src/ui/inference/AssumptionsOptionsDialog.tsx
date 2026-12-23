import { useState } from 'react';
import { LEVENE_CENTER_INFO } from '../../model/inference/assumptions/assumptions';
import type { AssumptionsTest, LeveneCenter } from '../../model/types';
import { AnalysisOptionsDialog, ChoiceSelect, labelsOf } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';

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
    <AnalysisOptionsDialog
      title="Assumption checks" onRun={apply} onClose={onClose} ready={chosenLevel !== null} display={shown} onDisplay={setShown}
      more={<LevelInput text={levelField.text} onChange={levelField.setText} />}
      about={`Every column of ${tableName} with values is checked: the Shapiro-Wilk test of normality and the outliers (values beyond 1.5 times the interquartile range from the quartiles; beyond 3 times, extreme). The columns with two values or more are compared for equal variances; two columns also by the F test of the ratio of their variances and the Kolmogorov-Smirnov test of whether they have one distribution.`}
    >
      <div className="test-options">
        <ChoiceSelect label="Levene's test about the" value={center} onChange={setCenter} options={labelsOf(LEVENE_CENTER_INFO)} />
      </div>
    </AnalysisOptionsDialog>
  );
}
