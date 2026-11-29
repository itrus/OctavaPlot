import { pruneResults, sanitizeResults } from './layoutResults';
import { mmToPt, ptToMm } from '../units';
import { highlightOf } from './highlight';
import type { FrameMm, Layout, LayoutArrangement, LayoutLegend, PageOrientation, PanelLabelStyle, PlotMargins } from '../types';
import { clamp, isHex } from '../sanitize';

/** A4 in mm; the renderer's unit is the point (1 in = 72 pt). */
const A4_MM = { width: 210, height: 297 } as const;


export const PERCENT_MIN = 10;
export const PERCENT_MAX = 400;
export const LABEL_PT_MIN = 6;
export const LABEL_PT_MAX = 48;
export const MARGIN_MM_MAX = 50;
export const GAP_MM_MAX = 30;
export const LEGEND_PT_MIN = 6;
export const LEGEND_PT_MAX = 24;
/** Most rows or columns of an array. */
export const GRID_MAX = 6;
/** Most panels of a free layout, and the smallest box (mm). */
export const FREE_MAX = 12;
const FRAME_MIN_MM = 15;

/** Size of the page in mm for an orientation. */
export const pageMm = (o: PageOrientation): { width: number; height: number } => (o === 'landscape' ? { width: A4_MM.height, height: A4_MM.width } : A4_MM);

/**
 * The arrangements offered as buttons: one graph, a graph with an inset, two and three graphs (side by side on a landscape page,
 * one above the other on a portrait page) and 2 × 2. Larger arrays are made with the array fields (up to 6 × 6).
 */
export function standardArrangements(orientation: PageOrientation): ReadonlyArray<{ id: string; label: string; arrangement: LayoutArrangement }> {
  const across = orientation === 'landscape';
  return [
    { id: 'one', label: 'One graph', arrangement: { kind: 'grid', cols: 1, rows: 1 } },
    { id: 'inset', label: 'Graph with an inset', arrangement: { kind: 'inset' } },
    { id: 'two', label: across ? 'Two across' : 'Two down', arrangement: { kind: 'grid', cols: across ? 2 : 1, rows: across ? 1 : 2 } },
    { id: 'three', label: across ? 'Three across' : 'Three down', arrangement: { kind: 'grid', cols: across ? 3 : 1, rows: across ? 1 : 3 } },
    { id: 'four', label: '2 × 2', arrangement: { kind: 'grid', cols: 2, rows: 2 } },
  ];
}

export const slotCount = (a: LayoutArrangement): number => (a.kind === 'inset' ? 2 : a.kind === 'free' ? a.frames.length : a.cols * a.rows);

export const sameArrangement = (a: LayoutArrangement, b: LayoutArrangement): boolean =>
  a.kind === 'inset' ? b.kind === 'inset' : a.kind === 'grid' ? b.kind === 'grid' && a.cols === b.cols && a.rows === b.rows : false;

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Moves and resizes a box on the page, keeping it on the page and at least the smallest size. */
export function clampFrame(f: FrameMm, orientation: PageOrientation): FrameMm {
  const page = pageMm(orientation);
  const w = Math.min(page.width, Math.max(FRAME_MIN_MM, f.w));
  const h = Math.min(page.height, Math.max(FRAME_MIN_MM, f.h));
  return { x: round2(Math.min(page.width - w, Math.max(0, f.x))), y: round2(Math.min(page.height - h, Math.max(0, f.y))), w: round2(w), h: round2(h) };
}

/** The slots of any arrangement as free boxes (mm): what "Free placement" starts from. */
export function framesOf(layout: Pick<Layout, 'orientation' | 'marginMm' | 'showTitle' | 'arrangement' | 'gapMm'>): FrameMm[] {
  return slotRects(layout).map((r) => clampFrame({ x: ptToMm(r.x), y: ptToMm(r.y), w: ptToMm(r.w), h: ptToMm(r.h) }, layout.orientation));
}

/** The boxes of a free layout carried over to the other orientation, in proportion to the page. */
export function turnFrames(frames: readonly FrameMm[], from: PageOrientation, to: PageOrientation): FrameMm[] {
  if (from === to) return [...frames];
  const [a, b] = [pageMm(from), pageMm(to)];
  const [kx, ky] = [b.width / a.width, b.height / a.height];
  return frames.map((f) => clampFrame({ x: f.x * kx, y: f.y * ky, w: f.w * kx, h: f.h * ky }, to));
}

