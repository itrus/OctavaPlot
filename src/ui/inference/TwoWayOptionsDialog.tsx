import { useState } from 'react';
import { TWO_WAY_POST_HOC_INFO, TWO_WAY_SS_INFO } from '../../model/inference/twoway/twoway';
import type { TwoWayPostHoc, TwoWaySs, TwoWayTest } from '../../model/types';
import { AnalysisOptionsDialog, CheckChoice, ChoiceSelect, labelsOf } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';

/**
 * The options of a two-way ANOVA of a grouped table: whether the categories are a repeated factor (the replicates are subjects measured in every category: a
 * mixed design), the type of the sums of squares (they differ when the cells have different numbers of values), the comparisons afterwards, and the
 * confidence level of the differences. Run applies them (Options… at the top opens this window again), and the
 * analysis runs in R with them.
 */
export function TwoWayOptionsDialog({ test, level, display, tableName, onApply, onClose }: {
  test: TwoWayTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: TwoWayTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [ssType, setSsType] = useState<TwoWaySs>(test.ssType);
  const [postHoc, setPostHoc] = useState<TwoWayPostHoc>(test.postHoc);
  const [repeated, setRepeated] = useState(test.repeated);
  // Tukey's test is not offered with repeated measures: the comparisons fall back to the groups in each category.
  const chosenPostHoc: TwoWayPostHoc = repeated && postHoc === 'tukey' ? 'series' : postHoc;
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const apply = () => chosenLevel !== null && onApply({ ssType: repeated ? 'III' : ssType, postHoc: chosenPostHoc, repeated }, chosenLevel, shown);
  const comparisons = (Object.keys(TWO_WAY_POST_HOC_INFO) as TwoWayPostHoc[]).filter((p) => !(repeated && p === 'tukey'))
    .map((p) => [p, repeated ? TWO_WAY_POST_HOC_INFO[p].repeatedLabel : TWO_WAY_POST_HOC_INFO[p].label] as const);
  return (
    <AnalysisOptionsDialog
      title="Two-way ANOVA" onRun={apply} onClose={onClose} ready={chosenLevel !== null} display={shown} onDisplay={setShown}
      about={`In ${tableName} the categories (rows) are one factor, the series the other, and the replicates of a series in a category are the values of that cell. Every category needs values in every series; the effect of each factor and their interaction are tested. With repeated measures the replicates are subjects instead: each series is a group of subjects, and every subject (the same replicate of the series in every category) is measured in every category.`}
    >
      <div className="test-options">
        <CheckChoice checked={repeated} onChange={setRepeated}>Repeated measures on the categories (the replicates are subjects measured in every category)</CheckChoice>
        <ChoiceSelect label="Sums of squares" value={repeated ? 'III' : ssType} disabled={repeated} onChange={setSsType} options={labelsOf(TWO_WAY_SS_INFO)} />
        <ChoiceSelect label="Comparisons afterwards" value={chosenPostHoc} onChange={setPostHoc} options={comparisons} />
        <LevelInput text={levelField.text} onChange={levelField.setText} />
      </div>
    </AnalysisOptionsDialog>
  );
}
