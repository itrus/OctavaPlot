import { useState } from 'react';
import { TWO_GROUP_INFO, TWO_GROUP_SIDES } from '../../model/inference/twoGroup';
import type { PAdjust, TwoGroupTest } from '../../model/types';
import { AdjustSelect } from './AdjustSelect';
import { AnalysisOptionsDialog, CheckChoice, ChoiceSelect, labelsOf } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
import { SeedField, useSeedField } from './SeedField';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';

/** The choices of the variances of the t test of independent groups; the pooled SD is offered for a grouped table (or when it is the choice already). */
const varianceOptions = (pooled: boolean): Array<[TwoGroupTest['variances'], string]> => [
  ['welch', "Welch's test (does not assume equal variances)"],
  ['student', "Student's test (assumes equal variances)"],
  ['levene', "Chosen by Levene's test (Student's if p > .05, else Welch's)"],
  ...(pooled ? [['pooled', "Student's test with one SD pooled over all the categories"] as [TwoGroupTest['variances'], string]] : []),
];

/**
 * The options of a test of two groups: the test, whether the groups are paired, the variances (t test), the sides and the
 * confidence level; the groups are the first two columns of the table. Run applies them (Options… at the top opens this window
 * again), and the test runs in R with them; the view runs it again whenever they change.
 */
export function TwoGroupOptionsDialog({ test, level, display, tableName, grouped = false, seed, globalSeed, onApply, onClose }: {
  /** The seed of the bootstrap of the Estimation plot in use, and the one of Settings (the start of every analysis). */
  seed: number;
  globalSeed: number;
  /** The table is a grouped table: the first two series are compared in each category. */
  grouped?: boolean;
  test: TwoGroupTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: TwoGroupTest, level: number, display: DisplayChoice, seed: number) => void;
  onClose: () => void;
}) {
  const [procedure, setProcedure] = useState(test.procedure);
  const [pairedChoice, setPaired] = useState(test.paired);
  // The sign test is of pairs only: choosing it makes the groups paired.
  const paired = procedure === 'paired_sign_test' ? true : pairedChoice;
  const [variances, setVariances] = useState(test.variances);
  const [hedges, setHedges] = useState(test.hedges);
  const [estimation, setEstimation] = useState(test.estimation !== false);
  const [sides, setSides] = useState(test.sides);
  const [adjust, setAdjust] = useState<PAdjust>(test.adjust ?? 'none');
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const seedField = useSeedField(seed);
  const chosenSeed = seedField.seed;
  const apply = () => chosenLevel !== null && chosenSeed !== null && onApply({ procedure, paired, variances, hedges, sides, adjust: grouped ? adjust : 'none', ...(estimation ? {} : { estimation: false }) }, chosenLevel, shown, chosenSeed);
  return (
    <AnalysisOptionsDialog
      title="Test of two groups" onRun={apply} onClose={onClose} ready={chosenLevel !== null && chosenSeed !== null} display={shown} onDisplay={setShown} shapiro
      about={grouped ? `In each category of ${tableName} the first two series are compared, the first minus the second, with their replicates as the values; each value must be an independent unit (or, for paired groups, replicate by replicate).` : `The first two columns of ${tableName} are compared, the first minus the second; each value must be an independent unit (or, for paired groups, a row is one pair).`}
      more={
        <>
          <LevelInput text={levelField.text} onChange={levelField.setText} />
          {!grouped && procedure !== 'paired_sign_test' && <CheckChoice checked={estimation} onChange={setEstimation}>Estimation plot tab (difference of means, or of the pairs, with a BCa bootstrap interval)</CheckChoice>}
          <SeedField text={seedField.text} onChange={seedField.setText} global={globalSeed} />
        </>
      }
    >
      <ProcedurePicker info={TWO_GROUP_INFO} value={procedure} onChange={setProcedure} />
      <div className="test-options">
        <CheckChoice checked={paired} disabled={procedure === 'paired_sign_test'} onChange={setPaired}>
          Paired groups (the values of a row belong together){procedure === 'paired_sign_test' ? ' — the sign test is of pairs only' : ''}
        </CheckChoice>
        {grouped && (
          <AdjustSelect value={adjust} onChange={setAdjust} what="the categories" />
        )}
        {procedure === 'two_sample_t' && !paired && (
          <>
            <ChoiceSelect label="Variances" value={variances} onChange={setVariances} options={varianceOptions(grouped || variances === 'pooled')} />
            {variances === 'pooled' && <p className="muted small">Every category is taken to have the same scatter, as in a two-way ANOVA: more degrees of freedom, so narrower intervals, but wrong when the SD differs between the categories.</p>}
            {variances === 'levene' && <p className="muted small">Choosing the test from a test of the variances changes the error rates of the result; Welch&apos;s test is the safe default. Levene&apos;s test is reported in every case.</p>}
          </>
        )}
        {procedure === 'two_sample_t' && (
          <CheckChoice checked={hedges} onChange={setHedges}>Hedges&apos; g (Cohen&apos;s d with the small-sample correction) instead of Cohen&apos;s d</CheckChoice>
        )}
        <ChoiceSelect label="Sides" value={sides} onChange={setSides} options={labelsOf(TWO_GROUP_SIDES)} />
      </div>
    </AnalysisOptionsDialog>
  );
}
