import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { exact, n, pct, PRECISION_DEFAULT, span, spanExact } from '../report';
import type { AreaResult } from './areaReply';

/** The area under the fitted curve as a table (a tab of the results): a column for each series. */
type Labels = Record<Id, string>;
type Item = { id: Id; area?: AreaResult };

const shown = (items: readonly Item[]) => items.filter((g) => g.area !== undefined && g.area.unavailable === undefined && g.area.value !== undefined);

export function areaTables(results: readonly Item[], labels: Labels, level: number, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const have = shown(results);
  if (have.length === 0) return [];
  const a = (g: Item) => g.area as AreaResult;
  const line = (key: string, label: string, f: (r: AreaResult) => string, g?: (r: AreaResult) => string) => ({ key, label, cells: have.map((h) => f(a(h))), exact: have.map((h) => (g ?? f)(a(h))) });
  const log = a(have[0]).xScale === 'log10';
  const sheet: Sheet = {
    corner: `Area under the fitted curve from ${a(have[0]).from} to ${a(have[0]).to}${log ? ' (X = log10)' : ''}`,
    columns: have.map((h) => ({ id: h.id, label: labels[h.id] ?? h.id })),
    rows: [
      line('area', 'Area', (r) => n(r.value, precision), (r) => exact(r.value)),
      line('se', 'Standard error', (r) => n(r.se, precision), (r) => exact(r.se)),
      line('ci', `${pct(level)} CI`, (r) => span(r.interval, precision), (r) => spanExact(r.interval)),
      line('df', 'Residual df', (r) => (r.df === undefined ? '' : String(r.df))),
      line('where', 'Range', (r) => (r.outside ? 'Beyond the X of the data' : 'Within the X of the data')),
    ],
  };
  const outside = have.filter((h) => a(h).outside).length;
  const note = [
    'The area is the integral of the fitted curve (R integrate) between the two values of X, in the units of Y times those of X; it is smoother than the trapezoid rule over the points and does not need points at the limits.',
    log ? 'X is the log10 of the concentration, so the area is over log10 X, not over the concentration.' : '',
    'The interval is by the delta method, from the gradient of the integral in the free parameters (central differences) and their covariance, with the t distribution on the residual degrees of freedom; it is approximate.',
    outside > 0 ? `${outside === 1 ? 'One range reaches' : `${outside} ranges reach`} beyond the X of the data: the curve there is an extrapolation.` : '',
  ].filter((t) => t !== '').join(' ');
  return [{ label: 'Area under the curve', sheet, note }];
}

/** Why a series has no area, one line each. */
export function areaNotes(results: readonly Item[], labels: Labels): Array<{ id: Id; label: string; text: string }> {
  return results.flatMap((g) => (g.area?.unavailable !== undefined ? [{ id: g.id, label: labels[g.id] ?? g.id, text: `No area: ${g.area.unavailable}.` }] : []));
}
