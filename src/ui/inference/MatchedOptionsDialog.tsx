import { useState } from 'react';
import { MATCHED_INFO, MCNEMAR_TEST_INFO } from '../../model/inference/matched';
import type { MatchedProcedure, MatchedTest, MatchedTestKind, TableKind } from '../../model/types';
import { AnalysisOptionsDialog, ChoiceSelect, labelsOf } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';

/**
 * The options of an analysis of matched binary outcomes: McNemar's test of the first two columns or Cochran's Q test of every
 * column, the form of McNemar's test, and the confidence level of the odds ratio. Run applies them (Options… at the top opens
 * this window again), and the analysis runs in R with them; the view runs it again whenever they change.
 */
export function MatchedOptionsDialog({ test, level, display, tableName, tableKind, onApply, onClose }: {
  test: MatchedTest;
  level: number;
  tableName: string;
  /** A contingency table is read as a 2 × 2 table of pair counts, for McNemar's test only. */
  tableKind: TableKind;
  display: DisplayChoice;
  onApply: (test: MatchedTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const counts = tableKind === 'contingency';
  const [chosen, setProcedure] = useState<MatchedProcedure>(test.procedure);
  const procedure: MatchedProcedure = counts ? 'mcnemar' : chosen;
  const [kind, setKind] = useState<MatchedTestKind>(test.test);
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const apply = () => chosenLevel !== null && onApply({ procedure, test: kind }, chosenLevel, shown);
  return (
    <AnalysisOptionsDialog
      title="Matched binary outcomes" onRun={apply} onClose={onClose} ready={chosenLevel !== null} display={shown} onDisplay={setShown}
      about={counts
        ? `${tableName} is read as a 2 × 2 table of pair counts: its first two rows are the result under the first condition and its first two columns the result under the second; the first row and the first column are the outcome, the second row and the second column are no outcome. Cell (outcome, outcome) holds the pairs with the outcome under both conditions.`
        : `In ${tableName} each column is a condition and each row a subject; write 1 where the subject has the outcome and 0 where it does not. ${procedure === 'mcnemar' ? 'The first two columns are compared.' : 'Every column with values is compared.'} A subject with a value missing under a condition is left out.`}
    >
      {counts ? <ProcedurePicker info={{ mcnemar: MATCHED_INFO.mcnemar }} value="mcnemar" onChange={setProcedure} /> : <ProcedurePicker info={MATCHED_INFO} value={procedure} onChange={setProcedure} />}
      <div className="test-options">
        {procedure === 'mcnemar' && (
          <>
            <ChoiceSelect label="Test" value={kind} onChange={setKind} options={labelsOf(MCNEMAR_TEST_INFO)} />
            <LevelInput text={levelField.text} onChange={levelField.setText} />
          </>
        )}
      </div>
    </AnalysisOptionsDialog>
  );
}
