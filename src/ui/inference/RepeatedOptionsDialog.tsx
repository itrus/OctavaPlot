import { useState } from 'react';
import { REPEATED_INFO } from '../../model/inference/repeated/repeated';
import type { RepeatedPostHoc, RepeatedProcedure, RepeatedTest } from '../../model/types';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { OptionTabs } from './OptionTabs';
import { ProcedurePicker } from './ProcedurePicker';

/**
 * The options of a repeated-measures analysis of a column table: the one-way repeated-measures ANOVA or the Friedman test, and whether every pair
 * of conditions is tested afterwards. Run applies them (Options… at the top opens this window again), and the analysis runs in R with them.
 */
export function RepeatedOptionsDialog({ test, level, display, tableName, onApply, onClose }: {
  test: RepeatedTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: RepeatedTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [procedure, setProcedure] = useState<RepeatedProcedure>(test.procedure);
  const [postHoc, setPostHoc] = useState<RepeatedPostHoc>(test.postHoc);
  const [shown, setShown] = useState(display);
  const apply = () => onApply({ procedure, postHoc }, level, shown);
  return (
    <Modal title="Repeated measures" confirmLabel="Run" onConfirm={apply} onClose={onClose}>
      <p className="muted">
        In {tableName} each column is a condition and each row a subject (the same subjects under every condition). {procedure === 'rm_mixed' ? 'A subject with a value missing under a condition keeps its other values.' : 'A subject with a value missing under a condition is left out.'}
      </p>
      <OptionTabs more={
        <div className="test-options">
          <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
        </div>
      }>
        <ProcedurePicker info={REPEATED_INFO} value={procedure} onChange={setProcedure} />
        <div className="test-options">
          <label className="choice-label">
            <span>Pairs of conditions</span>
            <select value={postHoc} onChange={(e) => setPostHoc(e.target.value as RepeatedPostHoc)} aria-label="Pairs of conditions">
              <option value="pairwise">{procedure === 'friedman' ? 'Paired Wilcoxon signed-rank tests, Holm adjustment' : procedure === 'rm_mixed' ? 'Kenward-Roger t tests of the model means, Holm adjustment' : 'Paired t tests, Holm adjustment'}</option>
              <option value="none">None</option>
            </select>
          </label>
        </div>
      </OptionTabs>
    </Modal>
  );
}