/** A box for a panel added to a free layout: a quarter of the page, placed where it does not sit exactly on another. */
export function newFrame(frames: readonly FrameMm[], orientation: PageOrientation): FrameMm {
  const page = pageMm(orientation);
  const [w, h] = [page.width / 2.5, page.height / 2.5];
  const step = 8 * frames.length;
  return clampFrame({ x: 12 + step, y: 12 + step, w, h }, orientation);
}

/** Share of the large panel's width and height that the inset takes. */
const INSET_SHARE = 0.38;
const TITLE_HEIGHT_MM = 12;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The page and the areas on it, in pt. */
interface PageFrame {
  widthPt: number;
  heightPt: number;
  /** The area inside the margins that the panels share (below the title when there is one). */
  content: Rect;
  title: Rect | null;
  /** The band of the master legend (inside the margins, outside `content`); null when the page has none. */
  legend: Rect | null;
}

type FrameFields = Pick<Layout, 'orientation' | 'marginMm' | 'showTitle'>;

/** The room a master legend needs along an edge of the page, pt (its width for 'right', its height for 'bottom'); the gap to the panels is added here. */
export interface LegendBand {
  position: LayoutLegend['position'];
  sizePt: number;
}

export function pageFrame(layout: FrameFields & { gapMm?: number }, band: LegendBand | null = null): PageFrame {
  const mm = pageMm(layout.orientation);
  const [W, H, m] = [mmToPt(mm.width), mmToPt(mm.height), mmToPt(layout.marginMm)];
  const titleH = layout.showTitle ? mmToPt(TITLE_HEIGHT_MM) : 0;
  const content: Rect = { x: m, y: m + titleH, w: Math.max(1, W - 2 * m), h: Math.max(1, H - 2 * m - titleH) };
  let legend: Rect | null = null;
  if (band) {
    // The band takes its room from the panels' area, with the gap between panels in between; the panels keep at least 1 pt.
    const take = band.sizePt + mmToPt(layout.gapMm ?? 0);
    if (band.position === 'bottom') {
      const h = Math.min(band.sizePt, Math.max(0, content.h - 1));
      content.h = Math.max(1, content.h - take);
      legend = { x: m, y: content.y + content.h + (take - band.sizePt), w: content.w, h };
    } else {
      const w = Math.min(band.sizePt, Math.max(0, content.w - 1));
      content.w = Math.max(1, content.w - take);
      legend = { x: content.x + content.w + (take - band.sizePt), y: content.y, w, h: content.h };
    }
  }
  return { widthPt: W, heightPt: H, title: layout.showTitle ? { x: m, y: m, w: W - 2 * m, h: titleH } : null, content, legend };
}

/** The rectangle of every slot, in pt on the page. */
export function slotRects(layout: FrameFields & Pick<Layout, 'arrangement' | 'gapMm'>, band: LegendBand | null = null): Rect[] {
  const { content } = pageFrame(layout, band);
  const a = layout.arrangement;
  if (a.kind === 'free') return a.frames.map((f) => ({ x: mmToPt(f.x), y: mmToPt(f.y), w: mmToPt(f.w), h: mmToPt(f.h) }));
  if (a.kind === 'inset') {
    const [iw, ih] = [content.w * INSET_SHARE, content.h * INSET_SHARE];
    return [content, { x: content.x + content.w - iw, y: content.y, w: iw, h: ih }];
  }
  const gap = mmToPt(layout.gapMm);
  const w = Math.max(1, (content.w - gap * (a.cols - 1)) / a.cols);
  const h = Math.max(1, (content.h - gap * (a.rows - 1)) / a.rows);
  const out: Rect[] = [];
  for (let r = 0; r < a.rows; r++) for (let c = 0; c < a.cols; c++) out.push({ x: content.x + c * (w + gap), y: content.y + r * (h + gap), w, h });
  return out;
}

const ROMAN: ReadonlyArray<readonly [number, string]> = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];

const letters = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letters(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));

/** The label of panel `index` (0-based) in a style; '' for none. Letters run A to Z, then AA, AB ... */
export function panelLabel(style: PanelLabelStyle, index: number): string {
  if (style === 'none') return '';
  if (style === '1') return String(index + 1);
  if (style === 'I') {
    let n = index + 1;
    let out = '';
    for (const [v, s] of ROMAN) {
      while (n >= v) {
        out += s;
        n -= v;
      }
    }
    return out;
  }
  return style === 'a' ? letters(index).toLowerCase() : letters(index);
}

