import { Component, useMemo, type ReactNode } from 'react';
import { prepareChartInput } from '../../model/table/preparedChart';
import { framesOf, pageMm, panelLabel } from '../../model/project/layout';
import type { Analysis, Chart, DataTable, Layout, Project } from '../../model/types';
import { buildAnyModelCached, ChartCanvas } from '../../chart/anyModel';
import { SvgIdPrefix } from '../../chart/shared/scene/idPrefix';
import { analysisTypeInfo } from '../../model/project/analysis';
import { oneSampleTestOf, PROCEDURE_INFO } from '../../model/inference/oneSample';
import { TWO_GROUP_INFO, twoGroupTestOf } from '../../model/inference/twoGroup';
import { MULTI_GROUP_INFO, multiGroupTestOf } from '../../model/inference/multiGroup';
import { CORRELATION_INFO, correlationTestOf } from '../../model/inference/correlation';
import { CONTINGENCY_INFO, contingencyTestOf } from '../../model/inference/contingency/contingency';
import { MATCHED_INFO, matchedTestOf } from '../../model/inference/matched';
import { NONLINEAR_INFO, nonlinearTestOf } from '../../model/inference/nonlinear/nonlinear';
import { aucTestOf } from '../../model/inference/auc/auc';
import { rocTestOf } from '../../model/inference/roc/roc';
import { blandTestOf } from '../../model/inference/bland/bland';
import { OUTLIER_INFO, outliersTestOf } from '../../model/inference/outliers/outliers';
import { LOGRANK_INFO, logRankTestOf } from '../../model/inference/survival/logrank';
import { REPEATED_INFO, repeatedTestOf } from '../../model/inference/repeated/repeated';
import { assumptionsTestOf } from '../../model/inference/assumptions/assumptions';
import { twoWayTestOf } from '../../model/inference/twoway/twoway';

/** The small pictures of a folder overview: what a page looks like, drawn from the page itself. */

/** A picture that cannot be drawn leaves an empty frame, not a failed page. */
class ThumbBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render(): ReactNode {
    return this.state.failed ? <div className="thumb-missing">No preview</div> : this.props.children;
  }
}

const cellText = (v: number | null | undefined): string => (v === null || v === undefined || !Number.isFinite(v) ? '' : String(Number(v.toPrecision(5))));

