import type { Rich } from '../../model/inference/methods';
import { RESULT_FIT_MIN_PT, type ResultTexts } from '../../model/project/layoutResults';
import type { Sheet } from '../../model/project/resultSheet';
import type { LayoutResult } from '../../model/types';
import { n2 } from '../../model/units';
import { measureText } from '../shared/parts/text';
import { estimationPlot } from './estimationPlot';
import { residualPlots } from './residualPlots';
import { rocPlot } from './rocPlot';
import { blandPlots } from './blandPlot';
import { escapeXml } from './sceneMarkup';

/**
 * A part of an analysis (its table, Interpretation, R input or R output) drawn in a panel of a page: a title, then the text in a small
 * font. R input and output are wrapped to the width of the panel. The text is laid out at the largest size the result allows and, when it does not fit the panel, again at smaller sizes (a
 * quarter of a point at a time) down to RESULT_FIT_MIN_PT; if it still does not fit it is cut off at the panel and the page says so.
 * Everything is plain SVG text, so the PDF has real text. The same layout serves the preview and every export.
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ResultDrawing {
  /** The elements to put on the page (already clipped to the panel). */
  svg: string;
  /** The size the text was drawn at, pt. */
  fontPt: number;
  /** True when it did not fit even at the smallest size and was cut off. */
  clipped: boolean;
}

const SANS = 'Arial, Helvetica, sans-serif';
const MONO = "'Courier New', Courier, monospace";
/** The step of the search for the largest size that fits, pt. */
const STEP_PT = 0.25;
/** Line height as a multiple of the font size. */
const LEADING = 1.3;
/** The title is a little larger than the text. */
const TITLE_SCALE = 1.2;
/** The estimation plot's title is larger: the drawing under it is scaled down to the panel, and a title at the text's size looked small next to it. */
const PLOT_TITLE_SCALE = 1.8;

/** One piece of a line: some text in one weight. */
interface Run {
  text: string;
  bold: boolean;
}
/** A line of text, from `x` (the room left of it is the indent). */
interface Line {
  runs: Run[];
  indent: number;
  /** Extra space above, in multiples of the font size. */
  before: number;
}

const runsOf = (t: Rich, bold = false): Run[] => t.map((s) => (typeof s === 'string' ? { text: s, bold } : { text: s.bold, bold: true }));
const widthOf = (runs: readonly Run[], size: number, family = SANS): number => runs.reduce((w, r) => w + measureText(r.text, size, r.bold, false, family), 0);

/**
 * Words of the runs wrapped to `width`, each line carrying the runs it is made of. `first` is the width of the indent of the first line
 * and `hang` that of the others (a bullet or a number hangs).
 */
function wrap(runs: readonly Run[], size: number, width: number, first: number, hang: number, before: number, marker?: Run): Line[] {
  const words: Run[] = [];
  for (const r of runs) for (const part of r.text.split(/(\s+)/)) if (part !== '') words.push({ text: part, bold: r.bold });
  const lines: Line[] = [];
  let current: Run[] = marker ? [marker] : [];
  let used = first + (marker ? measureText(marker.text, size, marker.bold) : 0);
  let gap = before;
  let started = false;
  const push = () => {
    lines.push({ runs: current, indent: lines.length === 0 ? first : hang, before: gap });
    current = [];
    gap = 0;
  };
  for (const w of words) {
    const space = /^\s+$/.test(w.text);
    const wordWidth = measureText(w.text, size, w.bold);
    if (space) {
      if (started && current.length > 0) {
        current.push({ text: ' ', bold: w.bold });
        used += measureText(' ', size, w.bold);
      }
      continue;
    }
    if (started && used + wordWidth > width && current.some((r) => r.text.trim() !== '')) {
      // The line is closed without its trailing space.
      const last = current[current.length - 1];
      if (last && last.text === ' ') current.pop();
      push();
      used = hang;
    }
    current.push(w);
    used += wordWidth;
    started = true;
  }
  if (current.length > 0) push();
  // A marker moves the text of the first line right; the continuation lines hang at the same place.
  if (marker && lines.length > 0) lines[0].indent = first;
  return lines;
}