/** A graph's natural size on the page, in pt (its SVG viewBox), or null for an empty slot. */
export type NaturalSize = { widthPt: number; heightPt: number } | null;

interface Placement {
  slot: number;
  rect: Rect;
  /** Where the graph is drawn (centred in the slot) and its size, in pt on the page; null for an empty slot. */
  graph: Rect | null;
  /** Size on the page / size in the Graphs section; 1 = 100%. */
  factor: number;
  label: string;
}

export interface Arranged {
  frame: PageFrame;
  placements: Placement[];
  /** The factor shared by all graphs, or null when 'fit' gives each its own. */
  commonFactor: number | null;
}

const fitFactor = (r: Rect, s: { widthPt: number; heightPt: number }): number => Math.min(r.w / s.widthPt, r.h / s.heightPt);

/** Whether the page has a panel that holds a part of an analysis: then its graphs stand at the top of their panels instead of in the middle. */
const holdsResults = (layout: Pick<Layout, 'results'>): boolean => (layout.results ?? []).length > 0;

/** Where each graph goes on the page and at what scale; `sizes[i]` is the natural size of the graph in slot i. */
export function arrangeLayout(layout: Layout, sizes: readonly NaturalSize[], band: LegendBand | null = null): Arranged {
  const frame = pageFrame(layout, band);
  const rects = slotRects(layout, band);
  const fits = rects.map((r, i) => {
    const s = sizes[i];
    return s ? fitFactor(r, s) : null;
  });
  const placed = fits.filter((f): f is number => f !== null);
  const sc = layout.scaling;
  // The two slots of an inset differ in size on purpose: matching the smallest would draw the large graph as small as the inset, so each fits its own slot.
  const common = layout.arrangement.kind === 'inset' && (sc.mode === 'smallest' || sc.mode === 'largest') ? null : sc.mode === 'percent' ? Math.min(PERCENT_MAX, Math.max(PERCENT_MIN, sc.percent)) / 100 : sc.mode === 'smallest' && placed.length > 0 ? Math.min(...placed) : sc.mode === 'largest' && placed.length > 0 ? Math.max(...placed) : null;
  const top = holdsResults(layout);
  const placements = rects.map((rect, slot): Placement => {
    const size = sizes[slot];
    const label = panelLabel(layout.labelStyle, slot);
    if (!size) return { slot, rect, graph: null, factor: common ?? 1, label };
    const factor = common ?? fits[slot] ?? 1;
    const [w, h] = [size.widthPt * factor, size.heightPt * factor];
    // A graph larger than its slot (a chosen percentage) is clipped to the slot, not drawn over its neighbours.
    // Graphs are centred in their panels; on a page that holds parts of analyses they stand at the top, like the text beside them.
    return { slot, rect, graph: { x: rect.x + (rect.w - w) / 2, y: top ? rect.y : rect.y + (rect.h - h) / 2, w, h }, factor, label };
  });
  return { frame, placements, commonFactor: common };
}

/**
 * The plots of a grid page lined up: the plots of a column start and end at the same x, those of a row at the same y.
 * `margins[i]` is the room around the plot of the graph in slot i, in pt of that graph; null for an empty slot or a graph
 * without axes (a pie, a heat map), which keeps its place and takes no part. The graphs of a column are put at one x, where
 * the widest of them would be centred (the same place when they are equally wide), and those of a row at one y. Each graph
 * gets the least margins, in pt of the graph, that bring its plot to the shared edges: never less than its own, so its labels
 * keep their room. `floors[i]` is null where nothing changes. Insets and free frames are returned as they are.
 */
