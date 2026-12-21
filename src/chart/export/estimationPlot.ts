import { AXIS_W, escape, f, FONT, GRID, INK, labelPx, niceTicks, PLOT_COLORS as COLORS, TICK, TICK_PX, tickText, TITLE_PX, type PlotPicture } from './plotParts';
import type { EstimationData, EstimationResult } from '../../model/inference/estimation/estimationReply';

/**
 * The estimation plot of an estimation analysis (Cumming's): one fixed style, no settings. A drawing in SVG from the values of
 * the columns and R's reply, the same for the screen and for the saved file.
 * - above: the values of each group as points, with the mean and the SD beside them (a line with a gap at the mean);
 * - below, on the same horizontal positions: the difference of means of each group against the control, a dot with its BCa bootstrap
 *   interval and the density of the bootstrap distribution beside it, on a scale whose zero is the mean of the control.
 */

export type PlotGroup = EstimationData['groups'][number];

/** The width of a group's place, and the width the whole drawing keeps to however many groups there are (the places shrink to fit it). */
const MAX_SLOT = 170;
const MIN_SLOT = 46;
const TARGET_WIDTH = 1000;
const RIGHT = 24;
const TOP = 30;
const PANEL_HEIGHT = 380;
const LABELS_HEIGHT = 104;
/** The legends: a key (LEGEND_KEY px with its gap), then the text, in lines of at most the room under the panel (at least LEGEND_TEXT_MIN, the drawing widens for it). */
const LEGEND_KEY = 52;
const LEGEND_ROW = 22;
const LEGEND_LINE = 18;
const LEGEND_TEXT_MIN = 230;
const LEGEND_GAP = 24;
const LEGEND_PX = TICK_PX - 2;

/** The width of a text in the legend's font, estimated (Arial averages about half an em a character). */
const textPx = (t: string): number => t.length * LEGEND_PX * 0.52;

/** A text broken at spaces into lines no wider than max px (a word longer than that keeps its own line). */
function wrap(t: string, max: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of t.split(' ')) {
    const next = cur === '' ? w : cur + ' ' + w;
    if (cur !== '' && textPx(next) > max) {
      lines.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur !== '') lines.push(cur);
  return lines;
}

/** The height of a row of a legend: one line of text, or more when it wraps. */
const rowHeight = (lines: number): number => Math.max(LEGEND_ROW, lines * LEGEND_LINE + 4);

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

/**
 * The drawing, or null when there is nothing to draw (no group has values). The control is the first group, unless `reference` is given
 * (a one-sample test: the test value): then every group is compared with it and zero of the difference scale is the test value.
 */
