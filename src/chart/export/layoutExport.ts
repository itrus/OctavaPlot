import { prepareChartInput } from '../../model/table/preparedChart';
import { alignAxes, arrangeLayout, panelLabel, type Arranged, type LegendBand, type NaturalSize } from '../../model/project/layout';
import type { Chart, DataTable, FitSettings, Layout, PlotMargins, Project } from '../../model/types';
import { chartPx2Pt, n2, ptToInch, ptToMm } from '../../model/units';
import { plainText } from '../../util/richText';
import { type AnyModel, buildAnyModelCached, chartTexts, drawingOf } from '../anyModel';
import { el } from '../shared/scene/sceneElement';
import { chartMarkup, elementsMarkup, escapeXml, prefixIds } from './sceneMarkup';
import { annotationElements } from '../shared/scene/annotations';
import { drawingElements } from '../shared/scene/drawings';
import { FONT_FAMILY } from '../../model/defaults';
import { richPieces } from '../shared/scene/richSvg';
import { layoutMasterLegend, legendEntriesOf, mergeLegendEntries, type LegendEntry, type MasterLegendLayout } from './masterLegend';
import { svgToPngBlob } from './pngDpi';
import { svgToPdf } from './svgPdf';
import { drawResult } from './resultPanel';
import { RESULT_FIT_MIN_PT, type ResultTexts } from '../../model/project/layoutResults';

/**
 * A layout page as SVG: the page, an optional title, and each graph drawn by the same renderer as the editor and the graph
 * export (nested <svg>, scaled by one factor so that equal factors give equal fonts and lines), with its panel label.
 * The preview of the Layouts page and every export come from this one function, so they cannot differ.
 */
export interface LayoutDrawing {
  svg: string;
  arranged: Arranged;
  widthPt: number;
  heightPt: number;
  /** Notes about the page: a graph that does not fit its panel at the chosen percentage, and the warnings of each graph, prefixed by panel. */
  notices: string[];
  /** Where the plot of each graph is on the page, pt; null for an empty panel or a graph without axes (a pie, a heat map). */
  plots: Array<{ x: number; y: number; w: number; h: number } | null>;
}

/** A text, with subscripts, superscripts and Greek names (see util/richText.ts) written as the graphs write them: tspans with a size and a shift. */
function textElement(attrs: string, source: string): string {
  const pieces = richPieces(source).map((p) => (p.fontSize === undefined && p.dy === undefined ? escapeXml(p.text) : `<tspan${p.fontSize !== undefined ? ` font-size="${p.fontSize}"` : ''}${p.dy !== undefined ? ` dy="${p.dy}"` : ''}>${escapeXml(p.text)}</tspan>`));
  return `<text ${attrs}>${pieces.join('')}</text>`;
}

/** The graphs of a page without their legends are the same graphs with the legend switched off; one copy for each, so that its model is cached. */
const withoutLegend = new WeakMap<Chart, Chart>();
function legendOff(chart: Chart): Chart {
  if (!chart.legend.visible) return chart;
  let copy = withoutLegend.get(chart);
  if (!copy) withoutLegend.set(chart, (copy = { ...chart, legend: { ...chart.legend, visible: false } }));
  return copy;
}

/** What a panel of a page is drawn from: the graph as drawn on the page (without its legend when the page has a master legend that replaces it), its model, and its legend entries when the page has a master legend. */
interface Panel {
  chart: Chart;
  drawn: Chart;
  any: AnyModel;
  entries: LegendEntry[];
  table: DataTable;
  fit: FitSettings | undefined;
}

function panelsOf(layout: Layout, project: Project): Array<Panel | null> {
  return layout.panels.map((id, i) => {
    const chart = id === null ? undefined : project.charts.find((c) => c.id === id);
    const prepared = chart && prepareChartInput(project, chart);
    if (!chart || !prepared) return null;
    const drawn = layout.legend?.hideGraphLegends ? legendOff(chart) : chart;
    const any = buildAnyModelCached(drawn, prepared.table, prepared.fit);
    // The entries are those of the graph's own legend, so they come from the graph with it (and only when it shows one).
    const entries = layout.legend && chart.legend.visible ? legendEntriesOf(chart, drawingOf(chart, drawn === chart ? any : buildAnyModelCached(chart, prepared.table, prepared.fit)), i) : [];
    return { chart, drawn, any, entries, table: prepared.table, fit: prepared.fit };
  });
}

