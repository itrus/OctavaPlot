import { DEFAULT_PALETTE_ID, paletteById } from '../../model/graph/palettes';

/**
 * The parts shared by the fixed-style plots of the analyses (the estimation plot, the plots of the residuals): the look of the graphs at
 * their defaults, scaled to these pictures (the colours of the default palette, Arial, bold tick labels and axis titles, black axes with
 * outward ticks, a thin grey dashed reference line), and the ticks of an axis.
 */
export const PLOT_COLORS = paletteById(DEFAULT_PALETTE_ID)?.colors ?? ['#3B4992', '#EE0000', '#008B45', '#631879', '#008280'];
export const INK = '#000000';
export const GRID = '#808080';
export const AXIS_W = 3;
export const TICK = 8;
export const TICK_PX = 17;
export const TITLE_PX = 19;
export const FONT = 'font-family="Arial, Helvetica, sans-serif"';

export const escape = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** A coordinate to two decimals. */
export const f = (v: number): string => (Math.round(v * 100) / 100).toString();

/** "Nice" tick values covering [lo, hi]: steps of 1, 2 or 5 times a power of ten, about `count` of them. */
export function niceTicks(lo: number, hi: number, count = 5): { ticks: number[]; lo: number; hi: number } {
  if (!(hi > lo)) {
    const pad = Math.abs(lo) > 0 ? Math.abs(lo) * 0.5 : 1;
    return niceTicks(lo - pad, hi + pad, count);
  }
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 1e-9; v += step) ticks.push(Math.abs(v) < step * 1e-9 ? 0 : Math.round(v / step) * step);
  return { ticks, lo: start, hi: end };
}

export const tickText = (v: number, step: number): string => {
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return v.toFixed(Math.min(digits, 8));
};

/** The width in pixels of the widest tick label of an axis, from the widths of the characters of Arial. */
export const labelPx = (ticks: number[], step: number): number => Math.max(...ticks.map((t) => [...tickText(t, step)].reduce((w, c) => w + (/[0-9]/.test(c) ? 0.58 : c === '-' ? 0.36 : 0.3), 0)), 1) * TICK_PX;

/** A picture: the whole SVG for a file and the screen, and its elements without the outer svg to place on a page in a box of `width` × `height`. */
export interface PlotPicture {
  svg: string;
  body: string;
  width: number;
  height: number;
}
