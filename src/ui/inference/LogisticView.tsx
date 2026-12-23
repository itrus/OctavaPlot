import { useMemo, useState } from 'react';
import { withSoftware } from '../../model/inference/rReply';
import { logisticInput, logisticRequest, logisticTestOf, parsePercent } from '../../model/inference/logistic/logistic';
import { readLogisticReply } from '../../model/inference/logistic/logisticReply';
import { logisticInterpretation, logisticNotes, logisticSheet } from '../../model/inference/logistic/logisticText';
import { defaultGrouped, doseChoice, doseInput, doseRequest, type DoseInput } from '../../model/inference/logistic/dose';
import { readDoseReply } from '../../model/inference/logistic/doseReply';
import { doseInterpretation, doseNotes, dosePlotFits, doseSheet, doseTables } from '../../model/inference/logistic/doseText';
import { doseRScript, logisticRScript } from '../../model/inference/rScript';
import { displayPatch } from '../../model/inference/display';
import type { DoseLink, LogisticTest } from '../../model/types';
import { composeCommands, patchAnalysis, setLogisticTest } from '../../state/commands';
import { AnalysisOptionsDialog, CheckChoice, ChoiceSelect, TypedField } from './AnalysisOptions';
import type { DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { RAnalysisView, type RContent } from './RAnalysisView';
import { GoneNotice } from './GoneNotice';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useContentOut, type ContentOut } from './useContentOut';
import { useStoredRun } from './useStoredRun';

/**
 * The simple logistic regression of an XY table, calculated by R like the other analyses (stats::glm, binomial). Of cases (every Y 0 or 1): the coefficients, the odds ratio, the X at a probability, the
 * likelihood-ratio test and Tjur's R squared of each series. Of grouped data (the responders out of n at each dose, since contract 66): the fit with a logit, probit or complementary log-log link, the ED values
 * with Fieller intervals and the dose-response curve. Whenever its table or its options change, it is run again. The options are asked for in a window before the first run; Options… opens it again.
 * The tabs and the commands are the shared RAnalysisView.
 */
