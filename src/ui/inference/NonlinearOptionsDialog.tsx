import { useState } from 'react';
import { comparedCurve, constraintsProblem, nonlinearParameters, NONLINEAR_INFO } from '../../model/inference/nonlinear/nonlinear';
import { parsePercent } from '../../model/inference/logistic/logistic';
import { normalWeighting, WEIGHTING_CHOICES, weightingAbout } from '../../model/inference/models/weighting';
import { normalArea } from '../../model/inference/area/area';
import { parseQuantitiesText, quantitiesToText } from '../../model/inference/quantities/quantities';
import { BOOTSTRAP_DEFAULT, BOOTSTRAP_MIN, NL_BOOTSTRAP_MAX, normalNlBootstrap } from '../../model/inference/bootstrap/bootstrap';
import { defaultRandom, normalRandom } from '../../model/inference/nlmixed/nlmixed';
import { typedNumber } from '../../util/typedNumber';
import { parseUnknownsText, unknownsToText } from '../../model/inference/unknowns/unknowns';
import type { FitWeighting, NonlinearModel, NonlinearTest, NonlinearXScale } from '../../model/types';
import { AnalysisOptionsDialog, CheckChoice, ChoiceSelect, TypedField } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { ProcedurePicker } from './ProcedurePicker';
import { CurveSketch } from './nonlinear/CurveSketch';
import { MethodField, useFitMethod } from './rout/RoutField';
import { UnknownsField } from './unknowns/UnknownsField';
import { constraintsOf, ParameterConstraints, rowsOf, type ConstraintRows } from './nonlinear/ParameterConstraints';

/**
 * The options of a nonlinear regression of an XY table: the curve, for a dose-response curve whether X is the concentration or its logarithm and
 * an ECx to report, and the confidence level of the intervals. Run applies them (Options… at the top opens this window again), and the analysis
 * runs in R with them.
 */
