import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { exact, fmt, n, pCell, pct, PRECISION_DEFAULT } from '../report';
import { percentileLabel } from './quantile';
import type { QuantileResult } from './quantileReply';

/** The quantile regression as a table (a tab of the results) and as the lines of a plot. */
type Labels = Record<Id, string>;
type Item = { id: Id; quantile?: QuantileResult };

const fitted = (g: Item): g is Item & { quantile: QuantileResult & { lines: NonNullable<QuantileResult['lines']> } } => g.quantile !== undefined && g.quantile.unavailable === undefined && g.quantile.lines !== undefined;

const interval = (lo: number, hi: number, p: number) => `${fmt(lo, p)} to ${fmt(hi, p)}`;

export function quantileTables(results: readonly Item[], labels: Labels, level: number, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const have = results.filter(fitted);
  if (have.length === 0) return [];
  const several = have.length > 1;
  const cl = pct(level);
  const rows = have.flatMap((g) => g.quantile.lines.flatMap((line) => {
    if (line.coefficients === undefined) return [{ key: `${g.id}-${line.tau}`, label: `${several ? `${labels[g.id] ?? g.id}: ` : ''}${percentileLabel(line.tau)}`, cells: ['', '', '', '', ''], exact: ['', '', '', '', ''], blank: false }];
    return line.coefficients.map((c, i) => ({
      key: `${g.id}-${line.tau}-${i}`,
      label: `${several ? `${labels[g.id] ?? g.id}: ` : ''}${percentileLabel(line.tau)}: ${c.name}`,
      cells: [n(c.estimate, precision), n(c.se, precision), n(c.statistic, precision), pCell(c.p.value), interval(c.interval[0].value, c.interval[1].value, precision)],
      exact: [exact(c.estimate), exact(c.se), exact(c.statistic), exact(c.p), `${exact(c.interval[0])} to ${exact(c.interval[1])}`],
    }));
  }));
  const sheet: Sheet = {
    corner: 'Quantile regression (quantreg::rq)',
    columns: [{ id: 'est', label: 'Estimate' }, { id: 'se', label: 'SE (nid)' }, { id: 't', label: 't' }, { id: 'p', label: 'P (approx.)' }, { id: 'ci', label: `${cl} CI` }],
    rows,
  };
  const lines = have.flatMap((g) => g.quantile.lines);
  const nid = lines.some((l) => l.intervalMethod === 'nid');
  const warned = lines.filter((l) => (l.warnings ?? []).length > 0).length;
  const note = [
    'The line is fitted at each percentile by minimising the check function of the residuals (the Barrodale-Roberts simplex); the median line is the least-absolute-deviation line, little moved by outliers, and the lines of other percentiles show how the spread of Y changes with X.',
    'The interval is by the inversion of the rank test (Koenker 1994)' + (nid ? ' where the line has an intercept and n is 1000 or less; otherwise it is estimate ± t·SE' : '') + '; an end may be unbounded (∞) at an extreme percentile of a small sample. The SE, t and P are from the Hendricks-Koenker kernel estimate with the t distribution on n − p degrees of freedom, and are approximate.',
    warned > 0 ? 'R warned that a solution may be nonunique (ties in the data) or that a density estimate was not positive: the estimates are one of several equally good lines, or the SE is less reliable.' : '',
  ].filter((t) => t !== '').join(' ');
  return [{ label: 'Quantile regression', sheet, note }];
}

/** Why a series has no quantile regression. */
export function quantileNotes(results: ReadonlyArray<{ id: Id; quantile?: QuantileResult }>, labels: Labels): Array<{ id: Id; label: string; text: string }> {
  return results.flatMap((g) => {
    const label = labels[g.id] ?? g.id;
    const out: Array<{ id: Id; label: string; text: string }> = [];
    if (g.quantile?.unavailable !== undefined) out.push({ id: g.id, label, text: `No quantile regression: ${g.quantile.unavailable}.` });
    for (const l of g.quantile?.lines ?? []) if (l.unavailable !== undefined) out.push({ id: g.id, label, text: `${percentileLabel(l.tau)}: no line, ${l.unavailable}.` });
    return out;
  });
}

/** What the plot of a series is drawn from (chart/export/quantilePlot.ts): the points and a line at each percentile, as an intercept and a slope. */
export interface QuantilePlotFit {
  label: string;
  x: number[];
  y: number[];
  lines: Array<{ tau: number; intercept: number; slope: number }>;
}

export function quantilePlotFits(results: readonly Item[], labels: Labels): QuantilePlotFit[] {
  return results.filter(fitted).flatMap((g) => {
    const pts = g.quantile.points;
    const lines = g.quantile.lines.flatMap((l) => {
      const cs = l.coefficients ?? [];
      const slope = cs.find((c) => c.name === 'Slope')?.estimate.value;
      const intercept = cs.find((c) => c.name === 'Intercept')?.estimate.value ?? 0;
      return slope === undefined || !Number.isFinite(slope) || !Number.isFinite(intercept) ? [] : [{ tau: l.tau, intercept, slope }];
    });
    return pts && lines.length > 0 ? [{ label: labels[g.id] ?? g.id, x: pts.x, y: pts.y, lines }] : [];
  });
}