/** The top left corner of a table: the names of its first columns and its first rows. */
function TableThumb({ table }: { table: DataTable }) {
  const columns = table.groups.slice(0, 5);
  const rows = Array.from({ length: Math.min(6, Math.max(table.rowCount, 1)) }, (_, i) => i);
  return (
    <div className="thumb-sheet" aria-hidden="true">
      <div className="thumb-row thumb-head">
        <span className="thumb-rownum" />
        {columns.map((g) => (
          <span key={g.id} className="thumb-cell">{g.name}</span>
        ))}
      </div>
      {rows.map((r) => (
        <div key={r} className="thumb-row">
          <span className="thumb-rownum">{r + 1}</span>
          {columns.map((g) => (
            <span key={g.id} className="thumb-cell thumb-num">{cellText(g.observations[r]?.value)}</span>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * The graph as it is drawn on its page, scaled to the frame. Its drawing gets ids of its own: every picture on a page would
 * otherwise share the drawing's ids ("plot-clip") and a browser may apply another picture's clip. A chart is on the page once,
 * and its id is its own.
 */
export function ChartThumb({ chart, project }: { chart: Chart; project: Project }) {
  const prepared = useMemo(() => prepareChartInput(project, chart), [project, chart]);
  const any = useMemo(() => (prepared ? buildAnyModelCached(chart, prepared.table, prepared.fit) : null), [chart, prepared]);
  if (!any) return <div className="thumb-missing">No data</div>;
  return (
    <div className="thumb-chart" aria-hidden="true">
      <SvgIdPrefix.Provider value={`thumb-${chart.id.replace(/[^A-Za-z0-9_-]/g, '_')}-`}>
        <ChartCanvas chart={chart} any={any} cssWidth="100%" cssHeight="100%" />
      </SvgIdPrefix.Provider>
    </div>
  );
}

/** What a results sheet is of: its kind and its table. */
function AnalysisThumb({ analysis, project }: { analysis: Analysis; project: Project }) {
  const table = project.dataTables.find((t) => t.id === analysis.dataTableId);
  return (
    <div className="thumb-result" aria-hidden="true">
      <span className="thumb-sigma">Σ</span>
      <strong>{analysisTypeInfo(analysis.kind).label}</strong>
      <span>{table?.name ?? 'Table missing'}</span>
      {analysis.kind === 'twogroup' && <span className="muted">{analysis.twoGroup ? TWO_GROUP_INFO[twoGroupTestOf(analysis).procedure].label : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'multigroup' && <span className="muted">{analysis.multiGroup ? MULTI_GROUP_INFO[multiGroupTestOf(analysis).procedure].label : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'correlation' && <span className="muted">{analysis.correlation ? CORRELATION_INFO[correlationTestOf(analysis).method].label : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'matched' && <span className="muted">{analysis.matched ? MATCHED_INFO[matchedTestOf(analysis).procedure].label : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'twoway' && <span className="muted">{analysis.twoWay ? twoWayTestOf(analysis).nested ? 'Nested replicates' : twoWayTestOf(analysis).repeated ? 'Repeated measures on the categories' : `Type ${twoWayTestOf(analysis).ssType} sums of squares` : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'assumptions' && <span className="muted">{analysis.assumptions ? `Levene about the ${assumptionsTestOf(analysis).center}` : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'repeated' && <span className="muted">{analysis.repeated ? REPEATED_INFO[repeatedTestOf(analysis).procedure].label : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'nonlinear' && <span className="muted">{analysis.nonlinear ? NONLINEAR_INFO[nonlinearTestOf(analysis).model].label : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'logistic' && <span className="muted">{analysis.logistic ? 'Simple logistic regression' : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'multiple' && <span className="muted">{analysis.multiple ? `${(analysis.multiple.predictors?.length ?? 'All the other')} predictor${analysis.multiple.predictors?.length === 1 ? '' : 's'}` : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'auc' && <span className="muted">{analysis.auc ? `Baseline Y = ${aucTestOf(analysis).baseline}` : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'bland' && <span className="muted">{analysis.bland ? `${blandTestOf(analysis).scale === 'ratio' ? 'Ratio B / A' : 'Difference B − A'}${analysis.bland.deming !== undefined ? ', Deming' : ''}${analysis.bland.passingBablok ? ', Passing-Bablok' : ''}` : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'roc' && <span className="muted">{analysis.roc ? `A ${rocTestOf(analysis).direction} score goes with the event` : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'outliers' && <span className="muted">{analysis.outliers ? OUTLIER_INFO[outliersTestOf(analysis).method].label : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'logrank' && <span className="muted">{analysis.logRank ? LOGRANK_INFO[logRankTestOf(analysis).weights].label : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'contingency' && <span className="muted">{analysis.contingency ? CONTINGENCY_INFO[contingencyTestOf(analysis).procedure].label : 'Settings not chosen yet'}</span>}
      {analysis.kind === 'onesample' && <span className="muted">{analysis.test ? PROCEDURE_INFO[oneSampleTestOf(analysis).procedure].label : 'Settings not chosen yet'}</span>}
    </div>
  );
}

/** The page with a box for each panel; the box of a panel that holds a graph says which. */
function LayoutThumb({ layout, project }: { layout: Layout; project: Project }) {
  const page = pageMm(layout.orientation);
  const frames = framesOf(layout);
  return (
    <div className="thumb-page" style={{ aspectRatio: `${page.width} / ${page.height}`, background: layout.background ?? '#fff' }} aria-hidden="true">
      {frames.map((f, i) => {
        const chart = project.charts.find((c) => c.id === layout.panels[i]);
        return (
          <span
            key={i}
            className={`thumb-panel${chart ? '' : ' empty'}`}
            style={{ left: `${(f.x / page.width) * 100}%`, top: `${(f.y / page.height) * 100}%`, width: `${(f.w / page.width) * 100}%`, height: `${(f.h / page.height) * 100}%` }}
            title={chart?.name}
          >
            {panelLabel(layout.labelStyle, i)}
          </span>
        );
      })}
    </div>
  );
}

export type ThumbItem =
  | { kind: 'table'; item: DataTable }
  | { kind: 'chart'; item: Chart }
  | { kind: 'analysis'; item: Analysis }
  | { kind: 'layout'; item: Layout };

export function Thumb({ entry, project }: { entry: ThumbItem; project: Project }) {
  return (
    <ThumbBoundary>
      {entry.kind === 'table' ? <TableThumb table={entry.item} /> : entry.kind === 'chart' ? <ChartThumb chart={entry.item} project={project} /> : entry.kind === 'analysis' ? <AnalysisThumb analysis={entry.item} project={project} /> : <LayoutThumb layout={entry.item} project={project} />}
    </ThumbBoundary>
  );
}