/** The room around the plot of a panel's graph, pt of the graph; null for a graph without axes (a pie, a heat map), which is not lined up. */
function plotMargins(any: AnyModel): PlotMargins | null {
  if (any.family === 'pie' || any.family === 'heatmap') return null;
  const { model } = any;
  const { plot } = model.layout;
  return { left: plot.x, top: plot.y, right: model.widthPt - plot.x - plot.width, bottom: model.heightPt - plot.y - plot.height };
}

/** The graph drawn with at least these margins; one copy for each graph and margins, so that its model is cached. */
const withMargins = new WeakMap<Chart, Map<string, Chart>>();
function marginsAtLeast(panel: Panel, floor: PlotMargins | null): Panel {
  const own = plotMargins(panel.any);
  // Within a hundredth of a point of its own margins the graph is drawn as it is.
  if (!floor || !own || (floor.left <= own.left + 0.01 && floor.top <= own.top + 0.01 && floor.right <= own.right + 0.01 && floor.bottom <= own.bottom + 0.01)) return panel;
  const key = [floor.left, floor.top, floor.right, floor.bottom].map((v) => v.toFixed(2)).join(' ');
  let copies = withMargins.get(panel.drawn);
  if (!copies) withMargins.set(panel.drawn, (copies = new Map()));
  let drawn = copies.get(key);
  if (!drawn) {
    // A few sizes are kept: the page is drawn again on every edit, but the margins of one graph rarely take many values.
    if (copies.size >= 8) copies.clear();
    copies.set(key, (drawn = { ...panel.drawn, layoutMarginsPt: floor }));
  }
  return { ...panel, drawn, any: buildAnyModelCached(drawn, panel.table, panel.fit) };
}

/**
 * The page with the plots of each row and column lined up (see alignAxes). Giving a graph more room can change what else it needs
 * (its X labels may turn when its plot gets narrower), so its margins are measured again and the lining up repeated, a few times at most.
 */
function lineUpPanels(layout: Layout, natural: Arranged, panels: ReadonlyArray<Panel | null>): { arranged: Arranged; panels: Array<Panel | null> } {
  let margins = panels.map((p) => p && plotMargins(p.any));
  let result = { arranged: natural, panels: [...panels] };
  for (let pass = 0; pass < 3; pass++) {
    const { arranged, floors } = alignAxes(layout, natural, margins);
    const next = panels.map((p, i) => p && marginsAtLeast(p, floors[i]));
    result = { arranged, panels: next };
    const measured = next.map((p) => p && plotMargins(p.any));
    const settled = measured.every((m, i) => {
      const f = floors[i];
      return !m || !f || (Math.abs(m.left - f.left) < 0.01 && Math.abs(m.top - f.top) < 0.01 && Math.abs(m.right - f.right) < 0.01 && Math.abs(m.bottom - f.bottom) < 0.01);
    });
    if (settled) break;
    margins = measured;
  }
  return result;
}

/** The master legend of a page set out at the page's text size, and the band it needs; null band when the page has none or no graph has a legend. */
function masterOf(layout: Layout, panels: ReadonlyArray<Panel | null>): { legend: MasterLegendLayout; band: LegendBand | null } {
  const empty = { legend: { items: [], widthPt: 0, heightPt: 0 }, band: null };
  const m = layout.legend;
  if (!m) return empty;
  const entries = mergeLegendEntries(panels.map((p) => p?.entries ?? []));
  const laid = layoutMasterLegend(entries, m.fontSizePt, m.position, arrangeLayout(layout, []).frame.content.w);
  return laid.items.length === 0 ? empty : { legend: laid, band: { position: m.position, sizePt: m.position === 'bottom' ? laid.heightPt : laid.widthPt } };
}

