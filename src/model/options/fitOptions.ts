import { logTransforms, nonlinearInput, nonlinearRequest, nonlinearTestOf } from '../inference/nonlinear/nonlinear';
import { readNonlinearReply } from '../inference/nonlinear/nonlinearReply';
import { polynomialDegree, regressionKey, regressionTestOf, yPower } from '../inference/regression';
import { readRegressionReply, type RegressionReply } from '../inference/regressionReply';
import { analysesOf } from '../project/analysis';
import { bool, oneOf, record } from '../sanitize';
import type { Chart, ChartFit, FitSettings, Id, Project } from '../types';

/** Settings of fitted lines (spec 17): what a chart shows of a linear or nonlinear regression of the Results. */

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
export const NO_FIT_SETTINGS: FitSettings = { chosen: false, shape: 'line', reply: null, key: null, band: 'none', level: 0.95, extend: false, showParameters: false };

/**
 * The line a chart draws: its choices with the result of the regression it points to. The result is the one the analysis keeps (what R
 * last answered); it is used only when it answers the analysis as it is now (same data, same level): otherwise the line waits for R
 * (the graph asks R for it, see useFitRun) rather than drawing a line for data that has changed.
 */
/** The request of a nonlinear analysis as text; null when its table is refused or it has no settings yet (it is not run until it has). */
export function nonlinearFitKey(a: Parameters<typeof nonlinearTestOf>[0] & { level: number }, table: Parameters<typeof nonlinearInput>[0]): string | null {
  if (a.nonlinear === undefined) return null;
  const request = nonlinearRequest(nonlinearTestOf(a), a.level, nonlinearInput(table));
  return request === null ? null : JSON.stringify(request);
}

/** A reply of the nonlinear regression in the shape of the linear one, which holds what a chart draws: the coefficients, the counts and the curve. */
function asCurveReply(reply: NonNullable<ReturnType<typeof readNonlinearReply> & { ok: true }>['reply'], logged: boolean): RegressionReply {
  // A curve fitted to log10 of X comes back on that scale: the graph draws it at the X of the table.
  const raised = (x: number) => 10 ** x;
  return {
    ...reply,
    results: reply.results.map((g) => ({
      id: g.id,
      n: g.n,
      ...(g.df !== undefined ? { df: g.df } : {}),
      coefficients: g.coefficients,
      anova: [],
      ...(g.rSquared ? { rSquared: g.rSquared } : {}),
      ...(g.curve ? { curve: logged ? { ...g.curve, x: g.curve.x.map(raised), from: raised(g.curve.from), to: raised(g.curve.to) } : g.curve } : {}),
      ...(g.unavailable !== undefined ? { unavailable: g.unavailable } : {}),
      warnings: g.warnings,
      output: g.output,
    })),
  } as unknown as RegressionReply;
}

export function resolveFit(fit: ChartFit, p: Pick<Project, 'analyses' | 'dataTables'>, dataTableId: Id): FitSettings {
  const a = analysesOf(p).find((x) => x.id === fit.analysisId && (x.kind === 'regression' || x.kind === 'nonlinear') && x.dataTableId === dataTableId);
  const choices = { band: fit.band, extend: fit.extend, showParameters: fit.showParameters };
  if (!a) return { ...NO_FIT_SETTINGS, ...choices };
  const table = p.dataTables.find((t) => t.id === a.dataTableId);
  if (a.kind === 'nonlinear') {
    const key = table ? nonlinearFitKey(a, table) : null;
    const read = key !== null && a.result?.key === key ? readNonlinearReply(a.result.reply) : null;
    return { chosen: true, shape: 'curve', reply: read?.ok ? asCurveReply(read.reply, logTransforms(nonlinearTestOf(a))) : null, key, level: a.level, ...choices };
  }
  const key = table ? regressionKey(table, a.level, regressionTestOf(a)) : null;
  const read = key !== null && a.result?.key === key ? readRegressionReply(a.result.reply) : null;
  // A polynomial is drawn through the points R evaluated it at, like a nonlinear curve.
  const test = regressionTestOf(a);
  // A fit to a power of Y is a curve on the scale of Y: R sends it taken back to Y.
  return { chosen: true, shape: polynomialDegree(test) > 1 || yPower(test) !== 1 ? 'curve' : 'line', reply: read?.ok ? read.reply : null, key, level: a.level, ...choices };
}

/**
 * The graphs among `charts` that ask for a fitted line which the project cannot give now: the regression has no reply for the data as they are
 * (edited since R answered, or never asked) or its table cannot be fitted. A file made from them (a layout page, a ZIP) has no line there,
 * because only an open graph asks R; the export says so instead of leaving it out in silence. Graphs that never draw a fit (offset traces, a
 * volcano plot, a date or time X) are not listed.
 */
export function chartsWithoutFit(p: Pick<Project, 'analyses' | 'dataTables'>, charts: readonly Chart[]): Chart[] {
  return charts.filter((c) => {
    if (c.fit.analysisId === null || c.type === 'xyOffset' || c.type === 'xyVolcano') return false;
    const table = p.dataTables.find((t) => t.id === c.dataTableId);
    if (!table || table.groups[0]?.time) return false;
    const fit = resolveFit(c.fit, p, table.id);
    return fit.chosen && fit.reply === null;
  });
}

/** What tells one set of fit settings from another, short (the reply it holds is told by the request it answers). */
export const fitKey = (fit: FitSettings | undefined): string => (fit ? `${fit.chosen ? 1 : 0}${fit.shape[0]}${fit.reply ? 'r' : '-'}|${fit.key ?? ''}|${fit.band}|${fit.level}|${fit.extend ? 1 : 0}|${fit.showParameters ? 1 : 0}${fit.comparisons ? `|${JSON.stringify(fit.comparisons)}` : ''}` : '');
