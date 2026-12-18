import { useMemo, useState } from 'react';
import { withSoftware } from '../../model/inference/rReply';
import { OUTLIER_INFO, outliersInput, outliersRequest, outliersTestOf } from '../../model/inference/outliers/outliers';
import { readOutliersReply } from '../../model/inference/outliers/outliersReply';
import { outliersInterpretation, outliersNotes, outliersSheet } from '../../model/inference/outliers/outliersText';
import { outliersRScript } from '../../model/inference/rScript';
import { displayPatch } from '../../model/inference/display';
import type { OutlierMethod, OutliersTest } from '../../model/types';
import { composeCommands, patchAnalysis, setOutliersTest } from '../../state/commands';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { OptionTabs } from './OptionTabs';
import { ProcedurePicker } from './ProcedurePicker';
import { RAnalysisView, type RContent } from './RAnalysisView';
import { useAnalysisBase, blockedMessage } from './useAnalysisBase';
import { useContentOut, type ContentOut } from './useContentOut';
import { useStoredRun } from './useStoredRun';

/**
 * The outliers of each column of a column table, found by R: ROUT (a robust centre and the false discovery rate) or Grubbs' test (once or repeated),
 * each outlier named by its row, with the mean and SD without them. Whenever its table or its options change, it is run again. The options are asked
 * for in a window before the first run; Options… opens it again.
 */
export function OutliersView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, convention, precision } = useAnalysisBase(analysisId);
  const test = analysis ? outliersTestOf(analysis) : null;
  const input = useMemo(() => (table ? outliersInput(table) : null), [table]);
  const request = useMemo(
    // The options are compared by value: outliersTestOf makes a new object at each render.
    () => (configured && test && input && analysis ? outliersRequest(test, analysis.level, input) : null),
    [configured, test?.method, test?.alpha, test?.iterate, test?.q, analysis?.level, input],
  );
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readOutliersReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.columns ?? []).map((c) => [c.id, c.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !table || !input) return null;
    const reply = read.reply;
    const rInput = request ? outliersRScript(request, labels, table.name) : '';
    return {
      sheet: outliersSheet(reply, labels, input, precision),
      interpretation: outliersInterpretation(reply, labels, input, 'Outliers', precision),
      rInput,
      rOutput: withSoftware(reply.results.map((g) => `# ${labels[g.id] ?? g.id}\n${g.output.trim()}`).join('\n\n'), reply.provenance, rInput),
      banner: reply.status === 'failed' ? 'R could not search any column. The notes below say why.' : undefined,
      notes: outliersNotes(reply, labels, input),
    };
  }, [read, labels, precision, request, table, input]);

  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content);
  if (onContent) return null;
  if (!analysis || !test) return <div className="empty">This analysis no longer exists.</div>;
  if (!table || !input) return <div className="empty">The table of this analysis is gone.</div>;
  const openOptions = () => setOptionsOpen(true);

  return (
    <RAnalysisView
      name={analysis.name}
      blocked={blockedMessage(input.refusal, configured, openOptions)}
      run={r}
      readError={read && !read.ok ? read.error : undefined}
      content={content}
      onOptions={openOptions}
      dialog={
        optionsOpen && (
          <OutliersOptionsDialog
            test={test}
            level={analysis.level}
            display={{ normality: false, lognormality: false, stars: convention, precision }}
            tableName={table.name}
            onApply={(next, level, display) => {
              run('Analysis options', composeCommands(setOutliersTest(analysis.id, next, level), patchAnalysis(analysis.id, displayPatch(display, analysis.kind, settings))));
              setOptionsOpen(false);
            }}
            onClose={closeOptions}
          />
        )
      }
    />
  );
}

/** A number as typed ("0.05", "1,5"), or null when it is not one inside (above `low`, at most `high`). */
const parseWithin = (text: string, low: number, high: number): number | null => {
  const v = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(v) && v > low && v <= high ? v : null;
};

/** The options of the outliers: the method, Q for ROUT, alpha and whether to repeat for Grubbs' test, and the digits of the results. */
function OutliersOptionsDialog({ test, level, display, tableName, onApply, onClose }: {
  test: OutliersTest;
  level: number;
  tableName: string;
  display: DisplayChoice;
  onApply: (test: OutliersTest, level: number, display: DisplayChoice) => void;
  onClose: () => void;
}) {
  const [method, setMethod] = useState<OutlierMethod>(test.method);
  const [qText, setQText] = useState(String(test.q));
  const [alphaText, setAlphaText] = useState(String(test.alpha));
  const [iterate, setIterate] = useState(test.iterate);
  const [shown, setShown] = useState(display);
  const q = parseWithin(qText, 0, 50);
  const alpha = parseWithin(alphaText, 0, 0.5);
  // The setting of the method not chosen keeps its last good value.
  const valid = method === 'rout' ? q !== null : alpha !== null;
  const apply = () => valid && onApply({ method, q: q ?? test.q, alpha: alpha ?? test.alpha, iterate }, level, shown);
  return (
    <Modal title="Outliers" confirmLabel="Run" onConfirm={apply} onClose={onClose} confirmDisabled={!valid}>
      <p className="muted">Each column of {tableName} is searched on its own; each outlier is named by its row. Excluded values are left out, so an outlier you have excluded is not found again.</p>
      <OptionTabs more={
        <div className="test-options">
          <DisplayOptions value={shown} onChange={setShown} shapiro={false} />
        </div>
      }>
        <ProcedurePicker info={OUTLIER_INFO} value={method} onChange={setMethod} />
        <div className="test-options">
          {method === 'rout' ? (
            <>
              <label className="choice-label">
                <span>Q (false discovery rate, %)</span>
                <input type="text" inputMode="decimal" className="test-value" aria-label="Q (%)" value={qText} onChange={(e) => setQText(e.target.value)} aria-invalid={q === null} />
              </label>
              {q === null ? <div className="field-error">Q must be a percent above 0 and at most 50.</div> : <p className="muted small">1% is usual. A larger Q finds more outliers, and more values that are not.</p>}
            </>
          ) : (
            <>
              <label className="choice-label">
                <span>Alpha</span>
                <input type="text" inputMode="decimal" className="test-value" aria-label="Alpha" value={alphaText} onChange={(e) => setAlphaText(e.target.value)} aria-invalid={alpha === null} />
              </label>
              {alpha === null && <div className="field-error">Alpha must be above 0 and at most 0.5.</div>}
              <label className="choice-label">
                <input type="checkbox" checked={iterate} onChange={(e) => setIterate(e.target.checked)} /> Repeat without each outlier found, until none is found
              </label>
            </>
          )}
        </div>
      </OptionTabs>
    </Modal>
  );
}
