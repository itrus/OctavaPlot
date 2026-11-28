import { useState } from 'react';
import { PROCEDURE_INFO, SIDES_INFO } from '../../model/inference/oneSample';
import type { OneSampleProcedure, OneSampleTest, TestSides } from '../../model/types';
import { useRoving } from '../inspector/common/roving';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { LevelInput, levelText, parseLevel } from './LevelInput';

const PROCEDURES = Object.keys(PROCEDURE_INFO) as OneSampleProcedure[];

/** A test value as typed: a finite number (a comma is read as a decimal point), or null. */
const parseValue = (text: string): number | null => {
  const v = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(v) ? v : null;
};

/**
 * The options of a one-sample test: the test, the test value, the sides, the confidence level and Holm's adjustment.
 * Run applies them (Options… in the toolbar opens this window again), and the test runs in R with them; the view runs it again whenever they change.
 */
export function OneSampleOptionsDialog({ test, level, display, tableName, onApply, onClose }: {
  test: OneSampleTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: OneSampleTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [procedure, setProcedure] = useState(test.procedure);
  const [muText, setMuText] = useState(String(test.mu));
  const [sides, setSides] = useState(test.sides);
  const [levelField, setLevelField] = useState(levelText(level));
  const chosenLevel = parseLevel(levelField);
  const [holm, setHolm] = useState(test.adjust === 'holm');
  const [shown, setShown] = useState(display);
  const mu = parseValue(muText);
  const roving = useRoving(PROCEDURES.map(() => true), PROCEDURES.indexOf(procedure), (i) => setProcedure(PROCEDURES[i]), 'both');
  const apply = () => mu !== null && chosenLevel !== null && onApply({ procedure, mu, sides, adjust: holm ? 'holm' : 'none' }, chosenLevel, shown);
  return (
    <Modal title="One-sample test" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={mu === null || chosenLevel === null}>
      <p className="muted">Each column of {tableName} is tested on its own against the test value; each value must be an independent unit.</p>
      <div className="choice-grid choice-list" role="radiogroup" aria-label="Test" {...roving.groupProps}>
        {PROCEDURES.map((p, i) => (
          <button key={p} className={`choice-card${procedure === p ? ' selected' : ''}`} role="radio" aria-checked={procedure === p} {...roving.itemProps(i)} onClick={() => setProcedure(p)}>
            <strong>{PROCEDURE_INFO[p].label}</strong>
            <span className="muted">{PROCEDURE_INFO[p].about}.</span>
          </button>
        ))}
      </div>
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
        <LevelInput text={levelField} onChange={setLevelField} />
        <label className="choice-label">
          <input type="checkbox" checked={holm} onChange={(e) => setHolm(e.target.checked)} /> Adjust the p-values for testing several columns (Holm)
        </label>
        <DisplayOptions value={shown} onChange={setShown} />
      </div>
    </Modal>
  );
}
