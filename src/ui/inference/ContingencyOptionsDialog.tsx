import { useState } from 'react';
import { COMPARISON_INFO, CONTINGENCY_INFO, INTERVAL_INFO, type ContingencyOutcome } from '../../model/inference/contingency/contingency';
import type { ContingencyComparisonTest, ContingencyInterval, ContingencyProcedure, ContingencyTest } from '../../model/types';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { OptionTabs } from './OptionTabs';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';

/**
 * The options of a contingency analysis: what to calculate (the response rate of each group, or two groups as a 2 × 2 table), the
 * outcome that counts as the response, the interval or the test, and the confidence level. Run applies them (Options… at the top
 * opens this window again), and the analysis runs in R with them; the view runs it again whenever they change.
 */
export function ContingencyOptionsDialog({ test, level, display, tableName, outcomes, responseId, onApply, onClose }: {
  test: ContingencyTest;
  level: number;
  tableName: string;
  /** The rows of the table used (the outcomes); empty when the table cannot be analysed. */
  outcomes: ContingencyOutcome[];
  /** The row that is the response now (the first when none is chosen). */
  responseId: string | undefined;
  display: DisplayChoice;
  onApply: (test: ContingencyTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [procedure, setProcedure] = useState<ContingencyProcedure>(test.procedure);
  const [response, setResponse] = useState(responseId ?? '');
  const [interval, setInterval] = useState<ContingencyInterval>(test.interval);
  const [comparison, setComparison] = useState<ContingencyComparisonTest>(test.comparison);
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const apply = () => chosenLevel !== null && onApply({ procedure, interval, comparison, ...(response === '' ? {} : { response }) }, chosenLevel, shown);
  return (
    <Modal title="Contingency table analysis" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={chosenLevel === null}>
      <p className="muted">In {tableName} the rows are the outcomes and the columns are the groups of subjects; each cell is a count.{procedure === 'two_by_two' ? ' The first two columns are compared.' : procedure === 'proportion_trend' ? ' The groups are taken in the order of the columns.' : procedure === 'table_test' ? ' Every row against every column is tested.' : ''}</p>
      <OptionTabs more={
        <div className="test-options">
          <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
        </div>
      }>
      <ProcedurePicker info={CONTINGENCY_INFO} value={procedure} onChange={setProcedure} />
      <div className="test-options">
        {procedure !== 'table_test' && (
          <label className="choice-label">
            <span>Response (the outcome counted)</span>
            <select value={response} onChange={(e) => setResponse(e.target.value)} aria-label="Response">
              {outcomes.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
            </select>
          </label>
        )}
        {procedure === 'response_rate' ? (
          <label className="choice-label">
            <span>Interval</span>
            <select value={interval} onChange={(e) => setInterval(e.target.value as ContingencyInterval)} aria-label="Interval">
              {(Object.keys(INTERVAL_INFO) as ContingencyInterval[]).map((m) => <option key={m} value={m}>{INTERVAL_INFO[m].label}</option>)}
            </select>
          </label>
        ) : procedure === 'proportion_trend' ? (
          <p className="muted small">The test is the chi-squared test for trend in proportions, with the scores 1, 2, 3 … for the groups in order.</p>
        ) : (
          <label className="choice-label">
            <span>{procedure === 'table_test' ? 'Test of the table' : 'Test of the two proportions'}</span>
            <select value={comparison} onChange={(e) => setComparison(e.target.value as ContingencyComparisonTest)} aria-label={procedure === 'table_test' ? 'Test of the table' : 'Test of the two proportions'}>
              {(Object.keys(COMPARISON_INFO) as ContingencyComparisonTest[]).map((m) => <option key={m} value={m}>{COMPARISON_INFO[m].label}</option>)}
            </select>
          </label>
        )}
        {(procedure === 'response_rate' || procedure === 'two_by_two') && <LevelInput text={levelField.text} onChange={levelField.setText} />}
      </div>
      </OptionTabs>
    </Modal>
  );
}
