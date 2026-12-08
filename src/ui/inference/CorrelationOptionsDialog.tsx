import { useState } from 'react';
import { CORRELATION_INFO, CORRELATION_SIDES } from '../../model/inference/correlation';
import type { CorrelationTest, TableKind, TestSides } from '../../model/types';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { OptionTabs } from './OptionTabs';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';

/**
 * The options of a correlation: the coefficient (Pearson, Spearman or Kendall), the sides, the confidence level of the interval
 * and Holm's adjustment over the Y series. Run applies them (Options… at the top opens this window again), and the correlation
 * runs in R with them; the view runs it again whenever they change.
 */
export function CorrelationOptionsDialog({ test, level, display, tableName, tableKind, onApply, onClose }: {
  test: CorrelationTest;
  level: number;
  tableName: string;
  tableKind: TableKind;
  display: DisplayChoice;
  onApply: (test: CorrelationTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [method, setMethod] = useState(test.method);
  const [sides, setSides] = useState(test.sides);
  const [pairs, setPairs] = useState(test.pairs);
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [holm, setHolm] = useState(test.adjust === 'holm');
  const [shown, setShown] = useState(display);
  const apply = () => chosenLevel !== null && onApply({ method, sides, adjust: holm ? 'holm' : 'none', pairs }, chosenLevel, shown);
  return (
    <Modal title="Correlation" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={chosenLevel === null}>
      {tableKind === 'xy' && pairs === 'xy' ? (
        <p className="muted">The X column of {tableName} is correlated with each Y series. A row is one pair; replicates are pooled, each one a point of its own.</p>
      ) : (
        <p className="muted">Every {tableKind === 'column' ? 'column' : 'variable'} of {tableName} is correlated with every other, on the rows where both have a value; a series with replicates is one value in each row, their mean.</p>
      )}
      <OptionTabs more={
        <div className="test-options">
          <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
        </div>
      }>
      <ProcedurePicker info={CORRELATION_INFO} value={method} onChange={setMethod} />
      <div className="test-options">
        {tableKind === 'xy' && (
          <label className="choice-label">
            <span>Correlate</span>
            <select value={pairs} onChange={(e) => setPairs(e.target.value as CorrelationTest['pairs'])} aria-label="Correlate">
              <option value="xy">X against each Y series</option>
              <option value="all">Every variable against every other (matrix)</option>
            </select>
          </label>
        )}
        <label className="choice-label">
          <span>Sides</span>
          <select value={sides} onChange={(e) => setSides(e.target.value as TestSides)} aria-label="Sides">
            {(Object.keys(CORRELATION_SIDES) as TestSides[]).map((s) => <option key={s} value={s}>{CORRELATION_SIDES[s]}</option>)}
          </select>
        </label>
        {method !== 'kendall' && <LevelInput text={levelField.text} onChange={levelField.setText} />}
        {method === 'spearman' && <p className="muted small">The interval of Spearman&apos;s rho is an approximation (Fisher&apos;s z with the Bonett-Wright standard error), not an exact interval.</p>}
        <label className="choice-label">
          <input type="checkbox" checked={holm} onChange={(e) => setHolm(e.target.checked)} /> Adjust the p-values for several {pairs === 'xy' && tableKind === 'xy' ? 'Y series' : 'pairs'} (Holm)
        </label>
      </div>
      </OptionTabs>
    </Modal>
  );
}
