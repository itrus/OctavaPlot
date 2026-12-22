import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { exact, fmt, n, pct, PRECISION_DEFAULT } from '../report';
import type { UnknownsResult } from './unknownsReply';

/** The unknowns of a fitted series as a table (a tab of the results): for each measured Y the X it gives on the curve, with its interval, or where it lies when it is outside the curve. */

const finite = (v: { value: number } | undefined) => v !== undefined && Number.isFinite(v.value);

/** The table of one series, or null when the result has no unknowns. */
export function unknownsSheet(u: UnknownsResult, level: number, precision = PRECISION_DEFAULT): Sheet | null {
  if (u.unavailable !== undefined || !u.values) return null;
  const log = u.xScale === 'log10';
  const cl = pct(level);
  const columns = [
    { id: 'y', label: 'Y measured' },
    { id: 'x', label: log ? 'X (log10)' : 'X' },
    { id: 'lo', label: `${cl} CI lower` },
    { id: 'hi', label: `${cl} CI upper` },
    ...(log ? [{ id: 'c', label: 'Concentration (10^X)' }, { id: 'clo', label: `${cl} CI lower` }, { id: 'chi', label: `${cl} CI upper` }] : []),
    { id: 'where', label: 'Position' },
  ];
  const where = (v: UnknownsResult['values'] extends (infer T)[] | undefined ? T : never) => (v.status === 'below' ? 'Below the standards' : v.status === 'above' ? 'Above the standards' : v.flat ? 'Within; the line is too flat for an interval' : 'Within the standards');
  const rows = u.values.map((v, i) => {
    const bounded = !v.flat && v.interval !== undefined && finite(v.interval[0]) && finite(v.interval[1]);
    const cBounded = v.concentrationInterval !== undefined && finite(v.concentrationInterval[0]) && finite(v.concentrationInterval[1]);
    const within = v.status === 'within';
    const cells = [
      fmt(v.y, precision), within && finite(v.x) ? n(v.x, precision) : '', bounded ? fmt(v.interval![0].value, precision) : '', bounded ? fmt(v.interval![1].value, precision) : '',
      ...(log ? [within && finite(v.concentration) ? n(v.concentration, precision) : '', cBounded ? fmt(v.concentrationInterval![0].value, precision) : '', cBounded ? fmt(v.concentrationInterval![1].value, precision) : ''] : []),
      where(v),
    ];
    const full = [
      String(v.y), within && finite(v.x) ? exact(v.x) : '', bounded ? String(v.interval![0].value) : '', bounded ? String(v.interval![1].value) : '',
      ...(log ? [within && finite(v.concentration) ? exact(v.concentration) : '', cBounded ? String(v.concentrationInterval![0].value) : '', cBounded ? String(v.concentrationInterval![1].value) : ''] : []),
      where(v),
    ];
    return { key: `u${i}`, label: `Unknown ${i + 1}`, cells, exact: full };
  });
  return { corner: 'Unknowns read off the curve', columns, rows };
}

/** What to say under the table of a series: how the intervals are made, and what is not extrapolated or too flat. */
function unknownsNote(u: UnknownsResult, line: boolean): string {
  const values = u.values ?? [];
  const outside = values.filter((v) => v.status !== 'within').length;
  const flat = values.filter((v) => v.flat).length;
  return [
    line
      ? 'X is the value of the line at the measured Y. The interval holds the X whose prediction interval (the interval of a new measurement) holds that Y.'
      : 'X is the value at which the fitted curve reaches the measured Y. The interval is by the delta method, from the covariance of the parameters and the scatter of the measured Y, with the t distribution on the residual degrees of freedom; it is approximate, and wide near a plateau.',
    outside > 0 ? `${outside === 1 ? 'One value lies' : `${outside} values lie`} outside the range of the curve over the X of the standards: no X is given, nothing is extrapolated.` : '',
    flat > 0 ? `${flat === 1 ? 'One interval is' : `${flat} intervals are`} unbounded: the slope of the line is not different from 0 at this confidence level, so the line is too flat to give a limit.` : '',
  ].filter((t) => t !== '').join(' ');
}

type Labels = Record<Id, string>;

/** The tables of the unknowns of a fitted reply, one for each series that has them (a tab each, named after the series when there are several). */
export function unknownsTables(results: ReadonlyArray<{ id: Id; unknowns?: UnknownsResult }>, labels: Labels, level: number, line: boolean, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const have = results.flatMap((g) => {
    const sheet = g.unknowns ? unknownsSheet(g.unknowns, level, precision) : null;
    return g.unknowns && sheet ? [{ id: g.id, u: g.unknowns, sheet }] : [];
  });
  return have.map((h) => ({ label: have.length > 1 ? `Unknowns: ${labels[h.id] ?? h.id}` : 'Unknowns', sheet: h.sheet, note: unknownsNote(h.u, line) }));
}

/** Why a series has no unknowns, one line each. */
export function unknownsNotes(results: ReadonlyArray<{ id: Id; unknowns?: UnknownsResult }>, labels: Labels): Array<{ id: Id; label: string; text: string }> {
  return results.flatMap((g) => (g.unknowns?.unavailable !== undefined ? [{ id: g.id, label: labels[g.id] ?? g.id, text: `No unknowns: ${g.unknowns.unavailable}.` }] : []));
}