/** The lines of the Interpretation at a size: each block under its bold heading (several items as bullets), then Methods and References. */
function interpretationLines(t: ResultTexts['interpretation'], size: number, width: number): Line[] {
  const bullet = { text: '• ', bold: false };
  const hang = measureText('• ', size);
  const lines: Line[] = [];
  const heading = (runs: Run[]) => lines.push(...wrap(runs, size, width, 0, 0, lines.length === 0 ? 0 : 0.5));
  for (const block of t.results) {
    heading(runsOf(block.heading, true));
    if (block.items.length === 1) lines.push(...wrap(runsOf(block.items[0]), size, width, 0, 0, 0.1));
    else for (const item of block.items) lines.push(...wrap(runsOf(item), size, width, 0, hang, 0.1, bullet));
  }
  heading([{ text: 'Methods', bold: true }]);
  lines.push(...wrap(runsOf(t.methods), size, width, 0, 0, 0.1));
  if (t.references.length > 0) {
    heading([{ text: 'References', bold: true }]);
    t.references.forEach((ref, i) => {
      const marker = { text: `${i + 1}. `, bold: false };
      lines.push(...wrap([{ text: ref, bold: false }], size, width, 0, measureText(marker.text, size), 0.1, marker));
    });
  }
  return lines;
}

/** The width of a character of the fixed-width font, as a multiple of its size (Courier and Courier New, which the PDF also uses, are 0.6). */
const MONO_EM = 0.6;
/** The continuation of a wrapped line is moved right by this many characters. */
const WRAP_HANG = 2;

/**
 * The lines of a printed text (R input or output), as written, with a line that is wider than `columns` characters broken at its last
 * space that fits (or in the middle of a word that is too long for a line) and its rest written under it, moved right by two characters
 * (more when the line itself was indented). A blank line keeps its height.
 */
function printedLines(text: string, columns: number): string[] {
  const out: string[] = [];
  for (const raw of text.replace(/\s+$/, '').split('\n')) {
    let rest = raw.replace(/\s+$/, '');
    if (rest.length <= columns) {
      out.push(rest);
      continue;
    }
    const indent = ' '.repeat(Math.min(columns - 8, (/^ */.exec(rest)?.[0].length ?? 0) + WRAP_HANG));
    let first = true;
    while (rest.length > (first ? columns : columns - indent.length)) {
      const room = first ? columns : columns - indent.length;
      const space = rest.lastIndexOf(' ', room);
      // A break at a space that is not at the very start; else in the middle of the word.
      const at = space > (first ? (/^ */.exec(rest)?.[0].length ?? 0) : 0) ? space : room;
      out.push((first ? '' : indent) + rest.slice(0, at).replace(/\s+$/, ''));
      rest = rest.slice(at).replace(/^ +/, '');
      first = false;
    }
    out.push((first ? '' : indent) + rest);
  }
  return out;
}

/** The marks and the size of a drawing of text, before it is placed. */
interface Laid {
  /** The width and height the text takes, pt. */
  w: number;
  h: number;
  /** Writes the text with its top left corner at (x, y). */
  write: (x: number, y: number) => string;
}

const textAttrs = (x: number, y: number, size: number, extra = '') => `x="${n2(x)}" y="${n2(y)}" font-size="${n2(size)}"${extra}`;
const runMarkup = (r: Run) => (r.bold ? `<tspan font-weight="700">${escapeXml(r.text)}</tspan>` : escapeXml(r.text));

function layText(lines: readonly Line[], size: number): Laid {
  let y = 0;
  let w = 0;
  const placed = lines.map((l) => {
    y += l.before * size;
    const top = y;
    y += size * LEADING;
    w = Math.max(w, l.indent + widthOf(l.runs, size));
    return { l, top };
  });
  return {
    w,
    h: y,
    write: (x, y0) => placed.map(({ l, top }) => `<text ${textAttrs(x + l.indent, y0 + top + size, size)} fill="#000000">${l.runs.map(runMarkup).join('')}</text>`).join(''),
  };
}

function layPrinted(text: string, size: number, width: number): Laid {
  const lines = printedLines(text, Math.max(12, Math.floor(width / (size * MONO_EM))));
  const w = lines.reduce((m, l) => Math.max(m, l.length * size * MONO_EM), 0);
  return {
    w,
    h: lines.length * size * LEADING,
    write: (x, y0) => lines.map((l, i) => (l === '' ? '' : `<text ${textAttrs(x, y0 + i * size * LEADING + size, size, ' xml:space="preserve"')} font-family="${MONO}" fill="#000000">${escapeXml(l)}</text>`)).join(''),
  };
}

