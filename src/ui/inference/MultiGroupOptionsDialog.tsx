import { useState } from 'react';
import { MULTI_GROUP_INFO, POST_HOC_INFO } from '../../model/inference/multiGroup';
import type { MultiGroupProcedure, MultiGroupTest } from '../../model/types';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';

/**
 * The options of a test of three or more groups: the test (one-way ANOVA or Kruskal-Wallis), the variances (ANOVA), the post-test
 * of every pair of groups and the confidence level. Run applies them (Options… at the top opens this window again), and the test
 * runs in R with them; the view runs it again whenever they change.
 */
export function MultiGroupOptionsDialog({ test, level, display, tableName, grouped = false, onApply, onClose }: {
  /** The table is a grouped table: the series of each category are the groups. */
  grouped?: boolean;
  test: MultiGroupTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: MultiGroupTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [procedure, setProcedure] = useState(test.procedure);
  const [variances, setVariances] = useState(test.variances);
  const [postHoc, setPostHoc] = useState(test.postHoc);
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const allowed = MULTI_GROUP_INFO[procedure].postHoc;
  // Changing the test puts the post-test back to the first one it allows when the one chosen does not go with it.
  const choose = (next: MultiGroupProcedure) => {
    setProcedure(next);
    if (!MULTI_GROUP_INFO[next].postHoc.includes(postHoc)) setPostHoc(MULTI_GROUP_INFO[next].postHoc[0]);
  };
  const apply = () => chosenLevel !== null && onApply({ procedure, variances, postHoc: allowed.includes(postHoc) ? postHoc : allowed[0] }, chosenLevel, shown);
  const hasInterval = postHoc === 'tukey' || postHoc === 'games_howell';
  return (
    <Modal title="Test of three or more groups" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={chosenLevel === null}>
      <p className="muted">{grouped ? `In each category of ${tableName} the series are the groups and their replicates the values: one test for each category (the p-values are not adjusted across the categories); each value must be an independent unit.` : `Every column of ${tableName} is a group; each value must be an independent unit.`}</p>
      <ProcedurePicker info={MULTI_GROUP_INFO} value={procedure} onChange={choose} />
      <div className="test-options">
        {procedure === 'anova' && (
          <label className="choice-label">
            <span>Variances</span>
            <select value={variances} onChange={(e) => setVariances(e.target.value as MultiGroupTest['variances'])} aria-label="Variances">
              <option value="classic">Classic ANOVA (assumes equal variances)</option>
              <option value="welch">Welch&apos;s ANOVA (does not assume equal variances)</option>
            </select>
          </label>
        )}
        <label className="choice-label">
          <span>Post-test</span>
          <select value={allowed.includes(postHoc) ? postHoc : allowed[0]} onChange={(e) => setPostHoc(e.target.value as MultiGroupTest['postHoc'])} aria-label="Post-test">
            {allowed.map((p) => <option key={p} value={p}>{POST_HOC_INFO[p].label}</option>)}
          </select>
        </label>
        <p className="muted small">Every pair of groups is compared whether or not the overall test is significant; the p-values are adjusted for all the pairs.</p>
        {hasInterval && <LevelInput text={levelField.text} onChange={levelField.setText} />}
        <DisplayOptions value={shown} onChange={setShown} />
      </div>
    </Modal>
  );
}
