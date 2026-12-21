import type { ResidualPlotFit, ResidualPlotPoint } from '../../model/inference/diagnostics/residualPlotData';
import { AXIS_W, escape, f, FONT, GRID, INK, labelPx, niceTicks, PLOT_COLORS, TICK, TICK_PX, tickText, TITLE_PX, type PlotPicture } from './plotParts';

/**
 * The plots of the residuals of a linear or nonlinear fit, in the fixed style of the estimation plot: for each fit a row of two panels on one vertical scale,
 * the standardised residuals against X (or the fitted value) with lines at 0 and ±2, and the normal Q-Q plot of the standardised residuals with
 * the line y = x (standardised residuals of normal errors lie near it). Influential points (of a nonlinear fit before contract 40: of high leverage) are diamonds in the second colour, the others circles
 * in the first, so that they differ by shape as well as colour. A fit with the Box-Cox profile (contract 40) has a third panel: the log-likelihood of each power λ of Y
 * less its maximum, the level that cuts the interval (dashed), and the estimate. Each mark has a tooltip (an SVG title). The same drawing for the screen and a file.
 */

const PANEL_W = 400;
const PANEL_H = 300;
const TOP = 16;
const ROW_TITLE = 36;
const X_AXIS_H = TICK + 22 + 30;
const ROW_GAP = 26;
const RIGHT = 24;
const LEGEND_ROW = 22;
const DOT = 5;
const DIAMOND = 7;

const shown = (v: number) => String(Number(v.toPrecision(4)));

