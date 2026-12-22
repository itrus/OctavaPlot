import { AXIS_W, escape, f, FONT, GRID, INK, niceTicks, PLOT_COLORS, TICK, TICK_PX, tickText, TITLE_PX, type PlotPicture } from './plotParts';
import { pct } from '../../model/inference/report';
import type { CalibrationPlotFit } from '../../model/inference/multiple/multipleLogisticText';

/**
 * The calibration plot of a logistic regression, in the fixed style of the estimation plot: for each group of rows (ordered by fitted probability) the mean fitted probability against the observed rate of events with its
 * exact confidence interval, and the diagonal of perfect calibration. Each point has a tooltip (an SVG title). The same drawing for the screen and a file.
 */

const W_PLOT = 400;
const H_PLOT = 400;
const LEFT = 20 + TITLE_PX + 6 + TICK_PX * 3 + TICK;
const TOP = 66;
const BOTTOM = TICK + TICK_PX + 12 + TITLE_PX + 12;
const RIGHT = 24;
const shown = (v: number) => String(Number(v.toPrecision(3)));

export function calibrationPlot(fit: CalibrationPlotFit): PlotPicture | null {
  const pts = fit.groups.filter((g) => [g.predicted, g.observed, g.lower, g.upper].every(Number.isFinite));
  if (pts.length === 0) return null;
  const t = niceTicks(0, 1, 5);
  const step = t.ticks[1] - t.ticks[0] || 0.2;
  const W = LEFT + W_PLOT + RIGHT, H = TOP + H_PLOT + BOTTOM;
  const x0 = LEFT, y0 = TOP;
  const px = (v: number) => x0 + ((v - t.lo) / (t.hi - t.lo || 1)) * W_PLOT;
  const py = (v: number) => y0 + (1 - (v - t.lo) / (t.hi - t.lo || 1)) * H_PLOT;
  const out: string[] = [];
  out.push(`<text x="${f(x0 + W_PLOT / 2)}" y="26" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(fit.label)}</text>`);
  out.push(`<line x1="${f(px(t.lo))}" y1="${f(py(t.lo))}" x2="${f(px(t.hi))}" y2="${f(py(t.hi))}" stroke="${GRID}" stroke-width="2" stroke-dasharray="6 4"/>`);
  out.push(`<polyline points="${pts.map((g) => `${f(px(g.predicted))},${f(py(g.observed))}`).join(' ')}" fill="none" stroke="${PLOT_COLORS[0]}" stroke-width="2"/>`);
  for (const g of pts) {
    out.push(`<line x1="${f(px(g.predicted))}" y1="${f(py(g.lower))}" x2="${f(px(g.predicted))}" y2="${f(py(g.upper))}" stroke="${PLOT_COLORS[0]}" stroke-width="2"/>`);
    out.push(`<circle cx="${f(px(g.predicted))}" cy="${f(py(g.observed))}" r="5" fill="${PLOT_COLORS[0]}" stroke="${INK}" stroke-width="1"><title>${escape(`Predicted ${shown(g.predicted)}, observed ${shown(g.observed)} (${g.events} of ${g.n}; ${pct(fit.level)} CI ${shown(g.lower)} to ${shown(g.upper)})`)}</title></circle>`);
  }
  out.push(`<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x0)}" y2="${f(y0 + H_PLOT)}" stroke="${INK}" stroke-width="${AXIS_W}"/>`);
  out.push(`<line x1="${f(x0 - AXIS_W / 2)}" y1="${f(y0 + H_PLOT)}" x2="${f(x0 + W_PLOT)}" y2="${f(y0 + H_PLOT)}" stroke="${INK}" stroke-width="${AXIS_W}"/>`);
  for (const v of t.ticks.filter((k) => k >= t.lo && k <= t.hi)) {
    out.push(`<line x1="${f(px(v))}" y1="${f(y0 + H_PLOT)}" x2="${f(px(v))}" y2="${f(y0 + H_PLOT + TICK)}" stroke="${INK}" stroke-width="2"/>`);
    out.push(`<text x="${f(px(v))}" y="${f(y0 + H_PLOT + TICK + TICK_PX + 2)}" text-anchor="middle" ${FONT} font-size="${TICK_PX}" font-weight="bold" fill="${INK}">${tickText(v, step)}</text>`);
    out.push(`<line x1="${f(x0 - TICK)}" y1="${f(py(v))}" x2="${f(x0)}" y2="${f(py(v))}" stroke="${INK}" stroke-width="2"/>`);
    out.push(`<text x="${f(x0 - TICK - 5)}" y="${f(py(v) + 6)}" text-anchor="end" ${FONT} font-size="${TICK_PX}" font-weight="bold" fill="${INK}">${tickText(v, step)}</text>`);
  }
  out.push(`<text x="${f(x0 + W_PLOT / 2)}" y="${f(y0 + H_PLOT + TICK + TICK_PX + 12 + TITLE_PX)}" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">Mean fitted probability</text>`);
  out.push(`<text transform="translate(24 ${f(y0 + H_PLOT / 2)}) rotate(-90)" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">Observed rate of events</text>`);
  out.push(`<line x1="16" y1="48" x2="38" y2="48" stroke="${PLOT_COLORS[0]}" stroke-width="3"/><text x="44" y="53" ${FONT} font-size="${TICK_PX - 2}" fill="${INK}">${escape(`Groups (${pct(fit.level)} CI)`)}</text>`);
  out.push(`<line x1="190" y1="48" x2="212" y2="48" stroke="${GRID}" stroke-width="2" stroke-dasharray="6 4"/><text x="218" y="53" ${FONT} font-size="${TICK_PX - 2}" fill="${INK}">Perfect calibration</text>`);
  const body = out.join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>${body}</svg>`;
  return { svg, body, width: W, height: H };
}
