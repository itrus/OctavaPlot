import { AXIS_W, escape, f, FONT, GRID, INK, niceTicks, PLOT_COLORS, TICK, TICK_PX, tickText, TITLE_PX, type PlotPicture } from './plotParts';
import { percentileLabel } from '../../model/inference/quantile/quantile';
import type { QuantilePlotFit } from '../../model/inference/quantile/quantileText';

/**
 * The plot of a quantile regression, in the fixed style of the estimation plot: the points and the line fitted at each percentile (the median heavier, each in a colour of its own,
 * with a legend under the title), drawn across the range of X of the data. Each mark has a tooltip (an SVG title). The same drawing for the screen and a file.
 */

const W_PLOT = 460;
const H_PLOT = 340;
const LEFT = 20 + TITLE_PX + 6 + TICK_PX * 3 + TICK;
const TOP = 74;
const BOTTOM = TICK + TICK_PX + 12 + TITLE_PX + 12;
const RIGHT = 24;
const shown = (v: number) => String(Number(v.toPrecision(4)));

export function quantilePlot(fit: QuantilePlotFit): PlotPicture | null {
  const pts = fit.x.map((x, i) => ({ x, y: fit.y[i] })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length === 0 || fit.lines.length === 0) return null;
  const xs = pts.map((p) => p.x);
  const xLo = Math.min(...xs), xHi = Math.max(...xs);
  const ends = fit.lines.flatMap((l) => [l.intercept + l.slope * xLo, l.intercept + l.slope * xHi]);
  const ys = [...pts.map((p) => p.y), ...ends].filter(Number.isFinite);
  const tx = niceTicks(xLo, xHi, 6), ty = niceTicks(Math.min(...ys), Math.max(...ys), 6);
  const stepX = tx.ticks[1] - tx.ticks[0] || 1, stepY = ty.ticks[1] - ty.ticks[0] || 1;
  const W = LEFT + W_PLOT + RIGHT, H = TOP + H_PLOT + BOTTOM;
  const x0 = LEFT, y0 = TOP;
  const px = (v: number) => x0 + ((v - tx.lo) / (tx.hi - tx.lo || 1)) * W_PLOT;
  const py = (v: number) => y0 + (1 - (v - ty.lo) / (ty.hi - ty.lo || 1)) * H_PLOT;
  const out: string[] = [];
  out.push(`<text x="${f(x0 + W_PLOT / 2)}" y="26" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(fit.label)}</text>`);
  const colour = (i: number) => PLOT_COLORS[i % PLOT_COLORS.length];
  fit.lines.forEach((l, i) => {
    const a = [xLo, l.intercept + l.slope * xLo], b = [xHi, l.intercept + l.slope * xHi];
    const median = Math.abs(l.tau - 0.5) < 1e-9;
    out.push(`<line x1="${f(px(a[0]))}" y1="${f(py(a[1]))}" x2="${f(px(b[0]))}" y2="${f(py(b[1]))}" stroke="${colour(i)}" stroke-width="${median ? 3.5 : 2}"><title>${escape(`${percentileLabel(l.tau)}: Y = ${shown(l.intercept)} ${l.slope < 0 ? '−' : '+'} ${shown(Math.abs(l.slope))} X`)}</title></line>`);
  });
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
  // The legend: a short line of each colour with its percentile, in rows under the title.
  let lx = 16, ly = 48;
  fit.lines.forEach((l, i) => {
    const name = percentileLabel(l.tau);
    const width = 28 + name.length * 8.5 + 14;
    if (lx + width > W - 8) { lx = 16; ly += 20; }
    out.push(`<line x1="${f(lx)}" y1="${ly}" x2="${f(lx + 22)}" y2="${ly}" stroke="${colour(i)}" stroke-width="${Math.abs(l.tau - 0.5) < 1e-9 ? 3.5 : 2}"/>`);
    out.push(`<text x="${f(lx + 28)}" y="${ly + 5}" ${FONT} font-size="${TICK_PX - 2}" fill="${INK}">${escape(name)}</text>`);
    lx += width;
  });
  const body = out.join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>${body}</svg>`;
  return { svg, body, width: W, height: H };
}
