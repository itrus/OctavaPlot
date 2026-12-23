import { useState } from 'react';
import { MULTI_GROUP_INFO, POST_HOC_INFO } from '../../model/inference/multiGroup';
import type { MultiGroupProcedure, MultiGroupTest } from '../../model/types';
import { AnalysisOptionsDialog, CheckChoice, ChoiceSelect } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
import { SeedField, useSeedField } from './SeedField';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';

/**
 * The options of a test of three or more groups: the test (one-way ANOVA or Kruskal-Wallis), the variances (ANOVA), the post-test
 * of every pair of groups and the confidence level. Run applies them (Options… at the top opens this window again), and the test
 * runs in R with them; the view runs it again whenever they change.
 */
export function MultiGroupOptionsDialog({ test, level, display, tableName, grouped = false, seed, globalSeed, onApply, onClose }: {
  /** The seed of the bootstrap of the Estimation plot in use, and the one of Settings (the start of every analysis). */
  seed: number;
  globalSeed: number;
  /** The table is a grouped table: the series of each category are the groups. */
  grouped?: boolean;
  test: MultiGroupTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: MultiGroupTest, level: number, display: DisplayChoice, seed: number) => void;
  onClose: () => void;
}) {
  const [procedure, setProcedure] = useState(test.procedure);
  const [variances, setVariances] = useState(test.variances);
  const [postHoc, setPostHoc] = useState(test.postHoc);
  const [estimation, setEstimation] = useState(test.estimation !== false);
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const seedField = useSeedField(seed);
  const chosenSeed = seedField.seed;
  const allowed = MULTI_GROUP_INFO[procedure].postHoc;
  // Changing the test puts the post-test back to the first one it allows when the one chosen does not go with it.
  const choose = (next: MultiGroupProcedure) => {
    setProcedure(next);
    if (!MULTI_GROUP_INFO[next].postHoc.includes(postHoc)) setPostHoc(MULTI_GROUP_INFO[next].postHoc[0]);
  };
  const shownPostHoc = allowed.includes(postHoc) ? postHoc : allowed[0];
  const apply = () => chosenLevel !== null && chosenSeed !== null && onApply({ procedure, variances, postHoc: shownPostHoc, ...(estimation ? {} : { estimation: false }) }, chosenLevel, shown, chosenSeed);
  const hasInterval = postHoc === 'tukey' || postHoc === 'games_howell';
  return (
    <AnalysisOptionsDialog
      title="Test of three or more groups" onRun={apply} onClose={onClose} ready={chosenLevel !== null && chosenSeed !== null} display={shown} onDisplay={setShown} shapiro
      about={grouped ? `In each category of ${tableName} the series are the groups and their replicates the values: one test for each category (the p-values are not adjusted across the categories); each value must be an independent unit.` : `Every column of ${tableName} is a group; each value must be an independent unit.`}
      more={
        <>
          {hasInterval && <LevelInput text={levelField.text} onChange={levelField.setText} />}
          {!grouped && <CheckChoice checked={estimation} onChange={setEstimation}>Estimation plot tab (each group against the first: difference of means with a BCa bootstrap interval)</CheckChoice>}
          <SeedField text={seedField.text} onChange={seedField.setText} global={globalSeed} />
        </>
      }
    >
      <ProcedurePicker info={MULTI_GROUP_INFO} value={procedure} onChange={choose} />
      <div className="test-options">
        {procedure === 'anova' && (
          <ChoiceSelect label="Variances" value={variances} onChange={setVariances} options={[['classic', 'Classic ANOVA (assumes equal variances)'], ['welch', "Welch's ANOVA (does not assume equal variances)"]]} />
        )}
        <ChoiceSelect label="Post-test" value={shownPostHoc} onChange={setPostHoc} options={allowed.map((p) => [p, POST_HOC_INFO[p].label] as const)} />
        <p className="muted small">{POST_HOC_INFO[shownPostHoc].about}</p>
        <p className="muted small">Every pair of groups is compared whether or not the overall test is significant; the p-values are adjusted for all the pairs.</p>
      </div>
    </AnalysisOptionsDialog>
  );
}
