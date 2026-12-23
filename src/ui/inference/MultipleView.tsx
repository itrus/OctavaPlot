import { useMemo, useState } from 'react';
import { withSoftware } from '../../model/inference/rReply';
import type { CorrelationVariable } from '../../model/inference/correlation';
import { CALIBRATION_GROUPS_DEFAULT, keptCalibrationGroups, multipleChoice, multipleInput, multipleLabels, multiplePower, multipleRequest, multipleTestOf } from '../../model/inference/multiple/multiple';
import { powerName, Y_POWERS } from '../../model/inference/regression';
import { readMultipleReply } from '../../model/inference/multiple/multipleReply';
import { readMultipleLogisticReply } from '../../model/inference/multiple/multipleLogisticReply';
import { calibrationPlotFits, calibrationTables, multipleLogisticInterpretation, multipleLogisticNotes, multipleLogisticSheet } from '../../model/inference/multiple/multipleLogisticText';
import { readCoxReply } from '../../model/inference/multiple/coxReply';
import { coxInterpretation, coxNotes, coxSheet, coxTables } from '../../model/inference/multiple/coxText';
import { readOrdinalReply } from '../../model/inference/multiple/ordinalReply';
import { ordinalInterpretation, ordinalNotes, ordinalSheet, ordinalTables } from '../../model/inference/multiple/ordinalText';
import { readMultinomialReply } from '../../model/inference/multiple/multinomialReply';
import { multinomialInterpretation, multinomialNotes, multinomialSheet, multinomialTables } from '../../model/inference/multiple/multinomialText';
import { readMultiplePoissonReply } from '../../model/inference/multiple/multiplePoissonReply';
import { multiplePoissonInterpretation, multiplePoissonNotes, multiplePoissonSheet } from '../../model/inference/multiple/multiplePoissonText';
import { multipleInterpretation, multipleNotes, multiplePlotFits, multiplePointsSheets, multipleSheet } from '../../model/inference/multiple/multipleText';
import { multipleRScript } from '../../model/inference/rScript';
import { displayPatch } from '../../model/inference/display';
import type { Id, MultipleTest } from '../../model/types';
import { composeCommands, patchAnalysis, setMultipleTest } from '../../state/commands';
import { AnalysisOptionsDialog, CheckChoice, ChoiceSelect, TypedField } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { RAnalysisView, type RContent } from './RAnalysisView';
import { GoneNotice } from './GoneNotice';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useContentOut, type ContentOut } from './useContentOut';
import { useStoredRun } from './useStoredRun';

/**
 * The multiple linear regression of a column table (or an XY table): one variable explained by the others chosen, calculated by R (stats::lm) on the
 * rows where all of them have a value. Whenever its table or its options change, it is run again. The options are asked for in a window before the
 * first run; Options… opens it again. The tabs and the commands are the shared RAnalysisView.
 */
