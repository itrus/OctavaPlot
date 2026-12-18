import type { Sheet } from '../../project/resultSheet';
import type { LogRankInput } from './logrank';
import { fmt, PRECISION_DEFAULT } from '../report';

/**
 * The number-at-risk table of a survival table: for each group, at regular times, the subjects still followed (time at or after the moment: not yet
 * had the event or been censored), and the events and censorings so far. Counted from the table's own times, in the browser (no R needed).
 */

const MAX_COLUMNS = 40;

/** A round step (1, 2, 2.5, 5 times a power of ten) that gives about `target` columns up to `longest`. */
export function riskStepFor(longest: number, target = 8): number {
  if (!(longest > 0)) return 1;
  const raw = longest / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
}

/** The times of the table: 0, step, 2 step … up to the longest time (a step that would give too many columns is made larger). */
function riskTimes(input: Pick<LogRankInput, 'groups'>, step?: number): { times: number[]; step: number } {
  const longest = Math.max(0, ...input.groups.flatMap((g) => g.times));
  let s = step !== undefined && step > 0 ? step : riskStepFor(longest);
  if (longest / s > MAX_COLUMNS - 1) s = riskStepFor(longest, MAX_COLUMNS - 1);
  const times: number[] = [];
  for (let k = 0; k * s <= longest + s * 1e-9; k += 1) times.push(Math.round(k * s * 1e9) / 1e9);
  return { times, step: s };
}

export function atRiskSheet(input: LogRankInput, step?: number, precision = PRECISION_DEFAULT): Sheet {
  if (input.refusal || input.groups.length === 0) return { corner: 'Number at risk', columns: [], rows: [] };
  const { times } = riskTimes(input, step);
  const columns = times.map((t, k) => ({ id: `t${k}`, label: fmt(t, precision) }));
  const rows: Sheet['rows'] = [];
  input.groups.forEach((g, i) => {
    if (i > 0) rows.push({ key: `gap${i}`, label: '', cells: times.map(() => ''), blank: true });
    const at = (f: (time: number, event: number) => boolean) => g.times.reduce((c, x, k) => c + (f(x, g.events[k]) ? 1 : 0), 0);
    rows.push({ key: `risk${i}`, label: `${g.label}: at risk`, cells: times.map((t) => String(at((x) => x >= t))) });
    rows.push({ key: `ev${i}`, label: `${g.label}: events so far`, indent: true, cells: times.map((t) => String(at((x, e) => x < t && e === 1))) });
    rows.push({ key: `ce${i}`, label: `${g.label}: censored so far`, indent: true, cells: times.map((t) => String(at((x, e) => x < t && e === 0))) });
  });
  return { corner: 'Time', columns, rows };
}
