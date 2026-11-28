import { useState } from 'react';
import { TWO_GROUP_INFO, TWO_GROUP_SIDES } from '../../model/inference/twoGroup';
import type { TestSides, TwoGroupProcedure, TwoGroupTest } from '../../model/types';
import { useRoving } from '../inspector/common/roving';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { LevelInput, levelText, parseLevel } from './LevelInput';

const PROCEDURES = Object.keys(TWO_GROUP_INFO) as TwoGroupProcedure[];

/**
 * The options of a test of two groups: the test, whether the groups are paired, the variances (t test), the sides, which
 * columns are compared, the confidence level and Holm's adjustment. Run applies them (Options… at the top opens this window
 * again), and the test runs in R with them; the view runs it again whenever they change.
 */
export function TwoGroupOptionsDialog({ test, level, display, tableName, onApply, onClose }: {
  test: TwoGroupTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: TwoGroupTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [procedure, setProcedure] = useState(test.procedure);
  const [paired, setPaired] = useState(test.paired);
  const [variances, setVariances] = useState(test.variances);
  const [hedges, setHedges] = useState(test.hedges);
  const [sides, setSides] = useState(test.sides);
  const [comparisons, setComparisons] = useState(test.comparisons);
  const [levelField, setLevelField] = useState(levelText(level));
  const chosenLevel = parseLevel(levelField);
  const [holm, setHolm] = useState(test.adjust === 'holm');
  const [shown, setShown] = useState(display);
  const roving = useRoving(PROCEDURES.map(() => true), PROCEDURES.indexOf(procedure), (i) => setProcedure(PROCEDURES[i]), 'both');
  const apply = () => chosenLevel !== null && onApply({ procedure, paired, variances, hedges, sides, adjust: holm ? 'holm' : 'none', comparisons }, chosenLevel, shown);
  return (
    <Modal title="Test of two groups" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={chosenLevel === null}>
      <p className="muted">The columns of {tableName} are compared two at a time; each value must be an independent unit (or, for paired groups, a row is one pair).</p>
      <div className="choice-grid choice-list" role="radiogroup" aria-label="Test" {...roving.groupProps}>
        {PROCEDURES.map((p, i) => (
          <button key={p} className={`choice-card${procedure === p ? ' selected' : ''}`} role="radio" aria-checked={procedure === p} {...roving.itemProps(i)} onClick={() => setProcedure(p)}>
            <strong>{TWO_GROUP_INFO[p].label}</strong>
            <span className="muted">{TWO_GROUP_INFO[p].about}.</span>
          </button>
        ))}
      </div>
      <div className="test-options">
        <label className="choice-label">
          <span>Compare</span>
          <select value={comparisons} onChange={(e) => setComparisons(e.target.value as TwoGroupTest['comparisons'])} aria-label="Compare">
            <option value="pairs">A vs B, C vs D and so on</option>
            <option value="all">Every column with every other</option>
          </select>
        </label>
        <label className="choice-label">
          <input type="checkbox" checked={paired} onChange={(e) => setPaired(e.target.checked)} /> Paired groups (the values of a row belong together)
        </label>
        {procedure === 'two_sample_t' && !paired && (
          <>
            <label className="choice-label">
              <span>Variances</span>
              <select value={variances} onChange={(e) => setVariances(e.target.value as TwoGroupTest['variances'])} aria-label="Variances">
                <option value="welch">Welch&apos;s test (does not assume equal variances)</option>
                <option value="student">Student&apos;s test (assumes equal variances)</option>
                <option value="levene">Chosen by Levene&apos;s test (Student&apos;s if p &gt; .05, else Welch&apos;s)</option>
              </select>
            </label>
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
        <LevelInput text={levelField} onChange={setLevelField} />
        <label className="choice-label">
          <input type="checkbox" checked={holm} onChange={(e) => setHolm(e.target.checked)} /> Adjust the p-values for several comparisons (Holm)
        </label>
        <DisplayOptions value={shown} onChange={setShown} />
      </div>
    </Modal>
  );
}
