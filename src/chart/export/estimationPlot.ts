import { DEFAULT_PALETTE_ID, paletteById } from '../../model/graph/palettes';
import type { EstimationData, EstimationResult } from '../../model/inference/estimation/estimationReply';

/**
 * The estimation plot of an estimation analysis (Cumming's): one fixed style, no settings. A drawing in SVG from the values of
 * the columns and R's reply, the same for the screen and for the saved file.
 * - above: the values of each group as points, with the mean and the SD beside them (a line with a gap at the mean);
 * - below, on the same horizontal positions: the difference of means of each group against the control, a dot with its BCa bootstrap
 *   interval and the density of the bootstrap distribution beside it, on a scale whose zero is the mean of the control.
 */

export type PlotGroup = EstimationData['groups'][number];

/**
 * The look of the graphs at their defaults (model/defaults.ts), scaled to this picture: the colours of the default palette in the order of
 * the groups, Arial, bold tick labels and axis titles, black axes with outward ticks, black error bars with caps, a thin grey dashed
 * reference line.
 */
const COLORS = paletteById(DEFAULT_PALETTE_ID)?.colors ?? ['#3B4992', '#EE0000', '#008B45', '#631879', '#008280'];
const INK = '#000000';
const GRID = '#808080';

/** The width of a group's place, and the width the whole drawing keeps to however many groups there are (the places shrink to fit it). */
const MAX_SLOT = 170;
const MIN_SLOT = 46;
const TARGET_WIDTH = 1000;
const RIGHT = 24;
const TOP = 30;
const PANEL_HEIGHT = 380;
const LABELS_HEIGHT = 104;
const AXIS_W = 3;
const TICK = 8;
const TICK_PX = 17;
const TITLE_PX = 19;
const FONT = 'font-family="Arial, Helvetica, sans-serif"';

const escape = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = (v: number): string => (Math.round(v * 100) / 100).toString();

/** "Nice" tick values covering [lo, hi]: steps of 1, 2 or 5 times a power of ten, about `count` of them. */
function niceTicks(lo: number, hi: number, count = 5): { ticks: number[]; lo: number; hi: number } {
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

const tickText = (v: number, step: number): string => {
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  return v.toFixed(Math.min(digits, 8));
};

/** A deterministic spread of the points of a group across the width of its slot, so that the file is the same every time. */
function jitter(values: number[], halfWidth: number): number[] {
  return values.map((_, i) => {
    // The golden-ratio sequence: evenly spread, the same for the same index.
    const u = (i * 0.6180339887498949) % 1;
    return (u - 0.5) * 2 * halfWidth;
  });
}

const mean = (v: number[]): number => v.reduce((s, x) => s + x, 0) / v.length;
const sd = (v: number[]): number => {
  const m = mean(v);
  return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1));
};

export interface EstimationPlot {
  /** The whole picture, for a file and the screen. */
  svg: string;
  /** Its elements without the outer svg, to place on a page (in a box of `width` × `height`). */
  body: string;
  width: number;
  height: number;
}

/**
 * The drawing, or null when there is nothing to draw (no group has values). The control is the first group, unless `reference` is given
 * (a one-sample test: the test value): then every group is compared with it and zero of the difference scale is the test value.
 */