export function alignAxes(layout: Pick<Layout, 'arrangement' | 'results'>, arranged: Arranged, margins: ReadonlyArray<PlotMargins | null>): { arranged: Arranged; floors: Array<PlotMargins | null> } {
  const a = layout.arrangement;
  const floors: Array<PlotMargins | null> = arranged.placements.map(() => null);
  if (a.kind !== 'grid') return { arranged, floors };
  const placements = arranged.placements.map((p) => (p.graph ? { ...p, graph: { ...p.graph } } : p));
  const taking = placements.flatMap((p, slot) => (p.graph && margins[slot] ? [slot] : []));
  const floorOf = (slot: number): PlotMargins => (floors[slot] ??= { ...margins[slot]! });
  // One pass for the columns (x, width, left, right) and one for the rows (y, height, top, bottom).
  const lineUp = (lineOf: (slot: number) => number, pos: 'x' | 'y', size: 'w' | 'h', start: 'left' | 'top', end: 'right' | 'bottom') => {
    const lines = new Map<number, number[]>();
    for (const slot of taking) lines.set(lineOf(slot), [...(lines.get(lineOf(slot)) ?? []), slot]);
    for (const slots of lines.values()) {
      if (slots.length < 2) continue;
      const rect = placements[slots[0]].rect;
      const largest = Math.max(...slots.map((s) => placements[s].graph![size]));
      // The rows of a page that holds results start at the top of the panels (see arrangeLayout).
      const origin = pos === 'y' && holdsResults(layout) ? rect.y : rect[pos] + (rect[size] - largest) / 2;
      // Page pt per graph pt: the graph's scale on the page.
      const scale = (s: number) => placements[s].factor;
      const from = Math.max(...slots.map((s) => origin + margins[s]![start] * scale(s)));
      const to = Math.min(...slots.map((s) => origin + placements[s].graph![size] - margins[s]![end] * scale(s)));
      for (const s of slots) {
        placements[s].graph![pos] = origin;
        floorOf(s)[start] = (from - origin) / scale(s);
        floorOf(s)[end] = (origin + placements[s].graph![size] - to) / scale(s);
      }
    }
  };
  lineUp((slot) => slot % a.cols, 'x', 'w', 'left', 'right');
  lineUp((slot) => Math.floor(slot / a.cols), 'y', 'h', 'top', 'bottom');
  return { arranged: { ...arranged, placements }, floors };
}

/** The panels of a layout as long as its arrangement needs: new slots are empty, slots that no longer exist are dropped. */
export const resizePanels = (panels: ReadonlyArray<string | null>, arrangement: LayoutArrangement): Array<string | null> => Array.from({ length: slotCount(arrangement) }, (_, i) => panels[i] ?? null);

const LABEL_STYLES: readonly PanelLabelStyle[] = ['none', 'A', 'a', 'I', '1'];

function sanitizeArrangement(v: unknown, fallback: LayoutArrangement, orientation: PageOrientation): LayoutArrangement {
  if (typeof v !== 'object' || v === null) return fallback;
  const a = v as Record<string, unknown>;
  if (a.kind === 'inset') return { kind: 'inset' };
  if (a.kind === 'free') {
    const frames = (Array.isArray(a.frames) ? a.frames : []).slice(0, FREE_MAX).flatMap((f): FrameMm[] => {
      if (typeof f !== 'object' || f === null) return [];
      const r = f as Record<string, unknown>;
      return [clampFrame({ x: clamp(r.x, 0, 1000, 0), y: clamp(r.y, 0, 1000, 0), w: clamp(r.w, 0, 1000, 80), h: clamp(r.h, 0, 1000, 60) }, orientation)];
    });
    return frames.length > 0 ? { kind: 'free', frames } : fallback;
  }
  if (a.kind !== 'grid') return fallback;
  const dim = (x: unknown, f: number) => Math.round(clamp(x, 1, GRID_MAX, f));
  const [fc, fr] = fallback.kind === 'grid' ? [fallback.cols, fallback.rows] : [2, 1];
  return { kind: 'grid', cols: dim(a.cols, fc), rows: dim(a.rows, fr) };
}

/** The master legend from a loosely typed value: absent for null, a wrong type or a missing value; the fields of an object are checked and clamped. */
function sanitizeLegend(v: unknown, fallback: LayoutLegend | undefined): LayoutLegend | undefined {
  if (v === null || v === undefined) return undefined;
  if (typeof v !== 'object') return fallback;
  const o = v as Record<string, unknown>;
  return {
    position: o.position === 'right' || o.position === 'bottom' ? o.position : (fallback?.position ?? 'bottom'),
    fontSizePt: clamp(o.fontSizePt, LEGEND_PT_MIN, LEGEND_PT_MAX, fallback?.fontSizePt ?? 9),
    hideGraphLegends: typeof o.hideGraphLegends === 'boolean' ? o.hideGraphLegends : (fallback?.hideGraphLegends ?? true),
  };
}