export function NonlinearOptionsDialog({ isNew = false, test, level, display, tableName, series, onApply, onClose }: {
  test: NonlinearTest;
  /** A curve not yet fitted: it starts with the robust method. */
  isNew?: boolean;
  level: number;
  tableName: string;
  /** The series of the table: the reference of the relative potency is one of them. */
  series: ReadonlyArray<{ id: string; label: string }>;
  display: DisplayChoice;
  onApply: (test: NonlinearTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [model, setModel] = useState<NonlinearModel>(test.model);
  // What the X column holds; with a log X asked for, the X column holds concentrations and the fit of a dose-response curve is on their log10.
  const [xData, setXScale] = useState<NonlinearXScale>(test.logX ? 'conc' : test.xScale);
  const [logAsked, setLogAsked] = useState(test.logX === true);
  const [ecxText, setEcxText] = useState(test.ecx === undefined ? '' : String(test.ecx));
  const [compare, setCompare] = useState<NonlinearModel | 'none'>(comparedCurve(test) ?? 'none');
  const [weights, setWeights] = useState<'none' | FitWeighting>(normalWeighting(test.weighting) ?? 'none');
  // A comparison of curves is not offered with weights estimated from the data (contract 68).
  const listed = compare !== 'none' && compare !== model && weights !== 'power' ? compare : undefined;
  const [rows, setRows] = useState<ConstraintRows>(rowsOf(test.constraints));
  // X that is a logarithm already cannot go on a log axis.
  const alreadyLog = NONLINEAR_INFO[model].doseResponse && xData === 'log10';
  const logX = logAsked && !alreadyLog;
  const other = listed !== undefined && comparedCurve({ model, compareWith: listed, ...(logX ? { logX: true as const } : {}) }) !== undefined ? listed : undefined;
  const xScale: NonlinearXScale = logX ? (NONLINEAR_INFO[model].doseResponse ? 'log10' : 'conc') : xData;
  const logged = logX ? { logX: true as const } : {};
  const keys = nonlinearParameters(model, xScale).map((p) => p.key);
  const constraints = constraintsOf(rows, keys);
  const problem = constraints === null ? 'A fixed value or a bound is not a number.' : constraintsProblem({ model, xScale, constraints });
  const [profile, setProfile] = useState(test.profile === true);
  const [compareSeries, setCompareSeries] = useState(test.compareSeries === true);
  const [unknownsText, setUnknownsText] = useState(unknownsToText(test.unknowns));
  const [potencyRef, setPotencyRef] = useState<string>(test.potency && series.some((s) => s.id === test.potency?.reference) ? test.potency.reference : 'none');
  const [areaFrom, setAreaFrom] = useState(test.area ? String(test.area.from) : '');
  const [areaTo, setAreaTo] = useState(test.area ? String(test.area.to) : '');
  const [bootstrapOn, setBootstrapOn] = useState(test.bootstrap !== undefined);
  const [bootstrapText, setBootstrapText] = useState(String(test.bootstrap ?? BOOTSTRAP_DEFAULT));
  const [quantitiesText, setQuantitiesText] = useState(quantitiesToText(test.quantities));
  const [predictText, setPredictText] = useState(unknownsToText(test.predict));
  const [mixedOn, setMixedOn] = useState(test.mixed !== undefined);
  const [randomKeys, setRandomKeys] = useState<string[]>(test.mixed?.random ?? []);
  const fit = useFitMethod(test, isNew);
  const irls = fit.method === 'irls';
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const dose = NONLINEAR_INFO[model].doseResponse;
  // The scale of X is asked for when either curve is a dose-response curve.
  const scaled = dose || (other !== undefined && NONLINEAR_INFO[other].doseResponse);
  const ecx = dose ? parsePercent(ecxText) : undefined;
  const routBlocked = weights !== 'none' ? 'not offered with weights' : undefined;
  const rout = fit.method === 'rout' && routBlocked === undefined ? fit.q : undefined;
  const unknownsBlocked = weights !== 'none' ? 'Not read off a weighted fit: there is no prediction variance at an unmeasured X.' : undefined;
  const typed = parseUnknownsText(unknownsText);
  const unknownsOk = unknownsBlocked !== undefined || typed.error === undefined;
  const unknowns = unknownsBlocked === undefined && typed.values && typed.values.length > 0 ? typed.values : undefined;
  const potencyBlocked = !dose ? 'Relative potency is for the dose-response curves.' : model === 'dr5' ? 'Relative potency is for the 4PL and 3PL curves.' : series.length < 2 ? 'Relative potency needs two or more series.' : weights !== 'none' ? 'Not with weights.' : constraints && Object.keys(constraints).length > 0 ? 'Not with fixed or bounded parameters.' : undefined;
  const potency = potencyBlocked === undefined && potencyRef !== 'none' ? { reference: potencyRef } : undefined;
  const areaAsked = areaFrom.trim() !== '' || areaTo.trim() !== '';
  const from = typedNumber(areaFrom), to = typedNumber(areaTo);
  const areaError = !areaAsked ? null : from === null || to === null ? 'Both limits must be numbers.' : !(from < to) ? 'The first limit must be below the second.' : null;
  const area = areaAsked && areaError === null ? normalArea({ from, to }) : undefined;
  const bootstrapBlocked = weights === 'power' ? 'Not offered with weights estimated from the data.' : undefined;
  const resamples = typedNumber(bootstrapText);
  const bootstrapError = bootstrapOn && bootstrapBlocked === undefined && normalNlBootstrap(resamples) === undefined ? `The number of resamples must be a whole number from ${BOOTSTRAP_MIN} to ${NL_BOOTSTRAP_MAX}.` : null;
  const bootstrap = bootstrapOn && bootstrapBlocked === undefined && bootstrapError === null ? normalNlBootstrap(resamples) : undefined;
  const typedQuantities = parseQuantitiesText(quantitiesText);
  const quantitiesOk = typedQuantities.error === undefined;
  const quantities = typedQuantities.values;
  const typedPredict = parseUnknownsText(predictText);
  const predictOk = typedPredict.error === undefined;
  const predict = typedPredict.values && typedPredict.values.length > 0 ? typedPredict.values : undefined;
  // The random parameters that exist on this curve and scale; at least one is needed (the location parameter is the first choice).
  const randomChosen = mixedOn ? normalRandom(randomKeys.length === 0 ? [defaultRandom(model, dose ? xScale : 'conc')] : randomKeys, model, dose ? xScale : 'conc') : [];
  const ready = mixedOn ? chosenLevel !== null : irls ? chosenLevel !== null && fit.maxError === null && ecx !== null && problem === null : chosenLevel !== null && (routBlocked !== undefined || fit.error === null) && ecx !== null && problem === null && unknownsOk && predictOk && quantitiesOk && bootstrapError === null && areaError === null;
  const apply = () => ready && chosenLevel !== null && (mixedOn ? onApply({ model, xScale, ...logged, mixed: { random: randomChosen } }, chosenLevel, shown) : ecx !== null && onApply(irls ? { model, xScale, ...logged, irls: true, ...(fit.irlsMax !== undefined ? { irlsMax: fit.irlsMax } : {}), ...(ecx === undefined ? {} : { ecx }), ...(constraints ? { constraints } : {}) } : { model, xScale, ...logged, ...(rout !== undefined ? { rout } : {}), ...(bootstrap !== undefined ? { bootstrap } : {}), ...(quantities ? { quantities } : {}), ...(predict ? { predict } : {}), ...(area ? { area } : {}), ...(unknowns ? { unknowns } : {}), ...(potency ? { potency } : {}), ...(ecx === undefined ? {} : { ecx }), ...(other ? { compareWith: other } : {}), ...(compareSeries ? { compareSeries: true as const } : {}), ...(constraints ? { constraints } : {}), ...(profile ? { profile: true } : {}), ...(weights !== 'none' ? { weighting: weights } : {}) }, chosenLevel, shown));
  const comparing = (
    <div className="test-options">
      {irls && <p className="muted small">The robust fit has no comparisons: choose Least squares on the Fit tab.</p>}
      <CheckChoice checked={compareSeries && !irls} onChange={setCompareSeries} disabled={irls}>Compare the series: is each parameter the same in all of them? (extra sum-of-squares F test; two or more series)</CheckChoice>
      <ChoiceSelect
        label="Compare with" name="Curve to compare with" value={irls ? 'none' : other ?? 'none'} onChange={setCompare} disabled={weights === 'power' || irls}
        options={[['none', 'No other curve'], ...(Object.keys(NONLINEAR_INFO) as NonlinearModel[]).filter((m) => m !== model && (!(logX && dose) || NONLINEAR_INFO[m].doseResponse)).map((m): readonly [NonlinearModel, string] => [m, NONLINEAR_INFO[m].label])]}
      />
      {weights === 'power' && <p className="muted small">Not offered with weights estimated from the data: each curve would estimate its own θ.</p>}
      {other && !irls && (
        <p className="muted small">
          {NONLINEAR_INFO[other].label} is fitted to the same points. When one curve is a special case of the other (3PL within 4PL, both within 5PL, the hyperbola within a dose-response curve of the concentration, growth within decay) the extra sum-of-squares F test decides at 5%; otherwise the smaller AICc. The Akaike weights say how strongly the data support each.
        </p>
      )}
    </div>
  );
  const added = (
    <div className="test-options">
      <ChoiceSelect
        label="Relative potency: reference series" name="Reference series of the relative potency" value={potencyRef} onChange={setPotencyRef} disabled={potencyBlocked !== undefined}
        options={[['none', 'None'], ...series.map((s): readonly [string, string] => [s.id, s.label])]}
      />
      <p className="muted small">{potencyBlocked ?? 'Each other series is fitted together with the reference, sharing Bottom, Top and the Hill slope, with its own EC50: the relative potency is EC50 of the reference over EC50 of the series, with an interval and the test of parallelism.'}</p>
      <TypedField label="Area under the curve: from X (empty = none)" name="Area from X" text={areaFrom} onChange={setAreaFrom} error={areaError} />
      <TypedField label="Area under the curve: to X" name="Area to X" text={areaTo} onChange={setAreaTo} error={null} />
      <p className="muted small">The integral of the fitted curve between the two values of X (the X of the fit: the log10 of the concentration on a log scale), with a delta-method interval.</p>
      <label className="choice-label">
        <span>Own quantities: name = formula, one per line (optional)</span>
        <textarea className="test-value" aria-label="Own quantities" rows={3} value={quantitiesText} onChange={(e) => setQuantitiesText(e.target.value)} spellCheck={false} aria-invalid={typedQuantities.error !== undefined} />
      </label>
      {typedQuantities.error && <div className="field-error">{typedQuantities.error}</div>}
      <p className="muted small">A formula in the parameters of the curve ({keys.join(', ')}), numbers, + - * / ^, brackets and exp, log, log10, log2, sqrt, abs, for example Span = top - bottom. Each gets a standard error and an interval by the delta method.</p>
      <UnknownsField text={predictText} onChange={setPredictText} label="Fitted Y at chosen X (optional)" name="Fitted Y at X" help="The fitted Y at each X typed (the X of the fit: the log10 of the concentration on a log scale), with a confidence interval and the interval of a new measurement." />
      <UnknownsField text={unknownsText} onChange={setUnknownsText} blocked={unknownsBlocked} />
    </div>
  );
  const parameters = (
    <div className="test-options">
      {mixedOn ? (
        <>
          {mixedOn && (
            <fieldset className="choice-label">
              <legend>Parameters that vary between subjects (random effects)</legend>
              {keys.map((k) => (
                <CheckChoice key={k} checked={randomChosen.includes(k)} disabled={randomChosen.length === 1 && randomChosen.includes(k)} onChange={(on) => setRandomKeys(on ? [...randomChosen, k] : randomChosen.filter((x) => x !== k))}>{nonlinearParameters(model, xScale).find((p) => p.key === k)?.name ?? k}</CheckChoice>
              ))}
            </fieldset>
          )}
          {mixedOn && <p className="muted small">The others have one value for all the series. A random effect is independent of the others; a parameter whose variation between subjects is about 0 is better left out. The curve is first fitted to all the points together, to start from.</p>}
        </>
      ) : (
        <>
          <p className="muted small">The fit keeps to these limits (nls with the port algorithm). The limit itself is allowed: an estimate can end on it.</p>
          <ParameterConstraints model={model} xScale={xScale} rows={rows} onChange={setRows} />
          {problem !== null && <div className="field-error">{problem}</div>}
        </>
      )}
    </div>
  );
  const fitting = (
    <div className="test-options">
      <CheckChoice checked={logX} onChange={setLogAsked} disabled={alreadyLog}>Log-transformed X (log10): graphs of this curve get a log X axis{alreadyLog ? ' — X is a logarithm already' : ''}</CheckChoice>
      {logX && <p className="muted small">{dose ? 'The dose-response curve is fitted to log10 of the X column and gives the LogEC50; rows with X of 0 or less are left out. Other X values you type (area limits, chosen X) are logarithms too.' : 'The curve and its parameters stay in the units of X (the fit is the same on either axis); points with X of 0 or less do not show on a log axis.'}</p>}
      <CheckChoice checked={mixedOn} onChange={setMixedOn}>Mixed-effects model: every Y series is a subject with the same curve; chosen parameters vary between subjects (nlme, maximum likelihood; at least 3 series)</CheckChoice>
      {!mixedOn && (
        <>
          <MethodField fit={fit} routBlocked={routBlocked} />
          {scaled && <ChoiceSelect label="X is" name="Scale of X" value={xData} onChange={setXScale} options={[['conc', 'the concentration (X of 0 or less is left out)'], ['log10', 'the base 10 logarithm of the concentration']]} />}
          {dose && <TypedField label="Also give the ECx for x = (percent, empty = none)" name="Percent of the effect for the ECx" text={ecxText} onChange={setEcxText} error={ecx === null ? 'The percent must be above 0 and below 100, or empty.' : null} />}
          <ChoiceSelect label="Weights" value={irls ? 'none' : weights} onChange={setWeights} options={WEIGHTING_CHOICES} disabled={irls} />
          {!irls && weights !== 'none' && <p className="muted small">{weightingAbout(weights)}</p>}
        </>
      )}
    </div>
  );
  return (
    <AnalysisOptionsDialog
      title="Nonlinear regression" onRun={apply} onClose={onClose} ready={ready} display={shown} onDisplay={setShown} mainLabel="Curve"
      about={`A curve is fitted by nonlinear least squares (nls in R) to each Y series of ${tableName} on its X column; every replicate is a point of its own, and rows with a missing X or Y are left out.`}
      wide
      tabs={[{ id: 'parameters', label: 'Parameters', content: parameters }, { id: 'fit', label: 'Fit', content: fitting }, ...(mixedOn ? [] : [{ id: 'compare', label: 'Compare', content: comparing }]), ...(mixedOn || irls ? [] : [{ id: 'added', label: 'Added results', content: added }])]}
      more={
        <>
          <LevelInput text={levelField.text} onChange={levelField.setText} />
          {!mixedOn && !irls && (<>
          <CheckChoice checked={profile} onChange={setProfile}>Also give profile-likelihood intervals of the parameters (confint of the nls fit; asymmetric, they respect the curve)</CheckChoice>
          <CheckChoice checked={bootstrapOn && bootstrapBlocked === undefined} onChange={setBootstrapOn} disabled={bootstrapBlocked !== undefined}>Bootstrap intervals (percentile and BCa) of the parameters and the own quantities{bootstrapBlocked ? ` — ${bootstrapBlocked}` : ''}</CheckChoice>
          {bootstrapOn && bootstrapBlocked === undefined && <TypedField label={`Resamples (${BOOTSTRAP_MIN} to ${NL_BOOTSTRAP_MAX}):`} name="Bootstrap resamples" text={bootstrapText} onChange={setBootstrapText} error={bootstrapError} inputMode="numeric" />}
          </>)}
        </>
      }
    >
      <ProcedurePicker info={NONLINEAR_INFO} fourAcross value={model} onChange={setModel} extra={(m) => (<><CurveSketch model={m} /><code className="curve-equation">{NONLINEAR_INFO[m].equation}</code></>)} />
    </AnalysisOptionsDialog>
  );
}