export function residualPlots(fits: readonly ResidualPlotFit[]): PlotPicture | null {
  if (fits.length === 0) return null;
  const out: string[] = [];
  const line = (x1: number, y1: number, x2: number, y2: number, w: number, extra = '') => out.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${INK}" stroke-width="${w}"${extra}/>`);
  const guide = (x1: number, y1: number, x2: number, y2: number, dash: string) => out.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${GRID}" stroke-width="1.5" stroke-dasharray="${dash}"/>`);
  const mark = (p: ResidualPlotPoint, x: number, y: number, tip: string) => {
    const title = `<title>${escape(tip)}</title>`;
    if (p.influential) out.push(`<polygon points="${f(x)},${f(y - DIAMOND)} ${f(x + DIAMOND)},${f(y)} ${f(x)},${f(y + DIAMOND)} ${f(x - DIAMOND)},${f(y)}" fill="${PLOT_COLORS[1]}" stroke="${INK}" stroke-width="1.5">${title}</polygon>`);
    else out.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${DOT}" fill="${PLOT_COLORS[0]}" fill-opacity="0.85" stroke="${INK}" stroke-width="1">${title}</circle>`);
  };

  // One vertical scale for every row, so that the rows compare; it always shows ±2.
  const residuals = fits.flatMap((g) => g.points.map((p) => p.residual));
  const yScale = niceTicks(Math.min(-2.2, ...residuals), Math.max(2.2, ...residuals));
  const yStep = yScale.ticks[1] - yScale.ticks[0];
  const yPad = 12 + TITLE_PX + 6 + labelPx(yScale.ticks, yStep) + 6 + TICK;
  // The Box-Cox panel has its own vertical scale in each row; its left margin fits the widest labels of them.
  // Down to the lowest log-likelihood of the profile, but no further than 6 times the cut (the curve is clipped there), so that the cut stays readable.
  const profiles = fits.map((g) => (g.boxCox ? niceTicks(Math.min(g.boxCox.cut * 1.5, Math.max(g.boxCox.cut * 6, Math.min(...g.boxCox.logLik.filter(Number.isFinite)))), 0) : null));
  const withBoxCox = profiles.some((p) => p !== null);
  const bcPad = Math.max(0, ...profiles.map((p) => (p ? 12 + TITLE_PX + 6 + labelPx(p.ticks, p.ticks[1] - p.ticks[0]) + 6 + TICK : 0)));
  const width = yPad + PANEL_W + yPad + PANEL_W + (withBoxCox ? bcPad + PANEL_W : 0) + RIGHT;
  const rowH = ROW_TITLE + PANEL_H + X_AXIS_H + ROW_GAP;
  const legendTop = TOP + fits.length * rowH;
  const height = legendTop + (withBoxCox ? 4 : 3) * LEGEND_ROW + 16;

  out.push(`<g ${FONT} font-size="${TICK_PX}">`);
  out.push(`<rect width="${width}" height="${height}" fill="#ffffff"/>`);

  // A panel: its axes with outward ticks and bold labels, as the graphs draw them, and the marks.
  const panel = (x0: number, y0: number, xs: { ticks: number[]; lo: number; hi: number }, xTitle: string, at: (v: number) => number, y: (v: number) => number, ys = yScale, yTitle = 'Standardised residual') => {
    const xStep = xs.ticks.length > 1 ? xs.ticks[1] - xs.ticks[0] : 1;
    const yStep = ys.ticks.length > 1 ? ys.ticks[1] - ys.ticks[0] : 1;
    line(x0, y0 - AXIS_W / 2, x0, y0 + PANEL_H + AXIS_W / 2, AXIS_W);
    line(x0 - AXIS_W / 2, y0 + PANEL_H, x0 + PANEL_W, y0 + PANEL_H, AXIS_W);
    for (const t of ys.ticks) {
      line(x0 - TICK, y(t), x0, y(t), AXIS_W);
      out.push(`<text x="${f(x0 - TICK - 6)}" y="${f(y(t) + TICK_PX * 0.35)}" text-anchor="end" font-weight="bold" fill="${INK}">${tickText(t, yStep)}</text>`);
    }
    for (const t of xs.ticks) {
      line(at(t), y0 + PANEL_H, at(t), y0 + PANEL_H + TICK, AXIS_W);
      out.push(`<text x="${f(at(t))}" y="${f(y0 + PANEL_H + TICK + TICK_PX + 2)}" text-anchor="middle" font-weight="bold" fill="${INK}">${tickText(t, xStep)}</text>`);
    }
    out.push(`<text x="${f(x0 + PANEL_W / 2)}" y="${f(y0 + PANEL_H + TICK + TICK_PX + 32)}" text-anchor="middle" font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(xTitle)}</text>`);
    const titleX = x0 - TICK - 6 - labelPx(ys.ticks, yStep) - 6 - TITLE_PX / 2;
    out.push(`<text transform="translate(${f(titleX)} ${f(y0 + PANEL_H / 2)}) rotate(-90)" text-anchor="middle" font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(yTitle)}</text>`);
  };
  const scaleOf = (values: number[]) => {
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const pad = (hi - lo) * 0.04 || 1;
    return niceTicks(lo - pad, hi + pad);
  };

  // A nonlinear fit from before contract 40 flags a point by its leverage only.
  const leverage = fits.some((fit) => fit.flag === 'leverage');
  const flagged = leverage ? ' (high leverage)' : ' (influential)';
  fits.forEach((fit, k) => {
    const y0 = TOP + k * rowH + ROW_TITLE;
    out.push(`<text x="${f(yPad - TICK)}" y="${f(y0 - 18)}" font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(fit.label)}</text>`);
    const y = (v: number) => y0 + PANEL_H - ((v - yScale.lo) / (yScale.hi - yScale.lo)) * PANEL_H;
    // Points drawn after the guides, the influential ones last, so that they are on top.
    const order = [...fit.points].sort((a, b) => Number(a.influential) - Number(b.influential));

    // Left: the residuals along X or the fitted value, with lines at 0 and ±2.
    const xL = yPad;
    const sL = scaleOf(fit.points.map((p) => p.along));
    const atL = (v: number) => xL + ((v - sL.lo) / (sL.hi - sL.lo)) * PANEL_W;
    guide(xL, y(0), xL + PANEL_W, y(0), '6 4');
    for (const v of [-2, 2]) guide(xL, y(v), xL + PANEL_W, y(v), '2 4');
    const alongName = fit.along === 'x' ? 'X' : 'Fitted value';
    for (const p of order) mark(p, atL(p.along), y(p.residual), `${p.name}: ${alongName} ${shown(p.along)}, standardised residual ${shown(p.residual)}${p.influential ? flagged : ''}`);
    panel(xL, y0, sL, alongName, atL, y);

    // Right: the normal Q-Q plot, with the line y = x where the two scales overlap.
    const xR = yPad + PANEL_W + yPad;
    const sR = scaleOf(fit.points.map((p) => p.quantile));
    const atR = (v: number) => xR + ((v - sR.lo) / (sR.hi - sR.lo)) * PANEL_W;
    const from = Math.max(sR.lo, yScale.lo);
    const to = Math.min(sR.hi, yScale.hi);
    if (to > from) guide(atR(from), y(from), atR(to), y(to), '6 4');
    for (const p of order) mark(p, atR(p.quantile), y(p.residual), `${p.name}: normal quantile ${shown(p.quantile)}, standardised residual ${shown(p.residual)}${p.influential ? flagged : ''}`);
    panel(xR, y0, sR, 'Normal quantile', atR, y);

    // Third: the Box-Cox profile log-likelihood, less its maximum, with the level that cuts the interval and the estimate.
    const bc = fit.boxCox;
    const sP = profiles[k];
    if (bc && sP) {
      const xB = yPad + PANEL_W + yPad + PANEL_W + bcPad;
      const sB = scaleOf(bc.lambda);
      const atB = (v: number) => xB + ((v - sB.lo) / (sB.hi - sB.lo)) * PANEL_W;
      const yB = (v: number) => y0 + PANEL_H - ((v - sP.lo) / (sP.hi - sP.lo)) * PANEL_H;
      guide(xB, yB(bc.cut), xB + PANEL_W, yB(bc.cut), '6 4');
      // The part of the curve above the bottom of the panel (a long profile is cut there).
      const pts = bc.lambda.map((l, i) => [l, bc.logLik[i]]).filter(([l, v]) => Number.isFinite(l) && Number.isFinite(v) && v >= sP.lo);
      out.push(`<polyline points="${pts.map(([l, v]) => `${f(atB(l))},${f(yB(v))}`).join(' ')}" fill="none" stroke="${PLOT_COLORS[0]}" stroke-width="2"/>`);
      const ends = bc.interval.map((v) => (v === null ? 'beyond the range searched' : shown(v))).join(' to ');
      for (const v of bc.interval) if (v !== null && v >= sB.lo && v <= sB.hi) guide(atB(v), yB(bc.cut), atB(v), y0 + PANEL_H, '2 4');
      out.push(`<circle cx="${f(atB(bc.estimate))}" cy="${f(yB(0))}" r="${DOT}" fill="${PLOT_COLORS[0]}" stroke="${INK}" stroke-width="1"><title>${escape(`λ = ${shown(bc.estimate)}, ${Math.round(bc.level * 1000) / 10}% interval ${ends}`)}</title></circle>`);
      panel(xB, y0, sB, 'Power of Y, λ', atB, yB, sP, 'Log-likelihood less its maximum');
    }
  });

  // The legend: what each mark and line is.
  const lx = yPad - TICK;
  const ly = (k: number) => legendTop + k * LEGEND_ROW + LEGEND_ROW / 2;
  const text = (k: number, t: string) => out.push(`<text x="${f(lx + 52)}" y="${f(ly(k) + 5)}" font-size="${TICK_PX - 2}" fill="${INK}">${escape(t)}</text>`);
  mark({ along: 0, residual: 0, quantile: 0, influential: false, name: '' }, lx + 10, ly(0), 'A point');
  mark({ along: 0, residual: 0, quantile: 0, influential: true, name: '' }, lx + 30, ly(0), leverage ? 'A point of high leverage' : 'An influential point');
  text(0, leverage ? 'Each point; a diamond has a high leverage (above 3k/n, on the Residuals tab)' : 'Each point; a diamond is influential (the rules of influence.measures, on the Residuals tab)');
  guide(lx + 4, ly(1), lx + 36, ly(1), '6 4');
  text(1, 'Residual 0 (left); the line y = x, where normal residuals lie (right)');
  guide(lx + 4, ly(2), lx + 36, ly(2), '2 4');
  text(2, 'Standardised residual ±2: about 5% of points beyond it when the errors are normal');
  if (withBoxCox) {
    out.push(`<line x1="${f(lx + 4)}" y1="${f(ly(3))}" x2="${f(lx + 36)}" y2="${f(ly(3))}" stroke="${PLOT_COLORS[0]}" stroke-width="2"/>`);
    text(3, 'Box-Cox (right): the log-likelihood of each power λ of Y; the dashed line cuts the interval of λ, the dot is the best λ');
  }
  out.push('</g>');
  const body = out.join('\n');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${f(width)}" height="${f(height)}" viewBox="0 0 ${f(width)} ${f(height)}" role="img" aria-label="Plots of the residuals">\n${body}\n</svg>`;
  return { svg, body, width, height };
}
