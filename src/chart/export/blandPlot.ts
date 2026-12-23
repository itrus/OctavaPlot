import { AXIS_W, escape, f, FONT, GRID, INK, niceTicks, PLOT_COLORS, TICK, TICK_PX, tickText, TITLE_PX, type PlotPicture } from './plotParts';
import type { BlandPlotFit } from '../../model/inference/bland/blandReply';

/**
 * The Bland-Altman plot of a series, in the fixed style of the estimation plot: the difference of each pair against the mean of the pair, the bias (a solid line) and the two limits
 * of agreement (dashed), each with the band of its confidence interval, and the line of the proportional bias (dotted grey, drawn only when its P value is below 0.05). Each point has
 * a tooltip (an SVG title). The same drawing for the screen and a file. On the ratio scale the axes are the logarithms and the labels say so; the lines are given as logarithms here.
 */

const W = 520;
const H = 380;
const LEFT = 20 + TITLE_PX + 6 + TICK_PX * 3 + TICK;
const TOP = 52;
const BOTTOM = TICK + TICK_PX + 12 + TITLE_PX + 12;
const RIGHT = 24;
const shown = (v: number) => String(Number(v.toPrecision(4)));

export function blandPlot(fit: BlandPlotFit): PlotPicture | null {
  const xs = fit.mean.filter(Number.isFinite);
  const ends = fit.limitLines && xs.length > 0 ? [Math.min(...xs), Math.max(...xs)].flatMap((m) => [fit.limitLines!.lower, fit.limitLines!.upper].map((l) => l.intercept + l.slope * m)) : [];
  const all = [...fit.difference, fit.lowerInterval[0], fit.upperInterval[1], ...ends].filter(Number.isFinite);
  if (xs.length === 0 || all.length === 0) return null;
  const xt = niceTicks(Math.min(...xs), Math.max(...xs), 6);
  const yt = niceTicks(Math.min(...all), Math.max(...all), 6);
  const xStep = xt.ticks[1] - xt.ticks[0] || 1, yStep = yt.ticks[1] - yt.ticks[0] || 1;
  const x0 = LEFT, y0 = TOP, pw = W - LEFT - RIGHT, ph = H - TOP - BOTTOM;
  const px = (v: number) => x0 + ((v - xt.lo) / (xt.hi - xt.lo || 1)) * pw;
  const py = (v: number) => y0 + (1 - (v - yt.lo) / (yt.hi - yt.lo || 1)) * ph;
  const out: string[] = [];
  out.push(`<text x="${f(x0 + pw / 2)}" y="${f(26)}" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(fit.label)}</text>`);
  const band = (lo: number, hi: number, color: string) => out.push(`<rect x="${f(x0)}" y="${f(py(hi))}" width="${f(pw)}" height="${f(Math.max(py(lo) - py(hi), 0))}" fill="${color}" fill-opacity="0.16" stroke="none"/>`);
  band(fit.biasInterval[0], fit.biasInterval[1], PLOT_COLORS[0]);
  band(fit.lowerInterval[0], fit.lowerInterval[1], PLOT_COLORS[1]);
  band(fit.upperInterval[0], fit.upperInterval[1], PLOT_COLORS[1]);
  const line = (v: number, color: string, dash: string, what: string) => out.push(`<line x1="${f(x0)}" y1="${f(py(v))}" x2="${f(x0 + pw)}" y2="${f(py(v))}" stroke="${color}" stroke-width="2.5" ${dash ? `stroke-dasharray="${dash}"` : ''}><title>${escape(`${what} ${shown(v)}`)}</title></line>`);
  line(fit.bias, PLOT_COLORS[0], '', 'Bias');
  line(fit.lower, PLOT_COLORS[1], '8 5', 'Lower limit of agreement');
  line(fit.upper, PLOT_COLORS[1], '8 5', 'Upper limit of agreement');
  if (fit.limitLines) {
    for (const [l, what] of [[fit.limitLines.lower, 'Lower limit from the regression on the mean'], [fit.limitLines.upper, 'Upper limit from the regression on the mean']] as const) {
      const a = l.intercept + l.slope * xt.lo, c = l.intercept + l.slope * xt.hi;
      out.push(`<line x1="${f(px(xt.lo))}" y1="${f(py(a))}" x2="${f(px(xt.hi))}" y2="${f(py(c))}" stroke="${PLOT_COLORS[3]}" stroke-width="2.5"><title>${escape(`${what}: ${shown(l.intercept)} + ${shown(l.slope)} × mean`)}</title></line>`);
    }
  }
  if (fit.trend) {
    const a = fit.trend.intercept + fit.trend.slope * xt.lo, c = fit.trend.intercept + fit.trend.slope * xt.hi;
    out.push(`<line x1="${f(px(xt.lo))}" y1="${f(py(a))}" x2="${f(px(xt.hi))}" y2="${f(py(c))}" stroke="${GRID}" stroke-width="2" stroke-dasharray="2 4"><title>${escape(`Proportional bias: slope ${shown(fit.trend.slope)}`)}</title></line>`);
  }
  fit.mean.forEach((m, i) => {
    const d = fit.difference[i];
    if (!Number.isFinite(m) || !Number.isFinite(d)) return;
    out.push(`<circle cx="${f(px(m))}" cy="${f(py(d))}" r="4.5" fill="${PLOT_COLORS[2]}" fill-opacity="0.8" stroke="${INK}" stroke-width="1"><title>${escape(`Mean ${shown(m)}, difference ${shown(d)}`)}</title></circle>`);
  });
  out.push(`<line x1="${f(x0)}" y1="${f(y0)}" x2="${f(x0)}" y2="${f(y0 + ph)}" stroke="${INK}" stroke-width="${AXIS_W}"/>`);
  out.push(`<line x1="${f(x0 - AXIS_W / 2)}" y1="${f(y0 + ph)}" x2="${f(x0 + pw)}" y2="${f(y0 + ph)}" stroke="${INK}" stroke-width="${AXIS_W}"/>`);
  for (const t of xt.ticks.filter((v) => v >= xt.lo && v <= xt.hi)) {
    out.push(`<line x1="${f(px(t))}" y1="${f(y0 + ph)}" x2="${f(px(t))}" y2="${f(y0 + ph + TICK)}" stroke="${INK}" stroke-width="2"/>`);
    out.push(`<text x="${f(px(t))}" y="${f(y0 + ph + TICK + TICK_PX + 2)}" text-anchor="middle" ${FONT} font-size="${TICK_PX}" font-weight="bold" fill="${INK}">${tickText(t, xStep)}</text>`);
  }
  for (const t of yt.ticks.filter((v) => v >= yt.lo && v <= yt.hi)) {
    out.push(`<line x1="${f(x0 - TICK)}" y1="${f(py(t))}" x2="${f(x0)}" y2="${f(py(t))}" stroke="${INK}" stroke-width="2"/>`);
    out.push(`<text x="${f(x0 - TICK - 5)}" y="${f(py(t) + 6)}" text-anchor="end" ${FONT} font-size="${TICK_PX}" font-weight="bold" fill="${INK}">${tickText(t, yStep)}</text>`);
  }
  out.push(`<text x="${f(x0 + pw / 2)}" y="${f(y0 + ph + TICK + TICK_PX + 12 + TITLE_PX)}" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${fit.ratio ? 'Mean of the logarithms of A and B' : 'Mean of A and B'}</text>`);
  out.push(`<text transform="translate(${f(24)} ${f(y0 + ph / 2)}) rotate(-90)" text-anchor="middle" ${FONT} font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${fit.ratio ? 'log B − log A' : 'Difference B − A'}</text>`);
  const body = out.join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>${body}</svg>`;
  return { svg, body, width: W, height: H };
}

/** The Bland-Altman plots of several series side by side in one picture (a panel of a layout); null when no series can be drawn. */
export function blandPlots(fits: readonly BlandPlotFit[]): PlotPicture | null {
  const pictures = fits.flatMap((fit) => {
    const p = blandPlot(fit);
    return p ? [p] : [];
  });
  if (pictures.length === 0) return null;
  const width = pictures.length * W;
  const body = pictures.map((p, i) => `<g transform="translate(${i * W} 0)">${p.body}</g>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${H}" viewBox="0 0 ${width} ${H}"><rect width="${width}" height="${H}" fill="#ffffff"/>${body}</svg>`;
  return { svg, body, width, height: H };
}
