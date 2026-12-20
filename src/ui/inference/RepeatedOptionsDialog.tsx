import { useState } from 'react';
import { REPEATED_INFO } from '../../model/inference/repeated/repeated';
import type { RepeatedPostHoc, RepeatedProcedure, RepeatedTest } from '../../model/types';
import { AnalysisOptionsDialog, ChoiceSelect } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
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
  const pairs = procedure === 'friedman' ? 'Paired Wilcoxon signed-rank tests, Holm adjustment' : procedure === 'rm_mixed' ? 'Kenward-Roger t tests of the model means, Holm adjustment' : 'Paired t tests, Holm adjustment';
  return (
    <AnalysisOptionsDialog
      title="Repeated measures" onRun={apply} onClose={onClose} display={shown} onDisplay={setShown}
      about={`In ${tableName} each column is a condition and each row a subject (the same subjects under every condition). ${procedure === 'rm_mixed' ? 'A subject with a value missing under a condition keeps its other values.' : 'A subject with a value missing under a condition is left out.'}`}
    >
      <ProcedurePicker info={REPEATED_INFO} value={procedure} onChange={setProcedure} />
      <div className="test-options">
        <ChoiceSelect label="Pairs of conditions" value={postHoc} onChange={setPostHoc} options={[['pairwise', pairs], ['none', 'None']]} />
      </div>
    </AnalysisOptionsDialog>
  );
}
