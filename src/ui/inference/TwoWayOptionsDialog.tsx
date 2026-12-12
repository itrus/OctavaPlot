import { useState } from 'react';
import { TWO_WAY_POST_HOC_INFO, TWO_WAY_SS_INFO } from '../../model/inference/twoway/twoway';
import type { TwoWayPostHoc, TwoWaySs, TwoWayTest } from '../../model/types';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { OptionTabs } from './OptionTabs';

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
  return (
    <Modal title="Two-way ANOVA" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={chosenLevel === null}>
      <p className="muted">
        In {tableName} the categories (rows) are one factor, the series the other, and the replicates of a series in a category are the values of that cell. Every category needs values in every series; the effect of each factor and their interaction are tested. With repeated measures the replicates are subjects instead: each series is a group of subjects, and every subject (the same replicate of the series in every category) is measured in every category.
      </p>
      <OptionTabs more={
        <div className="test-options">
          <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
        </div>
      }>
        <div className="test-options">
          <label className="choice-label">
            <input type="checkbox" checked={repeated} onChange={(e) => setRepeated(e.target.checked)} /> Repeated measures on the categories (the replicates are subjects measured in every category)
          </label>
          <label className="choice-label">
            <span>Sums of squares</span>
            <select value={repeated ? 'III' : ssType} disabled={repeated} onChange={(e) => setSsType(e.target.value as TwoWaySs)} aria-label="Sums of squares">
              {(Object.keys(TWO_WAY_SS_INFO) as TwoWaySs[]).map((s) => <option key={s} value={s}>{TWO_WAY_SS_INFO[s].label}</option>)}
            </select>
          </label>
          <label className="choice-label">
            <span>Comparisons afterwards</span>
            <select value={chosenPostHoc} onChange={(e) => setPostHoc(e.target.value as TwoWayPostHoc)} aria-label="Comparisons afterwards">
              {(Object.keys(TWO_WAY_POST_HOC_INFO) as TwoWayPostHoc[]).filter((p) => !(repeated && p === 'tukey')).map((p) => <option key={p} value={p}>{repeated ? TWO_WAY_POST_HOC_INFO[p].repeatedLabel : TWO_WAY_POST_HOC_INFO[p].label}</option>)}
            </select>
          </label>
          <LevelInput text={levelField.text} onChange={levelField.setText} />
        </div>
      </OptionTabs>
    </Modal>
  );
}
