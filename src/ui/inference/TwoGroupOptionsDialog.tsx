import { useState } from 'react';
import { TWO_GROUP_INFO, TWO_GROUP_SIDES } from '../../model/inference/twoGroup';
import type { PAdjust, TestSides, TwoGroupTest } from '../../model/types';
import { Modal } from '../dialogs/DialogShell';
import { AdjustSelect } from './AdjustSelect';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { OptionTabs } from './OptionTabs';
import { parseSeed, SeedField } from './SeedField';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';

/**
 * The options of a test of two groups: the test, whether the groups are paired, the variances (t test), the sides and the
 * confidence level; the groups are the first two columns of the table. Run applies them (Options… at the top opens this window
 * again), and the test runs in R with them; the view runs it again whenever they change.
 */
export function TwoGroupOptionsDialog({ test, level, display, tableName, grouped = false, seed, globalSeed, onApply, onClose }: {
  /** The seed of the bootstrap of the Estimation plot in use, and the one of Settings (the start of every analysis). */
  seed: number;
  globalSeed: number;
  /** The table is a grouped table: the first two series are compared in each category. */
  grouped?: boolean;
  test: TwoGroupTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: TwoGroupTest, level: number, display: DisplayChoice, seed: number) => void;
  onClose: () => void;
}) {
  const [procedure, setProcedure] = useState(test.procedure);
  const [pairedChoice, setPaired] = useState(test.paired);
  // The sign test is of pairs only: choosing it makes the groups paired.
  const paired = procedure === 'paired_sign_test' ? true : pairedChoice;
  const [variances, setVariances] = useState(test.variances);
  const [hedges, setHedges] = useState(test.hedges);
  const [estimation, setEstimation] = useState(test.estimation !== false);
  const [sides, setSides] = useState(test.sides);
  const [adjust, setAdjust] = useState<PAdjust>(test.adjust ?? 'none');
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const [seedText, setSeedText] = useState(String(seed));
  const chosenSeed = parseSeed(seedText);
  const apply = () => chosenLevel !== null && chosenSeed !== null && onApply({ procedure, paired, variances, hedges, sides, adjust: grouped ? adjust : 'none', ...(estimation ? {} : { estimation: false }) }, chosenLevel, shown, chosenSeed);
  return (
    <Modal title="Test of two groups" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={chosenLevel === null || chosenSeed === null}>
      <p className="muted">{grouped ? `In each category of ${tableName} the first two series are compared, the first minus the second, with their replicates as the values; each value must be an independent unit (or, for paired groups, replicate by replicate).` : `The first two columns of ${tableName} are compared, the first minus the second; each value must be an independent unit (or, for paired groups, a row is one pair).`}</p>
      <OptionTabs more={
        <div className="test-options">
          {!grouped && procedure !== 'paired_sign_test' && (
          <label className="choice-label">
            <input type="checkbox" checked={estimation} onChange={(e) => setEstimation(e.target.checked)} /> Estimation plot tab (difference of means, or of the pairs, with a BCa bootstrap interval)
          </label>
        )}
          <SeedField text={seedText} onChange={setSeedText} global={globalSeed} />
          <DisplayOptions value={shown} onChange={setShown} />
        </div>
      }>
      <ProcedurePicker info={TWO_GROUP_INFO} value={procedure} onChange={setProcedure} />
      <div className="test-options">
        <label className="choice-label">
          <input type="checkbox" checked={paired} disabled={procedure === 'paired_sign_test'} onChange={(e) => setPaired(e.target.checked)} /> Paired groups (the values of a row belong together){procedure === 'paired_sign_test' ? ' — the sign test is of pairs only' : ''}
        </label>
        {grouped && (
          <AdjustSelect value={adjust} onChange={setAdjust} what="the categories" />
        )}
        {procedure === 'two_sample_t' && !paired && (
          <>
            <label className="choice-label">
              <span>Variances</span>
              <select value={variances} onChange={(e) => setVariances(e.target.value as TwoGroupTest['variances'])} aria-label="Variances">
                <option value="welch">Welch&apos;s test (does not assume equal variances)</option>
                <option value="student">Student&apos;s test (assumes equal variances)</option>
                <option value="levene">Chosen by Levene&apos;s test (Student&apos;s if p &gt; .05, else Welch&apos;s)</option>
                {(grouped || variances === 'pooled') && <option value="pooled">Student&apos;s test with one SD pooled over all the categories</option>}
              </select>
            </label>
            {variances === 'pooled' && <p className="muted small">Every category is taken to have the same scatter, as in a two-way ANOVA: more degrees of freedom, so narrower intervals, but wrong when the SD differs between the categories.</p>}
            {variances === 'levene' && <p className="muted small">Choosing the test from a test of the variances changes the error rates of the result; Welch&apos;s test is the safe default. Levene&apos;s test is reported in every case.</p>}
          </>
        )}
        {procedure === 'two_sample_t' && (
          <label className="choice-label">
            <input type="checkbox" checked={hedges} onChange={(e) => setHedges(e.target.checked)} /> Hedges&apos; g (Cohen&apos;s d with the small-sample correction) instead of Cohen&apos;s d
          </label>
        )}
        <label className="choice-label">
          <span>Sides</span>
          <select value={sides} onChange={(e) => setSides(e.target.value as TestSides)} aria-label="Sides">
            {(Object.keys(TWO_GROUP_SIDES) as TestSides[]).map((s) => <option key={s} value={s}>{TWO_GROUP_SIDES[s]}</option>)}
          </select>
        </label>
        <LevelInput text={levelField.text} onChange={levelField.setText} />
      </div>
      </OptionTabs>
    </Modal>
  );
}