function sanitizeScaling(v: unknown, fallback: Layout['scaling']): Layout['scaling'] {
  if (typeof v !== 'object' || v === null) return fallback;
  const s = v as Record<string, unknown>;
  // 'equal' is the earlier name of 'smallest'.
  if (s.mode === 'equal') return { mode: 'smallest' };
  if (s.mode === 'smallest' || s.mode === 'largest' || s.mode === 'fit') return { mode: s.mode };
  if (s.mode === 'percent') return { mode: 'percent', percent: clamp(s.percent, PERCENT_MIN, PERCENT_MAX, fallback.mode === 'percent' ? fallback.percent : 100) };
  return fallback;
}

/**
 * A layout from loosely typed fields (a file, or a patch from the interface) on top of `base`: every value is checked and
 * clamped, a wrong one keeps the base value. `panels` are not touched here (they need the graphs of the project); they
 * are cut or padded to the arrangement.
 */
export function sanitizeLayout(raw: Partial<Record<keyof Layout, unknown>>, base: Layout): Layout {
  const orientation = raw.orientation === 'portrait' || raw.orientation === 'landscape' ? raw.orientation : base.orientation;
  const arrangement = 'arrangement' in raw ? sanitizeArrangement(raw.arrangement, base.arrangement, orientation) : base.arrangement;
  const legend = 'legend' in raw ? sanitizeLegend(raw.legend, base.legend) : base.legend;
  const annotations = 'annotations' in raw ? (Array.isArray(raw.annotations) ? (raw.annotations as Layout['annotations']) : undefined) : base.annotations;
  const highlight = 'highlight' in raw ? highlightOf(raw.highlight) : base.highlight;
  const drawings = 'drawings' in raw ? (Array.isArray(raw.drawings) ? (raw.drawings as Layout['drawings']) : undefined) : base.drawings;
  const results = 'results' in raw ? sanitizeResults(raw.results) : base.results;
  return pruneResults({
    id: base.id,
    name: typeof raw.name === 'string' && raw.name.trim() !== '' ? raw.name.trim() : base.name,
    ...(highlight ? { highlight } : {}),
    orientation,
    background: raw.background === null ? null : isHex(raw.background) ? raw.background : base.background,
    arrangement,
    panels: resizePanels(Array.isArray(raw.panels) ? raw.panels.map((p) => (typeof p === 'string' ? p : null)) : base.panels, arrangement),
    scaling: 'scaling' in raw ? sanitizeScaling(raw.scaling, base.scaling) : base.scaling,
    labelStyle: LABEL_STYLES.find((s) => s === raw.labelStyle) ?? base.labelStyle,
    labelSizePt: clamp(raw.labelSizePt, LABEL_PT_MIN, LABEL_PT_MAX, base.labelSizePt),
    showTitle: typeof raw.showTitle === 'boolean' ? raw.showTitle : base.showTitle,
    title: typeof raw.title === 'string' ? raw.title.slice(0, 200) : base.title,
    marginMm: clamp(raw.marginMm, 0, MARGIN_MM_MAX, base.marginMm),
    gapMm: clamp(raw.gapMm, 0, GAP_MM_MAX, base.gapMm),
    ...(legend ? { legend } : {}),
    // Texts on the page: a patch hands checked ones on; a file's are checked field by field where the project is read (serialize.ts).
    ...(annotations && annotations.length > 0 ? { annotations } : {}),
    // Shapes and lines on the page, likewise checked where a file is read.
    ...(drawings && drawings.length > 0 ? { drawings } : {}),
    // Parts of analyses held by panels; one that no panel holds is dropped.
    ...(results && results.length > 0 ? { results } : {}),
  });
}

/** A new layout with the defaults (landscape, white, a title on top, panels lettered A B C, equal scaling). */
export function defaultLayout(id: string, name: string, over: Partial<Pick<Layout, 'orientation' | 'background' | 'showTitle' | 'arrangement' | 'panels'>> = {}): Layout {
  const arrangement = over.arrangement ?? { kind: 'grid', cols: 2, rows: 1 };
  return {
    id,
    name,
    orientation: over.orientation ?? 'landscape',
    background: over.background === undefined ? '#ffffff' : over.background,
    arrangement,
    panels: resizePanels(over.panels ?? [], arrangement),
    scaling: { mode: 'smallest' },
    labelStyle: 'A',
    labelSizePt: 16,
    showTitle: over.showTitle ?? true,
    title: '',
    marginMm: 12,
    gapMm: 6,
  };
}
