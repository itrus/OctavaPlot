import { AXIS_W, escape, f, FONT, GRID, INK, niceTicks, PLOT_COLORS, TICK, TICK_PX, tickText, TITLE_PX, type PlotPicture } from './plotParts';
import { pct, ratePct } from '../../model/inference/report';
import type { DosePlotFit } from '../../model/inference/logistic/doseText';

/**
 * The dose-response plot of proportions, in the fixed style of the estimation plot: the observed rate at each dose with its exact confidence interval, the fitted curve with its confidence band
 * and, at each ED given, a horizontal bar with its Fieller interval. Each point has a tooltip (an SVG title). The same drawing for the screen and a file.
 */

const W_PLOT = 520;
const H_PLOT = 380;
const LEFT = 20 + TITLE_PX + 6 + TICK_PX * 3 + TICK;
const TOP = 66;
const BOTTOM = TICK + TICK_PX + 12 + TITLE_PX + 12;
const RIGHT = 24;
const shown = (v: number) => String(Number(v.toPrecision(3)));

export function dosePlot(fit: DosePlotFit): PlotPicture | null {
  const pts = fit.groups.filter((g) => [g.x, g.rate, g.lower, g.upper].every(Number.isFinite));
  const curve = fit.curve.filter((c) => [c.x, c.p, c.lower, c.upper].every(Number.isFinite));
  if (pts.length === 0) return null;
  const xs = [...pts.map((g) => g.x), ...curve.map((c) => c.x)];
  const tx = niceTicks(Math.min(...xs), Math.max(...xs), 6);
  const ty = niceTicks(0, 1, 5);
  const stepX = tx.ticks[1] - tx.ticks[0] || 1;
  const stepY = ty.ticks[1] - ty.ticks[0] || 0.2;
  const W = LEFT + W_PLOT + RIGHT, H = TOP + H_PLOT + BOTTOM;
  const x0 = LEFT, y0 = TOP;
  const px = (v: number) => x0 + ((v - tx.lo) / (tx.hi - tx.lo || 1)) * W_PLOT;
  const py = (v: number) => y0 + (1 - (v - ty.lo) / (ty.hi - ty.lo || 1)) * H_PLOT;
  const clip = (v: number) => Math.min(tx.hi, Math.max(tx.lo, v));
  const out: string[] = [];
  out.push(`<text x="${f(x0 + W_PLOT / 2)}" y="26" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(fit.label)}</text>`);
  if (curve.length > 1) {
    const upper = curve.map((c) => `${f(px(c.x))},${f(py(c.upper))}`);
    const lower = curve.map((c) => `${f(px(c.x))},${f(py(c.lower))}`).reverse();
    out.push(`<polygon points="${[...upper, ...lower].join(' ')}" fill="${PLOT_COLORS[0]}" fill-opacity="0.15" stroke="none"/>`);
    out.push(`<polyline points="${curve.map((c) => `${f(px(c.x))},${f(py(c.p))}`).join(' ')}" fill="none" stroke="${PLOT_COLORS[0]}" stroke-width="2"/>`);
  }
  for (const e of fit.ed.filter((k) => Number.isFinite(k.value) && k.value >= tx.lo && k.value <= tx.hi)) {
    const y = py(e.probability);
    out.push(`<line x1="${f(x0)}" y1="${f(y)}" x2="${f(px(e.value))}" y2="${f(y)}" stroke="${GRID}" stroke-width="2" stroke-dasharray="6 4"/>`);
    out.push(`<line x1="${f(px(e.value))}" y1="${f(y)}" x2="${f(px(e.value))}" y2="${f(y0 + H_PLOT)}" stroke="${GRID}" stroke-width="2" stroke-dasharray="6 4"/>`);
    const bounded = Number.isFinite(e.lower) && Number.isFinite(e.upper);
    if (bounded) out.push(`<line x1="${f(px(clip(e.lower)))}" y1="${f(y)}" x2="${f(px(clip(e.upper)))}" y2="${f(y)}" stroke="${PLOT_COLORS[1 % PLOT_COLORS.length]}" stroke-width="4"><title>${escape(`ED${shown(e.probability * 100)} ${shown(e.value)} (${pct(fit.level)} Fieller CI ${shown(e.lower)} to ${shown(e.upper)})`)}</title></line>`);
    out.push(`<circle cx="${f(px(e.value))}" cy="${f(y)}" r="5" fill="${PLOT_COLORS[1 % PLOT_COLORS.length]}" stroke="${INK}" stroke-width="1"><title>${escape(`ED${shown(e.probability * 100)} = ${shown(e.value)}`)}</title></circle>`);
  }
  for (const g of pts) {
    out.push(`<line x1="${f(px(g.x))}" y1="${f(py(g.lower))}" x2="${f(px(g.x))}" y2="${f(py(g.upper))}" stroke="${INK}" stroke-width="2"/>`);
    out.push(`<circle cx="${f(px(g.x))}" cy="${f(py(g.rate))}" r="5" fill="#ffffff" stroke="${INK}" stroke-width="2"><title>${escape(`Dose ${shown(g.x)}: ${g.responders} of ${g.n} (${ratePct(g.rate)}; ${pct(fit.level)} CI ${shown(g.lower)} to ${shown(g.upper)})`)}</title></circle>`);
  }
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
  out.push(`<text x="${f(x0 + W_PLOT / 2)}" y="${f(y0 + H_PLOT + TICK + TICK_PX + 12 + TITLE_PX)}" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(fit.xLabel || 'Dose')}</text>`);
  out.push(`<text transform="translate(24 ${f(y0 + H_PLOT / 2)}) rotate(-90)" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">Proportion of responders</text>`);
  out.push(`<circle cx="26" cy="48" r="5" fill="#ffffff" stroke="${INK}" stroke-width="2"/><text x="38" y="53" ${FONT} font-size="${TICK_PX - 2}" fill="${INK}">${escape(`Observed (${pct(fit.level)} exact CI)`)}</text>`);
  out.push(`<line x1="230" y1="48" x2="252" y2="48" stroke="${PLOT_COLORS[0]}" stroke-width="3"/><text x="258" y="53" ${FONT} font-size="${TICK_PX - 2}" fill="${INK}">${escape(`Fitted, ${fit.link} (${pct(fit.level)} band)`)}</text>`);
  const body = out.join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>${body}</svg>`;
  return { svg, body, width: W, height: H };
}
