import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, ShapeError, str, type RInterval, type RNum } from '../rReply';

/** Reading the unknowns of a fitted result (contract 49, scripts/plumber2.R): the X each measured Y gives on the curve. */

interface UnknownValue {
  /** The measured Y. */
  y: number;
  /** Where Y lies: within the range of the curve over the X of the standards, or below or above it (no X is given then). */
  status: 'within' | 'below' | 'above';
  x?: RNum;
  /** The standard error of X (a nonlinear curve; the interval of a line has none). */
  se?: RNum;
  interval?: RInterval;
  /** The line is too flat for an interval. */
  flat?: boolean;
  /** On a log10 X: the concentration 10^X and its interval. */
  concentration?: RNum;
  concentrationInterval?: RInterval;
}

export interface UnknownsResult {
  values?: UnknownValue[];
  df?: number;
  xScale?: 'conc' | 'log10';
  /** Why there are none (a polynomial, a power of Y, weights, a curve that is not monotone, ...). */
  unavailable?: string;
}

function readValue(v: unknown, at: string): UnknownValue {
  if (!isObj(v)) throw new ShapeError(at);
  const status = v.status === 'below' || v.status === 'above' ? v.status : 'within';
  const out: UnknownValue = { y: need(num(v.y), `${at}.y`), status };
  for (const k of ['x', 'se', 'concentration'] as const) if (v[k] !== undefined) out[k] = readNum(v[k], `${at}.${k}`);
  for (const k of ['interval', 'concentrationInterval'] as const) if (v[k] !== undefined) out[k] = readInterval(v[k], `${at}.${k}`);
  if (v.flat === true) out.flat = true;
  return out;
}

export function readUnknowns(u: unknown, at: string): UnknownsResult | undefined {
  if (u === undefined) return undefined;
  if (!isObj(u)) throw new ShapeError(at);
  const out: UnknownsResult = {};
  if (Array.isArray(u.values)) out.values = u.values.map((v, i) => readValue(v, `${at}.values[${i}]`));
  if (typeof u.df === 'number') out.df = u.df;
  if (u.xScale === 'conc' || u.xScale === 'log10') out.xScale = u.xScale;
  const why = str(u.unavailable);
  if (why !== undefined) out.unavailable = why;
  return out;
}
