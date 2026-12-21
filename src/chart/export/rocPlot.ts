import { AXIS_W, escape, f, FONT, GRID, INK, niceTicks, PLOT_COLORS, TICK, TICK_PX, tickText, TITLE_PX, type PlotPicture } from './plotParts';
import type { RocPlotFit } from '../../model/inference/roc/rocReply';

/**
 * The ROC curves of a ROC analysis, in the fixed style of the estimation plot: one panel for each series, the true positive rate against the false positive rate on
 * square 0 to 1 axes, the diagonal of no discrimination (a thin grey dashed line), the curve, the point of the best cutoff by Youden's J (a diamond in the second colour)
 * and the point of the cutoff asked for (a square in the third). Each mark has a tooltip (an SVG title). The same drawing for the screen and a file.
 */

const SIDE = 360;
const LEFT = 20 + TITLE_PX + 6 + TICK_PX * 2.1 + TICK;
const TOP = 16;
const TITLE_H = 34;
const BOTTOM = TICK + TICK_PX + 12 + TITLE_PX + 12;
const GAP = 30;
const RIGHT = 20;
const shown = (v: number) => String(Number(v.toPrecision(4)));

export function rocPlot(fits: readonly RocPlotFit[]): PlotPicture | null {
  if (fits.length === 0) return null;
  const ticks = niceTicks(0, 1, 5);
  const step = ticks.ticks[1] - ticks.ticks[0];
  const width = LEFT + fits.length * SIDE + (fits.length - 1) * (GAP + LEFT / 2) + RIGHT;
  const height = TOP + TITLE_H + SIDE + BOTTOM;
  const out: string[] = [];
  fits.forEach((g, i) => {
    const x0 = LEFT + i * (SIDE + GAP + LEFT / 2);
    const y0 = TOP + TITLE_H;
    const px = (v: number) => x0 + v * SIDE;
    const py = (v: number) => y0 + (1 - v) * SIDE;
    out.push(`<text x="${f(x0 + SIDE / 2)}" y="${f(TOP + 18)}" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(g.label)} (AUC ${shown(g.auc)})</text>`);
    out.push(`<line x1="${f(px(0))}" y1="${f(py(0))}" x2="${f(px(1))}" y2="${f(py(1))}" stroke="${GRID}" stroke-width="1.5" stroke-dasharray="6 5"/>`);
    // The curve steps: a point of the curve is reached from the one before it, so the polyline is the straight segments between the vertices (ties give diagonals).
    const points = g.fpr.map((v, k) => `${f(px(v))},${f(py(g.tpr[k]))}`).join(' ');
    out.push(`<polyline points="${points}" fill="none" stroke="${PLOT_COLORS[0]}" stroke-width="3" stroke-linejoin="round"/>`);
    g.fpr.forEach((v, k) => {
      const tip = `${k === 0 ? 'No score is called positive' : `Cutoff ${shown(g.threshold[k])}`}: sensitivity ${shown(g.tpr[k])}, specificity ${shown(1 - v)}`;
      out.push(`<circle cx="${f(px(v))}" cy="${f(py(g.tpr[k]))}" r="3.5" fill="${PLOT_COLORS[0]}" fill-opacity="0.85" stroke="none"><title>${escape(tip)}</title></circle>`);
    });
    const mark = (p: NonNullable<RocPlotFit['best']>, kind: 'diamond' | 'square', color: string, what: string) => {
      const x = px(p.fpr), y = py(p.tpr), s = 8;
      const tip = `<title>${escape(`${what} ${shown(p.cutoff)}: sensitivity ${shown(p.tpr)}, specificity ${shown(1 - p.fpr)}`)}</title>`;
      out.push(kind === 'diamond'
        ? `<polygon points="${f(x)},${f(y - s)} ${f(x + s)},${f(y)} ${f(x)},${f(y + s)} ${f(x - s)},${f(y)}" fill="${color}" stroke="${INK}" stroke-width="1.5">${tip}</polygon>`
        : `<rect x="${f(x - s * 0.8)}" y="${f(y - s * 0.8)}" width="${f(s * 1.6)}" height="${f(s * 1.6)}" fill="${color}" stroke="${INK}" stroke-width="1.5">${tip}</rect>`);
    };
    if (g.best) mark(g.best, 'diamond', PLOT_COLORS[1], 'Best cutoff by Youden\'s J');
    if (g.chosen) mark(g.chosen, 'square', PLOT_COLORS[2], 'Cutoff');
    // The axes, with outward ticks.
    out.push(`<line x1="${f(px(0))}" y1="${f(py(0))}" x2="${f(px(0))}" y2="${f(py(1))}" stroke="${INK}" stroke-width="${AXIS_W}"/>`);
    out.push(`<line x1="${f(px(0) - AXIS_W / 2)}" y1="${f(py(0))}" x2="${f(px(1))}" y2="${f(py(0))}" stroke="${INK}" stroke-width="${AXIS_W}"/>`);
    for (const t of ticks.ticks.filter((v) => v >= 0 && v <= 1)) {
      out.push(`<line x1="${f(px(0) - TICK)}" y1="${f(py(t))}" x2="${f(px(0))}" y2="${f(py(t))}" stroke="${INK}" stroke-width="2"/>`);
      out.push(`<text x="${f(px(0) - TICK - 5)}" y="${f(py(t) + 6)}" text-anchor="end" ${FONT} font-size="${TICK_PX}" font-weight="bold" fill="${INK}">${tickText(t, step)}</text>`);
      out.push(`<line x1="${f(px(t))}" y1="${f(py(0))}" x2="${f(px(t))}" y2="${f(py(0) + TICK)}" stroke="${INK}" stroke-width="2"/>`);
      out.push(`<text x="${f(px(t))}" y="${f(py(0) + TICK + TICK_PX + 2)}" text-anchor="middle" ${FONT} font-size="${TICK_PX}" font-weight="bold" fill="${INK}">${tickText(t, step)}</text>`);
    }
    out.push(`<text x="${f(px(0.5))}" y="${f(py(0) + TICK + TICK_PX + 12 + TITLE_PX)}" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">1 − specificity (false positive rate)</text>`);
    out.push(`<text transform="translate(${f(x0 - LEFT + 24)} ${f(y0 + SIDE / 2)}) rotate(-90)" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">Sensitivity (true positive rate)</text>`);
  });
  const body = out.join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${f(width)}" height="${f(height)}" viewBox="0 0 ${f(width)} ${f(height)}"><rect width="${f(width)}" height="${f(height)}" fill="#ffffff"/>${body}</svg>`;
  return { svg, body, width, height };
}