/**
 * The master legend as SVG: each entry is the key and name the graph drew, moved to its place and scaled to the page's text size.
 * The block is centred along the bottom band, or vertically in the band on the right. An entry keeps the ids of the graph it comes from, so its fill pattern is found.
 */
function masterLegendMarkup(laid: MasterLegendLayout, band: { x: number; y: number; w: number; h: number }, position: 'bottom' | 'right'): string {
  const x0 = position === 'bottom' ? band.x + Math.max(0, (band.w - laid.widthPt) / 2) : band.x;
  const y0 = position === 'bottom' ? band.y : band.y + Math.max(0, (band.h - laid.heightPt) / 2);
  const entries = laid.items.map((it) => {
    const e = it.entry;
    const move = `translate(${n2(x0 + it.x)} ${n2(y0 + it.y)}) scale(${Number(it.scale.toFixed(4))}) translate(${n2(-e.originX)} ${n2(-e.originY)})`;
    return elementsMarkup([el('g', [['transform', move], ['font-family', e.fontFamily]], { children: e.nodes })], `p${e.panel}-`);
  });
  return `<g id="master-legend">${entries.join('')}</g>`;
}

/** Space between the title of a page and the top of the highest graph, pt. */
const TITLE_GAP_PT = 14;
/** Font size of the title of a page, pt. */
const TITLE_FONT_PT = 20;

/** The texts of the analyses whose parts are on a page, by the ID of the analysis; null for one that has none yet (R has not answered, or it has no settings). */
export type ResultTextsOf = Readonly<Record<string, ResultTexts | null>>;

