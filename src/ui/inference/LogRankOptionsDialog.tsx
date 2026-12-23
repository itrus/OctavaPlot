import { useState } from 'react';
import { LOGRANK_INFO } from '../../model/inference/survival/logrank';
import { SURVIVAL_DISTRIBUTION_INFO, SURVIVAL_DISTRIBUTIONS } from '../../model/inference/survival/parametric';
import type { LogRankTest, LogRankWeights, SurvivalDistribution } from '../../model/types';
import { AnalysisOptionsDialog, ChoiceSelect, TypedField } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';
import { typedOptional } from '../../util/typedNumber';

/** A positive number as typed ("12", "2,5"), undefined when empty (automatic), null when it is not one. */
const parsePositive = (text: string): number | undefined | null => typedOptional(text, (v) => v > 0);

/**
 * The options of a log-rank analysis of a survival table: the weights (the log-rank test or the Peto-Peto test) and the confidence level of the
 * median survival and the hazard ratio. Run applies them (Options… at the top opens this window again), and the analysis runs in R with them.
 */
export function LogRankOptionsDialog({ test, level, display, tableName, groups, onApply, onClose }: {
  test: LogRankTest;
  /** The groups of the table that have subjects, in its order. */
  groups: Array<{ id: string; label: string }>;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: LogRankTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [weights, setWeights] = useState<LogRankWeights>(test.weights);
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const [tauText, setTauText] = useState(test.rmstTau === undefined ? '' : String(test.rmstTau));
  const [stepText, setStepText] = useState(test.riskStep === undefined ? '' : String(test.riskStep));
  const [reference, setReference] = useState(test.reference !== undefined && groups.some((g) => g.id === test.reference) ? test.reference : (groups[0]?.id ?? ''));
  const [parametric, setParametric] = useState<SurvivalDistribution | 'none'>(test.parametric ?? 'none');
  const tau = parsePositive(tauText);
  const step = parsePositive(stepText);
  const apply = () => chosenLevel !== null && tau !== null && step !== null && onApply({ weights, ...(parametric === 'none' ? {} : { parametric }), ...(reference !== '' && reference !== groups[0]?.id ? { reference } : {}), ...(tau === undefined ? {} : { rmstTau: tau }), ...(step === undefined ? {} : { riskStep: step }) }, chosenLevel, shown);
  return (
    <AnalysisOptionsDialog
      title="Log-rank test" onRun={apply} onClose={onClose} ready={chosenLevel !== null && tau !== null && step !== null} display={shown} onDisplay={setShown}
      more={<LevelInput text={levelField.text} onChange={levelField.setText} />}
      about={`In ${tableName} the time is the first column and each other column a group; each row is a subject, with 1 (the event) or 0 (censored) in the column of its group. Every group with subjects is compared; with two groups the hazard ratios are given, with three or more every pair of groups (the log-rank test for trend needs three or more).`}
    >
      <ProcedurePicker info={LOGRANK_INFO} value={weights} onChange={setWeights} />
      <div className="test-options">
        <ChoiceSelect label="Reference group (the hazard ratios and the RMST differences are against it)" name="Reference group" value={reference} onChange={setReference} options={groups.map((g) => [g.id, g.label] as const)} />
        <ChoiceSelect label="Parametric model (survreg: time ratios and medians of a distribution)" name="Parametric model" value={parametric} onChange={setParametric} options={[['none', 'None'], ...SURVIVAL_DISTRIBUTIONS.map((d) => [d, SURVIVAL_DISTRIBUTION_INFO[d].label] as const)]} />
        <TypedField label="RMST up to the time (empty = the shortest follow-up of the groups)" name="Time for the restricted mean survival time" text={tauText} onChange={setTauText} error={tau === null ? 'The time must be a number above 0, or empty.' : null} />
        <TypedField label="Step of the number-at-risk table (empty = chosen from the longest time)" name="Step of the times of the number-at-risk table" text={stepText} onChange={setStepText} error={step === null ? 'The step must be a number above 0, or empty.' : null} />
      </div>
    </AnalysisOptionsDialog>
  );
}
