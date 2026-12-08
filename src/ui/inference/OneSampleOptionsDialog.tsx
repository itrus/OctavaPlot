import { useState } from 'react';
import { PROCEDURE_INFO, SIDES_INFO } from '../../model/inference/oneSample';
import type { OneSampleTest, TestSides } from '../../model/types';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { OptionTabs } from './OptionTabs';
import { parseSeed, SeedField } from './SeedField';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';

/** A test value as typed: a finite number (a comma is read as a decimal point), or null. */
const parseValue = (text: string): number | null => {
  const v = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(v) ? v : null;
};

/**
 * The options of a one-sample test: the test, the test value, the sides, the confidence level and Holm's adjustment.
 * Run applies them (Options… in the toolbar opens this window again), and the test runs in R with them; the view runs it again whenever they change.
 */
export function OneSampleOptionsDialog({ test, level, display, tableName, grouped = false, seed, globalSeed, onApply, onClose }: {
  /** The seed of the bootstrap of the Estimation plot in use, and the one of Settings (the start of every analysis). */
  seed: number;
  globalSeed: number;
  /** The table is a grouped table: each category and series is a sample. */
  grouped?: boolean;
  test: OneSampleTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: OneSampleTest, level: number, display: DisplayChoice, seed: number) => void;
  onClose: () => void;
}) {
  const [procedure, setProcedure] = useState(test.procedure);
  const [muText, setMuText] = useState(String(test.mu));
  const [sides, setSides] = useState(test.sides);
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [holm, setHolm] = useState(test.adjust === 'holm');
  const [estimation, setEstimation] = useState(test.estimation !== false);
  const [shown, setShown] = useState(display);
  const [seedText, setSeedText] = useState(String(seed));
  const chosenSeed = parseSeed(seedText);
  const mu = parseValue(muText);
  const apply = () => mu !== null && chosenLevel !== null && chosenSeed !== null && onApply({ procedure, mu, sides, adjust: holm ? 'holm' : 'none', ...(estimation ? {} : { estimation: false }) }, chosenLevel, shown, chosenSeed);
  return (
    <Modal title="One-sample test" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={mu === null || chosenLevel === null || chosenSeed === null}>
      <p className="muted">{grouped ? `In ${tableName} each category and series is a sample (its replicates are its values), tested on its own against the test value; each value must be an independent unit.` : `Each column of ${tableName} is tested on its own against the test value; each value must be an independent unit.`}</p>
      <OptionTabs more={
        <div className="test-options">
          {!grouped && (
          <label className="choice-label">
            <input type="checkbox" checked={estimation} onChange={(e) => setEstimation(e.target.checked)} /> Estimation plot tab (mean minus the test value with a BCa bootstrap interval)
          </label>
        )}
          <SeedField text={seedText} onChange={setSeedText} global={globalSeed} />
          <DisplayOptions value={shown} onChange={setShown} />
        </div>
      }>
      <ProcedurePicker info={PROCEDURE_INFO} value={procedure} onChange={setProcedure} />
      <div className="test-options">
        <label className="choice-label">
          <span>Test value</span>
          <input type="text" inputMode="decimal" className="test-value" aria-label="Test value" value={muText} onChange={(e) => setMuText(e.target.value)} aria-invalid={mu === null} />
        </label>
        {mu === null && <div className="field-error">The test value must be a number.</div>}
        <label className="choice-label">
          <span>Sides</span>
          <select value={sides} onChange={(e) => setSides(e.target.value as TestSides)} aria-label="Sides">
            {(Object.keys(SIDES_INFO) as TestSides[]).map((s) => <option key={s} value={s}>{SIDES_INFO[s].label}</option>)}
          </select>
        </label>
        <LevelInput text={levelField.text} onChange={levelField.setText} />
        <label className="choice-label">
          <input type="checkbox" checked={holm} onChange={(e) => setHolm(e.target.checked)} /> Adjust the p-values for testing several columns (Holm)
        </label>
      </div>
      </OptionTabs>
    </Modal>
  );
}
