import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { ALPHA, exact, fmt, n, pCell, pct, PRECISION_DEFAULT, span, spanExact } from '../report';
import type { PotencyResult, PotencyRow } from './potencyReply';

/** The relative potency as a table (a tab of the results): a column for each test series against the reference. */

type Labels = Record<Id, string>;

const parallelP = (r: PotencyRow): number | undefined => (r.parallel?.p ? r.parallel.p.value : undefined);
/** A test series whose curve is not parallel to the reference at the 0.05 level: its potency is not one number. */
const notParallel = (r: PotencyRow): boolean => {
  const p = parallelP(r);
  return p !== undefined && p < ALPHA;
};

export function potencySheet(res: PotencyResult, labels: Labels, level: number, precision = PRECISION_DEFAULT): Sheet {
  const rows = res.rows;
  const cell = (f: (r: PotencyRow) => string, g?: (r: PotencyRow) => string) => ({ cells: rows.map((r) => (r.unavailable === undefined ? f(r) : '')), exact: rows.map((r) => (r.unavailable === undefined ? (g ?? f)(r) : '')) });
  const line = (key: string, label: string, f: (r: PotencyRow) => string, g?: (r: PotencyRow) => string) => ({ key, label, ...cell(f, g) });
  const p = (r: PotencyRow) => (r.parallel?.p ? pCell(r.parallel.p.value) : '');
  return {
    corner: `Relative potency against ${labels[res.reference] ?? res.reference}`,
    columns: rows.map((r) => ({ id: r.id, label: labels[r.id] ?? r.id })),
    rows: [
      line('ratio', 'Relative potency (EC50 reference / EC50 test)', (r) => n(r.ratio, precision), (r) => exact(r.ratio)),
      line('ci', `${pct(level)} CI`, (r) => span(r.ratioInterval, precision), (r) => spanExact(r.ratioInterval)),
      line('ecr', 'EC50 of the reference', (r) => n(r.ec50Reference, precision), (r) => exact(r.ec50Reference)),
      line('ect', 'EC50 of the test', (r) => n(r.ec50Test, precision), (r) => exact(r.ec50Test)),
      line('par', 'Parallelism: F (df1, df2)', (r) => (r.parallel?.statistic ? `${n(r.parallel.statistic, precision)} (${r.parallel.df1}, ${r.parallel.df2})` : ''), (r) => exact(r.parallel?.statistic)),
      line('pp', 'Parallelism: P', p, (r) => exact(r.parallel?.p)),
      { key: 'verdict', label: 'Parallel to the reference', cells: rows.map((r) => (r.unavailable !== undefined ? '' : r.parallel?.p === undefined ? 'Not tested' : notParallel(r) ? 'No' : 'Not rejected')) },
    ],
  };
}

/** The tab: the table and what to say under it. */
export function potencyTables(res: PotencyResult | undefined, labels: Labels, level: number, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  if (!res || res.rows.length === 0) return [];
  const bad = res.rows.filter(notParallel).length;
  const note = [
    'Each test curve is fitted together with the reference with Bottom, Top and the Hill slope shared and its own EC50. The relative potency is EC50 of the reference divided by EC50 of the test: above 1, the test is the more potent (it reaches the same effect at a lower concentration).',
    `The interval is by the delta method from the covariance of the two LogEC50 of the shared fit, with the t distribution on its residual degrees of freedom. Parallelism is the F test of the shared Bottom, Top and Hill against the separate fits; it is a lack of evidence of a difference, not proof of parallel curves.`,
    bad > 0 ? `${bad === 1 ? 'One test curve is' : `${bad} test curves are`} not parallel to the reference (P < ${ALPHA}): the ratio of the EC50 is not one number along the curve, so a single relative potency is not meaningful for ${bad === 1 ? 'it' : 'them'}.` : '',
  ].filter((t) => t !== '').join(' ');
  return [{ label: 'Relative potency', sheet: potencySheet(res, labels, level, precision), note }];
}

/** Notes: a series without a potency, and each curve that is not parallel. */
export function potencyNotes(res: PotencyResult | undefined, labels: Labels): Array<{ id: Id; label: string; text: string }> {
  if (!res) return [];
  return res.rows.flatMap((r) => {
    const label = labels[r.id] ?? r.id;
    if (r.unavailable !== undefined) return [{ id: r.id, label, text: `No relative potency: ${r.unavailable}.` }];
    if (notParallel(r)) return [{ id: r.id, label, text: `Not parallel to the reference (F test, P = ${fmt(parallelP(r) ?? NaN, 2)}): its relative potency of ${n(r.ratio, 3)} is not constant along the curve.` }];
    return [];
  });
}
