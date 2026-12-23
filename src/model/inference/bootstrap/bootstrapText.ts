import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { exact, n, pct, PRECISION_DEFAULT, span, spanExact } from '../report';
import type { BootstrapResult, BootstrapRow } from './bootstrapReply';

type Labels = Record<Id, string>;
type Item = { id: Id; bootstrap?: BootstrapResult };

/** The bootstrap as a table (a tab of the results): for each parameter and own quantity its estimate, bootstrap standard error and bias, and the percentile and BCa intervals; a column for each series. */
export function bootstrapTables(results: readonly Item[], labels: Labels, level: number, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const have = results.filter((g) => g.bootstrap !== undefined && g.bootstrap.unavailable === undefined && g.bootstrap.rows.length > 0);
  if (have.length === 0) return [];
  const first = (have[0].bootstrap as BootstrapResult).rows;
  const cell = (g: Item, i: number, f: (r: BootstrapRow) => string, ex: (r: BootstrapRow) => string = f): [string, string] => {
    const r = g.bootstrap?.rows[i];
    return r === undefined ? ['', ''] : [f(r), ex(r)];
  };
  const line = (key: string, label: string, i: number, f: (r: BootstrapRow) => string, ex?: (r: BootstrapRow) => string, indent = false) =>
    ({ key, label, ...(indent ? { indent: true } : {}), cells: have.map((g) => cell(g, i, f, ex)[0]), exact: have.map((g) => cell(g, i, f, ex)[1]) });
  const lv = pct(level);
  const rows = first.flatMap((r, i) => [
    line(`b${i}`, r.kind === 'quantity' ? `${r.name} = ${r.formula}` : r.name, i, (x) => n(x.estimate, precision), (x) => exact(x.estimate)),
    line(`b${i}se`, 'Bootstrap std. error', i, (x) => n(x.se, precision), (x) => exact(x.se), true),
    line(`b${i}bias`, 'Bias', i, (x) => n(x.bias, precision), (x) => exact(x.bias), true),
    line(`b${i}perc`, `${lv} percentile CI`, i, (x) => span(x.percentile, precision), (x) => spanExact(x.percentile), true),
    line(`b${i}bca`, `${lv} BCa CI`, i, (x) => (x.bca ? span(x.bca, precision) + (x.bcaExtreme ? ' *' : '') : 'none'), (x) => (x.bca ? spanExact(x.bca) : ''), true),
  ]);
  rows.push({ key: 'used', label: 'Resamples that gave a fit', cells: have.map((g) => `${g.bootstrap?.used} of ${g.bootstrap?.resamples}`), exact: have.map((g) => String(g.bootstrap?.used)) });
  const sheet: Sheet = { corner: 'Bootstrap intervals of the fitted curve', columns: have.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })), rows };
  const total = (have[0].bootstrap as BootstrapResult).resamples;
  const note = [
    `The pairs of points of each series were resampled with replacement ${total} times (a fixed seed, so a run can be repeated) and the curve was refitted to each resample, starting from the estimates of the fit; a resample that gave no fit is left out.`,
    'The percentile interval is read from the sorted estimates. The BCa interval (bias-corrected and accelerated) shifts its ends for the bias of the estimate and for how fast its spread changes, the acceleration worked out from the leave-one-out fits; it is the better of the two for a skewed estimate, and a ratio or a rate constant often is. Both are read between order statistics on the normal scale, as boot::boot.ci does.',
    'The bootstrap does not assume the estimates are normal, but it needs enough points: with few the resamples repeat the same points, and intervals can be too narrow.',
    have.some((g) => g.bootstrap?.rows.some((r) => r.bcaExtreme)) ? '* An end of the BCa interval is the smallest or the largest resample, so it is cut short: use more resamples.' : '',
  ].filter((t) => t !== '').join(' ');
  return [{ label: 'Bootstrap', sheet, note }];
}

/** Why a series has no bootstrap, or no BCa interval of a statistic: one line each. */
export function bootstrapNotes(results: readonly Item[], labels: Labels): Array<{ id: Id; label: string; text: string }> {
  return results.flatMap((g) => {
    const b = g.bootstrap;
    if (b === undefined) return [];
    const label = labels[g.id] ?? g.id;
    if (b.unavailable !== undefined) return [{ id: g.id, label, text: `No bootstrap: ${b.unavailable} (${b.used} of ${b.resamples} resamples gave a fit).` }];
    const why = [...new Set(b.rows.flatMap((r) => (r.bcaUnavailable !== undefined ? [r.bcaUnavailable] : [])))];
    const out = why.map((w) => ({ id: g.id, label, text: `No BCa interval for some statistics: ${w}.` }));
    if (b.failed > 0) out.push({ id: g.id, label, text: `${b.failed} of ${b.resamples} resamples gave no fit and were left out${b.failed > b.resamples / 10 ? '; with this many the intervals may be unreliable' : ''}.` });
    return out;
  });
}
