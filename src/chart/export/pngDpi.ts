import { CSS_PX_PER_INCH } from '../../model/units';
import { crc32 } from '../../util/zip';

/** The resolution at which a graph is as big as on screen: its own size in CSS pixels, one pixel for each (1 px = 0.75 pt). The fallback when no resolution is given; the export pages and the batch use the one in Settings. */
export const GRAPH_PNG_DPI = CSS_PX_PER_INCH;

/** The pixels of a chart exported at a resolution: 96 dpi is the chart's own size in CSS pixels (1 px = 0.75 pt). */
export const exportPixels = (chart: { widthPx: number; heightPx: number }, dpi: number): { width: number; height: number } => ({
  width: Math.max(1, Math.round((chart.widthPx * dpi) / CSS_PX_PER_INCH)),
  height: Math.max(1, Math.round((chart.heightPx * dpi) / CSS_PX_PER_INCH)),
});

/** Browsers limit the size of a canvas; a size above these limits fails or comes out blank. */
export const fitsCanvas = (width: number, height: number): boolean =>
  Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && Math.max(width, height) <= 16000 && width * height <= 200_000_000;

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/**
 * The PNG with its resolution written in (a pHYs chunk, pixels per metre), so that another program places it at its real size:
 * the pixels are not changed. A file that is not a PNG with an IHDR first is returned as it is.
 */
export function withPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  const ihdrEnd = 8 + 4 + 4 + 13 + 4;
  const isPng = png.length >= ihdrEnd && PNG_SIGNATURE.every((b, i) => png[i] === b) && String.fromCharCode(png[12], png[13], png[14], png[15]) === 'IHDR';
  if (!isPng) return png;
  const perMetre = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(4 + 4 + 9 + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  chunk[16] = 1; // unit: metre
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  // Ours goes straight after IHDR; a pHYs the file already has is left out.
  const parts: Uint8Array[] = [png.subarray(0, ihdrEnd), chunk];
  let pos = ihdrEnd;
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  while (pos + 12 <= png.length) {
    const len = dv.getUint32(pos);
    const type = String.fromCharCode(png[pos + 4], png[pos + 5], png[pos + 6], png[pos + 7]);
    const end = pos + 12 + len;
    if (type !== 'pHYs') parts.push(png.subarray(pos, end));
    pos = end;
  }
  const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    result.set(p, at);
    at += p.length;
  }
  return result;
}

/** An SVG drawn by the browser onto a canvas of `width` × `height` pixels, then a PNG at `dpi`: every PNG export (graph and layout) goes through here. */
export async function svgToPngBlob(svg: string, width: number, height: number, dpi: number): Promise<Blob> {
  const img = new Image();
  const loaded = new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('The browser could not rasterise the SVG.'));
  });
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await loaded;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable.');
  // The page colour is part of the SVG; with none chosen the PNG stays transparent.
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvasToPngBlob(canvas, dpi);
}

/** A canvas as a PNG file with its resolution written in; the one encode-and-patch step of every PNG export. */
export function canvasToPngBlob(canvas: HTMLCanvasElement, dpi: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed.'))), 'image/png')).then(
    async (png) => new Blob([withPngDpi(new Uint8Array(await png.arrayBuffer()), dpi) as BlobPart], { type: 'image/png' }),
  );
}
