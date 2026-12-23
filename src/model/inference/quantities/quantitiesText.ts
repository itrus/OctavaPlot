import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { exact, n, pct, PRECISION_DEFAULT, span, spanExact } from '../report';
import type { QuantityResult } from './quantitiesReply';

type Labels = Record<Id, string>;
type Item = { id: Id; quantities?: QuantityResult[] };

/** The own quantities as a table (a tab of the results): for each quantity its value, standard error and interval, a column for each series. */
export function quantitiesTables(results: readonly Item[], labels: Labels, level: number, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const have = results.filter((g) => g.quantities !== undefined && g.quantities.length > 0);
  if (have.length === 0) return [];
  const names = have[0].quantities as QuantityResult[];
  const cell = (g: Item, i: number, f: (q: QuantityResult) => string, ex: (q: QuantityResult) => string = f) => {
    const q = g.quantities?.[i];
    return q === undefined ? ['', ''] : q.unavailable !== undefined || q.value === undefined ? ['none', ''] : [f(q), ex(q)];
  };
  const rows = names.flatMap((q, i) => [
    { key: `q${i}`, label: `${q.name} = ${q.formula}`, cells: have.map((g) => cell(g, i, (r) => n(r.value, precision))[0]), exact: have.map((g) => cell(g, i, (r) => n(r.value, precision), (r) => exact(r.value))[1]) },
    { key: `q${i}se`, label: 'Std. error', indent: true, cells: have.map((g) => cell(g, i, (r) => n(r.se, precision))[0]), exact: have.map((g) => cell(g, i, (r) => n(r.se, precision), (r) => exact(r.se))[1]) },
    { key: `q${i}ci`, label: `${pct(level)} CI`, indent: true, cells: have.map((g) => cell(g, i, (r) => span(r.interval, precision))[0]), exact: have.map((g) => cell(g, i, (r) => span(r.interval, precision), (r) => spanExact(r.interval))[1]) },
  ]);
  const sheet: Sheet = { corner: 'Own quantities of the fitted curve', columns: have.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })), rows };
  const note = 'Each quantity is the formula you typed, worked out at the estimates of the parameters. The interval is by the delta method: the gradient of the formula in the free parameters (central differences) and their covariance, with the t distribution on the residual degrees of freedom. It is approximate, and poor when the formula is strongly curved near the estimates (a ratio of two uncertain numbers, for example); a parameter that reached a bound or was fixed adds no uncertainty beyond what the fit reports.';
  return [{ label: 'Own quantities', sheet, note }];
}

/** Why a series has no value of a quantity, one line each. */
export function quantitiesNotes(results: readonly Item[], labels: Labels): Array<{ id: Id; label: string; text: string }> {
  return results.flatMap((g) => (g.quantities ?? []).flatMap((q) => (q.unavailable !== undefined ? [{ id: g.id, label: labels[g.id] ?? g.id, text: `No value of ${q.name}: ${q.unavailable}.` }] : [])));
}