export function drawLayout(layout: Layout, project: Project, options: { metadata?: boolean; withoutDrawings?: boolean; results?: ResultTextsOf } = {}): LayoutDrawing {
  const own = panelsOf(layout, project);
  const sizes: NaturalSize[] = layout.panels.map((id) => {
    const c = id === null ? undefined : project.charts.find((x) => x.id === id);
    return c ? { widthPt: chartPx2Pt(c.widthPx), heightPt: chartPx2Pt(c.heightPx) } : null;
  });
  const master = masterOf(layout, own);
  // The plots of each row and column of a grid are lined up; the graphs are drawn with the margins that takes.
  const { arranged, panels } = lineUpPanels(layout, arrangeLayout(layout, sizes, master.band), own);
  const { frame, placements } = arranged;
  const notices: string[] = [];
  if (layout.legend && master.band === null) notices.push('The master legend is empty: none of the graphs on the page shows a legend.');
  const parts: string[] = [];
  // Where the panels that hold a part of an analysis begin: the title of the page stays above them too.
  const resultTops: number[] = [];
  // The line a panel's letter is on: the top of its graph. A panel with no graph (empty, or holding a part of an analysis) puts its letter on
  // the line of the graphs in its row of a grid, so that the letters of a row are level; with no graph in its row, at the top of the panel.
  const grid = layout.arrangement.kind === 'grid' ? layout.arrangement : null;
  const labelTop = (slot: number): number => {
    const pl = placements[slot];
    if (pl.graph) return pl.graph.y;
    if (!grid) return pl.rect.y;
    const mates = placements.filter((p, j) => Math.floor(j / grid.cols) === Math.floor(slot / grid.cols) && p.graph).map((p) => p.graph!.y);
    return mates.length > 0 ? Math.min(...mates) : pl.rect.y;
  };
  placements.forEach((pl, i) => {
    const panel = panels[i];
    const chart = panel?.chart;
    if (chart && panel && pl.graph) {
      const { any } = panel;
      // The nested <svg> takes its size from width and height in user units (pt of the page); its viewBox is the graph's own.
      const markup = chartMarkup(panel.drawn, drawingOf(panel.drawn, any), n2(pl.graph.w), n2(pl.graph.h));
      const g = pl.graph;
      const inner = prefixIds(markup, `p${i}-`).replace('<svg ', `<svg x="${n2(g.x)}" y="${n2(g.y)}" `);
      // Clipped to the panel: a graph made larger than its panel by a chosen percentage does not run over its neighbours.
      const clipId = `layout-panel-${i}`;
      parts.push(`<clipPath id="${clipId}"><rect x="${n2(pl.rect.x)}" y="${n2(pl.rect.y)}" width="${n2(pl.rect.w)}" height="${n2(pl.rect.h)}"/></clipPath><g clip-path="url(#${clipId})">${inner}</g>`);
      if (g.w > pl.rect.w + 0.5 || g.h > pl.rect.h + 0.5) notices.push(`Graph ${pl.label || i + 1} is larger than its panel at ${Math.round(pl.factor * 100)}% and is cut off.`);
      // What the graph itself warns about in the editor (values left out of a log axis, rows not drawn, ...), named by panel.
      const who = `${pl.label || i + 1} (${chart.name})`;
      for (const w of new Set(any.model.warnings)) notices.push(`${who}: ${w}`);
    }
    // A part of an analysis in the panel: its title and text, shrunk to fit; the panel's letter stays at its top left corner above it.
    const held = layout.panels[i] === null ? undefined : (layout.results ?? []).find((r) => r.id === layout.panels[i]);
    if (held) {
      const analysis = (project.analyses ?? []).find((a) => a.id === held.analysisId);
      const room = pl.label !== '' ? layout.labelSizePt * 1.2 : 0;
      const drawn = drawResult(held, options.results?.[held.analysisId], analysis?.name, pl.rect, room, `layout-result-${i}`);
      parts.push(drawn.svg);
      resultTops.push(pl.rect.y);
      const who = `Panel ${pl.label || i + 1}`;
      if (drawn.clipped) notices.push(`${who}: the text does not fit the panel even at ${RESULT_FIT_MIN_PT} pt and is cut off. Make the panel larger or show a shorter part.`);
      else if (drawn.fontPt < held.fontSizePt - 0.01) notices.push(`${who}: the text is shown at ${drawn.fontPt} pt (the largest chosen is ${held.fontSizePt} pt) to fit the panel.`);
    }
    if (pl.label !== '') {
      // The label sits at the top left corner of the graph (of the panel while it is empty, on the line of the graphs of its row), in the page's font, so that it stays
      // next to the graph however much room the panel has around it. It is kept inside the panel.
      const at = pl.graph ?? pl.rect;
      const x = Math.max(pl.rect.x, at.x);
      const y = Math.max(pl.rect.y, labelTop(i));
      parts.push(textElement(`x="${n2(x)}" y="${n2(y + layout.labelSizePt * 0.8)}" font-size="${layout.labelSizePt}" font-weight="700" fill="#000000"`, pl.label));
    }
  });
  if (frame.title && layout.title.trim() !== '') {
    const t = frame.title;
    // The title stands just above the highest graph, not at the top of its band: the graphs are centred in their panels, so with a page
    // that is taller than they need the band would leave the title far from them. It never goes above the band.
    const graphTop = Math.min(...placements.flatMap((pl) => (pl.graph ? [pl.graph.y] : [])), ...resultTops);
    const baseline = Number.isFinite(graphTop) ? Math.max(t.y + TITLE_FONT_PT * 0.8, graphTop - TITLE_GAP_PT) : t.y + t.h * 0.7;
    parts.unshift(textElement(`x="${n2(t.x + t.w / 2)}" y="${n2(baseline)}" font-size="${TITLE_FONT_PT}" font-weight="700" text-anchor="middle" fill="#000000"`, layout.title));
  }
  if (frame.legend && master.legend.items.length > 0) parts.push(masterLegendMarkup(master.legend, frame.legend, layout.legend!.position));
  // Shapes and lines placed on the page, over the graphs and under the texts (the editor draws them itself, live: `withoutDrawings`).
  if (!options.withoutDrawings && layout.drawings && layout.drawings.length > 0) parts.push(elementsMarkup(drawingElements(layout.drawings, frame.widthPt, frame.heightPt, undefined, FONT_FAMILY)));
  // Texts placed on the page come last, on top of the graphs, drawn by the same code as the texts of a graph.
  if (layout.annotations && layout.annotations.length > 0) parts.push(elementsMarkup(annotationElements(layout.annotations, frame.widthPt, frame.heightPt, null, undefined, FONT_FAMILY)));
  const mm = { w: n2(ptToMm(frame.widthPt)), h: n2(ptToMm(frame.heightPt)) };
  const head = options.metadata ? `<title>${escapeXml(layout.name)}</title>` : '';
  const background = layout.background ? `<rect x="0" y="0" width="${n2(frame.widthPt)}" height="${n2(frame.heightPt)}" fill="${layout.background}"/>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${mm.w}mm" height="${mm.h}mm" viewBox="0 0 ${n2(frame.widthPt)} ${n2(frame.heightPt)}" font-family="Arial, Helvetica, sans-serif">${head}${background}${parts.join('')}</svg>`;
  const plots = placements.map((pl, i) => {
    const panel = panels[i];
    const m = panel && plotMargins(panel.any);
    if (!pl.graph || !m) return null;
    const f = pl.factor;
    return { x: pl.graph.x + m.left * f, y: pl.graph.y + m.top * f, w: pl.graph.w - (m.left + m.right) * f, h: pl.graph.h - (m.top + m.bottom) * f };
  });
  return { svg, arranged, widthPt: frame.widthPt, heightPt: frame.heightPt, notices, plots };
}

