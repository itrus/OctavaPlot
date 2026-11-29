import { fitCountLine, fitLines, fitParametersText } from '../../../chart/xy/fitCurve';
import type { XyModel } from '../../../chart/xy/xyModel';
import { analysesOf } from '../../../model/project/analysis';
import { newId } from '../../../model/ids';
import type { Chart, ChartFit, DataTable } from '../../../model/types';
import { useCommands, useNavigation, useProject, useSelection } from '../../../state/AppContext';
import { addAnalysis, addAnnotation, composeCommands, patchLook } from '../../../state/commands';
import { Check, Field, GroupBox, SelectInput } from '../common/controls';

/**
 * The fitted line of an XY chart (spec 17). The line, its bands and its numbers come from a linear regression of the Results (lm in R);
 * the chart picks one and chooses how the line is drawn.
 */
export function FitSection({ chart, table, model }: { chart: Chart; table: DataTable; model: XyModel }) {
  const { project } = useProject();
  const { run } = useCommands();
  const { setView } = useNavigation();
  const { setSelection } = useSelection();
  const f = chart.fit;
  const fits = analysesOf(project).filter((a) => a.kind === 'regression' && a.dataTableId === table.id);
  const chosen = fits.find((a) => a.id === f.analysisId);
  const on = !!chosen;
  const set = (label: string, patch: Partial<ChartFit>) => run(label, patchLook(chart.id, { fit: { ...f, ...patch } }));
  // A new linear regression of this table, drawn by this chart.
  const create = () => {
    const id = newId('analysis');
    run('New linear regression', composeCommands(addAnalysis(id, table.id, 'regression'), patchLook(chart.id, { fit: { ...f, analysisId: id, band: f.band === 'none' ? 'confidence' : f.band } })));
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
    <GroupBox title="Fitted line">
      <Field label="Linear regression" hint="The line is a linear regression of the Results (lm in R); each data set is fitted on its own, using every replicate value">
        <SelectInput<string> dropdown
          value={chosen?.id ?? ''}
          options={[{ value: '', label: 'None' }, ...fits.map((a) => ({ value: a.id, label: a.name }))]}
          onChange={(v) => set('Fitted line', { analysisId: v === '' ? null : v })}
        />
      </Field>
      <div className="button-row">
        <button onClick={create} title="Add a linear regression of this table to the Results and draw it here">New linear regression</button>
        {chosen && <button onClick={() => setView({ kind: 'analysis', id: chosen.id })} title="Open the results to see the numbers and the analysis of variance table">Open results</button>}
      </div>
      {on && <div className="muted small">Y = Intercept + Slope × X, calculated by lm in R</div>}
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
      <Field label="Extend over the whole X axis">
        <Check checked={f.extend} disabled={!on} onChange={(v) => set('Extend fitted line', { extend: v })} />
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