export function estimationPlot(groups: readonly PlotGroup[], results: readonly EstimationResult[], title = '', reference?: number, ranked?: 'pooled' | 'signed'): EstimationPlot | null {
  const used = groups.filter((g) => g.values.length > 0);
  const compared = reference === undefined ? groups.slice(1) : groups;
  if (used.length === 0 || compared.length === 0 || (reference === undefined && groups.length < 2)) return null;
  const control = groups[0];
  const base = reference ?? (control.values.length > 0 ? mean(control.values) : 0);
  const done = results.filter((g) => g.difference && g.bootstrap);

  const y0 = TOP + (title === '' ? 0 : 22);

  // One scale for both panels (as a Gardner-Altman plot has it): the values on the left, the differences on the right with their zero at the
  // control's mean (or the test value), so the two panels line up.
  // Ranks start at 1: the rank axis starts at 0 and the tail of a density that would go below it is cut there (the interval and the difference still count).
  const spans = done.flatMap((g) => [...(ranked === 'pooled' ? [] : (g.bootstrap?.density.x ?? [])), g.difference?.interval[0].value ?? 0, g.difference?.interval[1].value ?? 0, g.difference?.value.value ?? 0]).filter(Number.isFinite);
  const all = [base, ...used.flatMap((g) => g.values), ...spans.map((d) => base + d)];
  const pad = (Math.max(...all) - Math.min(...all)) * 0.04;
  const scale = niceTicks(ranked === 'pooled' ? 0 : Math.min(...all) - pad, Math.max(...all) + pad);
  const y = (v: number) => y0 + PANEL_HEIGHT - ((v - scale.lo) / (scale.hi - scale.lo)) * PANEL_HEIGHT;
  const diffScale = niceTicks(scale.lo - base, scale.hi - base);
  const diffTicks = diffScale.ticks.filter((d) => base + d >= scale.lo - 1e-9 && base + d <= scale.hi + 1e-9);
  const valueStep = scale.ticks.length > 1 ? scale.ticks[1] - scale.ticks[0] : 1;
  const diffStep = diffScale.ticks.length > 1 ? diffScale.ticks[1] - diffScale.ticks[0] : 1;

  // The room an axis needs on its left: the tick labels, then its title close to them.
  const labelPx = (ticks: number[], step: number) => Math.max(...ticks.map((t) => [...tickText(t, step)].reduce((w, c) => w + (/[0-9]/.test(c) ? 0.58 : c === '-' ? 0.36 : 0.3), 0)), 1) * TICK_PX;
  const padLeft = 12 + TITLE_PX + 6 + labelPx(scale.ticks, valueStep) + 6 + TICK;
  const padMid = 14 + TITLE_PX + 6 + labelPx(diffTicks, diffStep) + 6 + TICK;
  const slots = groups.length + 0.7 * compared.length;
  const slot = Math.max(MIN_SLOT, Math.min(MAX_SLOT, (TARGET_WIDTH - padLeft - padMid - RIGHT) / slots));
  const LEFT = padLeft;
  const leftW = slot * groups.length;
  // The differences need less room than the groups' values: their places are narrower, so the half violins are closer to each other.
  const slotR = slot * 0.7;
  const rightW = slotR * compared.length;
  const rightX0 = LEFT + leftW + padMid;
  const width = rightX0 + rightW + RIGHT;
  const LEGEND_ROW = 22;
  const legendTop = y0 + PANEL_HEIGHT + LABELS_HEIGHT;
  const height = legendTop + 8 + 5 * LEGEND_ROW + 10;
  const cxLeft = (i: number) => LEFT + slot * (i + 0.5);
  const cxRight = (j: number) => rightX0 + slotR * (j + 0.5);

  const out: string[] = [];
  out.push(`<g ${FONT} font-size="${TICK_PX}">`);
  out.push(`<rect width="${width}" height="${height}" fill="#ffffff"/>`);
  if (title !== '') out.push(`<text x="${LEFT}" y="${TOP + 8}" font-size="${TITLE_PX + 2}" font-weight="bold" fill="${INK}">${escape(title)}</text>`);
  const line = (x1: number, y1: number, x2: number, y2: number, w: number) => out.push(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${INK}" stroke-width="${w}"/>`);

  // Axes as the graphs draw them: thick black lines, outward ticks, bold tick labels and titles; each panel has its x axis line.
  const axis = (x0: number, w: number, ticks: number[], pos: (t: number) => number, step: number, label: string, titleX: number) => {
    line(x0, y0 - AXIS_W / 2, x0, y0 + PANEL_HEIGHT + AXIS_W / 2, AXIS_W);
    line(x0 - AXIS_W / 2, y0 + PANEL_HEIGHT, x0 + w, y0 + PANEL_HEIGHT, AXIS_W);
    for (const t of ticks) {
      line(x0 - TICK, pos(t), x0, pos(t), AXIS_W);
      out.push(`<text x="${x0 - TICK - 6}" y="${f(pos(t) + TICK_PX * 0.35)}" text-anchor="end" font-weight="bold" fill="${INK}">${tickText(t, step)}</text>`);
    }
    out.push(`<text transform="translate(${f(titleX)} ${f(y0 + PANEL_HEIGHT / 2)}) rotate(-90)" text-anchor="middle" font-size="${TITLE_PX}" font-weight="bold" fill="${INK}">${escape(label)}</text>`);
  };
  // A rank test: the points are ranks (signed ranks for one sample), and the difference is of mean ranks.
  const valueName = ranked === 'signed' ? 'Signed rank' : ranked === 'pooled' ? 'Rank' : 'Value';
  const diffName = ranked === 'signed' ? 'Mean signed rank' : ranked === 'pooled' ? 'Mean rank difference' : 'Mean difference';
  axis(LEFT, leftW, scale.ticks, y, valueStep, valueName, LEFT - TICK - 6 - labelPx(scale.ticks, valueStep) - 6 - TITLE_PX / 2);
  axis(rightX0, rightW, diffTicks, (d) => y(base + d), diffStep, diffName, rightX0 - TICK - 6 - labelPx(diffTicks, diffStep) - 6 - TITLE_PX / 2);
  const referenceLine = (x1: number, x2: number) => out.push(`<line x1="${f(x1)}" y1="${f(y(base))}" x2="${f(x2)}" y2="${f(y(base))}" stroke="${GRID}" stroke-width="1.5" stroke-dasharray="6 4"/>`);
  // An error bar as the graphs draw it: a black line with a cap at each end.
  const cap = (x: number, yy: number) => line(x - 7, yy, x + 7, yy, AXIS_W);

  // Left: the points, and the mean and SD beside them (the gap is the mean); a dashed line at the control's mean (or the test value).
  if (reference !== undefined || control.values.length > 0) referenceLine(LEFT, LEFT + leftW);
  // Paired values: each pair is a line from its first point to its second, and the points are not spread sideways.
  const paired = results.some((g) => g.paired) && groups.length === 2 && groups[0].values.length === groups[1].values.length;
  if (paired) groups[0].values.forEach((v, k) => out.push(`<line x1="${f(cxLeft(0))}" y1="${f(y(v))}" x2="${f(cxLeft(1))}" y2="${f(y(groups[1].values[k]))}" stroke="${GRID}" stroke-width="1.5"/>`));
  groups.forEach((g, i) => {
    const color = COLORS[i % COLORS.length];
    const xs = paired ? g.values.map(() => slot * 0.1) : jitter(g.values, slot * 0.2);
    g.values.forEach((v, k) => out.push(`<circle cx="${f(cxLeft(i) - slot * 0.1 + xs[k])}" cy="${f(y(v))}" r="5.5" fill="${color}" stroke="${INK}" stroke-width="1.5"/>`));
    if (g.values.length >= 2) {
      const m = mean(g.values);
      const s = sd(g.values);
      const x = cxLeft(i) + slot * 0.3;
      const gap = (scale.hi - scale.lo) * 0.012;
      line(x, y(m + s), x, y(m + gap), AXIS_W);
      line(x, y(m - gap), x, y(m - s), AXIS_W);
      cap(x, y(m + s));
      cap(x, y(m - s));
    }
  });

  // Right: the zero, and for each comparison the density of the bootstrap distribution with the difference and its interval.
  referenceLine(rightX0, rightX0 + rightW);
  for (const res of done) {
    const i = groups.findIndex((g) => g.id === res.group.id);
    const j = compared.findIndex((g) => g.id === res.group.id);
    if (i < 0 || j < 0 || !res.difference || !res.bootstrap) continue;
    const color = COLORS[i % COLORS.length];
    const { x: xs, y: dens } = res.bootstrap.density;
    const x = ranked === 'pooled' ? xs.map((v) => Math.min(Math.max(v, scale.lo - base), scale.hi - base)) : xs;
    const peak = Math.max(...dens);
    const px = cxRight(j) - slotR * 0.1;
    if (x.length > 1 && peak > 0) {
      const pts = x.map((v, k) => `${f(px + (dens[k] / peak) * slotR * 0.5)},${f(y(base + v))}`);
      out.push(`<polygon points="${f(px)},${f(y(base + x[0]))} ${pts.join(' ')} ${f(px)},${f(y(base + x[x.length - 1]))}" fill="${color}" fill-opacity="0.45" stroke="${color}" stroke-width="2"/>`);
    }
    const [lo, hi] = res.difference.interval;
    line(px, y(base + lo.value), px, y(base + hi.value), AXIS_W);
    cap(px, y(base + lo.value));
    cap(px, y(base + hi.value));
    out.push(`<circle cx="${f(px)}" cy="${f(y(base + res.difference.value.value))}" r="7" fill="${color}" stroke="${INK}" stroke-width="2"/>`);
  }

  // The names of the groups with their numbers of values under the left panel, and under the right one what each is compared with.
  // Ticks on the x axis at each group, then the name of the group and, one word to a line, what is under it.
  const label = (x: number, first: string, lines: string[]) => {
    line(x, y0 + PANEL_HEIGHT, x, y0 + PANEL_HEIGHT + TICK, AXIS_W);
    out.push(`<text x="${f(x)}" y="${f(y0 + PANEL_HEIGHT + TICK + 20)}" text-anchor="middle" font-weight="bold" font-size="${TITLE_PX}" fill="${INK}">${escape(first)}</text>`);
    lines.forEach((t, k) => out.push(`<text x="${f(x)}" y="${f(y0 + PANEL_HEIGHT + TICK + 40 + k * (TICK_PX + 1))}" text-anchor="middle" font-size="${TICK_PX - 2}" fill="${INK}">${escape(t)}</text>`));
  };
  groups.forEach((g, i) => label(cxLeft(i), g.label, [...(i === 0 && reference === undefined ? ['control'] : []), `n = ${g.values.length}`]));
  compared.forEach((g, j) => label(cxRight(j), g.label, reference === undefined ? ['minus', 'control'] : ['minus', 'test', 'value']));

  // The legend, under the labels: what each mark is.
  const level = Number(((done[0]?.difference?.level ?? 0.95) * 100).toPrecision(12));
  const ly = (k: number) => legendTop + 8 + k * LEGEND_ROW + LEGEND_ROW / 2;
  const lx = LEFT - TICK;
  const lt = (k: number, t: string) => out.push(`<text x="${f(lx + 52)}" y="${f(ly(k) + 5)}" font-size="${TICK_PX - 2}" fill="${INK}">${escape(t)}</text>`);
  const dot = (cx: number, cy: number, r: number, color: string, sw: number) => out.push(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${r}" fill="${color}" stroke="${INK}" stroke-width="${sw}"/>`);
  dot(lx + 10, ly(0), 5.5, COLORS[0], 1.5);
  dot(lx + 28, ly(0), 5.5, COLORS[1 % COLORS.length], 1.5);
  lt(0, ranked === undefined ? 'Values of each group (one colour per group)' : 'Ranks of the values of each group (one colour per group)');
  line(lx + 19, ly(1) - 9, lx + 19, ly(1) - 2, AXIS_W);
  line(lx + 19, ly(1) + 2, lx + 19, ly(1) + 9, AXIS_W);
  cap(lx + 19, ly(1) - 9);
  cap(lx + 19, ly(1) + 9);
  lt(1, 'Mean ± SD (the gap is the mean)');
  out.push(`<line x1="${f(lx + 4)}" y1="${f(ly(2))}" x2="${f(lx + 36)}" y2="${f(ly(2))}" stroke="${GRID}" stroke-width="1.5" stroke-dasharray="6 4"/>`);
  lt(2, reference === undefined ? 'Mean of the control (zero of the difference scale)' : 'Test value (zero of the difference scale)');
  line(lx + 19, ly(3) - 9, lx + 19, ly(3) + 9, AXIS_W);
  cap(lx + 19, ly(3) - 9);
  cap(lx + 19, ly(3) + 9);
  dot(lx + 19, ly(3), 7, COLORS[0], 2);
  lt(3, `${ranked === undefined ? 'Difference of means' : 'Difference of mean ranks'} with its ${level}% bootstrap interval (BCa)`);
  out.push(`<path d="M${f(lx + 12)},${f(ly(4) - 9)} Q${f(lx + 36)},${f(ly(4))} ${f(lx + 12)},${f(ly(4) + 9)} Z" fill="${COLORS[0]}" fill-opacity="0.45" stroke="${COLORS[0]}" stroke-width="2"/>`);
  lt(4, 'Distribution of the difference over the bootstrap resamples');
  out.push('</g>');
  const body = out.join('\n');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Estimation plot">\n${body}\n</svg>`;
  return { svg, body, width, height };
}
