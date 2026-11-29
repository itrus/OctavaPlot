import { regressionKey } from '../inference/regression';
import { readRegressionReply } from '../inference/regressionReply';
import { analysesOf } from '../project/analysis';
import { bool, oneOf, record } from '../sanitize';
import type { ChartFit, FitSettings, Id, Project } from '../types';

/** Settings of fitted lines (spec 17): what a chart shows of a linear regression of the Results. */

const BANDS: ReadonlyArray<ChartFit['band']> = ['none', 'confidence', 'prediction'];

/** What a chart shows of a fit, from a file or a patch: a value that is not valid falls back to the one in `base`. */
export function sanitizeFit(raw: unknown, base: ChartFit): ChartFit {
  const f = record(raw);
  return {
    analysisId: typeof f.analysisId === 'string' && f.analysisId !== '' ? f.analysisId : f.analysisId === null ? null : base.analysisId,
    band: oneOf(BANDS, f.band, base.band),
    extend: bool(f.extend, base.extend),
    showParameters: bool(f.showParameters, base.showParameters),
  };
}

/** Fit settings that draw nothing. */
export const NO_FIT_SETTINGS: FitSettings = { chosen: false, reply: null, key: null, band: 'none', level: 0.95, extend: false, showParameters: false };

/**
 * The line a chart draws: its choices with the result of the regression it points to. The result is the one the analysis keeps (what R
 * last answered); it is used only when it answers the analysis as it is now (same data, same level): otherwise the line waits for R
 * (the graph asks R for it, see useFitRun) rather than drawing a line for data that has changed.
 */
export function resolveFit(fit: ChartFit, p: Pick<Project, 'analyses' | 'dataTables'>, dataTableId: Id): FitSettings {
  const a = analysesOf(p).find((x) => x.id === fit.analysisId && x.kind === 'regression' && x.dataTableId === dataTableId);
  const choices = { band: fit.band, extend: fit.extend, showParameters: fit.showParameters };
  if (!a) return { ...NO_FIT_SETTINGS, ...choices };
  const table = p.dataTables.find((t) => t.id === a.dataTableId);
  const key = table ? regressionKey(table, a.level) : null;
  const read = key !== null && a.result?.key === key ? readRegressionReply(a.result.reply) : null;
  return { chosen: true, reply: read?.ok ? read.reply : null, key, level: a.level, ...choices };
}

/** What tells one set of fit settings from another, short (the reply it holds is told by the request it answers). */
export const fitKey = (fit: FitSettings | undefined): string => (fit ? `${fit.chosen ? 1 : 0}${fit.reply ? 'r' : '-'}|${fit.key ?? ''}|${fit.band}|${fit.level}|${fit.extend ? 1 : 0}|${fit.showParameters ? 1 : 0}` : '');
