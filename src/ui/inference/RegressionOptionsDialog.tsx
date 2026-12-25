import { useState } from 'react';
import { comparedModel, linearModelLabel, MAX_POLYNOMIAL_DEGREE, polynomialDegree, powerName, Y_POWERS, yPower } from '../../model/inference/regression';
import { normalWeighting, WEIGHTING_CHOICES, weightingAbout } from '../../model/inference/models/weighting';
import type { FitWeighting, RegressionTest } from '../../model/types';
import { parseUnknownsText, unknownsToText } from '../../model/inference/unknowns/unknowns';
import { parseSegmentedAt, parseSmoothText, SMOOTH_K_DEFAULT, SMOOTH_SPAN_DEFAULT } from '../../model/inference/regressionSettings';
import { parseQuantilesText, quantilesToText } from '../../model/inference/quantile/quantile';
import { MethodField, useFitMethod } from './rout/RoutField';
import { normalRobust, ROBUST_CHOICES, type RobustPsi } from '../../model/inference/robust/robust';
import { UnknownsField } from './unknowns/UnknownsField';
import { AnalysisOptionsDialog, CheckChoice, ChoiceSelect, TypedField } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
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
 * the bands, and the asterisks and digits of the results. The regression runs in R whenever they change. The model is on the first tab, the analyses added beside it on the second, the confidence level and the display on More.
 */
