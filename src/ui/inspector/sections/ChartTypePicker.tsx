import type { ReactNode } from 'react';
import { galleryItems } from '../../../model/graph/chartGallery';
import { newId } from '../../../model/ids';
import { analysesOf } from '../../../model/project/analysis';
import { chartTypesFor } from '../../../model/graph/chartTypes';
import { dataLayer } from '../../../model/graph/style';
import type { Chart, ChartType, DataTable, Id } from '../../../model/types';
import { useCommands, useProject } from '../../../state/AppContext';
import { addAnalysis, composeCommands, patchLook, patchStyle, patchSummary, setChartType, setNonlinearTest, setRegressionTest, type Command } from '../../../state/commands';
import { NEW_REGRESSION_TEST } from '../../../model/inference/regression';
import { NEW_NONLINEAR_TEST } from '../../../model/inference/nonlinear/nonlinear';
import { CurveFitSketch, GallerySketch, TypeSketch } from '../../dialogs/GallerySketches';

/** One thumbnail of the Type tab: a chart type, or a look of one that the New Graph gallery offers as a graph of its own. */
interface Choice {
  id: string;
  type: ChartType;
  label: string;
  description: string;
  sketch: ReactNode;
  /** Whether the graph is this one now. */
  on: boolean;
  /** What choosing it changes (nothing when it is already chosen). */
  change: Command[];
}

/** Grouped bars drawn as dots only (the bars are off, the values are dots, a line marks the mean of each cell): "Interleaved scatter" in the gallery, and the default of a new grouped graph. */
const DOTS_ONLY = (id: string): Command[] => [patchStyle(id, 'all', { showBars: false, showSymbols: true, showMeanLine: true }), patchSummary(id, 'all', { spread: 'none' })];
/** … and back to bars with error bars. */
const BARS = (id: string): Command[] => [patchStyle(id, 'all', { showBars: true, showSymbols: false, showMeanLine: false }), patchSummary(id, 'all', { spread: 'sd' })];

/** The thumbnails the Type tab shows for a graph: the chart types of its table, with the gallery's dots-only look beside the bars it is made from, so that what a new graph starts as is among them. */
function choicesFor(chart: Chart, table: DataTable, regressionId: Id | undefined, curveId: Id | undefined, fitKind: 'regression' | 'nonlinear' | null): Choice[] {
  const dotsOnly = chart.type === 'groupedBar' && !dataLayer(chart).style.showBars;
  const scatter = galleryItems('grouped').find((i) => i.id === 'grp.scatterI');
  const fitItem = galleryItems('xy').find((i) => i.id === 'curve.fit');
  const fitted = chart.type === 'xyScatter' && fitKind !== null;
  const out: Choice[] = [];
  for (const t of chartTypesFor(table.kind)) {
    const same = t.type === chart.type;
    if (t.type === 'groupedBar' && scatter) {
      // The dots come first (they are what a grouped graph starts as), then the bars. Each sets its whole look, so a switch from another type
      // never brings back what that type left (the error bars of a box, the bars of a line).
      out.push({ id: scatter.id, type: t.type, label: scatter.label, description: scatter.description, sketch: <GallerySketch item={scatter} />, on: same && dotsOnly, change: [...(same ? [] : [setChartType(chart.id, t.type)]), ...DOTS_ONLY(chart.id)] });
      out.push({ id: t.type, type: t.type, label: t.label, description: t.description, sketch: <TypeSketch type={t.type} />, on: same && !dotsOnly, change: [...(same ? [] : [setChartType(chart.id, t.type)]), ...BARS(chart.id)] });
    } else if (t.type === 'xyScatter' && fitItem) {
      // Points with a fitted line comes right after the line with symbols: the same graph type with a regression of the table drawn on it.
      // Points alone take the line off (the regression stays in the Results).
      const makeFit = (): Command[] => {
        const id = regressionId ?? newId('analysis');
        return [
          ...(same ? [] : [setChartType(chart.id, t.type)]),
          ...(regressionId === undefined ? [addAnalysis(id, table.id, 'regression'), setRegressionTest(id, NEW_REGRESSION_TEST, 0.95)] : []),
          patchLook(chart.id, { fit: { ...chart.fit, analysisId: id, band: chart.fit.band === 'none' ? 'confidence' : chart.fit.band } }),
        ];
      };
      // Points with a fitted curve: a nonlinear regression of the table (the first there is, or a new four-parameter dose-response curve, whose
      // model can be changed under Options… of the results).
      const makeCurve = (): Command[] => {
        const id = curveId ?? newId('analysis');
        return [
          ...(same ? [] : [setChartType(chart.id, t.type)]),
          ...(curveId === undefined ? [addAnalysis(id, table.id, 'nonlinear'), setNonlinearTest(id, NEW_NONLINEAR_TEST, 0.95)] : []),
          patchLook(chart.id, { fit: { ...chart.fit, analysisId: id, extend: false, band: chart.fit.band === 'none' ? 'confidence' : chart.fit.band } }),
        ];
      };
      const lineOn = same && fitted && fitKind === 'regression';
      const curveOn = same && fitted && fitKind === 'nonlinear';
      out.push({ id: fitItem.id, type: t.type, label: fitItem.label, description: fitItem.description, sketch: <GallerySketch item={fitItem} />, on: lineOn, change: lineOn ? [] : makeFit() });
      out.push({ id: 'curve.nonlinear', type: t.type, label: 'Points with a fitted curve', description: 'A nonlinear regression (nls in R: a dose-response curve, hyperbola or exponential) with its confidence band; the curve is chosen under Options… of its results.', sketch: <CurveFitSketch />, on: curveOn, change: curveOn ? [] : makeCurve() });
      out.push({ id: t.type, type: t.type, label: t.label, description: t.description, sketch: <TypeSketch type={t.type} />, on: same && !fitted, change: same && !fitted ? [] : [...(same ? [] : [setChartType(chart.id, t.type)]), patchLook(chart.id, { fit: { ...chart.fit, analysisId: null } })] });
    } else {
      out.push({ id: t.type, type: t.type, label: t.label, description: t.description, sketch: <TypeSketch type={t.type} />, on: same, change: same ? [] : [setChartType(chart.id, t.type)] });
    }
  }
  return out;
}

/** The first tab of the Graph page: the types the table can be drawn as, each with its drawing; choosing one changes the type of this graph. */
export function ChartTypePicker({ chart, table }: { chart: Chart; table: DataTable }) {
  const { run, setStatus } = useCommands();
  const { project } = useProject();
  const ofTable = analysesOf(project).filter((a) => a.dataTableId === table.id);
  const regression = ofTable.find((a) => a.kind === 'regression');
  const curve = ofTable.find((a) => a.kind === 'nonlinear');
  const drawn = ofTable.find((a) => a.id === chart.fit.analysisId);
  const fitKind = drawn?.kind === 'regression' || drawn?.kind === 'nonlinear' ? drawn.kind : null;
  return (
    <div className="chart-type-grid" role="radiogroup" aria-label="Graph type">
      {choicesFor(chart, table, regression?.id, curve?.id, fitKind).map((c) => (
        <button
          key={c.id}
          role="radio"
          aria-checked={c.on}
          className={`gallery-item${c.on ? ' selected' : ''}`}
          title={c.description}
          onClick={() => {
            if (c.on || c.change.length === 0) return;
            run('Change graph type', composeCommands(...c.change));
            setStatus(`Graph type: ${c.label}.`);
          }}
        >
          {c.sketch}
          <span className="gallery-caption">{c.label}</span>
        </button>
      ))}
    </div>
  );
}
