import { AXIS_W, escape, f, FONT, GRID, INK, niceTicks, PLOT_COLORS, TICK, TICK_PX, tickText, TITLE_PX, type PlotPicture } from './plotParts';
import { pct } from '../../model/inference/report';
import type { SmoothPlotFit } from '../../model/inference/smooth/smoothText';

/**
 * The plot of a smooth trend, in the fixed style of the estimation plot: the points, the curve and the shaded confidence band of the mean curve, with a legend under the title. Each
 * point has a tooltip (an SVG title). The same drawing for the screen and a file.
 */

const W_PLOT = 460;
const H_PLOT = 340;
const LEFT = 20 + TITLE_PX + 6 + TICK_PX * 3 + TICK;
const TOP = 66;
const BOTTOM = TICK + TICK_PX + 12 + TITLE_PX + 12;
const RIGHT = 24;
const shown = (v: number) => String(Number(v.toPrecision(4)));

export function smoothPlot(fit: SmoothPlotFit): PlotPicture | null {
  const pts = fit.x.map((x, i) => ({ x, y: fit.y[i] })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const c = fit.curve;
  const idx = c.x.map((_, i) => i).filter((i) => [c.x[i], c.fit[i], c.lower[i], c.upper[i]].every(Number.isFinite));
  if (pts.length === 0 || idx.length < 2) return null;
  const xs = [...pts.map((p) => p.x), ...idx.map((i) => c.x[i])];
  const ys = [...pts.map((p) => p.y), ...idx.flatMap((i) => [c.lower[i], c.upper[i]])];
  const tx = niceTicks(Math.min(...xs), Math.max(...xs), 6), ty = niceTicks(Math.min(...ys), Math.max(...ys), 6);
  const stepX = tx.ticks[1] - tx.ticks[0] || 1, stepY = ty.ticks[1] - ty.ticks[0] || 1;
  const W = LEFT + W_PLOT + RIGHT, H = TOP + H_PLOT + BOTTOM;
  const x0 = LEFT, y0 = TOP;
  const px = (v: number) => x0 + ((v - tx.lo) / (tx.hi - tx.lo || 1)) * W_PLOT;
  const py = (v: number) => y0 + (1 - (v - ty.lo) / (ty.hi - ty.lo || 1)) * H_PLOT;
  const out: string[] = [];
  out.push(`<text x="${f(x0 + W_PLOT / 2)}" y="26" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(fit.label)}</text>`);
  const band = [...idx.map((i) => `${f(px(c.x[i]))},${f(py(c.upper[i]))}`), ...[...idx].reverse().map((i) => `${f(px(c.x[i]))},${f(py(c.lower[i]))}`)].join(' ');
  out.push(`<polygon points="${band}" fill="${PLOT_COLORS[0]}" fill-opacity="0.18" stroke="none"/>`);
  out.push(`<polyline points="${idx.map((i) => `${f(px(c.x[i]))},${f(py(c.fit[i]))}`).join(' ')}" fill="none" stroke="${PLOT_COLORS[0]}" stroke-width="3"/>`);
  for (const p of pts) out.push(`<circle cx="${f(px(p.x))}" cy="${f(py(p.y))}" r="4.5" fill="${GRID}" fill-opacity="0.7" stroke="${INK}" stroke-width="1"><title>${escape(`X ${shown(p.x)}, Y ${shown(p.y)}`)}</title></circle>`);
  out.push(`<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x0)}" y2="${f(y0 + H_PLOT)}" stroke="${INK}" stroke-width="${AXIS_W}"/>`);
  out.push(`<line x1="${f(x0 - AXIS_W / 2)}" y1="${f(y0 + H_PLOT)}" x2="${f(x0 + W_PLOT)}" y2="${f(y0 + H_PLOT)}" stroke="${INK}" stroke-width="${AXIS_W}"/>`);
  for (const v of tx.ticks.filter((k) => k >= tx.lo && k <= tx.hi)) {
    out.push(`<line x1="${f(px(v))}" y1="${f(y0 + H_PLOT)}" x2="${f(px(v))}" y2="${f(y0 + H_PLOT + TICK)}" stroke="${INK}" stroke-width="2"/>`);
    out.push(`<text x="${f(px(v))}" y="${f(y0 + H_PLOT + TICK + TICK_PX + 2)}" text-anchor="middle" ${FONT} font-size="${TICK_PX}" font-weight="bold" fill="${INK}">${tickText(v, stepX)}</text>`);
  }
  for (const v of ty.ticks.filter((k) => k >= ty.lo && k <= ty.hi)) {
    out.push(`<line x1="${f(x0 - TICK)}" y1="${f(py(v))}" x2="${f(x0)}" y2="${f(py(v))}" stroke="${INK}" stroke-width="2"/>`);
    out.push(`<text x="${f(x0 - TICK - 5)}" y="${f(py(v) + 6)}" text-anchor="end" ${FONT} font-size="${TICK_PX}" font-weight="bold" fill="${INK}">${tickText(v, stepY)}</text>`);
  }
  out.push(`<text x="${f(x0 + W_PLOT / 2)}" y="${f(y0 + H_PLOT + TICK + TICK_PX + 12 + TITLE_PX)}" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">X</text>`);
  out.push(`<text transform="translate(24 ${f(y0 + H_PLOT / 2)}) rotate(-90)" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">Y</text>`);
  out.push(`<line x1="16" y1="48" x2="38" y2="48" stroke="${PLOT_COLORS[0]}" stroke-width="3"/><text x="44" y="53" ${FONT} font-size="${TICK_PX - 2}" fill="${INK}">Smooth trend</text>`);
  out.push(`<rect x="170" y="42" width="22" height="12" fill="${PLOT_COLORS[0]}" fill-opacity="0.18"/><text x="198" y="53" ${FONT} font-size="${TICK_PX - 2}" fill="${INK}">${escape(`${pct(fit.level)} confidence band`)}</text>`);
  const body = out.join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>${body}</svg>`;
  return { svg, body, width: W, height: H };
}
