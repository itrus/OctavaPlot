import { useState } from 'react';
import { comparedModel, linearModelLabel, MAX_POLYNOMIAL_DEGREE, polynomialDegree, powerName, Y_POWERS, yPower } from '../../model/inference/regression';
import { normalWeighting, WEIGHTING_CHOICES, weightingAbout } from '../../model/inference/models/weighting';
import type { FitWeighting, RegressionTest } from '../../model/types';
import { parseUnknownsText, unknownsToText } from '../../model/inference/unknowns/unknowns';
import { Modal } from '../dialogs/DialogShell';
import { parseQuantilesText, quantilesToText } from '../../model/inference/quantile/quantile';
import { normalRobust, ROBUST_CHOICES, type RobustPsi } from '../../model/inference/robust/robust';
import { UnknownsField } from './unknowns/UnknownsField';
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
  const [smoothOn, setSmoothOn] = useState(test.smooth === true);
  const [segmentedOn, setSegmentedOn] = useState(test.segmented === true);
  const [quantileText, setQuantileText] = useState(quantilesToText(test.quantiles));
  const [robustChoice, setRobustChoice] = useState<'none' | RobustPsi>(normalRobust(test.robust) ?? 'none');
  const [unknownsText, setUnknownsText] = useState(unknownsToText(test.unknowns));
  const degree = model === 'line' ? 1 : Number(model);
  const p = origin ? 1 : Number(power);
  // The models offered to compare with: every other one, none through the origin when a power of Y is fitted.
  const others = COMPARE_ALL.filter((c) => !(c.origin === origin && c.degree === degree) && !(c.origin && p !== 1));
  const other = others.find((c) => c.value === compare);
  const weighting = p === 1 && weights !== 'none' ? weights : undefined;
  const unknownsBlocked = degree > 1 ? 'Not read off a polynomial: it is not monotone, so a Y may give more than one X.' : p !== 1 ? 'Not read off a line fitted to a power of Y.' : weighting ? 'Not read off a weighted fit: there is no prediction variance at an unmeasured X.' : undefined;
  const robustBlocked = degree > 1 ? 'Not offered for a polynomial.' : p !== 1 ? 'Not offered for a line fitted to a power of Y.' : weighting ? 'Not offered with weights.' : undefined;
  const robust = robustBlocked === undefined && robustChoice !== 'none' ? robustChoice : undefined;
  const smoothBlocked = weighting ? 'Not offered with weights.' : undefined;
  const smooth = smoothBlocked === undefined && smoothOn ? (true as const) : undefined;
  const segmented = smoothBlocked === undefined && segmentedOn ? (true as const) : undefined;
  const quantileBlocked = robustBlocked;
  const typedQuantiles = parseQuantilesText(quantileText);
  const quantileOk = quantileBlocked !== undefined || typedQuantiles.error === undefined;
  const quantiles = quantileBlocked === undefined && typedQuantiles.values && typedQuantiles.values.length > 0 ? typedQuantiles.values : undefined;
  const typed = parseUnknownsText(unknownsText);
  const unknowns = unknownsBlocked === undefined && typed.values && typed.values.length > 0 ? typed.values : undefined;
  const chosenTest: RegressionTest = { origin, ...(unknowns ? { unknowns } : {}), ...(robust ? { robust } : {}), ...(quantiles ? { quantiles } : {}), ...(smooth ? { smooth } : {}), ...(segmented ? { segmented } : {}), ...(degree > 1 ? { degree } : {}), ...(p !== 1 ? { power: p } : {}), ...(weighting ? { weighting } : {}), ...(other ? { compareWith: { origin: other.origin, ...(other.degree > 1 ? { degree: other.degree } : {}) } } : {}) };
  const compareOptions: ReadonlyArray<readonly [CompareChoice, string]> = [['none', 'No other model'], ...others.map((c): readonly [CompareChoice, string] => [c.value, linearModelLabel(c.origin, c.degree).replace(/^a /, '').replace(/^./, (s) => s.toUpperCase())])];
  const y = p === 1 ? 'Y' : powerName(p);
  const terms = Array.from({ length: degree - 1 }, (_, i) => ` + B${i + 2} X^${i + 2}`).join('');
  const equation = origin ? `${y} = B1 X${terms}` : `${y} = B0 + B1 X${terms}`;
  return (
    <Modal title="Linear regression" confirmLabel="Run" onConfirm={() => chosen !== null && quantileOk && !(typed.error !== undefined && unknownsBlocked === undefined) && onApply(chosen, chosenTest, shown)} onClose={onClose} confirmDisabled={chosen === null || !quantileOk || (typed.error !== undefined && unknownsBlocked === undefined)}>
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
        <ChoiceSelect label="Robust fit (M-estimation) beside least squares" name="Robust fit" value={robustChoice} onChange={setRobustChoice} disabled={robustBlocked !== undefined} options={[['none', 'None'], ...ROBUST_CHOICES.map((c): readonly ['huber' | 'bisquare', string] => [c.value, c.label])]} />
        <p className="muted small">{robustBlocked ?? ROBUST_CHOICES.find((c) => c.value === robustChoice)?.about ?? 'The line refitted so that outliers pull less: each point gets a final weight (MASS::rlm). It adds a Robust fit tab and a Robust weights tab.'}</p>
        <CheckChoice checked={smoothOn && smoothBlocked === undefined} onChange={setSmoothOn} disabled={smoothBlocked !== undefined}>Smooth trend with a confidence band (mgcv::gam, amount of smoothing chosen by REML){smoothBlocked !== undefined ? ` — ${smoothBlocked}` : ''}</CheckChoice>
        <CheckChoice checked={segmentedOn && smoothBlocked === undefined} onChange={setSegmentedOn} disabled={smoothBlocked !== undefined}>Segmented regression: two lines joined at a breakpoint, with its interval (for a threshold or a change of trend){smoothBlocked !== undefined ? ` — ${smoothBlocked}` : ''}</CheckChoice>
        <UnknownsField text={quantileText} onChange={setQuantileText} blocked={quantileBlocked} error={typedQuantiles.error} label="Quantile regression: percentiles of Y at each X (optional)" name="Quantile regression percentiles" help="The line fitted at each percentile typed (for example 10 50 90; at most 9): the median line is hardly moved by outliers, and the other lines show how the spread changes with X. Adds a Quantile regression tab and a Quantile plot tab." />
        <UnknownsField text={unknownsText} onChange={setUnknownsText} blocked={unknownsBlocked} />
        <LevelInput text={levelField.text} onChange={levelField.setText} />
        <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
      </div>
    </Modal>
  );
}
