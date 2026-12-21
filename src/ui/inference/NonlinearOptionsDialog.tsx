import { useState } from 'react';
import { comparedCurve, constraintsProblem, nonlinearParameters, NONLINEAR_INFO } from '../../model/inference/nonlinear/nonlinear';
import { parsePercent } from '../../model/inference/logistic/logistic';
import { normalWeighting, WEIGHTING_CHOICES, weightingAbout } from '../../model/inference/models/weighting';
import type { FitWeighting, NonlinearModel, NonlinearTest, NonlinearXScale } from '../../model/types';
import { AnalysisOptionsDialog, CheckChoice, ChoiceSelect, TypedField } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';
import { constraintsOf, ParameterConstraints, rowsOf, type ConstraintRows } from './nonlinear/ParameterConstraints';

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
  const [compare, setCompare] = useState<NonlinearModel | 'none'>(comparedCurve(test) ?? 'none');
  const other = compare !== 'none' && compare !== model ? compare : undefined;
  const [rows, setRows] = useState<ConstraintRows>(rowsOf(test.constraints));
  const keys = nonlinearParameters(model, xScale).map((p) => p.key);
  const constraints = constraintsOf(rows, keys);
  const problem = constraints === null ? 'A fixed value or a bound is not a number.' : constraintsProblem({ model, xScale, constraints });
  const [profile, setProfile] = useState(test.profile === true);
  const [weights, setWeights] = useState<'none' | FitWeighting>(normalWeighting(test.weighting) ?? 'none');
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const dose = NONLINEAR_INFO[model].doseResponse;
  // The scale of X is asked for when either curve is a dose-response curve.
  const scaled = dose || (other !== undefined && NONLINEAR_INFO[other].doseResponse);
  const ecx = dose ? parsePercent(ecxText) : undefined;
  const apply = () => chosenLevel !== null && ecx !== null && problem === null && onApply({ model, xScale, ...(ecx === undefined ? {} : { ecx }), ...(other ? { compareWith: other } : {}), ...(constraints ? { constraints } : {}), ...(profile ? { profile: true } : {}), ...(weights !== 'none' ? { weighting: weights } : {}) }, chosenLevel, shown);
  return (
    <AnalysisOptionsDialog
      title="Nonlinear regression" onRun={apply} onClose={onClose} ready={chosenLevel !== null && ecx !== null && problem === null} display={shown} onDisplay={setShown}
      about={`A curve is fitted by nonlinear least squares (nls in R) to each Y series of ${tableName} on its X column; every replicate is a point of its own, and rows with a missing X or Y are left out. With two or more series each parameter is tested for being the same in all of them.`}
    >
      <ProcedurePicker info={NONLINEAR_INFO} value={model} onChange={setModel} />
      <p className="muted small">{NONLINEAR_INFO[model].equation}</p>
      <div className="test-options">
        {scaled && <ChoiceSelect label="X is" name="Scale of X" value={xScale} onChange={setXScale} options={[['conc', 'the concentration (X of 0 or less is left out)'], ['log10', 'the base 10 logarithm of the concentration']]} />}
        {dose && (
          <>
            <TypedField label="Also give the ECx for x = (percent, empty = none)" name="Percent of the effect for the ECx" text={ecxText} onChange={setEcxText} error={ecx === null ? 'The percent must be above 0 and below 100, or empty.' : null} />
          </>
        )}
        <p className="muted small">Parameters: free, fixed at a known value, or kept between bounds (nls with the port algorithm).</p>
        <ParameterConstraints model={model} xScale={xScale} rows={rows} onChange={setRows} />
        {problem !== null && <div className="field-error">{problem}</div>}
        <ChoiceSelect
          label="Compare with" name="Curve to compare with" value={other ?? 'none'} onChange={setCompare}
          options={[['none', 'No other curve'], ...(Object.keys(NONLINEAR_INFO) as NonlinearModel[]).filter((m) => m !== model).map((m): readonly [NonlinearModel, string] => [m, NONLINEAR_INFO[m].label])]}
        />
        {other && (
          <p className="muted small">
            {NONLINEAR_INFO[other].label} is fitted to the same points. When one curve is a special case of the other (three parameters within four, the hyperbola within a dose-response curve of the concentration, growth within decay) the extra sum-of-squares F test decides at 5%; otherwise the smaller AICc. The Akaike weights say how strongly the data support each.
          </p>
        )}
        <ChoiceSelect label="Weights" value={weights} onChange={setWeights} options={WEIGHTING_CHOICES} />
        {weights !== 'none' && <p className="muted small">{weightingAbout(weights)}</p>}
        <CheckChoice checked={profile} onChange={setProfile}>Also give profile-likelihood intervals of the parameters (confint of the nls fit; asymmetric, they respect the curve)</CheckChoice>
        <LevelInput text={levelField.text} onChange={levelField.setText} />
      </div>
    </AnalysisOptionsDialog>
  );
}
