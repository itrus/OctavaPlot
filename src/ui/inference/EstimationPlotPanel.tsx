import { useMemo } from 'react';
import { estimationPlot } from '../../chart/export/estimationPlot';
import { svgToPngBlob, fitsCanvas } from '../../chart/export/pngDpi';
import type { EstimationData } from '../../model/inference/estimation/estimationReply';
import { useCommands, usePreferences } from '../../state/AppContext';
import { downloadBlob } from '../../util/download';
import { exportFileName } from '../../util/fileName';

/**
 * The estimation plot of an analysis, drawn in one fixed style (chart/estimation/estimationPlot.ts), with Save as SVG and Save as PNG
 * (at the resolution of Settings). The saved file is the same drawing as the one on screen.
 */
export function EstimationPlotPanel({ data, name }: { data: EstimationData; name: string }) {
  const { setStatus } = useCommands();
  const { settings } = usePreferences();
  const plot = useMemo(() => estimationPlot(data.groups, data.results, '', data.reference, data.ranked), [data]);
  if (!plot) return null;
  const saveSvg = () => {
    downloadBlob(new Blob([plot.svg], { type: 'image/svg+xml;charset=utf-8' }), exportFileName(name, 'svg', settings.timestampExports));
    setStatus(`Saved the plot of ${name} as SVG.`);
  };
  const savePng = async () => {
    const scale = settings.exportDpi / 96;
    const w = Math.round(plot.width * scale);
    const h = Math.round(plot.height * scale);
    if (!fitsCanvas(w, h)) {
      setStatus('The plot is too large to save as PNG at this resolution; lower it in Settings.');
      return;
    }
    try {
      downloadBlob(await svgToPngBlob(plot.svg, w, h, settings.exportDpi), exportFileName(name, 'png', settings.timestampExports));
      setStatus(`Saved the plot of ${name} as PNG (${settings.exportDpi} dpi).`);
    } catch {
      setStatus('The browser could not make the PNG; save the SVG instead.');
    }
  };
  return (
    <figure className="estimation-plot" style={{ margin: '8px 0 16px' }}>
      <div style={{ overflowX: 'auto', background: '#ffffff', border: '1px solid var(--border)', display: 'inline-block', maxWidth: '100%' }} dangerouslySetInnerHTML={{ __html: plot.svg }} />
      <figcaption style={{ display: 'flex', gap: 8, marginTop: 6 }}>
        <button onClick={saveSvg}>Save plot as SVG</button>
        <button onClick={() => void savePng()}>Save plot as PNG</button>
      </figcaption>
    </figure>
  );
}
