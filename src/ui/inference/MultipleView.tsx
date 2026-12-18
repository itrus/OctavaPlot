import { useMemo, useState } from 'react';
import { withSoftware } from '../../model/inference/rReply';
import type { CorrelationVariable } from '../../model/inference/correlation';
import { multipleChoice, multipleInput, multipleLabels, multipleRequest, multipleTestOf } from '../../model/inference/multiple/multiple';
import { readMultipleReply } from '../../model/inference/multiple/multipleReply';
import { multipleFootnote, multipleInterpretation, multipleNotes, multipleSheet } from '../../model/inference/multiple/multipleText';
import { multipleRScript } from '../../model/inference/rScript';
import { displayPatch } from '../../model/inference/display';
import type { Id, MultipleTest } from '../../model/types';
import { composeCommands, patchAnalysis, setMultipleTest } from '../../state/commands';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';
import { OptionTabs } from './OptionTabs';
import { RAnalysisView, type RContent } from './RAnalysisView';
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
    [configured, test?.dependent, test?.predictors?.join('\u0000'), test?.predictors === undefined, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  // Predictors of the settings that the table no longer has (or that have no values): left out of the fit, and said so.
  const gone = (test?.predictors ?? []).filter((id) => !input?.variables.some((v) => v.id === id)).length;
  const read = useMemo(() => (r.shown === undefined ? null : readMultipleReply(r.shown)), [r.shown]);
  const labels = useMemo(() => (input ? multipleLabels(input) : {}), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table || !input) return null;
    const reply = read.reply;
    const rInput = request ? multipleRScript(request, labels, table.name) : '';
    const legend = `# ${[reply.options.dependent, ...reply.options.predictors].map((id, i) => `v${i + 1} = ${labels[id] ?? id}`).join('; ')}`;
    return {
      sheet: multipleSheet(reply, labels, convention, precision),
      interpretation: multipleInterpretation(reply, labels, 'Multiple regression', input, precision),
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `${legend}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not fit the model. The notes below say why.' : undefined,
      notes: [
        ...(input.empty.length > 0 ? [{ id: 'empty', label: 'Variables', text: `Not used: ${input.empty.join(', ')} ${input.empty.length === 1 ? 'has' : 'have'} no value.` }] : []),
        ...(gone > 0 ? [{ id: 'gone', label: 'Predictors', text: `${gone} ${gone === 1 ? 'predictor chosen in Options is' : 'predictors chosen in Options are'} no longer in the table, or ${gone === 1 ? 'has' : 'have'} no values, and ${gone === 1 ? 'was' : 'were'} left out.` }] : []),
        ...reply.results.flatMap((g) => multipleNotes(g, labels)),
      ],
      footnote: multipleFootnote,
    };
  }, [read, labels, convention, precision, request, table, input, gone]);

  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content);
  if (onContent) return null;
  if (!analysis) return <div className="empty">This analysis no longer exists.</div>;
  if (!table || !input) return <div className="empty">The table of this analysis is gone.</div>;
  const openOptions = () => setOptionsOpen(true);
  const chosen = configured && input.refusal === null ? multipleChoice(test, input) : null;
  const problem = chosen && 'problem' in chosen ? chosen.problem : null;

  return (
    <RAnalysisView
      name={analysis.name}
      blocked={blockedMessage(input.refusal ?? problem, configured, openOptions)}
      run={r}
      readError={read && !read.ok ? read.error : undefined}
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
  const levelField = useLevelField(level);
  const chosenLevel = levelField.level;
  const [shown, setShown] = useState(display);
  const others = variables.filter((v) => v.id !== dependent);
  const predictors = others.filter((v) => picked.has(v.id));
  const ready = chosenLevel !== null && dependent !== '' && predictors.length > 0;
  const toggle = (id: Id, on: boolean) => setPicked((s) => {
    const next = new Set(s);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  });
  const apply = () => {
    if (!ready || chosenLevel === null) return;
    const all = predictors.length === others.length;
    onApply(all ? { dependent } : { dependent, predictors: predictors.map((v) => v.id) }, chosenLevel, shown);
  };
  return (
    <Modal title="Multiple regression" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={!ready}>
      <p className="muted">
        One variable of {tableName} is explained by the others you choose, by least squares (lm in R): Y = B0 + B1 X1 + B2 X2 + …. Each column is a variable and each row a case; only the rows where every variable used has a value are fitted.
      </p>
      <OptionTabs more={
        <div className="test-options">
          <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
        </div>
      }>
        <div className="test-options">
          <label className="choice-label">
            <span>Variable to explain (Y)</span>
            <select value={dependent} onChange={(e) => setDependent(e.target.value)} aria-label="Variable to explain">
              {variables.map((v) => (
                <option key={v.id} value={v.id}>{v.label}</option>
              ))}
            </select>
          </label>
          <fieldset className="dlg-group">
            <legend>Predictors</legend>
            {others.map((v) => (
              <label key={v.id} className="choice-label">
                <input type="checkbox" checked={picked.has(v.id)} onChange={(e) => toggle(v.id, e.target.checked)} /> {v.label}
              </label>
            ))}
          </fieldset>
          {predictors.length === 0 && <div className="field-error">Choose at least one predictor.</div>}
          <LevelInput text={levelField.text} onChange={levelField.setText} />
        </div>
      </OptionTabs>
    </Modal>
  );
}
