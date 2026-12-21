import { useMemo } from 'react';
import { estimationPlot } from '../../chart/export/estimationPlot';
import type { EstimationData } from '../../model/inference/estimation/estimationReply';
import { PlotFigure } from '../components/PlotFigure';

/** The estimation plot of an analysis, drawn in one fixed style (chart/export/estimationPlot.ts), with Save as SVG and Save as PNG (PlotFigure). */
export function EstimationPlotPanel({ data, name }: { data: EstimationData; name: string }) {
  const plot = useMemo(() => estimationPlot(data.groups, data.results, '', data.reference, data.ranked), [data]);
  return plot ? <PlotFigure plot={plot} name={name} /> : null;
}
