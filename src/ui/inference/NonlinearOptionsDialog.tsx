import { useState } from 'react';
import { NONLINEAR_INFO } from '../../model/inference/nonlinear/nonlinear';
import { parsePercent } from '../../model/inference/logistic/logistic';
import type { NonlinearModel, NonlinearTest, NonlinearXScale } from '../../model/types';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { OptionTabs } from './OptionTabs';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';

/**
 * The options of a nonlinear regression of an XY table: the curve, for a dose-response curve whether X is the concentration or its logarithm and
 * an ECx to report, and the confidence level of the intervals. Run applies them (Options… at the top opens this window again), and the analysis
 * runs in R with them.
 */
export function NonlinearOptionsDialog({ test, level, display, tableName, onApply, onClose }: {
  test: NonlinearTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: NonlinearTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [model, setModel] = useState<NonlinearModel>(test.model);
  const [xScale, setXScale] = useState<NonlinearXScale>(test.xScale);
  const [ecxText, setEcxText] = useState(test.ecx === undefined ? '' : String(test.ecx));
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const dose = NONLINEAR_INFO[model].doseResponse;
  const ecx = dose ? parsePercent(ecxText) : undefined;
  const apply = () => chosenLevel !== null && ecx !== null && onApply({ model, xScale, ...(ecx === undefined ? {} : { ecx }) }, chosenLevel, shown);
  return (
    <Modal title="Nonlinear regression" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={chosenLevel === null || ecx === null}>
      <p className="muted">
        A curve is fitted by nonlinear least squares (nls in R) to each Y series of {tableName} on its X column; every replicate is a point of its own, and rows with a missing X or Y are left out. With two or more series each parameter is tested for being the same in all of them.
      </p>
      <OptionTabs more={
        <div className="test-options">
          <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
        </div>
      }>
        <ProcedurePicker info={NONLINEAR_INFO} value={model} onChange={setModel} />
        <p className="muted small">{NONLINEAR_INFO[model].equation}</p>
        <div className="test-options">
          {dose && (
            <>
              <label className="choice-label">
                <span>X is</span>
                <select value={xScale} onChange={(e) => setXScale(e.target.value as NonlinearXScale)} aria-label="Scale of X">
                  <option value="conc">the concentration (X of 0 or less is left out)</option>
                  <option value="log10">the base 10 logarithm of the concentration</option>
                </select>
              </label>
              <label className="choice-label">
                <span>Also give the ECx for x = (percent, empty = none)</span>
                <input type="text" inputMode="decimal" className="test-value" aria-label="Percent of the effect for the ECx" value={ecxText} onChange={(e) => setEcxText(e.target.value)} aria-invalid={ecx === null} />
              </label>
              {ecx === null && <div className="field-error">The percent must be above 0 and below 100, or empty.</div>}
            </>
          )}
          <LevelInput text={levelField.text} onChange={levelField.setText} />
        </div>
      </OptionTabs>
    </Modal>
  );
}