export function estimationPlot(groups: readonly PlotGroup[], results: readonly EstimationResult[], title = '', reference?: number, ranked?: 'pooled' | 'signed'): PlotPicture | null {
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
  // Two legends, each under its own panel: what the marks of the values are, and what the marks of the differences are.
  const level = Number(((done[0]?.difference?.level ?? 0.95) * 100).toPrecision(12));
  const leftTexts = [
    groups.length === 1 ? (ranked === undefined ? 'Values' : ranked === 'signed' ? 'Signed ranks of the values' : 'Ranks of the values') : ranked === undefined ? 'Values of each group (one colour per group)' : 'Ranks of the values of each group (one colour per group)',
    'Mean ± SD (the gap is the mean)',
    reference === undefined ? 'Mean of the control' : 'Test value',
  ];
  const rightTexts = [
    `${ranked === undefined ? 'Difference of means' : 'Difference of mean ranks'} with its ${level}% bootstrap interval (BCa)`,
    'Distribution of the difference over the bootstrap resamples',
    reference === undefined ? 'Zero: the mean of the control' : 'Zero: the test value',
  ];
  const lx = LEFT - TICK;
  const rx = Math.max(rightX0 - TICK, lx + LEGEND_KEY + LEGEND_TEXT_MIN + LEGEND_GAP);
  const leftLines = leftTexts.map((t) => wrap(t, rx - LEGEND_GAP - lx - LEGEND_KEY));
  const width = Math.max(rightX0 + rightW + RIGHT, rx + LEGEND_KEY + LEGEND_TEXT_MIN + RIGHT);
  const rightLines = rightTexts.map((t) => wrap(t, width - RIGHT - rx - LEGEND_KEY));
  const legendHeight = (rows: string[][]) => rows.reduce((h, l) => h + rowHeight(l.length), 0);
  const legendTop = y0 + PANEL_HEIGHT + LABELS_HEIGHT;
  const height = legendTop + 8 + Math.max(legendHeight(leftLines), legendHeight(rightLines)) + 10;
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

  // The legends, under the labels: under each panel what its marks are.
  const dot = (cx: number, cy: number, r: number, color: string, sw: number) => out.push(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${r}" fill="${color}" stroke="${INK}" stroke-width="${sw}"/>`);
  const dashed = (x: number, cy: number) => out.push(`<line x1="${f(x + 4)}" y1="${f(cy)}" x2="${f(x + 36)}" y2="${f(cy)}" stroke="${GRID}" stroke-width="1.5" stroke-dasharray="6 4"/>`);
  /** A legend at x: each row its key, drawn about the middle of the row, and its text in lines beside it. */
  const legend = (x: number, rows: Array<{ lines: string[]; key: (cy: number) => void }>) => {
    let top = legendTop + 8;
    for (const row of rows) {
      const h = rowHeight(row.lines.length);
      const cy = top + h / 2;
      row.key(cy);
      row.lines.forEach((t, k) => out.push(`<text x="${f(x + LEGEND_KEY)}" y="${f(cy - ((row.lines.length - 1) * LEGEND_LINE) / 2 + k * LEGEND_LINE + 5)}" font-size="${LEGEND_PX}" fill="${INK}">${escape(t)}</text>`));
      top += h;
    }
  };
  // The keys take the colours of the plot: a dot for each of the first two groups (one for a single group), the difference in the colour of the first compared.
  const diffColor = COLORS[Math.max(0, groups.indexOf(compared[0])) % COLORS.length];
  legend(lx, [
    {
      lines: leftLines[0],
      key: (cy) => {
        if (groups.length === 1) dot(lx + 19, cy, 5.5, COLORS[0], 1.5);
        else {
          dot(lx + 10, cy, 5.5, COLORS[0], 1.5);
          dot(lx + 28, cy, 5.5, COLORS[1 % COLORS.length], 1.5);
        }
      },
    },
    {
      lines: leftLines[1],
      key: (cy) => {
        line(lx + 19, cy - 9, lx + 19, cy - 2, AXIS_W);
        line(lx + 19, cy + 2, lx + 19, cy + 9, AXIS_W);
        cap(lx + 19, cy - 9);
        cap(lx + 19, cy + 9);
      },
    },
    { lines: leftLines[2], key: (cy) => dashed(lx, cy) },
  ]);
  legend(rx, [
    {
      lines: rightLines[0],
      key: (cy) => {
        line(rx + 19, cy - 9, rx + 19, cy + 9, AXIS_W);
        cap(rx + 19, cy - 9);
        cap(rx + 19, cy + 9);
        dot(rx + 19, cy, 7, diffColor, 2);
      },
    },
    { lines: rightLines[1], key: (cy) => out.push(`<path d="M${f(rx + 12)},${f(cy - 9)} Q${f(rx + 36)},${f(cy)} ${f(rx + 12)},${f(cy + 9)} Z" fill="${diffColor}" fill-opacity="0.45" stroke="${diffColor}" stroke-width="2"/>`) },
    { lines: rightLines[2], key: (cy) => dashed(rx, cy) },
  ]);
  out.push('</g>');
  const body = out.join('\n');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Estimation plot">\n${body}\n</svg>`;
  return { svg, body, width, height };
}
