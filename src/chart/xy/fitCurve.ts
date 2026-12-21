import type { FitSettings } from '../../model/types';
import { n2 } from '../../model/units';
import type { Coefficient, LmResult } from '../../model/inference/regressionReply';
import { inBreak, onAxis, polylinesThroughBreaks } from '../shared/axes/axisScale';
import type { YAxisScale } from '../shared/axes/scales';

/**
 * The fitted line of one XY series, ready to draw. The line, its bands and its numbers all come from R (`lm`, see
 * model/inference/regression.ts): nothing is calculated here but where the line is drawn on the axes.
 */

/** Number of points a line is drawn with (it only matters on a log axis, where a straight line bends). */
const SAMPLES = 160;
/** A drawn position beyond this is cut off: the plot clips it anyway, and a huge number only bloats the path. */
const FAR = 1e6;

interface FitSummary {
  coefficients: Coefficient[];
  n: number;
  df: number;
  rSquared: number | null;
  message: string | null;
}

export interface FittedCurve {
  /** Path data of the line (empty when there is none), and of the band around it. */
  path: string;
  bandPath: string;
  summary: FitSummary | null;
  /** Why there is no line; null when there is one. */
  failure: string | null;
  /** The line is chosen but R has not answered yet (the analysis has not run, or its data changed): no line, band or numbers yet, and no reason either. Never set with a line. */
  pending?: true;
}

const NO_FIT: FittedCurve = { path: '', bandPath: '', summary: null, failure: null };

interface FitRun {
  result: LmResult | null;
  /** A straight line from its coefficients, or the curve R evaluated on its grid. */
  shape?: 'line' | 'curve';
  failure: string | null;
  /** Range of X of the data used. */
  xRange: [number, number] | null;
  /** R has not answered for this data yet; there is nothing to draw. */
  pending?: true;
}

/** The fit of one series, from the reply of R the chart draws from (settings with none draw nothing; a chosen analysis with no answer yet waits). */
export function runFit(fit: FitSettings, seriesId: string): FitRun {
  if (!fit.chosen) return { result: null, failure: null, xRange: null };
  if (!fit.reply) return { result: null, failure: null, xRange: null, pending: true };
  const g = fit.reply.results.find((x) => x.id === seriesId);
  if (!g) return { result: null, failure: null, xRange: null };
  if (g.unavailable !== undefined) return { result: null, failure: g.unavailable, xRange: null };
  if (g.coefficients.length < 1 || (fit.shape === 'line' && g.coefficients.length < 2 && !g.coefficients.some((c) => c.name === 'Slope')) || !g.curve) return { result: null, failure: fit.shape === 'curve' ? 'R gave no curve' : 'R gave no line', xRange: null };
  return { result: g, shape: fit.shape, failure: null, xRange: [g.curve.from, g.curve.to] };
}

/** The Y of the line at x, from its coefficients: the intercept (0 for a line forced through the origin, which has none) and the slope. */
const lineAt = (g: LmResult, x: number): number => {
  const value = (name: string) => g.coefficients.find((c) => c.name === name)?.estimate.value ?? 0;
  return value('Intercept') + value('Slope') * x;
};

/** Where the line is drawn: evenly along the axis (evenly in its logarithm on a log axis). */
function sampleXs(lo: number, hi: number, log: boolean): number[] {
  if (!(hi > lo)) return [lo];
  const useLog = log && lo > 0;
  const [a, b] = useLog ? [Math.log(lo), Math.log(hi)] : [lo, hi];
  return Array.from({ length: SAMPLES }, (_, i) => {
    const t = a + ((b - a) * i) / (SAMPLES - 1);
    return useLog ? Math.exp(t) : t;
  });
}

/** x lies in the range of the data (to rounding). */
const within = (x: number, [lo, hi]: [number, number]): boolean => {
  const tolerance = 1e-9 * Math.max(1, Math.abs(hi - lo));
  return x >= lo - tolerance && x <= hi + tolerance;
};

/** The Y values the line takes over the range of the data, so the axis can be made to hold it. */
export function curveYValues(run: FitRun): number[] {
  const { result, xRange } = run;
  if (!result || !xRange) return [];
  // A curve over the data only: the grid of a polynomial runs half the range of the data beyond each end, which the axis need not hold.
  if (run.shape === 'curve' && result.curve) return result.curve.fit.filter((y, i) => Number.isFinite(y) && within(result.curve?.x[i] ?? NaN, xRange));
  return xRange.map((x) => lineAt(result, x)).filter(Number.isFinite);
}

interface Mappers {
  xAxis: YAxisScale;
  yAxis: YAxisScale;
  xScale: (v: number) => number;
  yScale: (v: number) => number;
}

const placed = (v: number) => Number.isFinite(v) && Math.abs(v) < FAR;

