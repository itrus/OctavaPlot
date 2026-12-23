import { useState } from 'react';
import { PROCEDURE_INFO, SIDES_INFO } from '../../model/inference/oneSample';
import type { OneSampleTest, PAdjust } from '../../model/types';
import { AdjustSelect } from './AdjustSelect';
import { AnalysisOptionsDialog, CheckChoice, ChoiceSelect, labelsOf, TypedField } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
import { SeedField, useSeedField } from './SeedField';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';
import { typedNumber } from '../../util/typedNumber';

/**
 * The options of a one-sample test: the test, the test value, the sides, the confidence level and the adjustment of the p-values.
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
  const [adjust, setAdjust] = useState<PAdjust>(test.adjust);
  const [estimation, setEstimation] = useState(test.estimation !== false);
  const [shown, setShown] = useState(display);
  const seedField = useSeedField(seed);
  const chosenSeed = seedField.seed;
  const mu = typedNumber(muText);
  const apply = () => mu !== null && chosenLevel !== null && chosenSeed !== null && onApply({ procedure, mu, sides, adjust, ...(estimation ? {} : { estimation: false }) }, chosenLevel, shown, chosenSeed);
  return (
    <AnalysisOptionsDialog
      title="One-sample test" onRun={apply} onClose={onClose} ready={mu !== null && chosenLevel !== null && chosenSeed !== null} display={shown} onDisplay={setShown} shapiro
      about={grouped ? `In ${tableName} each category and series is a sample (its replicates are its values), tested on its own against the test value; each value must be an independent unit.` : `Each column of ${tableName} is tested on its own against the test value; each value must be an independent unit.`}
      more={
        <>
          <LevelInput text={levelField.text} onChange={levelField.setText} />
          {!grouped && procedure !== 'sign_test' && <CheckChoice checked={estimation} onChange={setEstimation}>Estimation plot tab (mean minus the test value with a BCa bootstrap interval)</CheckChoice>}
          <SeedField text={seedField.text} onChange={seedField.setText} global={globalSeed} />
        </>
      }
    >
      <ProcedurePicker info={PROCEDURE_INFO} value={procedure} onChange={setProcedure} />
      <div className="test-options">
        <TypedField label="Test value" name="Test value" text={muText} onChange={setMuText} error={mu === null ? 'The test value must be a number.' : null} />
        <ChoiceSelect label="Sides" value={sides} onChange={setSides} options={labelsOf(SIDES_INFO)} />
        <AdjustSelect value={adjust} onChange={setAdjust} what="testing several columns" />
      </div>
    </AnalysisOptionsDialog>
  );
}
