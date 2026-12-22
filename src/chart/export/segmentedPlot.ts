import { AXIS_W, escape, f, FONT, GRID, INK, niceTicks, PLOT_COLORS, TICK, TICK_PX, tickText, TITLE_PX, type PlotPicture } from './plotParts';
import { pct } from '../../model/inference/report';
import type { SegmentedPlotFit } from '../../model/inference/segmented/segmentedText';

/**
 * The plot of a segmented regression, in the fixed style of the estimation plot: the points, the line before the breakpoint and the line after it in two colours, and the breakpoint as a
 * dashed vertical line with its interval shaded, with a legend under the title. Each point has a tooltip (an SVG title). The same drawing for the screen and a file.
 */

const W_PLOT = 460;
const H_PLOT = 340;
const LEFT = 20 + TITLE_PX + 6 + TICK_PX * 3 + TICK;
const TOP = 66;
const BOTTOM = TICK + TICK_PX + 12 + TITLE_PX + 12;
const RIGHT = 24;
const shown = (v: number) => String(Number(v.toPrecision(4)));

type Pt = { x: number; y: number };
/** The point of the line through a and b at x. */
const along = (a: Pt, b: Pt, x: number): Pt => ({ x, y: b.x === a.x ? b.y : b.y + ((b.y - a.y) / (b.x - a.x)) * (x - b.x) });

export function segmentedPlot(fit: SegmentedPlotFit): PlotPicture | null {
  const pts = fit.x.map((x, i) => ({ x, y: fit.y[i] })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const c = fit.curve;
  const line: Pt[] = c.x.map((x, i) => ({ x, y: c.fit[i] })).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const psi = fit.breakpoint.estimate;
  if (pts.length === 0 || line.length < 2 || !Number.isFinite(psi)) return null;
  // The two lines meet exactly at the breakpoint: each is carried on from its last grid points to it.
  const left = line.filter((p) => p.x < psi), right = line.filter((p) => p.x > psi);
  const first = left.length >= 2 ? along(left[left.length - 2], left[left.length - 1], psi) : undefined;
  const second = right.length >= 2 ? along(right[1], right[0], psi) : undefined;
  const before = first ? [...left, first] : left, after = second ? [second, ...right] : right;
  const lo = Number.isFinite(fit.breakpoint.lower) ? fit.breakpoint.lower : psi, hi = Number.isFinite(fit.breakpoint.upper) ? fit.breakpoint.upper : psi;
  const xs = [...pts.map((p) => p.x), ...line.map((p) => p.x)];
  const ys = [...pts.map((p) => p.y), ...line.map((p) => p.y)];
  const tx = niceTicks(Math.min(...xs), Math.max(...xs), 6), ty = niceTicks(Math.min(...ys), Math.max(...ys), 6);
  const stepX = tx.ticks[1] - tx.ticks[0] || 1, stepY = ty.ticks[1] - ty.ticks[0] || 1;
  const W = LEFT + W_PLOT + RIGHT, H = TOP + H_PLOT + BOTTOM;
  const x0 = LEFT, y0 = TOP;
  const px = (v: number) => x0 + ((v - tx.lo) / (tx.hi - tx.lo || 1)) * W_PLOT;
  const py = (v: number) => y0 + (1 - (v - ty.lo) / (ty.hi - ty.lo || 1)) * H_PLOT;
  const clampX = (v: number) => Math.min(Math.max(v, tx.lo), tx.hi);
  const out: string[] = [];
  out.push(`<text x="${f(x0 + W_PLOT / 2)}" y="26" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(fit.label)}</text>`);
  out.push(`<rect x="${f(px(clampX(lo)))}" y="${f(y0)}" width="${f(Math.max(px(clampX(hi)) - px(clampX(lo)), 1))}" height="${H_PLOT}" fill="${PLOT_COLORS[2]}" fill-opacity="0.18" stroke="none"><title>${escape(`${pct(fit.level)} profile interval of the breakpoint: ${shown(lo)} to ${shown(hi)}`)}</title></rect>`);
  out.push(`<line x1="${f(px(psi))}" y1="${f(y0)}" x2="${f(px(psi))}" y2="${f(y0 + H_PLOT)}" stroke="${PLOT_COLORS[2]}" stroke-width="2" stroke-dasharray="6 4"/>`);
  const piece = (ps: Pt[], color: string) => (ps.length > 1 ? `<polyline points="${ps.map((p) => `${f(px(p.x))},${f(py(p.y))}`).join(' ')}" fill="none" stroke="${color}" stroke-width="3"/>` : '');
  out.push(piece(before, PLOT_COLORS[0]), piece(after, PLOT_COLORS[1]));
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
  out.push(`<line x1="16" y1="48" x2="38" y2="48" stroke="${PLOT_COLORS[0]}" stroke-width="3"/><text x="44" y="53" ${FONT} font-size="${TICK_PX - 2}" fill="${INK}">Before</text>`);
  out.push(`<line x1="104" y1="48" x2="126" y2="48" stroke="${PLOT_COLORS[1]}" stroke-width="3"/><text x="132" y="53" ${FONT} font-size="${TICK_PX - 2}" fill="${INK}">After</text>`);
  out.push(`<rect x="196" y="42" width="22" height="12" fill="${PLOT_COLORS[2]}" fill-opacity="0.18"/><text x="224" y="53" ${FONT} font-size="${TICK_PX - 2}" fill="${INK}">${escape(`Breakpoint ${shown(psi)}, ${pct(fit.level)} interval`)}</text>`);
  const body = out.join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>${body}</svg>`;
  return { svg, body, width: W, height: H };
}