/** Draw the fit: the line and the band around it. */
export function drawFit(run: FitRun, fit: FitSettings, m: Mappers): FittedCurve {
  if (run.pending) return { ...NO_FIT, pending: true };
  if (run.failure) return { ...NO_FIT, failure: run.failure };
  const { result, xRange } = run;
  if (!result || !xRange || !result.curve) return NO_FIT;
  const curve = result.curve;
  const summary: FitSummary = {
    coefficients: result.coefficients,
    n: result.n,
    df: result.df ?? 0,
    rSquared: result.rSquared && Number.isFinite(result.rSquared.value) ? result.rSquared.value : null,
    message: null,
  };
  const [lo, hi] = fit.extend ? m.xAxis.domain : xRange;
  const isCurve = run.shape === 'curve';
  const xs = isCurve ? [] : sampleXs(lo, hi, !!m.xAxis.log).filter((x) => onAxis(m.xAxis, x));

  // The band is drawn from the grid R calculated it on (the data and half of its range beyond each end); it stops where the grid does.
  const lower = fit.band === 'prediction' ? curve.predLower : curve.confLower;
  const upper = fit.band === 'prediction' ? curve.predUpper : curve.confUpper;
  let bandPath = '';
  let band: Array<{ px: number; up: number; down: number }> = [];
  const flush = () => {
    if (band.length >= 2) {
      bandPath += band.map((q, i) => `${i === 0 ? 'M' : 'L'}${n2(q.px)},${n2(q.up)}`).join('');
      bandPath += [...band].reverse().map((q) => `L${n2(q.px)},${n2(q.down)}`).join('') + 'Z';
    }
    band = [];
  };
  if (fit.band !== 'none') {
    curve.x.forEach((x, i) => {
      const inRange = fit.extend ? onAxis(m.xAxis, x) : within(x, xRange);
      const [up, down] = [upper[i], lower[i]];
      const px = m.xScale(x);
      // A band end with no position (below 0 on a log axis, a break of the axis) ends the band there rather than bending it.
      if (!inRange || !Number.isFinite(up) || !Number.isFinite(down) || inBreak(m.xAxis, x) || !onAxis(m.yAxis, up) || !onAxis(m.yAxis, down) || !placed(px) || !placed(m.yScale(up)) || !placed(m.yScale(down))) {
        flush();
        return;
      }
      band.push({ px, up: m.yScale(up), down: m.yScale(down) });
    });
    flush();
  }
  // A curve is drawn through the points R evaluated it at (no coefficients are used here: the model is R's), over the data unless it is extended (as far as
  // R's grid goes: half the range of the data beyond each end for a polynomial, the data alone for a nonlinear curve).
  const points = isCurve ? curve.x.map((x, i) => ({ x, y: curve.fit[i] })).filter((q) => onAxis(m.xAxis, q.x) && (fit.extend || within(q.x, xRange))) : xs.map((x) => ({ x, y: lineAt(result, x) }));
  const seq: Array<{ x: number; y: number } | null> = points.map(({ x, y }) => {
    return onAxis(m.yAxis, y) && placed(m.xScale(x)) && placed(m.yScale(y)) ? { x, y } : null;
  });
  // The line is cut in data coordinates where it crosses a gap of a broken axis.
  const path = polylinesThroughBreaks(seq, m.xAxis, m.yAxis)
    .map((part) => part.map((q, i) => `${i === 0 ? 'M' : 'L'}${n2(m.xScale(q.x))},${n2(m.yScale(q.y))}`).join(''))
    .join('');
  return { path, bandPath, summary, failure: null };
}

/** A fitted number for reading: four significant digits. */
const fitNumber = (v: number): string => (Number.isFinite(v) ? String(Number(v.toPrecision(4))) : '–');

/** "8 points, 6 degrees of freedom": what the fit rests on (no degrees of freedom are named when none are left). */
export const fitCountLine = (s: FitSummary): string => `${s.n} points${s.df > 0 ? `, ${s.df} degrees of freedom` : ''}`;

/**
 * The fitted parameters of every series as plain text, to be placed on the graph and edited there: the name of the series,
 * a line for each coefficient with its interval, R², and the number of points and degrees of freedom; one block after another.
 */
export function fitParametersText(series: ReadonlyArray<{ label: string; fit?: { summary: FitSummary | null } }>, level: number): string {
  return series
    .flatMap((s) => (s.fit?.summary ? [s.label, ...fitLines(s.fit.summary, level), fitCountLine(s.fit.summary)] : []))
    .join('\n');
}

/** The lines written for one fit: "Slope = 2.02 (95% CI 1.9 to 2.14)" for each coefficient, then R². */
export function fitLines(s: FitSummary, level: number): string[] {
  const pct = `${Number((level * 100).toPrecision(3))}%`;
  const lines = s.coefficients.map((c) => {
    const ci = c.interval.map((e) => e.value);
    return `${c.name} = ${fitNumber(c.estimate.value)}${ci.every(Number.isFinite) ? ` (${pct} CI ${fitNumber(ci[0])} to ${fitNumber(ci[1])})` : ''}`;
  });
  if (s.rSquared !== null) lines.push(`R² = ${fitNumber(s.rSquared)}`);
  return lines;
}