/** The results table: the labels left, the cells centred under their column heads, a rule above and below the heads and below the rows. */
function layTable(sheet: Sheet, size: number): Laid {
  const pad = size * 0.8;
  const labelW = Math.max(measureText(sheet.corner, size, true), ...sheet.rows.map((r) => measureText(r.label, size) + (r.indent ? size : 0)));
  const colW = sheet.columns.map((c, j) => Math.max(measureText(c.label, size, true), ...sheet.rows.map((r) => measureText(r.cells[j] ?? '', size))));
  const widths = [labelW, ...colW].map((v) => v + pad);
  const total = widths.reduce((a, b) => a + b, 0) - pad;
  const rowH = size * LEADING;
  const heights = sheet.rows.map((r) => (r.blank ? rowH * 0.5 : rowH));
  const body = heights.reduce((a, b) => a + b, 0);
  return {
    w: total,
    h: rowH + body + 2,
    write: (x, y0) => {
      const parts: string[] = [];
      const rule = (y: number) => `<line x1="${n2(x)}" y1="${n2(y)}" x2="${n2(x + total)}" y2="${n2(y)}" stroke="#000000" stroke-width="${n2(Math.max(0.3, size * 0.06))}"/>`;
      parts.push(rule(y0));
      let cx = x;
      parts.push(`<text ${textAttrs(cx, y0 + size * 1.05, size)} font-weight="700" fill="#000000">${escapeXml(sheet.corner)}</text>`);
      cx += widths[0];
      sheet.columns.forEach((c, j) => {
        parts.push(`<text ${textAttrs(cx + colW[j] / 2, y0 + size * 1.05, size, ' text-anchor="middle"')} font-weight="700" fill="#000000">${escapeXml(c.label)}</text>`);
        cx += widths[j + 1];
      });
      parts.push(rule(y0 + rowH + 1));
      let y = y0 + rowH + 2;
      sheet.rows.forEach((r, i) => {
        if (!r.blank) {
          let rx = x;
          parts.push(`<text ${textAttrs(rx + (r.indent ? size : 0), y + size * 0.95, size)} fill="#000000">${escapeXml(r.label)}</text>`);
          rx += widths[0];
          r.cells.forEach((cell, j) => {
            if (cell !== '') parts.push(`<text ${textAttrs(rx + colW[j] / 2, y + size * 0.95, size, ' text-anchor="middle"')} fill="#000000">${escapeXml(cell)}</text>`);
            rx += widths[j + 1];
          });
        }
        y += heights[i];
      });
      parts.push(rule(y));
      return parts.join('');
    },
  };
}

/** What a panel says in place of a result that is not there (no analysis, no run yet, not calculated). */
function notice(message: string, box: Box, id: string): ResultDrawing {
  const size = Math.min(9, Math.max(RESULT_FIT_MIN_PT, box.w / Math.max(12, message.length) * 1.6));
  const svg = `<g id="${id}"><text ${textAttrs(box.x + 2, box.y + size + 2, size)} font-style="italic" fill="#666666">${escapeXml(message)}</text></g>`;
  return { svg, fontPt: size, clipped: false };
}

