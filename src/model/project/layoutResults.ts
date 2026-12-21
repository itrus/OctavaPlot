import type { EstimationData } from '../inference/estimation/estimationReply';
import type { RocPlotFit } from '../inference/roc/rocReply';
import type { BlandPlotFit } from '../inference/bland/blandReply';
import type { ResidualPlotFit } from '../inference/diagnostics/residualPlotData';
import type { Interpretation } from '../inference/methods';
import type { AnalysisKind, Id, Layout, LayoutResult, ResultPart } from '../types';
import type { Sheet } from './resultSheet';

/**
 * Results of an analysis on a layout. A panel of a page can hold, instead of a graph, one part of one analysis: its table, its
 * Interpretation, the R input or the R output, with a title, in a small font that shrinks to fit the panel. The page stores only which
 * analysis and which part (a live link, like the graphs: the text follows the table and comes from R); the texts themselves are in
 * memory (state/resultTexts.ts) and are handed to the drawing of the page.
 */

/** The parts, in the order they are offered, with their names (the estimation plot only for the tests of groups of a column table, the residual plots only for the regressions). */
export const RESULT_PARTS: ReadonlyArray<{ part: ResultPart; label: string }> = [
  { part: 'interpretation', label: 'Interpretation' },
  { part: 'table', label: 'Results table' },
  { part: 'rinput', label: 'R input' },
  { part: 'routput', label: 'R output' },
  { part: 'plot', label: 'Estimation plot' },
  { part: 'residualPlots', label: 'Residual plots' },
  { part: 'rocPlots', label: 'ROC curve' },
  { part: 'blandPlots', label: 'Bland-Altman plot' },
];

/** The analyses that have plots of the residuals (the checks of a fit). */
export const RESIDUAL_PLOT_KINDS: readonly AnalysisKind[] = ['regression', 'nonlinear', 'multiple'];

/** The analyses that have a ROC curve, and those that have a Bland-Altman plot. */
export const ROC_PLOT_KINDS: readonly AnalysisKind[] = ['roc'];
export const BLAND_PLOT_KINDS: readonly AnalysisKind[] = ['bland'];

export const RESULT_PT_DEFAULT = 8;
export const RESULT_PT_MIN = 4;
export const RESULT_PT_MAX = 14;
/** The smallest size the text is shrunk to when it does not fit; below it the text is cut off, and the page says so. */
export const RESULT_FIT_MIN_PT = 3;

/** The analyses whose results can be put on a page: all of them (each is calculated by R and has a table; the page offers its table). */
const WITH_TEXTS: readonly AnalysisKind[] = ['descriptive', 'regression', 'onesample', 'twogroup', 'multigroup', 'correlation', 'contingency', 'matched', 'logrank', 'repeated', 'assumptions', 'twoway', 'nonlinear', 'logistic', 'multiple', 'auc', 'roc', 'bland', 'outliers'];
export const hasResultTexts = (kind: AnalysisKind): boolean => WITH_TEXTS.includes(kind);

/** The texts of one analysis, as its view shows them in its four tabs. */
export interface ResultTexts {
  sheet: Sheet;
  interpretation: Interpretation;
  rInput: string;
  rOutput: string;
  /** What the estimation plot draws (a test of independent groups of a column table, or of three or more groups); absent for any other analysis. */
  estimation?: EstimationData;
  /** What the plots of the residuals draw (a linear, nonlinear or multiple regression with its checks); absent for any other analysis. */
  residualPlots?: ResidualPlotFit[];
  /** The ROC curve of each series (a ROC analysis); absent for any other analysis. */
  rocPlots?: RocPlotFit[];
  /** The Bland-Altman plot of each series (an agreement analysis); absent for any other analysis. */
  blandPlots?: BlandPlotFit[];
}

const PARTS = RESULT_PARTS.map((p) => p.part);

/** The results of a layout from loosely typed values (a file or a patch): each is checked; a wrong one is dropped; an ID used twice keeps the first. */
export function sanitizeResults(raw: unknown): LayoutResult[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: LayoutResult[] = [];
  for (const r of raw as unknown[]) {
    if (typeof r !== 'object' || r === null) continue;
    const o = r as Record<string, unknown>;
    const part = PARTS.find((p) => p === o.part);
    if (typeof o.id !== 'string' || o.id === '' || seen.has(o.id) || typeof o.analysisId !== 'string' || o.analysisId === '' || !part) continue;
    seen.add(o.id);
    const size = typeof o.fontSizePt === 'number' && Number.isFinite(o.fontSizePt) ? Math.min(RESULT_PT_MAX, Math.max(RESULT_PT_MIN, o.fontSizePt)) : RESULT_PT_DEFAULT;
    out.push({ id: o.id, analysisId: o.analysisId, part, title: typeof o.title === 'string' ? o.title.slice(0, 200) : '', fontSizePt: size });
  }
  return out;
}

/** The layout without the results that no panel holds (the list is absent when empty). */
export function pruneResults(l: Layout): Layout {
  const held = new Set(l.panels.filter((id): id is string => id !== null));
  const kept = (l.results ?? []).filter((r) => held.has(r.id));
  if (kept.length === (l.results ?? []).length) return l;
  const { results: _gone, ...rest } = l;
  return kept.length > 0 ? { ...rest, results: kept } : rest;
}

/** The layouts without the results of analyses that are gone: their panels are emptied (they stay as placeholders). */
export function dropOrphanResults(layouts: readonly Layout[], analyses: ReadonlySet<Id>): Layout[] {
  return layouts.map((l) => {
    const gone = new Set((l.results ?? []).filter((r) => !analyses.has(r.analysisId)).map((r) => r.id));
    if (gone.size === 0) return l;
    return pruneResults({ ...l, panels: l.panels.map((id) => (id !== null && gone.has(id) ? null : id)) });
  });
}