export function MultipleView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const input = useMemo(() => (table ? multipleInput(table) : null), [table]);
  const test = analysis && input && table ? multipleTestOf(analysis, input, table) : null;
  const request = useMemo(
    // The options are compared by value: multipleTestOf may make a new object at each render.
    () => (configured && input && analysis ? multipleRequest(test, analysis.level, input) : null),
    [configured, test?.dependent, test?.predictors?.join('\u0000'), test?.predictors === undefined, test?.origin, test?.interactions, test?.logistic, test?.poisson, test?.gamma, test?.multinomial, test?.ordinal, test?.cox, test?.event, test?.reference, test?.calibrationGroups, test?.offset, test?.family, multiplePower(test), analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  // Predictors of the settings that the table no longer has (or that have no values): left out of the fit, and said so.
  const gone = (test?.predictors ?? []).filter((id) => !input?.variables.some((v) => v.id === id)).length;
  // The reply of a logistic regression has its own shape (the procedure is in the reply itself).
  const logistic = typeof r.shown === 'object' && r.shown !== null && (r.shown as { procedure?: unknown }).procedure === 'multiple_logistic';
  const poisson = typeof r.shown === 'object' && r.shown !== null && ['multiple_poisson', 'multiple_gamma'].includes(String((r.shown as { procedure?: unknown }).procedure));
  const multinomial = typeof r.shown === 'object' && r.shown !== null && (r.shown as { procedure?: unknown }).procedure === 'multiple_multinomial';
  const ordinal = typeof r.shown === 'object' && r.shown !== null && (r.shown as { procedure?: unknown }).procedure === 'multiple_ordinal';
  const cox = typeof r.shown === 'object' && r.shown !== null && (r.shown as { procedure?: unknown }).procedure === 'multiple_cox';
  const read = useMemo(() => (r.shown === undefined || logistic || poisson || multinomial || ordinal || cox ? null : readMultipleReply(r.shown)), [r.shown, logistic, poisson, multinomial, ordinal, cox]);
  const readCox = useMemo(() => (r.shown === undefined || !cox ? null : readCoxReply(r.shown)), [r.shown, cox]);
  const readOrdinal = useMemo(() => (r.shown === undefined || !ordinal ? null : readOrdinalReply(r.shown)), [r.shown, ordinal]);
  const readMultinomial = useMemo(() => (r.shown === undefined || !multinomial ? null : readMultinomialReply(r.shown)), [r.shown, multinomial]);
  const readPoisson = useMemo(() => (r.shown === undefined || !poisson ? null : readMultiplePoissonReply(r.shown)), [r.shown, poisson]);
  const readLogistic = useMemo(() => (r.shown === undefined || !logistic ? null : readMultipleLogisticReply(r.shown)), [r.shown, logistic]);
  const labels = useMemo(() => (input ? multipleLabels(input) : {}), [input]);
  const content = useMemo<RContent | null>(() => {
    if (readLogistic?.ok && table && input) {
      const reply = readLogistic.reply;
      const rInput = request ? multipleRScript(request, labels, table.name) : '';
      const legend = `# ${[reply.options.dependent, ...reply.options.predictors].map((id, i) => `v${i + 1} = ${labels[id] ?? id}`).join('; ')}`;
      return {
        sheet: multipleLogisticSheet(reply, labels, convention, precision),
        interpretation: multipleLogisticInterpretation(reply, labels, 'Multiple logistic regression', input, precision),
        tables: calibrationTables(reply, labels, precision),
        calibrationPlots: calibrationPlotFits(reply, labels),
        rInput,
        rOutput: withSoftware(reply.results.map((g) => `${legend}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
        banner: reply.status === 'failed' ? 'R could not fit the model. The notes below say why.' : undefined,
        notes: [
          ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Variables', text: `Not used: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no value.` }] : []),
          ...reply.results.flatMap((g) => multipleLogisticNotes(g, labels)),
        ],
      };
    }
    if (readCox?.ok && table && input) {
      const reply = readCox.reply;
      const rInput = request ? multipleRScript(request, labels, table.name) : '';
      const legend = `# ${[reply.options.dependent, ...reply.options.predictors, reply.options.event].map((id, i) => `v${i + 1} = ${labels[id] ?? id}`).join('; ')}`;
      return {
        sheet: coxSheet(reply, labels, convention, precision),
        interpretation: coxInterpretation(reply, labels, 'Cox regression', input, precision),
        tables: coxTables(reply, labels, precision),
        rInput,
        rOutput: withSoftware(reply.results.map((g) => `${legend}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
        banner: reply.status === 'failed' ? 'R could not fit the model. The notes below say why.' : undefined,
        notes: [
          ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Variables', text: `Not used: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no value.` }] : []),
          ...reply.results.flatMap((g) => coxNotes(g, labels)),
        ],
      };
    }
    if (readOrdinal?.ok && table && input) {
      const reply = readOrdinal.reply;
      const rInput = request ? multipleRScript(request, labels, table.name) : '';
      const legend = `# ${[reply.options.dependent, ...reply.options.predictors].map((id, i) => `v${i + 1} = ${labels[id] ?? id}`).join('; ')}`;
      return {
        sheet: ordinalSheet(reply, labels, convention, precision),
        interpretation: ordinalInterpretation(reply, labels, 'Ordinal regression', input, precision),
        tables: ordinalTables(reply, labels, precision),
        rInput,
        rOutput: withSoftware(reply.results.map((g) => `${legend}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
        banner: reply.status === 'failed' ? 'R could not fit the model. The notes below say why.' : undefined,
        notes: [
          ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Variables', text: `Not used: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no value.` }] : []),
          ...reply.results.flatMap((g) => ordinalNotes(g, labels)),
        ],
      };
    }
    if (readMultinomial?.ok && table && input) {
      const reply = readMultinomial.reply;
      const rInput = request ? multipleRScript(request, labels, table.name) : '';
      const legend = `# ${[reply.options.dependent, ...reply.options.predictors].map((id, i) => `v${i + 1} = ${labels[id] ?? id}`).join('; ')}`;
      return {
        sheet: multinomialSheet(reply, labels, convention, precision),
        interpretation: multinomialInterpretation(reply, labels, 'Multinomial regression', input, precision),
        tables: multinomialTables(reply, labels, precision),
        rInput,
        rOutput: withSoftware(reply.results.map((g) => `${legend}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
        banner: reply.status === 'failed' ? 'R could not fit the model. The notes below say why.' : undefined,
        notes: [
          ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Variables', text: `Not used: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no value.` }] : []),
          ...reply.results.flatMap((g) => multinomialNotes(g, labels)),
        ],
      };
    }
    if (readPoisson?.ok && table && input) {
      const reply = readPoisson.reply;
      const rInput = request ? multipleRScript(request, labels, table.name) : '';
      const legend = `# ${[reply.options.dependent, ...reply.options.predictors].map((id, i) => `v${i + 1} = ${labels[id] ?? id}`).join('; ')}`;
      return {
        sheet: multiplePoissonSheet(reply, labels, convention, precision),
        interpretation: multiplePoissonInterpretation(reply, labels, 'Multiple Poisson regression', input, precision),
        rInput,
        rOutput: withSoftware(reply.results.map((g) => `${legend}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
        banner: reply.status === 'failed' ? 'R could not fit the model. The notes below say why.' : undefined,
        notes: [
          ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Variables', text: `Not used: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no value.` }] : []),
          ...reply.results.flatMap((g) => multiplePoissonNotes(g, labels)),
        ],
      };
    }
    if (!read?.ok || !table || !input) return null;
    const reply = read.reply;
    const rInput = request ? multipleRScript(request, labels, table.name) : '';
    const plots = multiplePlotFits(reply, labels);
    const legend = `# ${[reply.options.dependent, ...reply.options.predictors].map((id, i) => `v${i + 1} = ${labels[id] ?? id}`).join('; ')}`;
    return {
      sheet: multipleSheet(reply, labels, convention, precision),
      interpretation: multipleInterpretation(reply, labels, 'Multiple regression', input, precision),
      residuals: multiplePointsSheets(reply, precision),
      residualPlots: plots.fits.length > 0 ? plots.fits : undefined,
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `${legend}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not fit the model. The notes below say why.' : undefined,
      notes: [
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Variables', text: `Not used: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no value.` }] : []),
        ...(gone > 0 ? [{ id: 'gone', label: 'Predictors', text: `${gone} ${gone === 1 ? 'predictor chosen in Options is' : 'predictors chosen in Options are'} no longer in the table, or ${gone === 1 ? 'has' : 'have'} no values, and ${gone === 1 ? 'was' : 'were'} left out.` }] : []),
        ...reply.results.flatMap((g) => multipleNotes(g, labels)),
        ...plots.notes,
      ],
    };
  }, [read, readLogistic, readPoisson, readMultinomial, readOrdinal, readCox, labels, convention, precision, request, table, input, gone]);

  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content, r.status === 'running');
  if (onContent) return null;
  if (!analysis) return <GoneNotice what="analysis" />;
  if (!table || !input) return <GoneNotice what="table" />;
  const openOptions = () => setOptionsOpen(true);
  const chosen = configured && input.refusal === null ? multipleChoice(test, input) : null;
  const problem = chosen && 'problem' in chosen ? chosen.problem : null;

  return (
    <RAnalysisView
      name={analysis.name}
      blocked={blockedMessage(input.refusal ?? problem, configured, openOptions)}
      run={r}
      readError={read && !read.ok ? read.error : readLogistic && !readLogistic.ok ? readLogistic.error : readPoisson && !readPoisson.ok ? readPoisson.error : readMultinomial && !readMultinomial.ok ? readMultinomial.error : readOrdinal && !readOrdinal.ok ? readOrdinal.error : readCox && !readCox.ok ? readCox.error : undefined}
      content={content}
      onOptions={openOptions}
      dialog={
        optionsOpen && (
          <MultipleOptionsDialog
            test={test}
            variables={input.variables}
            level={analysis.level}
            display={{ normality: false, lognormality: false, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setMultipleTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}

/**
 * The options of a multiple regression: the variable explained, the predictors (every other variable is ticked at first; when all are ticked, a
 * column added to the table later is a predictor too), the confidence level, and the asterisks and digits of the results.
 */
function MultipleOptionsDialog({ test, variables, level, display, tableName, onApply, onClose }: {
  test: MultipleTest | null;
  variables: readonly CorrelationVariable[];
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: MultipleTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [dependent, setDependent] = useState<Id>(variables.some((v) => v.id === test?.dependent) ? (test?.dependent ?? '') : (variables[0]?.id ?? ''));
  const [picked, setPicked] = useState<ReadonlySet<Id>>(() => new Set(test?.predictors ?? variables.map((v) => v.id)));
  const [model, setModel] = useState<'linear' | 'logistic' | 'poisson' | 'gamma' | 'multinomial' | 'ordinal' | 'cox'>(test?.logistic === true ? 'logistic' : test?.poisson === true ? 'poisson' : test?.gamma === true ? 'gamma' : test?.multinomial === true ? 'multinomial' : test?.ordinal === true ? 'ordinal' : test?.cox === true ? 'cox' : 'linear');
  const logistic = model === 'logistic';
  const poisson = model === 'poisson';
  const gamma = model === 'gamma';
  const multinomial = model === 'multinomial';
  const ordinal = model === 'ordinal';
  const cox = model === 'cox';
  const [eventId, setEventId] = useState<Id>(test?.event ?? '');
  const [referenceText, setReferenceText] = useState(test?.reference !== undefined ? String(test.reference) : '');
  // The values of the variable explained, to choose the reference category from (at most 10 are categories).
  const categories = [...new Set((variables.find((v) => v.id === dependent)?.values ?? []).filter((x): x is number => typeof x === 'number' && Number.isFinite(x)))].sort((a, b) => a - b);
  const reference = multinomial && referenceText !== '' && categories.includes(Number(referenceText)) ? Number(referenceText) : undefined;
  const [offsetId, setOffsetId] = useState<Id>(test?.offset ?? '');
  const [family, setFamily] = useState<'poisson' | 'quasipoisson' | 'negbin'>(test?.family ?? 'poisson');
  const [origin, setOrigin] = useState(test?.origin === true);
  const [interactions, setInteractions] = useState(test?.interactions === true);
  const [groupsText, setGroupsText] = useState(String(test?.calibrationGroups ?? CALIBRATION_GROUPS_DEFAULT));
  const groupsNumber = Number(groupsText.trim());
  const groupsOk = groupsText.trim() !== '' && Number.isInteger(groupsNumber) && groupsNumber >= 4 && groupsNumber <= 20;
  const [power, setPower] = useState<`${number}`>(`${multiplePower(test)}`);
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const offset = poisson && offsetId !== '' && offsetId !== dependent && variables.some((v) => v.id === offsetId) ? offsetId : '';
  const event = cox && eventId !== '' && eventId !== dependent && variables.some((v) => v.id === eventId) ? eventId : '';
  const others = variables.filter((v) => v.id !== dependent && v.id !== offset && v.id !== event);
  const predictors = others.filter((v) => picked.has(v.id));
  const ready = chosenLevel !== null && dependent !== '' && predictors.length > 0 && (!logistic || groupsOk) && (!cox || event !== '');
  const toggle = (id: Id, on: boolean) => setPicked((s) => {
    const next = new Set(s);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  });
  const apply = () => {
    if (!ready || chosenLevel === null) return;
    const all = predictors.length === others.length;
    const p = origin ? 1 : Number(power);
    onApply({ dependent, ...(logistic ? { logistic: true as const, ...(keptCalibrationGroups(groupsNumber) !== undefined ? { calibrationGroups: groupsNumber } : {}) } : poisson ? { poisson: true as const, ...(offset ? { offset } : {}), ...(family !== 'poisson' ? { family } : {}) } : gamma ? { gamma: true as const } : multinomial ? { multinomial: true as const, ...(reference !== undefined ? { reference } : {}) } : ordinal ? { ordinal: true as const } : cox ? { cox: true as const, event } : {}), ...(all ? {} : { predictors: predictors.map((v) => v.id) }), ...(!logistic && !poisson && !gamma && !multinomial && !ordinal && !cox && origin ? { origin: true as const } : {}), ...(!logistic && !poisson && !gamma && !multinomial && !ordinal && !cox && p !== 1 ? { power: p } : {}), ...(!logistic && !poisson && !gamma && !multinomial && !ordinal && !cox && !origin && interactions && predictors.length >= 2 ? { interactions: true as const } : {}) }, chosenLevel, shown);
  };
  const name = variables.find((v) => v.id === dependent)?.label ?? 'Y';
  const powers = [['1', `${name} as it is`] as const, ...Y_POWERS.map((p) => [`${p}` as `${number}`, powerName(p).replace('Y', name)] as const)];
  return (
    <AnalysisOptionsDialog
      title="Multiple regression" onRun={apply} onClose={onClose} ready={ready} display={shown} onDisplay={setShown}
      more={
        <>
          <LevelInput text={levelField.text} onChange={levelField.setText} />
          {logistic && <TypedField label="Groups for the calibration (4 to 20; the Hosmer-Lemeshow test):" name="Calibration groups" text={groupsText} onChange={setGroupsText} error={groupsOk ? null : 'The number of groups must be a whole number from 4 to 20.'} />}
        </>
      }
      about={`One variable of ${tableName} is explained by the others you choose, by least squares (lm in R): Y = B0 + B1 X1 + B2 X2 + …. Each column is a variable and each row a case; only the rows where every variable used has a value are fitted.`}
    >
      <div className="test-options">
        <ChoiceSelect label="Variable to explain (Y)" name="Variable to explain" value={dependent} onChange={setDependent} options={variables.map((v) => [v.id, v.label] as const)} />
        <fieldset className="dlg-group">
          <legend>Predictors</legend>
          {others.map((v) => <CheckChoice key={v.id} checked={picked.has(v.id)} onChange={(on) => toggle(v.id, on)}>{v.label}</CheckChoice>)}
        </fieldset>
        {predictors.length === 0 && <div className="field-error">Choose at least one predictor.</div>}
        <ChoiceSelect label="Model" value={model} onChange={setModel} options={[['linear', 'Linear: least squares (lm)'], ['logistic', `Logistic: ${name} is 0 or 1 (glm, binomial)`], ['poisson', `Poisson: ${name} is a count (glm, poisson)`], ['gamma', `Gamma: ${name} is positive and right-skewed (glm, Gamma, log link)`], ['multinomial', `Multinomial: ${name} has 3 to 10 categories (nnet::multinom)`], ['ordinal', `Ordinal: ${name} has 3 to 10 ordered categories (MASS::polr)`], ['cox', `Cox: ${name} is a follow-up time with censoring (survival::coxph)`]] as const} />
        {cox && <p className="muted small">The hazard of the event, with {name} as the follow-up time of each subject (a row) and a column that holds 1 for an event and 0 for a subject still event-free at {name} (censored): each predictor gets an adjusted hazard ratio, the factor on the hazard for one unit, with a Wald interval and a likelihood-ratio test of leaving it out; a test of proportional hazards checks that the ratios stay constant over time. With fewer than about 10 events for each predictor the estimates are unreliable.</p>}
        {cox && <ChoiceSelect label="Event (1 = event, 0 = censored)" name="Event" value={event} onChange={setEventId} options={[['', 'Choose the column of events'] as const, ...variables.filter((v) => v.id !== dependent).map((v) => [v.id, v.label] as const)]} />}
        {ordinal && <p className="muted small">The category of {name}, coded by numbers and ordered by value (3 to 10 different values, such as a grade or a score): each predictor gets one adjusted odds ratio of being in a higher category rather than a lower one, the same at every cut (proportional odds), with a profile-likelihood interval and a likelihood-ratio test of leaving it out; Brant's test checks whether one odds ratio for every cut is reasonable. Thresholds between neighbouring categories are shown. With fewer than about 10 rows in the smallest category for each predictor the estimates are unreliable.</p>}
        {multinomial && <p className="muted small">The category of {name}, coded by numbers (3 to 10 different values, not an order): each category but the reference gets its own coefficients, the log of the odds of that category against the reference, with relative risk ratios and Wald intervals; each predictor gets a likelihood-ratio test across all categories, and a classification table is shown. With fewer than about 10 rows in the smallest category for each predictor the estimates are unreliable. For 2 categories use the logistic model; for ordered categories the order is ignored here.</p>}
        {multinomial && <ChoiceSelect label="Reference category" value={reference === undefined ? '' : String(reference)} onChange={setReferenceText} options={[['', `The smallest value${categories.length > 0 ? ` (${categories[0]})` : ''}`] as const, ...categories.slice(0, 10).map((c) => [String(c), String(c)] as const)]} />}
        {gamma && <p className="muted small">The mean of {name} on its own scale, with a log link: each predictor gets an adjusted ratio of means (the factor on the mean of {name} for one unit) with a profile-likelihood interval and an F test of leaving it out, with the dispersion estimated. Every value of {name} must be above 0; the standard deviation is taken to grow in proportion to the mean (a concentration, a time or a size), and the data need no log transformation. A predictor is a number.</p>}
        {poisson && <p className="muted small">The expected count of {name}, on a log scale: each predictor gets an adjusted rate ratio with a profile-likelihood interval and a likelihood-ratio test of leaving it out. Every value of {name} must be a whole number, 0 or more. Choose an exposure (time at risk, area, volume) to model rates instead of counts; its log is the offset. Counts more scattered than a Poisson allows (dispersion well above 1) make the intervals too narrow.</p>}
        {poisson && <ChoiceSelect label="Distribution" value={family} onChange={setFamily} options={[['poisson', 'Poisson'], ['quasipoisson', 'Quasi-Poisson: the dispersion is estimated'], ['negbin', 'Negative binomial: more variation than Poisson (MASS::glm.nb)']] as const} />}
        {poisson && family !== 'poisson' && <p className="muted small">Real counts usually vary more than Poisson allows, which makes its standard errors and P values too small. Quasi-Poisson keeps the Poisson coefficients and scales the standard errors by the estimated dispersion (t and F tests); the negative binomial adds a parameter theta for the extra variation and is fitted by maximum likelihood. The Results tab always shows a test of overdispersion.</p>}
        {poisson && <ChoiceSelect label="Exposure (offset)" name="Exposure" value={offset} onChange={setOffsetId} options={[['', 'None: model the counts'] as const, ...variables.filter((v) => v.id !== dependent).map((v) => [v.id, v.label] as const)]} />}
        {logistic && <p className="muted small">The probability that {name} is 1 (an event) rather than 0: each predictor gets an adjusted odds ratio with a profile-likelihood interval and a likelihood-ratio test of leaving it out. Every value of {name} must be 0 or 1; a predictor is a number. With fewer than about 10 events (or non-events) for each predictor the estimates are unreliable.</p>}
        <CheckChoice checked={origin && !logistic && !poisson && !gamma && !multinomial && !ordinal && !cox} onChange={setOrigin} disabled={logistic || poisson || gamma || multinomial || ordinal || cox}>Through the origin: no intercept</CheckChoice>
        <CheckChoice checked={interactions && !origin && !logistic && !poisson && !gamma && !multinomial && !ordinal && !cox && predictors.length >= 2} onChange={setInteractions} disabled={origin || logistic || poisson || gamma || multinomial || ordinal || cox || predictors.length < 2}>Interactions: every pair of predictors multiplied (each predictor is first centred at its mean){predictors.length < 2 ? ' — needs 2 or more predictors' : ''}</CheckChoice>
        <ChoiceSelect label="Fit to" value={origin ? '1' : power} options={powers} onChange={setPower} disabled={origin || logistic || poisson || gamma || multinomial || ordinal || cox} />
        {!logistic && !poisson && !gamma && !multinomial && !ordinal && !cox && (origin || power !== '1') && (
          <p className="muted small">
            {origin && 'R squared is then measured about 0, not about the mean, so it is not comparable with that of a model with an intercept. A power is not offered through the origin. '}
            {!origin && power !== '1' && `Every value of ${name} must be above 0. The coefficients, R squared and the checks are those of ${powerName(Number(power)).replace('Y', name)}.`}
          </p>
        )}
      </div>
    </AnalysisOptionsDialog>
  );
}
