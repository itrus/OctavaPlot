import { AXIS_W, escape, f, FONT, GRID, INK, niceTicks, PLOT_COLORS, TICK, TICK_PX, tickText, TITLE_PX, type PlotPicture } from './plotParts';
import type { ComparisonPlotFit } from '../../model/inference/bland/blandReply';

/**
 * The comparison plot of two methods, in the fixed style of the estimation plot: B against A for each pair, the line of identity (B = A, thin grey dashed), and the Deming and Passing-Bablok
 * lines when they were asked for (solid, each in a colour of its own, with a legend under the title). Both axes have the same range, so that identity is the diagonal. Each mark has a tooltip
 * (an SVG title). The same drawing for the screen and a file.
 */

const SIDE = 380;
const LEFT = 20 + TITLE_PX + 6 + TICK_PX * 3 + TICK;
const TOP = 66;
const BOTTOM = TICK + TICK_PX + 12 + TITLE_PX + 12;
const RIGHT = 24;
const shown = (v: number) => String(Number(v.toPrecision(4)));

/** The part of the line y = intercept + slope x that lies in the square [lo, hi] x [lo, hi]: its two ends, or null when none of it does. */
export function clipLine(intercept: number, slope: number, lo: number, hi: number): [[number, number], [number, number]] | null {
  if (!Number.isFinite(intercept) || !Number.isFinite(slope)) return null;
  let from = lo, to = hi;
  if (slope !== 0) {
    const a = (lo - intercept) / slope, b = (hi - intercept) / slope;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  } else if (intercept < lo || intercept > hi) return null;
  if (from > to) return null;
  return [[from, intercept + slope * from], [to, intercept + slope * to]];
}

export function comparisonPlot(fit: ComparisonPlotFit): PlotPicture | null {
  const values = [...fit.a, ...fit.b].filter(Number.isFinite);
  if (values.length === 0) return null;
  const t = niceTicks(Math.min(...values), Math.max(...values), 6);
  const step = t.ticks[1] - t.ticks[0] || 1;
  const W = LEFT + SIDE + RIGHT, H = TOP + SIDE + BOTTOM;
  const x0 = LEFT, y0 = TOP;
  const px = (v: number) => x0 + ((v - t.lo) / (t.hi - t.lo || 1)) * SIDE;
  const py = (v: number) => y0 + (1 - (v - t.lo) / (t.hi - t.lo || 1)) * SIDE;
  const out: string[] = [];
  out.push(`<text x="${f(x0 + SIDE / 2)}" y="26" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(fit.label)}</text>`);
  const drawn: Array<{ name: string; color: string; dash: string; intercept: number; slope: number }> = [{ name: 'Identity (B = A)', color: GRID, dash: '6 5', intercept: 0, slope: 1 }];
  if (fit.deming) drawn.push({ name: 'Deming', color: PLOT_COLORS[0], dash: '', ...fit.deming });
  if (fit.passingBablok) drawn.push({ name: 'Passing-Bablok', color: PLOT_COLORS[1], dash: '', ...fit.passingBablok });
  for (const l of drawn) {
    const seg = clipLine(l.intercept, l.slope, t.lo, t.hi);
    if (!seg) continue;
    const tip = l.name.startsWith('Identity') ? l.name : `${l.name}: B = ${shown(l.intercept)} ${l.slope < 0 ? '−' : '+'} ${shown(Math.abs(l.slope))} A`;
    out.push(`<line x1="${f(px(seg[0][0]))}" y1="${f(py(seg[0][1]))}" x2="${f(px(seg[1][0]))}" y2="${f(py(seg[1][1]))}" stroke="${l.color}" stroke-width="${l.dash ? 1.5 : 3}" ${l.dash ? `stroke-dasharray="${l.dash}"` : ''}><title>${escape(tip)}</title></line>`);
  }
  fit.a.forEach((a, i) => {
    const b = fit.b[i];
    if (!Number.isFinite(a) || !Number.isFinite(b)) return;
    out.push(`<circle cx="${f(px(a))}" cy="${f(py(b))}" r="4.5" fill="${PLOT_COLORS[2]}" fill-opacity="0.8" stroke="${INK}" stroke-width="1"><title>${escape(`A ${shown(a)}, B ${shown(b)}`)}</title></circle>`);
  });
  out.push(`<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x0)}" y2="${f(y0 + SIDE)}" stroke="${INK}" stroke-width="${AXIS_W}"/>`);
  out.push(`<line x1="${f(x0 - AXIS_W / 2)}" y1="${f(y0 + SIDE)}" x2="${f(x0 + SIDE)}" y2="${f(y0 + SIDE)}" stroke="${INK}" stroke-width="${AXIS_W}"/>`);
  for (const v of t.ticks.filter((k) => k >= t.lo && k <= t.hi)) {
    out.push(`<line x1="${f(px(v))}" y1="${f(y0 + SIDE)}" x2="${f(px(v))}" y2="${f(y0 + SIDE + TICK)}" stroke="${INK}" stroke-width="2"/>`);
    out.push(`<text x="${f(px(v))}" y="${f(y0 + SIDE + TICK + TICK_PX + 2)}" text-anchor="middle" ${FONT} font-size="${TICK_PX}" font-weight="bold" fill="${INK}">${tickText(v, step)}</text>`);
    out.push(`<line x1="${f(x0 - TICK)}" y1="${f(py(v))}" x2="${f(x0)}" y2="${f(py(v))}" stroke="${INK}" stroke-width="2"/>`);
    out.push(`<text x="${f(x0 - TICK - 5)}" y="${f(py(v) + 6)}" text-anchor="end" ${FONT} font-size="${TICK_PX}" font-weight="bold" fill="${INK}">${tickText(v, step)}</text>`);
  }
  out.push(`<text x="${f(x0 + SIDE / 2)}" y="${f(y0 + SIDE + TICK + TICK_PX + 12 + TITLE_PX)}" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">Method A</text>`);
  out.push(`<text transform="translate(24 ${f(y0 + SIDE / 2)}) rotate(-90)" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">Method B</text>`);
  // The legend: a short line of each colour with its name, in a row under the title.
  let lx = 16;
  for (const l of drawn) {
    out.push(`<line x1="${f(lx)}" y1="48" x2="${f(lx + 22)}" y2="48" stroke="${l.color}" stroke-width="${l.dash ? 1.5 : 3}" ${l.dash ? `stroke-dasharray="${l.dash}"` : ''}/>`);
    out.push(`<text x="${f(lx + 28)}" y="53" ${FONT} font-size="${TICK_PX - 2}" fill="${INK}">${escape(l.name)}</text>`);
    lx += 28 + l.name.length * 8.5 + 14;
  }
  const body = out.join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>${body}</svg>`;
  return { svg, body, width: W, height: H };
}
