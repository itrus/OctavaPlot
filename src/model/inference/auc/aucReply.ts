import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';

/** Reading the reply of R to the area under the curve (protocol 1, procedure "auc", scripts/plumber2.R), on the readers of rReply.ts. */

interface Point {
  x: RNum;
  y: RNum;
}

export interface AucResult {
  id: string;
  /** The values used, and the distinct X they are at (the points of the curve). */
  n: number;
  points: number;
  /** The net area (above the baseline minus below it), the area above and the area below (negative). */
  area?: RNum;
  above?: RNum;
  below?: RNum;
  /** The standard error of the area, its degrees of freedom (Satterthwaite) and interval: NA with the reason when an X has a single value. */
  se?: RNum;
  df?: RNum;
  interval?: RInterval;
  highest?: Point;
  lowest?: Point;
  from?: RNum;
  to?: RNum;
  unavailable?: string;
  unavailableCode?: 'too_few_points' | 'error';
  warnings: string[];
  output: string;
}

const readPoint = (v: unknown, at: string): Point => {
  if (!isObj(v)) throw new ShapeError(at);
  return { x: readNum(v.x, `${at}.x`), y: readNum(v.y, `${at}.y`) };
};

function readResult(g: unknown, i: number): AucResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: AucResult = {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    points: num(g.points) ?? 0,
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  for (const k of ['area', 'above', 'below', 'se', 'df', 'from', 'to'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (g.interval !== undefined) out.interval = readInterval(g.interval, `${at}.interval`);
  if (g.highest !== undefined) out.highest = readPoint(g.highest, `${at}.highest`);
  if (g.lowest !== undefined) out.lowest = readPoint(g.lowest, `${at}.lowest`);
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_points', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readAucReply = (reply: unknown) =>
  readTestReply(reply, ['auc'] as const, (o): { level: number; baseline: number } => ({ level: need(num(o.level), 'options.level'), baseline: need(num(o.baseline), 'options.baseline') }), readResult);
export type AucReply = Extract<ReturnType<typeof readAucReply>, { ok: true }>['reply'];