export function RegressionOptionsDialog({ level, isNew = false, test, display, tableName, onApply, onClose }: {
  level: number;
  test: RegressionTest;
  /** A regression just made: it starts with the robust method. */
  isNew?: boolean;
  tableName: string;
  display: DisplayChoice;
  onApply: (level: number, test: RegressionTest, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const levelField = useLevelField(level);
  const chosen = levelField.level;
  const [model, setModel] = useState<ModelChoice>(modelOf(test));
  const [origin, setOrigin] = useState(test.origin);
  const [compareLinesOn, setCompareLinesOn] = useState(test.compareLines === true);
  const [power, setPower] = useState<PowerChoice>(`${yPower(test)}`);
  const [shown, setShown] = useState(display);
  const [compare, setCompare] = useState<CompareChoice>(compareOf(test));
  const [weights, setWeights] = useState<'none' | FitWeighting>(normalWeighting(test.weighting) ?? 'none');
  const [smoothOn, setSmoothOn] = useState(test.smooth === true);
  const [smoothMethod, setSmoothMethod] = useState<'gam' | 'loess'>(test.smoothMethod === 'loess' ? 'loess' : 'gam');
  const [smoothKText, setSmoothKText] = useState(String(test.smoothK ?? SMOOTH_K_DEFAULT));
  const [smoothSpanText, setSmoothSpanText] = useState(String(test.smoothSpan ?? SMOOTH_SPAN_DEFAULT));
  const [segmentedOn, setSegmentedOn] = useState(test.segmented === true);
  const [segmentedAtText, setSegmentedAtText] = useState(test.segmentedAt === undefined ? '' : String(test.segmentedAt));
  const [segmentedJump, setSegmentedJump] = useState(test.segmentedJump === true);
  const [quantileText, setQuantileText] = useState(quantilesToText(test.quantiles));
  const [robustChoice, setRobustChoice] = useState<'none' | RobustPsi>(normalRobust(test.robust) ?? 'none');
  const [unknownsText, setUnknownsText] = useState(unknownsToText(test.unknowns));
  const [growthOn, setGrowthOn] = useState(test.growth !== undefined);
  const [growthRandom, setGrowthRandom] = useState<'slope' | 'intercept'>(test.growth?.random ?? 'slope');
  const fit = useFitMethod(test, isNew);
  const irls = fit.method === 'irls';
  const degree = model === 'line' ? 1 : Number(model);
  // The robust fit is of Y as it is, without weights.
  const p = origin || irls ? 1 : Number(power);
  // The models offered to compare with: every other one, none through the origin when a power of Y is fitted.
  const others = COMPARE_ALL.filter((c) => !(c.origin === origin && c.degree === degree) && !(c.origin && p !== 1));
  const weighting = !irls && p === 1 && weights !== 'none' ? weights : undefined;
  // A comparison of models is not offered with weights estimated from the data (contract 68).
  const other = weighting === 'power' ? undefined : others.find((c) => c.value === compare);
  const unknownsBlocked = degree > 1 ? 'Not read off a polynomial: it is not monotone, so a Y may give more than one X.' : p !== 1 ? 'Not read off a line fitted to a power of Y.' : weighting ? 'Not read off a weighted fit: there is no prediction variance at an unmeasured X.' : undefined;
  const robustBlocked = degree > 1 ? 'Not offered for a polynomial.' : p !== 1 ? 'Not offered for a line fitted to a power of Y.' : weighting ? 'Not offered with weights.' : undefined;
  const robust = robustBlocked === undefined && robustChoice !== 'none' ? robustChoice : undefined;
  const routBlocked = p !== 1 ? 'not offered for a line fitted to a power of Y' : weighting ? 'not offered with weights' : undefined;
  const rout = fit.method === 'rout' && routBlocked === undefined ? fit.q : undefined;
  const smoothBlocked = weighting ? 'Not offered with weights.' : undefined;
  const smooth = smoothBlocked === undefined && smoothOn ? (true as const) : undefined;
  const segmented = smoothBlocked === undefined && segmentedOn ? (true as const) : undefined;
  const typedAt = parseSegmentedAt(segmentedAtText);
  const segmentedError = segmented === undefined ? undefined : typedAt.error;
  const segmentedParts: Pick<RegressionTest, 'segmentedAt' | 'segmentedJump'> = segmented === undefined || segmentedError !== undefined ? {} : { ...(typedAt.value !== undefined ? { segmentedAt: typedAt.value } : {}), ...(segmentedJump ? { segmentedJump: true as const } : {}) };
  const typedK = parseSmoothText(smoothKText, 'k');
  const typedSpan = parseSmoothText(smoothSpanText, 'span');
  const smoothError = smooth === undefined ? undefined : smoothMethod === 'loess' ? typedSpan.error : typedK.error;
  const smoothParts: Pick<RegressionTest, 'smoothMethod' | 'smoothK' | 'smoothSpan'> = smooth === undefined || smoothError !== undefined ? {} : smoothMethod === 'loess' ? { smoothMethod: 'loess', ...(typedSpan.value !== undefined && typedSpan.value !== SMOOTH_SPAN_DEFAULT ? { smoothSpan: typedSpan.value } : {}) } : typedK.value !== undefined && typedK.value !== SMOOTH_K_DEFAULT ? { smoothK: typedK.value } : {};
  const quantileBlocked = robustBlocked;
  const typedQuantiles = parseQuantilesText(quantileText);
  const quantileOk = quantileBlocked !== undefined || typedQuantiles.error === undefined;
  const quantiles = quantileBlocked === undefined && typedQuantiles.values && typedQuantiles.values.length > 0 ? typedQuantiles.values : undefined;
  const typed = parseUnknownsText(unknownsText);
  const unknowns = unknownsBlocked === undefined && typed.values && typed.values.length > 0 ? typed.values : undefined;
  const compareLinesBlocked = origin ? 'Not offered for a line through the origin.' : degree > 1 ? 'Not offered for a polynomial.' : p !== 1 ? 'Not offered for a line fitted to a power of Y.' : weighting ? 'Not offered with weights.' : undefined;
  const compareLines = compareLinesBlocked === undefined && compareLinesOn ? (true as const) : undefined;
  const chosenTest: RegressionTest = irls ? { origin, irls: true, ...(fit.irlsMax !== undefined ? { irlsMax: fit.irlsMax } : {}), ...(degree > 1 ? { degree } : {}) } : { origin, ...(rout !== undefined ? { rout } : {}), ...(compareLines ? { compareLines } : {}), ...(unknowns ? { unknowns } : {}), ...(robust ? { robust } : {}), ...(quantiles ? { quantiles } : {}), ...(smooth ? { smooth, ...smoothParts } : {}), ...(segmented ? { segmented, ...segmentedParts } : {}), ...(degree > 1 ? { degree } : {}), ...(p !== 1 ? { power: p } : {}), ...(weighting ? { weighting } : {}), ...(other ? { compareWith: { origin: other.origin, ...(other.degree > 1 ? { degree: other.degree } : {}) } } : {}) };
  const compareOptions: ReadonlyArray<readonly [CompareChoice, string]> = [['none', 'No other model'], ...others.map((c): readonly [CompareChoice, string] => [c.value, linearModelLabel(c.origin, c.degree).replace(/^a /, '').replace(/^./, (s) => s.toUpperCase())])];
  const y = p === 1 ? 'Y' : powerName(p);
  const terms = Array.from({ length: degree - 1 }, (_, i) => ` + B${i + 2} X^${i + 2}`).join('');
  const equation = origin ? `${y} = B1 X${terms}` : `${y} = B0 + B1 X${terms}`;
  const ready = growthOn ? chosen !== null : chosen !== null && ((irls && fit.maxError === null) || (!irls && (routBlocked !== undefined || fit.error === null) && smoothError === undefined && segmentedError === undefined && quantileOk && !(typed.error !== undefined && unknownsBlocked === undefined)));
  const added = (
    <div className="test-options">
      <ChoiceSelect label="Robust fit (M-estimation) beside least squares" name="Robust fit" value={robustChoice} onChange={setRobustChoice} disabled={robustBlocked !== undefined} options={[['none', 'None'], ...ROBUST_CHOICES.map((c): readonly ['huber' | 'bisquare', string] => [c.value, c.label])]} />
      <p className="muted small">{robustBlocked ?? ROBUST_CHOICES.find((c) => c.value === robustChoice)?.about ?? 'The line refitted so that outliers pull less: each point gets a final weight (MASS::rlm). It adds a Robust fit tab and a Robust weights tab.'}</p>
      <CheckChoice checked={smoothOn && smoothBlocked === undefined} onChange={setSmoothOn} disabled={smoothBlocked !== undefined}>Smooth trend with a confidence band{smoothBlocked !== undefined ? ` — ${smoothBlocked}` : ''}</CheckChoice>
      {smoothOn && smoothBlocked === undefined && (
        <>
          <ChoiceSelect label="Smooth method" value={smoothMethod} onChange={setSmoothMethod} options={[['gam', 'Penalised spline (mgcv::gam, smoothing chosen by REML)'], ['loess', 'Local regression (loess, span chosen by you)']]} />
          {smoothMethod === 'gam'
            ? <TypedField label="Basis dimension k (4 to 50)" name="Smooth basis dimension k" text={smoothKText} onChange={setSmoothKText} error={typedK.error ?? null} inputMode="numeric" />
            : <TypedField label="Span (0.1 to 1)" name="Smooth span" text={smoothSpanText} onChange={setSmoothSpanText} error={typedSpan.error ?? null} />}
          <p className="muted small">
            {smoothMethod === 'gam'
              ? 'k is the most bend the spline may have (its effective degrees of freedom stay below k - 1); the amount of smoothing within that is chosen from the data. The result gives an F test of a trend and one against a straight line. A larger k is needed when the effective degrees of freedom come close to k - 1.'
              : 'At each X a quadratic is fitted to the nearest share of the points given by the span (a larger span is smoother). The band is approximate. There is no test of a trend or of a bend.'}
          </p>
        </>
      )}
      <CheckChoice checked={compareLinesOn && compareLinesBlocked === undefined} onChange={setCompareLinesOn} disabled={compareLinesBlocked !== undefined}>Compare the lines of the series: equal slopes? same height? (needs 2 or more series)</CheckChoice>
      {compareLinesBlocked !== undefined && <p className="muted small">{compareLinesBlocked}</p>}
      <CheckChoice checked={segmentedOn && smoothBlocked === undefined} onChange={setSegmentedOn} disabled={smoothBlocked !== undefined}>Segmented regression: two lines joined at a breakpoint, with its interval (for a threshold or a change of trend){smoothBlocked !== undefined ? ` — ${smoothBlocked}` : ''}</CheckChoice>
      {segmentedOn && smoothBlocked === undefined && (
        <>
          <TypedField label="Breakpoint given at X (empty: searched)" name="Segmented breakpoint given" text={segmentedAtText} onChange={setSegmentedAtText} error={typedAt.error ?? null} />
          <CheckChoice checked={segmentedJump} onChange={setSegmentedJump}>Allow a jump (a step) at the breakpoint besides the change of slope</CheckChoice>
          <p className="muted small">A given breakpoint (a known threshold, such as a dose or a date) is not estimated: the fit is then conditional on it, and it has no interval. A jump adds one parameter; with a searched breakpoint the jump needs at least 5 different X.</p>
        </>
      )}
      <UnknownsField text={quantileText} onChange={setQuantileText} blocked={quantileBlocked} error={typedQuantiles.error} label="Quantile regression: percentiles of Y at each X (optional)" name="Quantile regression percentiles" help="The line fitted at each percentile typed (for example 10 50 90; at most 9): the median line is hardly moved by outliers, and the other lines show how the spread changes with X. Adds a Quantile regression tab and a Quantile plot tab." />
      <UnknownsField text={unknownsText} onChange={setUnknownsText} blocked={unknownsBlocked} />
    </div>
  );
  return (
    <AnalysisOptionsDialog
      title="Linear regression" onRun={() => ready && chosen !== null && onApply(chosen, growthOn ? { origin: false, growth: { random: growthRandom } } : chosenTest, shown)} onClose={onClose} ready={ready} display={shown} onDisplay={setShown} mainLabel="Model"
      about={growthOn ? `Growth curves: the values of ${tableName} over time (X), each Y series a group and each of its replicate columns a subject, are analysed together by a mixed-effects model (lme4), and the average slopes of the groups are compared.` : `A ${degree > 1 ? 'polynomial' : 'straight line'} is fitted by least squares (lm in R) to each Y series of ${tableName} on its X column; every replicate is a point of its own, and rows with a missing X or Y are left out.`}
      tabs={growthOn || irls ? [] : [{ id: 'added', label: 'Added analyses', content: added }]}
      more={<LevelInput text={levelField.text} onChange={levelField.setText} />}
    >
      <div className="test-options">
        <CheckChoice checked={growthOn} onChange={setGrowthOn}>Growth curves: a mixed-effects model over time, each replicate column a subject (X = the time), to compare the slopes of the groups; the visits may differ and some may be missed</CheckChoice>
      </div>
      {growthOn && (
        <div className="test-options">
          <ChoiceSelect label="Each subject has" name="Random effects of the subjects" value={growthRandom} onChange={setGrowthRandom} options={[['slope', 'Its own intercept and slope (correlated)'], ['intercept', 'Its own intercept only']]} />
          <p className="muted small">A random slope lets the subjects grow at different rates, which is what makes the test of the groups\' slopes honest; the intercept alone assumes that every subject of a group grows at the same rate. Visits at different times: give each its own row and leave the cells of the other subjects empty. Each group needs at least 2 subjects, and the model at least 3 subjects with 2 values each. The intercept is the value at X = 0; the time is not centred. The Kenward-Roger approximation gives the degrees of freedom.</p>
        </div>
      )}
      {!growthOn && <div className="test-options">
        <MethodField fit={fit} routBlocked={routBlocked} />
        <ChoiceSelect label="Model" value={model} options={MODELS} onChange={setModel} />
        <CheckChoice checked={origin} onChange={setOrigin}>Through the origin (0, 0): no intercept</CheckChoice>
        <ChoiceSelect label="Fit to" value={origin || irls ? '1' : power} options={POWERS} onChange={setPower} disabled={origin || irls} />
        <p className="muted small">
          {equation}.{' '}
          {origin && 'R squared is then measured about 0, not about the mean of Y, so it is not comparable with that of a fit with an intercept. A power of Y is not offered through the origin. '}
          {degree > 1 && `Each series needs at least ${degree + (origin ? 1 : 2)} points. The coefficients are those of the powers of X (R fits X ${origin ? 'scaled' : 'centred and scaled'}, then converts them). A high degree follows the scatter of the points rather than the relation, and a polynomial is not to be trusted beyond the data. `}
          {p !== 1 && `Every Y must be above 0. The coefficients, R squared and the checks are those of ${y}; the curve on a graph is taken back to the scale of Y. The Box-Cox power under the checks of a fit to Y suggests one.`}
        </p>
        <ChoiceSelect label="Weights" value={p === 1 && !irls ? weights : 'none'} options={WEIGHTING_CHOICES} onChange={setWeights} disabled={p !== 1 || irls} />
        <p className="muted small">
          {weighting ? weightingAbout(weighting) : 'Weighted least squares with fixed weights suits data whose scatter grows with the value (an assay). Not offered with a power of Y.'}
        </p>
        <ChoiceSelect label="Compare with" value={other && !irls ? compare : 'none'} options={compareOptions} onChange={setCompare} disabled={weighting === 'power' || irls} />
        {weighting === 'power' && <p className="muted small">Not offered with weights estimated from the data: each model would estimate its own θ.</p>}
        {other && !irls && (
          <p className="muted small">
            The same points are fitted with {linearModelLabel(other.origin, other.degree)}{p !== 1 ? ` (to ${y})` : ''}. When one model is a special case of the other the extra sum-of-squares F test decides at 5%; otherwise the smaller AICc. The Akaike weights say how strongly the data support each.
          </p>
        )}
      </div>}
    </AnalysisOptionsDialog>
  );
}
