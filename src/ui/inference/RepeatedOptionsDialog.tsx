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
  const [correlation, setCorrelation] = useState<'compound' | 'ar1'>(test.correlation ?? 'compound');
  const [outcome, setOutcome] = useState<'normal' | 'binomial' | 'poisson'>(test.family ?? 'normal');
  const [shown, setShown] = useState(display);
  const family = procedure === 'rm_mixed' && outcome !== 'normal' ? outcome : undefined;
  const ar1 = procedure === 'rm_mixed' && correlation === 'ar1' && family === undefined;
  const apply = () => onApply({ procedure, postHoc, ...(ar1 ? { correlation: 'ar1' as const } : {}), ...(family ? { family } : {}) }, level, shown);
  const pairs = procedure === 'friedman' ? 'Paired Wilcoxon signed-rank tests, Holm adjustment' : procedure === 'rm_mixed' ? (family ? 'Wald z tests of the differences, Holm adjustment' : ar1 ? 'Wald t tests of the model means, Holm adjustment' : 'Kenward-Roger t tests of the model means, Holm adjustment') : 'Paired t tests, Holm adjustment';
  return (
    <AnalysisOptionsDialog
      title="Repeated measures" onRun={apply} onClose={onClose} display={shown} onDisplay={setShown}
      about={`In ${tableName} each column is a condition and each row a subject (the same subjects under every condition). ${procedure === 'rm_mixed' ? 'A subject with a value missing under a condition keeps its other values.' : 'A subject with a value missing under a condition is left out.'}`}
    >
      <ProcedurePicker info={REPEATED_INFO} value={procedure} onChange={setProcedure} />
      <div className="test-options">
        {procedure === 'rm_mixed' && <ChoiceSelect label="Outcome" value={outcome} onChange={setOutcome} options={[['normal', 'A measurement (normal errors)'], ['binomial', 'Yes or no: 0 or 1 (logistic, lme4::glmer)'], ['poisson', 'A count: 0, 1, 2, … (Poisson, lme4::glmer)']]} />}
        {family && <p className="muted small">A random intercept for each subject: each condition gets its {family === 'binomial' ? 'probability of a 1 and its odds ratios' : 'expected count and its rate ratios'} for a typical subject, a likelihood-ratio test of the conditions and, for 3 or more conditions, every pair. The tests are asymptotic: with few subjects the P values are too small. {family === 'binomial' ? 'A condition in which every outcome is alike has no finite estimate.' : ''}</p>}
        {procedure === 'rm_mixed' && !family && <ChoiceSelect label="Correlation within a subject" value={correlation} onChange={setCorrelation} options={[['compound', 'Compound symmetry (a random intercept)'], ['ar1', 'AR(1): conditions are visits, equally spaced, in the order of the columns']]} />}
        <ChoiceSelect label="Pairs of conditions" value={postHoc} onChange={setPostHoc} options={[['pairwise', pairs], ['none', 'None']]} />
      </div>
    </AnalysisOptionsDialog>
  );
}
