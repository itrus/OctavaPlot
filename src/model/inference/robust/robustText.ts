import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { exact, n, pCell, pct, PRECISION_DEFAULT } from '../report';
import type { RobustResult } from './robustReply';

/** The robust fit as tables (tabs of the results): the coefficients of every series beside the least-squares ones, and for each series the final weight of each point. */
type Labels = Record<Id, string>;
type Item = { id: Id; robust?: RobustResult; coefficients: ReadonlyArray<{ name: string; estimate: { value: number } }> };

const fitted = (g: Item): g is Item & { robust: RobustResult & { coefficients: NonNullable<RobustResult['coefficients']>; points: NonNullable<RobustResult['points']> } } =>
  g.robust !== undefined && g.robust.unavailable === undefined && g.robust.coefficients !== undefined && g.robust.points !== undefined;

export function robustTables(results: readonly Item[], labels: Labels, level: number, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const have = results.filter(fitted);
  if (have.length === 0) return [];
  const cl = pct(level);
  const several = have.length > 1;
  const coefRows = have.flatMap((g) => [
    ...g.robust.coefficients.map((c, i) => {
      const ols = g.coefficients.find((o) => o.name === c.name);
      return {
        key: `${g.id}-${i}`,
        label: `${several ? `${labels[g.id] ?? g.id}: ` : ''}${c.name}`,
        cells: [n(c.estimate, precision), ols ? n({ value: ols.estimate.value }, precision) : '', n(c.se, precision), n(c.statistic, precision), pCell(c.p.value), n(c.interval[0], precision), n(c.interval[1], precision)],
        exact: [exact(c.estimate), ols ? String(ols.estimate.value) : '', exact(c.se), exact(c.statistic), exact(c.p), exact(c.interval[0]), exact(c.interval[1])],
      };
    }),
    { key: `${g.id}-scale`, label: `${several ? `${labels[g.id] ?? g.id}: ` : ''}Residual scale (MAD)`, cells: [n(g.robust.scale, precision), '', '', '', '', '', ''], exact: [exact(g.robust.scale), '', '', '', '', '', ''] },
  ]);
  const coefficients: Sheet = {
    corner: `Robust fit (${have[0].robust.psi === 'huber' ? 'Huber' : 'bisquare'}, MASS::rlm)`,
    columns: [{ id: 'est', label: 'Robust estimate' }, { id: 'ols', label: 'Least squares' }, { id: 'se', label: 'SE' }, { id: 't', label: 't' }, { id: 'p', label: 'P (approx.)' }, { id: 'lo', label: `${cl} CI lower` }, { id: 'hi', label: `${cl} CI upper` }],
    rows: coefRows,
  };
  const notConverged = have.filter((g) => g.robust.converged !== true).length;
  const note = [
    'The line is refitted by M-estimation: an iteratively reweighted least-squares fit in which points far from the line count less (MASS::rlm, residual scale by the MAD, at most 100 iterations). The least-squares estimate is shown beside it.',
    'MASS gives no P value: the P and the interval use the t distribution on n − p degrees of freedom and are approximate.',
    notConverged > 0 ? `${notConverged === 1 ? 'One fit' : `${notConverged} fits`} did not converge in 100 iterations.` : '',
  ].filter((t) => t !== '').join(' ');
  const out = [{ label: 'Robust fit', sheet: coefficients, note }];
  for (const g of have) {
    const pts = g.robust.points;
    const low = pts.filter((p) => p.downweighted).length;
    const sheet: Sheet = {
      corner: 'Final weight of each point',
      columns: [{ id: 'x', label: 'X' }, { id: 'y', label: 'Y' }, { id: 'f', label: 'Robust fit' }, { id: 'r', label: 'Residual' }, { id: 'w', label: 'Weight' }, { id: 's', label: 'Status' }],
      rows: pts.map((p, i) => ({
        key: `pt${i}`, label: `Point ${i + 1}`,
        cells: [n(p.x, precision), n(p.y, precision), n(p.fitted, precision), n(p.residual, precision), n(p.weight, precision), p.downweighted ? 'Downweighted' : p.weight.value < 1 ? 'Reduced' : 'Full weight'],
        exact: [exact(p.x), exact(p.y), exact(p.fitted), exact(p.residual), exact(p.weight), p.downweighted ? 'Downweighted' : p.weight.value < 1 ? 'Reduced' : 'Full weight'],
      })),
    };
    out.push({
      label: several ? `Robust weights: ${labels[g.id] ?? g.id}` : 'Robust weights',
      sheet,
      note: `A weight of 1 means the point counts fully; the smaller the weight the less the point pulls the line, and 0 means it is ignored. "Downweighted" marks a weight below 0.5 (a threshold of this program, not of the method); "Reduced" any other weight below 1. ${low === 0 ? 'No point was downweighted.' : low === 1 ? 'One point was downweighted.' : `${low} points were downweighted.`}`,
    });
  }
  return out;
}

/** Why a series has no robust fit, and a warning for a fit that did not converge. */
export function robustNotes(results: ReadonlyArray<{ id: Id; robust?: RobustResult }>, labels: Labels): Array<{ id: Id; label: string; text: string }> {
  return results.flatMap((g) => {
    const label = labels[g.id] ?? g.id;
    if (g.robust?.unavailable !== undefined) return [{ id: g.id, label, text: `No robust fit: ${g.robust.unavailable}.` }];
    return (g.robust?.warnings ?? []).map((text) => ({ id: g.id, label, text }));
  });
}
