import { leverageOnly, type FitDiagnostics } from './diagnosticsReply';
import type { PointName } from './diagnosticsText';

/**
 * What the plots of the residuals of one fit draw (contract 37; of a nonlinear fit, contract 38), from R's reply: for each point its place along the fit (X of a linear or
 * nonlinear regression, the fitted value of a multiple regression), its standardised residual and its normal quantile, and whether it is influential.
 * Nothing is calculated here: the numbers are R's.
 */
export interface ResidualPlotPoint {
  along: number;
  residual: number;
  quantile: number;
  influential: boolean;
  /** How the point is named in its tooltip. */
  name: string;
}

export interface ResidualPlotFit {
  label: string;
  /** What the residuals are plotted against. */
  along: 'x' | 'fitted';
  /**
   * The profile log-likelihood of the Box-Cox power of Y (contract 40), less its maximum: λ and its log-likelihood, the level the interval is cut at, the
   * estimate and the ends of the interval (null beyond the range searched). Absent for a fit without it.
   */
  boxCox?: { lambda: number[]; logLik: number[]; cut: number; estimate: number; interval: [number | null, number | null]; level: number };
  /** What flags a point: the rules of influence (a linear fit; a nonlinear fit since contract 40) or a high leverage (a nonlinear fit before). */
  flag: 'influential' | 'leverage';
  points: ResidualPlotPoint[];
}

/** The plot data of a fit, or why there is none. `x` holds the X of each point sent (a linear regression); without it the residuals are plotted against the fitted values. */
function residualPlotFit(label: string, d: FitDiagnostics, name: PointName, x?: readonly number[]): ResidualPlotFit | { unavailable: string } {
  if (d.scatter === false) return { unavailable: 'the fit goes through every point, so there are no residuals to plot' };
  const along = x ? 'x' : 'fitted';
  const out: ResidualPlotPoint[] = [];
  const push = (pos: number, fitted: number, residual: number, quantile: number, influential: boolean) => {
    const a = x ? x[pos] : fitted;
    if (a !== undefined && Number.isFinite(a) && Number.isFinite(residual) && Number.isFinite(quantile)) out.push({ along: a, residual, quantile, influential, name: name(pos) });
  };
  if (d.allPoints) {
    const q = d.points.normalQuantile;
    if (!q) return { unavailable: 'this result was calculated before the plots of the residuals existed: Recalculate adds them' };
    d.points.position.forEach((pos, i) => push(pos, d.points.fitted[i], d.points.standardized[i], q[i], (d.points.flags[i] ?? []).length > 0));
  } else if (d.plot) {
    const flagged = new Set(d.points.position.filter((_, i) => (d.points.flags[i] ?? []).length > 0));
    const { fitted, standardized, normalQuantile, position } = d.plot;
    fitted.forEach((v, i) => {
      const pos = position?.[i] ?? i;
      push(pos, v, standardized[i] ?? NaN, normalQuantile[i] ?? NaN, flagged.has(pos));
    });
  } else return { unavailable: 'the fit has more than 5000 points, too many to plot' };
  if (out.length < 2) return { unavailable: 'fewer than 2 points have a standardised residual' };
  const bc = d.boxCox;
  const end = (v: number | undefined) => (v !== undefined && Number.isFinite(v) ? v : null);
  const boxCox = bc?.profile && bc.lambda && bc.level !== undefined
    ? { lambda: bc.profile.lambda, logLik: bc.profile.logLik, cut: bc.profile.cut, estimate: bc.lambda.value, interval: [end(bc.interval?.[0]?.value), end(bc.interval?.[1]?.value)] as [number | null, number | null], level: bc.level }
    : undefined;
  return { label, along, flag: leverageOnly(d) ? 'leverage' : 'influential', points: out, ...(boxCox ? { boxCox } : {}) };
}

/**
 * The plot data of several fits, and a note for each fit that has checks but no plot (why). A fit without checks (an earlier result) is left out
 * quietly: the notes of the checks say how to get them; so is a fit through every point, which the notes of the checks name.
 */
export function residualPlotFits(fits: ReadonlyArray<{ id: string; label: string; d: FitDiagnostics | undefined; name: PointName; x?: readonly number[] }>): { fits: ResidualPlotFit[]; notes: Array<{ id: string; label: string; text: string }> } {
  const out: ResidualPlotFit[] = [];
  const notes: Array<{ id: string; label: string; text: string }> = [];
  for (const g of fits) {
    if (!g.d || g.d.scatter === false) continue;
    const plot = residualPlotFit(g.label, g.d, g.name, g.x);
    if ('unavailable' in plot) notes.push({ id: g.id, label: g.label, text: `No plots of the residuals: ${plot.unavailable}.` });
    else out.push(plot);
  }
  return { fits: out, notes };
}