export function layoutToSvgString(layout: Layout, project: Project, results?: ResultTextsOf): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${drawLayout(layout, project, { metadata: true, results }).svg}\n`;
}

/** PNG pixels of an A4 page at a resolution; checked against what a browser canvas can hold. */
export function layoutPngSize(layout: Layout, dpi: number): { width: number; height: number } {
  const { frame } = arrangeLayout(layout, []);
  return { width: Math.round(ptToInch(frame.widthPt) * dpi), height: Math.round(ptToInch(frame.heightPt) * dpi) };
}

/** The page as a PNG at a resolution (a transparent page stays transparent). */
export async function layoutToPngBlob(layout: Layout, project: Project, dpi: number, results?: ResultTextsOf): Promise<Blob> {
  const { width, height } = layoutPngSize(layout, dpi);
  return svgToPngBlob(layoutToSvgString(layout, project, results), width, height, dpi);
}

/** A one-page PDF of the page, at A4 size, written from the same SVG as the SVG export: vector shapes and text, no picture. `notes` says what could not be written as it is. */
export async function layoutToPdf(layout: Layout, project: Project, results?: ResultTextsOf): Promise<{ blob: Blob; notes: string[] }> {
  const { bytes, notes } = await svgToPdf(layoutToSvgString(layout, project, results), { title: layout.name });
  return { blob: new Blob([bytes as BlobPart], { type: 'application/pdf' }), notes };
}

/** The texts of a page with the font each is written in, for the check of characters: the title and the panel labels in the page's font, each graph's texts in its own, and the master legend's names in the font of the graph they come from. */
interface TextGroup {
  fontFamily: string;
  texts: string[];
}

export function layoutTextGroups(layout: Layout, project: Project, pageFont: string): TextGroup[] {
  const groups = new Map<string, string[]>();
  const add = (fontFamily: string, texts: readonly string[]) => {
    if (texts.length > 0) groups.set(fontFamily, [...(groups.get(fontFamily) ?? []), ...texts]);
  };
  const page: string[] = layout.panels.map((_, i) => panelLabel(layout.labelStyle, i)).filter((t) => t !== '');
  if (layout.showTitle && layout.title.trim() !== '') page.unshift(plainText(layout.title));
  add(pageFont, page);
  // Each text on the page in its own font (or the page's).
  for (const a of layout.annotations ?? []) add(a.fontFamily ?? pageFont, a.text.split('\n').filter((l) => l.trim() !== '').map(plainText));
  for (const d of layout.drawings ?? []) if (d.text) add(d.fontFamily ?? pageFont, [plainText(d.text)]);
  const panels = panelsOf(layout, project);
  panels.forEach((p) => p && add(p.chart.fontFamily, chartTexts(p.drawn, p.any)));
  for (const e of mergeLegendEntries(panels.map((p) => p?.entries ?? []))) add(e.fontFamily, [plainText(e.label)]);
  return [...groups].map(([fontFamily, texts]) => ({ fontFamily, texts }));
}
