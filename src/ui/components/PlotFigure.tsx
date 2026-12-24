import type { PlotPicture } from '../../chart/export/plotParts';
import { svgToPngBlob, fitsCanvas } from '../../chart/export/pngDpi';
import { useCommands, usePreferences } from '../../state/AppContext';
import { downloadBlob } from '../../util/download';
import { exportFileName } from '../../util/fileName';

/**
 * A fixed-style plot of an analysis (the estimation plot, the plots of the residuals) on the screen, with Save as SVG and Save as PNG (at the
 * resolution of Settings). The saved file is the same drawing as the one on screen.
 */
export function PlotFigure({ plot, name }: { plot: PlotPicture; name: string }) {
  const { setStatus } = useCommands();
  const { settings } = usePreferences();
  // On the screen the drawing keeps its own size (width and height stay, so it always has one) but is scaled down, in proportion, to the width
  // of the panel and to three quarters of the height of the window (100%), times the zoom of the status bar (--z); the saved file keeps its own size.
  const fitWidth = `calc(min(100%, ${plot.width}px, 75vh * ${plot.width / plot.height}) * var(--z, 1))`;
  const screenSvg = plot.svg.replace('<svg ', `<svg style="display:block;width:${fitWidth};height:auto;background:#ffffff;border:1px solid var(--border);box-sizing:border-box" `);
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
      <div style={{ lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: screenSvg }} />
      <figcaption style={{ display: 'flex', gap: 8, marginTop: 6 }}>
        <button onClick={saveSvg}>Save plot as SVG</button>
        <button onClick={() => void savePng()}>Save plot as PNG</button>
      </figcaption>
    </figure>
  );
}
