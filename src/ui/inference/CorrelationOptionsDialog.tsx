import { useState } from 'react';
import { CORRELATION_INFO, CORRELATION_SIDES } from '../../model/inference/correlation';
import type { CorrelationTest, PAdjust, TableKind } from '../../model/types';
import { AdjustSelect } from './AdjustSelect';
import { AnalysisOptionsDialog, ChoiceSelect, labelsOf } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';

/**
 * The options of a correlation: the coefficient (Pearson, Spearman or Kendall), the sides, the confidence level of the interval
 * and the adjustment of the p-values over the Y series. Run applies them (Options… at the top opens this window again), and the correlation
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
  const [adjust, setAdjust] = useState<PAdjust>(test.adjust);
  const [shown, setShown] = useState(display);
  const apply = () => chosenLevel !== null && onApply({ method, sides, adjust, pairs }, chosenLevel, shown);
  return (
    <AnalysisOptionsDialog
      title="Correlation" onRun={apply} onClose={onClose} ready={chosenLevel !== null} display={shown} onDisplay={setShown}
      more={method !== 'kendall' && <LevelInput text={levelField.text} onChange={levelField.setText} />}
      about={tableKind === 'xy' && pairs === 'xy'
        ? `The X column of ${tableName} is correlated with each Y series. A row is one pair; replicates are pooled, each one a point of its own.`
        : `Every ${tableKind === 'column' ? 'column' : 'variable'} of ${tableName} is correlated with every other, on the rows where both have a value; a series with replicates is one value in each row, their mean.`}
    >
      <ProcedurePicker info={CORRELATION_INFO} value={method} onChange={setMethod} />
      <div className="test-options">
        {tableKind === 'xy' && (
          <ChoiceSelect label="Correlate" value={pairs} onChange={setPairs} options={[['xy', 'X against each Y series'], ['all', 'Every variable against every other (matrix)']]} />
        )}
        <ChoiceSelect label="Sides" value={sides} onChange={setSides} options={labelsOf(CORRELATION_SIDES)} />
        {method === 'spearman' && <p className="muted small">The interval of Spearman&apos;s rho is an approximation (Fisher&apos;s z with the Bonett-Wright standard error), not an exact interval.</p>}
        <AdjustSelect value={adjust} onChange={setAdjust} what={`several ${pairs === 'xy' && tableKind === 'xy' ? 'Y series' : 'pairs'}`} />
      </div>
    </AnalysisOptionsDialog>
  );
}
