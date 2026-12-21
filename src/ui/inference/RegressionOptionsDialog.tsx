import { useState } from 'react';
import { comparedModel, linearModelLabel, MAX_POLYNOMIAL_DEGREE, polynomialDegree, powerName, Y_POWERS, yPower } from '../../model/inference/regression';
import { normalWeighting, WEIGHTING_CHOICES, weightingAbout } from '../../model/inference/models/weighting';
import type { FitWeighting, RegressionTest } from '../../model/types';
import { Modal } from '../dialogs/DialogShell';
import { CheckChoice, ChoiceSelect } from './AnalysisOptions';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';

/** The shape of the fit as the window offers it: a straight line, or a polynomial of a degree from 2 up. */
type ModelChoice = 'line' | `${number}`;

const DEGREE_NAMES: Record<number, string> = { 2: 'quadratic', 3: 'cubic' };

const MODELS: ReadonlyArray<readonly [ModelChoice, string]> = [
  ['line', 'Straight line'],
  ...Array.from({ length: MAX_POLYNOMIAL_DEGREE - 1 }, (_, i): readonly [ModelChoice, string] => {
    const d = i + 2;
    return [`${d}`, `Polynomial of degree ${d}${DEGREE_NAMES[d] ? ` (${DEGREE_NAMES[d]})` : ''}`];
  }),
];

/** What is fitted on the Y side: Y as it is, or one of the powers of Y. */
type PowerChoice = `${number}`;
const POWERS: ReadonlyArray<readonly [PowerChoice, string]> = [['1', 'Y as it is'], ...Y_POWERS.map((p): readonly [PowerChoice, string] => [`${p}`, powerName(p)])];

const modelOf = (test: RegressionTest): ModelChoice => (polynomialDegree(test) > 1 ? `${polynomialDegree(test)}` : 'line');

/** The model to compare with: none, or a degree with or without the origin ("2", "2o"). */
type CompareChoice = 'none' | `${number}` | `${number}o`;
const compareOf = (test: RegressionTest): CompareChoice => {
  const c = comparedModel(test);
  return c ? (`${c.degree}${c.origin ? 'o' : ''}` as CompareChoice) : 'none';
};
const COMPARE_ALL: ReadonlyArray<{ value: CompareChoice; origin: boolean; degree: number }> = Array.from({ length: MAX_POLYNOMIAL_DEGREE }, (_, i) => i + 1).flatMap((degree) => [
  { value: `${degree}` as CompareChoice, origin: false, degree },
  { value: `${degree}o` as CompareChoice, origin: true, degree },
]);

/**
 * The options of a linear regression: the model (a straight line or a polynomial in X of degree 2 to 10), whether it is forced through the origin, the
 * power of Y it is fitted to (Y as it is, log Y, √Y, 1/Y, ...; not through the origin), the confidence level of the intervals of the coefficients and of
 * the bands, and the asterisks and digits of the results. The regression runs in R whenever they change. The options are few, so they are on one page.
 */
export function RegressionOptionsDialog({ level, test, display, tableName, onApply, onClose }: {
  level: number;
  test: RegressionTest;
  tableName: string;
  display: DisplayChoice;
  onApply: (level: number, test: RegressionTest, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const levelField = useLevelField(level);
  const chosen = levelField.level;
  const [model, setModel] = useState<ModelChoice>(modelOf(test));
  const [origin, setOrigin] = useState(test.origin);
  const [power, setPower] = useState<PowerChoice>(`${yPower(test)}`);
  const [shown, setShown] = useState(display);
  const [compare, setCompare] = useState<CompareChoice>(compareOf(test));
  const [weights, setWeights] = useState<'none' | FitWeighting>(normalWeighting(test.weighting) ?? 'none');
  const degree = model === 'line' ? 1 : Number(model);
  const p = origin ? 1 : Number(power);
  // The models offered to compare with: every other one, none through the origin when a power of Y is fitted.
  const others = COMPARE_ALL.filter((c) => !(c.origin === origin && c.degree === degree) && !(c.origin && p !== 1));
  const other = others.find((c) => c.value === compare);
  const weighting = p === 1 && weights !== 'none' ? weights : undefined;
  const chosenTest: RegressionTest = { origin, ...(degree > 1 ? { degree } : {}), ...(p !== 1 ? { power: p } : {}), ...(weighting ? { weighting } : {}), ...(other ? { compareWith: { origin: other.origin, ...(other.degree > 1 ? { degree: other.degree } : {}) } } : {}) };
  const compareOptions: ReadonlyArray<readonly [CompareChoice, string]> = [['none', 'No other model'], ...others.map((c): readonly [CompareChoice, string] => [c.value, linearModelLabel(c.origin, c.degree).replace(/^a /, '').replace(/^./, (s) => s.toUpperCase())])];
  const y = p === 1 ? 'Y' : powerName(p);
  const terms = Array.from({ length: degree - 1 }, (_, i) => ` + B${i + 2} X^${i + 2}`).join('');
  const equation = origin ? `${y} = B1 X${terms}` : `${y} = B0 + B1 X${terms}`;
  return (
    <Modal title="Linear regression" confirmLabel="Run" onConfirm={() => chosen !== null && onApply(chosen, chosenTest, shown)} onClose={onClose} confirmDisabled={chosen === null}>
      <p className="muted">
        A {degree > 1 ? 'polynomial' : 'straight line'} is fitted by least squares (lm in R) to each Y series of {tableName} on its X column; every replicate is a point of its own, and rows with a missing X or Y are left out.
      </p>
      <div className="test-options">
        <ChoiceSelect label="Model" value={model} options={MODELS} onChange={setModel} />
        <CheckChoice checked={origin} onChange={setOrigin}>Through the origin (0, 0): no intercept</CheckChoice>
        <ChoiceSelect label="Fit to" value={origin ? '1' : power} options={POWERS} onChange={setPower} disabled={origin} />
        <p className="muted small">
          {equation}.{' '}
          {origin && 'R squared is then measured about 0, not about the mean of Y, so it is not comparable with that of a fit with an intercept. A power of Y is not offered through the origin. '}
          {degree > 1 && `Each series needs at least ${degree + (origin ? 1 : 2)} points. The coefficients are those of the powers of X (R fits X ${origin ? 'scaled' : 'centred and scaled'}, then converts them). A high degree follows the scatter of the points rather than the relation, and a polynomial is not to be trusted beyond the data. `}
          {p !== 1 && `Every Y must be above 0. The coefficients, R squared and the checks are those of ${y}; the curve on a graph is taken back to the scale of Y. The Box-Cox power under the checks of a fit to Y suggests one.`}
        </p>
        <ChoiceSelect label="Weights" value={p === 1 ? weights : 'none'} options={WEIGHTING_CHOICES} onChange={setWeights} disabled={p !== 1} />
        <p className="muted small">
          {weighting ? weightingAbout(weighting) : 'Weighted least squares with fixed weights suits data whose scatter grows with the value (an assay). Not offered with a power of Y.'}
        </p>
        <ChoiceSelect label="Compare with" value={other ? compare : 'none'} options={compareOptions} onChange={setCompare} />
        {other && (
          <p className="muted small">
            The same points are fitted with {linearModelLabel(other.origin, other.degree)}{p !== 1 ? ` (to ${y})` : ''}. When one model is a special case of the other the extra sum-of-squares F test decides at 5%; otherwise the smaller AICc. The Akaike weights say how strongly the data support each.
          </p>
        )}
        <LevelInput text={levelField.text} onChange={levelField.setText} />
        <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
      </div>
    </Modal>
  );
}
