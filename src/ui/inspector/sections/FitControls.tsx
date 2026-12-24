import { fitCountLine, fitLines, fitParametersText } from '../../../chart/xy/fitCurve';
import type { XyModel } from '../../../chart/xy/xyModel';
import { analysesOf } from '../../../model/project/analysis';
import { newId } from '../../../model/ids';
import type { Chart, ChartFit, DataTable } from '../../../model/types';
import { useCommands, useNavigation, useProject, useSelection } from '../../../state/AppContext';
import { addAnalysis, addAnnotation, composeCommands, patchLook, setNonlinearTest, setRegressionTest } from '../../../state/commands';
import { NEW_REGRESSION_TEST } from '../../../model/inference/regression';
import { NEW_NONLINEAR_TEST } from '../../../model/inference/nonlinear/nonlinear';
import { Check, Field, GroupBox, SelectInput } from '../common/controls';

/**
 * The fitted line of an XY chart (spec 17). The line or curve, its bands and its numbers come from a linear regression (lm in R) or a
 * nonlinear regression (nls in R) of the Results; the chart picks one and chooses how it is drawn.
 */
export function FitSection({ chart, table, model }: { chart: Chart; table: DataTable; model: XyModel }) {
  const { project } = useProject();
  const { run } = useCommands();
  const { setView } = useNavigation();
  const { setSelection } = useSelection();
  const f = chart.fit;
  const fits = analysesOf(project).filter((a) => (a.kind === 'regression' || a.kind === 'nonlinear') && a.dataTableId === table.id);
  const chosen = fits.find((a) => a.id === f.analysisId);
  const on = !!chosen;
  const set = (label: string, patch: Partial<ChartFit>) => run(label, patchLook(chart.id, { fit: { ...f, ...patch } }));
  // A new linear regression of this table, drawn by this chart.
  const create = () => {
    const id = newId('analysis');
    run('New linear regression', composeCommands(addAnalysis(id, table.id, 'regression'), setRegressionTest(id, NEW_REGRESSION_TEST, 0.95), patchLook(chart.id, { fit: { ...f, analysisId: id, band: f.band === 'none' ? 'confidence' : f.band } })));
  };
  // A new nonlinear regression, with its default curve (four-parameter dose-response): its window is for changing that, not for starting.
  const createCurve = () => {
    const id = newId('analysis');
    run('New nonlinear regression', composeCommands(addAnalysis(id, table.id, 'nonlinear'), setNonlinearTest(id, NEW_NONLINEAR_TEST, 0.95), patchLook(chart.id, { fit: { ...f, analysisId: id, band: f.band === 'none' ? 'confidence' : f.band } })));
  };
  const fitted = model.series.filter((s) => s.fit);
  // The parameters as an ordinary text annotation, top left in the plot where the automatic text goes: editable like any other.
  const pasteText = () => {
    const id = newId('ann');
    const { plot } = model.layout;
    run('Paste fit parameters as text', addAnnotation(chart.id, { id, text: fitParametersText(fitted, model.fit.level), xFrac: (plot.x + 16) / model.widthPt, yFrac: (plot.y + 8) / model.heightPt, fontSizePt: Number((chart.yAxis.tickFontSizePt * 0.7).toFixed(1)), color: chart.textColor, opacity: 1 }));
    setSelection({ kind: 'annotation', annotationId: id });
  };
  return (
    <GroupBox title="Fitted line or curve">
      <Field label="Regression" hint="The line is a linear regression (lm in R) or the curve a nonlinear regression (nls in R) of the Results; each data set is fitted on its own, using every replicate value">
        <SelectInput<string> dropdown
          value={chosen?.id ?? ''}
          options={[{ value: '', label: 'None' }, ...fits.map((a) => ({ value: a.id, label: a.name.toLowerCase().includes(a.kind === 'nonlinear' ? 'nonlinear' : 'linear') ? a.name : `${a.name} (${a.kind === 'nonlinear' ? 'nonlinear: curve' : 'linear: line'})` }))]}
          onChange={(v) => set('Fitted line', { analysisId: v === '' ? null : v })}
        />
      </Field>
      <div className="button-row">
        <button onClick={create} title="Add a linear regression of this table to the Results and draw it here">New linear regression</button>
        <button onClick={createCurve} title="Add a nonlinear regression (a dose-response or other curve) of this table to the Results and draw it here">New nonlinear regression</button>
        {chosen && <button onClick={() => setView({ kind: 'analysis', id: chosen.id })} title="Open the results to see the numbers and the analysis of variance table">Open results</button>}
      </div>
      {on && <div className="muted small">{chosen?.kind === 'nonlinear' ? 'The curve is calculated by nls in R; change the model under Results' : 'Y = Intercept + Slope × X, calculated by lm in R'}</div>}
      <Field label="Band">
        <SelectInput<ChartFit['band']>
          value={f.band}
          disabled={!on}
          options={[
            { value: 'none', label: 'None' },
            { value: 'confidence', label: 'Confidence band of the line' },
            { value: 'prediction', label: 'Prediction band (new values)' },
          ]}
          onChange={(v) => set('Fit band', { band: v })}
        />
      </Field>
      <Field label="Extend over the whole X axis" hint={chosen?.kind === 'nonlinear' ? 'A curve is drawn over the range of the data only' : undefined}>
        <Check checked={f.extend} disabled={!on || chosen?.kind === 'nonlinear'} onChange={(v) => set('Extend fitted line', { extend: v })} />
      </Field>
      <Field label="Write parameters on the graph">
        <Check checked={f.showParameters} disabled={!on} onChange={(v) => set('Fit parameters', { showParameters: v })} />
      </Field>
      {on &&
        fitted.map((s) => (
          <div key={s.groupId} className="small">
            <strong style={{ color: s.style.lineColor }}>{s.label}</strong>
            {s.fit?.pending && <div className="muted">Waiting for R…</div>}
            {s.fit?.failure && <div className="muted">No line: {s.fit.failure}</div>}
            {s.fit?.summary && (
              <>
                {fitLines(s.fit.summary, model.fit.level).map((l) => (
                  <div key={l}>{l}</div>
                ))}
                <div className="muted">{fitCountLine(s.fit.summary)}</div>
              </>
            )}
          </div>
        ))}
      {on && fitted.some((s) => s.fit?.summary) && (
        <div className="button-row">
          <button onClick={pasteText} title="Put the parameters on the graph as text that can be edited, moved and deleted like any annotation">Paste parameters as text</button>
        </div>
      )}
    </GroupBox>
  );
}