export function LogisticView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? logisticTestOf(analysis) : null;
  const grouped = test?.grouped !== undefined;
  const input = useMemo(() => (table ? logisticInput(table) : null), [table]);
  const dose = useMemo(() => (table ? doseInput(table) : null), [table]);
  const doseProblem = useMemo(() => {
    if (!grouped || !test || !dose) return null;
    const c = doseChoice(test, dose);
    return dose.refusal ?? ('problem' in c ? c.problem : null);
  }, [grouped, test?.grouped?.responders, test?.grouped?.total, dose]);
  const request = useMemo(
    // The options are compared by value: logisticTestOf makes a new object at each render.
    () => {
      if (!configured || !test || !analysis) return null;
      return grouped ? (dose ? doseRequest(test, analysis.level, dose) : null) : input ? logisticRequest(test, analysis.level, input) : null;
    },
    [configured, grouped, test?.xAt, test?.firth, test?.link, test?.quasi, test?.grouped?.responders, test?.grouped?.total, analysis?.level, input, dose],
  );
  const r = useStoredRun(analysis, request);
  // The reply says which kind of fit it is (the options may have changed since it was stored).
  const isDose = typeof r.shown === 'object' && r.shown !== null && (r.shown as { procedure?: unknown }).procedure === 'dose_proportion';
  const read = useMemo(() => (r.shown === undefined || isDose ? null : readLogisticReply(r.shown)), [r.shown, isDose]);
  const readDose = useMemo(() => (r.shown === undefined || !isDose ? null : readDoseReply(r.shown)), [r.shown, isDose]);
  const labels = useMemo(() => Object.fromEntries((input?.series ?? []).map((s) => [s.id, s.label])), [input]);
  const doseLabels = useMemo(() => Object.fromEntries((dose?.series ?? []).map((s) => [s.id, s.label])), [dose]);
  const content = useMemo<RContent | null>(() => {
    if (!table) return null;
    if (isDose) {
      if (!readDose?.ok || !dose) return null;
      const reply = readDose.reply;
      const xLabel = dose.dose?.label ?? 'Dose';
      const rInput = request && request.procedure === 'dose_proportion' ? doseRScript(request, doseLabels, table.name, xLabel) : '';
      return {
        sheet: doseSheet(reply, doseLabels, convention, precision),
        interpretation: doseInterpretation(reply, doseLabels, 'Dose-response of proportions', xLabel, precision),
        tables: doseTables(reply, doseLabels, precision),
        dosePlots: dosePlotFits(reply, doseLabels, xLabel),
        rInput,
        rOutput: withSoftware(reply.results.map((g) => `# ${doseLabels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
        banner: reply.status === 'failed' ? 'R could not fit a dose-response curve. The notes below say why.' : undefined,
        notes: reply.results.flatMap((g) => doseNotes(g, doseLabels, reply.options.level)),
      };
    }
    if (!read?.ok || !input) return null;
    const reply = read.reply;
    const rInput = request && request.procedure === 'logistic' ? logisticRScript(request, labels, table.name, input.xLabel) : '';
    return {
      sheet: logisticSheet(reply, labels, convention, precision),
      interpretation: logisticInterpretation(reply, labels, 'Logistic regression', input, precision),
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not fit a logistic curve to any series. The notes below say why.' : undefined,
      notes: [
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Series', text: `Not fitted: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no pair of X and Y values.` }] : []),
        ...reply.results.flatMap((g) => logisticNotes(g, labels)),
      ],
    };
  }, [isDose, read, readDose, labels, doseLabels, convention, precision, request, table, input, dose]);

  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content, r.status === 'running');
  if (onContent) return null;
  if (!analysis || !test) return <GoneNotice what="analysis" />;
  if (!table || !input || !dose) return <GoneNotice what="table" xy />;
  const openOptions = () => setOptionsOpen(true);
  const active = isDose ? readDose : read;

  return (
    <RAnalysisView
      name={analysis.name}
      blocked={blockedMessage(grouped ? doseProblem : input.refusal, configured, openOptions)}
      run={r}
      readError={active && !active.ok ? active.error : undefined}
      content={content}
      onOptions={openOptions}
      dialog={
        optionsOpen && (
          <LogisticOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality: false, lognormality: false, stars: convention, precision }}
            tableName={table.name}
            dose={dose}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setLogisticTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}

const LINKS = [['logit', 'Logit: logistic curve'], ['probit', 'Probit: cumulative normal curve'], ['cloglog', 'Complementary log-log: asymmetric curve']] as const;

/** The options of a logistic regression: cases, or grouped data (the responders out of n at each dose) with its link, one more probability whose X (the dose) is given, the confidence level, and the asterisks and digits of the results. */
function LogisticOptionsDialog({ test, level, display, tableName, dose, onApply, onClose }: {
  test: LogisticTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  dose: DoseInput;
  onApply: (test: LogisticTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const start = test.grouped ?? defaultGrouped(dose);
  const [data, setData] = useState<'cases' | 'grouped'>(test.grouped ? 'grouped' : 'cases');
  const [responders, setResponders] = useState(start?.responders ?? '');
  const [total, setTotal] = useState(start?.total ?? '');
  const [link, setLink] = useState<DoseLink>(test.link ?? 'logit');
  const [firth, setFirth] = useState(test.firth === true);
  const [quasi, setQuasi] = useState(test.quasi === true);
  const [xAtText, setXAtText] = useState(test.xAt === undefined ? '' : String(test.xAt));
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const xAt = parsePercent(xAtText);
  const isGrouped = data === 'grouped';
  const groupedOk = !isGrouped || (responders !== '' && total !== '' && responders !== total);
  const series = dose.series.map((s) => [s.id, s.label] as const);
  const apply = () => {
    if (chosenLevel === null || xAt === null || !groupedOk) return;
    onApply({ ...(xAt === undefined ? {} : { xAt }), ...(!isGrouped && firth ? { firth: true } : {}), ...(isGrouped ? { grouped: { responders, total }, ...(link !== 'logit' ? { link } : {}), ...(quasi ? { quasi: true as const } : {}) } : {}) }, chosenLevel, shown);
  };
  return (
    <AnalysisOptionsDialog
      title="Logistic regression" onRun={apply} onClose={onClose} ready={chosenLevel !== null && xAt !== null && groupedOk} display={shown} onDisplay={setShown}
      more={<LevelInput text={levelField.text} onChange={levelField.setText} />}
      about={isGrouped
        ? `The proportion of responders at each dose of ${tableName} (the X column) is fitted by maximum likelihood (glm in R, binomial family): the link of the proportion is a straight line in the dose. The dose at a response (the ED50 and any other ED) is given with its Fieller interval, and the curve is plotted. Enter one row for each dose: the responders and the group size in two Y series.`
        : `The probability that Y is 1 (an event) rather than 0 is fitted by maximum likelihood (glm in R) to each Y series of ${tableName} on its X column: P = 1 / (1 + e^-(B0 + B1 X)). Every Y must be 0 or 1; every replicate is a point of its own, and rows with a missing X or Y are left out.`}
    >
      <div className="test-options">
        <ChoiceSelect label="Data" value={data} onChange={setData} options={[['cases', 'Cases: every Y is 0 or 1'], ['grouped', 'Grouped: responders out of n at each dose']] as const} disabled={dose.series.length < 2 && data === 'cases'} />
        {isGrouped && <ChoiceSelect label="Responders (Y series)" name="Responders" value={responders} onChange={setResponders} options={series} />}
        {isGrouped && <ChoiceSelect label="Group size (Y series)" name="Group size" value={total} onChange={setTotal} options={series} />}
        {isGrouped && !groupedOk && <div className="field-error">Choose two different series: the responders and the group size.</div>}
        {!isGrouped && <CheckChoice checked={firth} onChange={setFirth}>Firth's penalised regression: finite estimates when an X separates the 0s and 1s, with profile intervals of the penalised likelihood</CheckChoice>}
        {isGrouped && <ChoiceSelect label="Link" value={link} onChange={setLink} options={LINKS} />}
        {isGrouped && <CheckChoice checked={quasi} onChange={setQuasi}>Quasi-binomial: estimate the dispersion (groups that vary more than binomial chance), with t and F tests</CheckChoice>}
        <TypedField label={isGrouped ? 'Besides 50%, also give the dose at a response of (percent, empty = none)' : 'Besides 50%, also give the X at a probability of (percent, empty = none)'} name={isGrouped ? 'Response for the dose' : 'Probability for the X'} text={xAtText} onChange={setXAtText} error={xAt === null ? 'The percent must be above 0 and below 100, or empty.' : null} />
      </div>
    </AnalysisOptionsDialog>
  );
}