/** The estimation plot or the plots of the residuals in a panel: the drawing scaled to fit under the title, centred. */
function drawPlot(result: LayoutResult, texts: ResultTexts, analysisName: string, area: Box, box: Box, domId: string, title: string): ResultDrawing {
  const plot = result.part === 'residualPlots' ? (texts.residualPlots && texts.residualPlots.length > 0 ? residualPlots(texts.residualPlots) : null)
    : result.part === 'rocPlots' ? (texts.rocPlots ? rocPlot(texts.rocPlots) : null)
    : result.part === 'blandPlots' ? (texts.blandPlots ? blandPlots(texts.blandPlots) : null)
    : texts.estimation ? estimationPlot(texts.estimation.groups, texts.estimation.results, '', texts.estimation.reference, texts.estimation.ranked) : null;
  if (!plot) return notice(result.part === 'residualPlots' ? `${analysisName}: no plots of the residuals (they need a regression and its checks from R).` : result.part === 'rocPlots' ? `${analysisName}: no ROC curve (R has not answered, or no series could be analysed).` : result.part === 'blandPlots' ? `${analysisName}: no Bland-Altman plot (R has not answered, or no series could be analysed).` : `${analysisName}: no estimation plot (it needs a column table, and R's answer).`, area, domId);
  const size = result.fontSizePt;
  const titleH = title === '' ? 0 : size * PLOT_TITLE_SCALE * LEADING + size * 0.4;
  const room = { w: area.w, h: Math.max(1, area.h - titleH) };
  const scale = Math.min(room.w / plot.width, room.h / plot.height);
  const x = area.x + (room.w - plot.width * scale) / 2;
  const parts: string[] = [];
  if (title !== '') parts.push(`<text ${textAttrs(area.x + area.w / 2, area.y + size * PLOT_TITLE_SCALE, size * PLOT_TITLE_SCALE, ' text-anchor="middle"')} font-weight="700" fill="#000000">${escapeXml(title)}</text>`);
  parts.push(`<g transform="translate(${n2(x)} ${n2(area.y + titleH)}) scale(${Math.round(scale * 10000) / 10000})">${plot.body}</g>`);
  const clipId = `${domId}-clip`;
  const svg = `<clipPath id="${clipId}"><rect x="${n2(box.x)}" y="${n2(box.y)}" width="${n2(box.w)}" height="${n2(box.h)}"/></clipPath><g id="${domId}" clip-path="url(#${clipId})">${parts.join('')}</g>`;
  return { svg, fontPt: size, clipped: false };
}

/**
 * The part of the analysis on the page in the panel `box`. `texts` is what the analysis shows in its four tabs, or null while there is
 * none (the analysis is missing, has no settings yet, or R has not answered); `analysisName` is for the words that say so.
 * `top` is room left free at the top of the panel (for the panel's letter).
 */
export function drawResult(result: LayoutResult, texts: ResultTexts | null | undefined, analysisName: string | undefined, box: Box, top: number, domId: string): ResultDrawing {
  const area: Box = { x: box.x, y: box.y + top, w: box.w, h: Math.max(0, box.h - top) };
  if (analysisName === undefined) return notice('The analysis is no longer in the project.', area, domId);
  if (!texts) return notice(`${analysisName}: no result yet (the analysis needs its settings, or R has not answered).`, area, domId);
  const title = result.title.trim();
  if (result.part === 'plot' || result.part === 'residualPlots' || result.part === 'rocPlots' || result.part === 'blandPlots') return drawPlot(result, texts, analysisName, area, box, domId, title);
  const laidAt = (size: number): { body: Laid; titleH: number } => {
    const titleH = title === '' ? 0 : size * TITLE_SCALE * LEADING + size * 0.4;
    const width = area.w;
    switch (result.part) {
      case 'interpretation':
        return { body: layText(interpretationLines(texts.interpretation, size, width), size), titleH };
      case 'table':
        return { body: layTable(texts.sheet, size), titleH };
      case 'rinput':
        return { body: layPrinted(texts.rInput, size, width), titleH };
      default:
        return { body: layPrinted(texts.rOutput, size, width), titleH };
    }
  };
  let size = result.fontSizePt;
  let laid = laidAt(size);
  const fits = (l: { body: Laid; titleH: number }, s: number) => l.body.w <= area.w + 0.01 && l.body.h + l.titleH <= area.h + 0.01 && (title === '' || measureText(title, s * TITLE_SCALE, true) <= area.w + 0.01);
  while (!fits(laid, size) && size - STEP_PT >= RESULT_FIT_MIN_PT - 1e-9) {
    size = Math.round((size - STEP_PT) * 100) / 100;
    laid = laidAt(size);
  }
  const clipped = !fits(laid, size);
  const parts: string[] = [];
  if (title !== '') parts.push(`<text ${textAttrs(area.x, area.y + size * TITLE_SCALE, size * TITLE_SCALE)} font-weight="700" fill="#000000">${escapeXml(title)}</text>`);
  parts.push(laid.body.write(area.x, area.y + laid.titleH));
  const clipId = `${domId}-clip`;
  const svg = `<clipPath id="${clipId}"><rect x="${n2(box.x)}" y="${n2(box.y)}" width="${n2(box.w)}" height="${n2(box.h)}"/></clipPath><g id="${domId}" clip-path="url(#${clipId})">${parts.join('')}</g>`;
  return { svg, fontPt: size, clipped };
}
