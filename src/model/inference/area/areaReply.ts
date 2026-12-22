import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, ShapeError, str, type RInterval, type RNum } from '../rReply';

/** Reading the area under the fitted curve of a nonlinear result (contract 51, scripts/plumber2.R). */
export interface AreaResult {
  from?: number;
  to?: number;
  value?: RNum;
  se?: RNum;
  interval?: RInterval;
  df?: number;
  xScale?: 'conc' | 'log10';
  /** The range reaches beyond the X of the data: the area there is extrapolated. */
  outside?: boolean;
  unavailable?: string;
}

export function readArea(a: unknown, at: string): AreaResult | undefined {
  if (a === undefined) return undefined;
  if (!isObj(a)) throw new ShapeError(at);
  const why = str(a.unavailable);
  if (why !== undefined) return { unavailable: why };
  const out: AreaResult = { from: need(num(a.from), `${at}.from`), to: need(num(a.to), `${at}.to`), value: readNum(a.value, `${at}.value`) };
  if (a.se !== undefined) out.se = readNum(a.se, `${at}.se`);
  if (a.interval !== undefined) out.interval = readInterval(a.interval, `${at}.interval`);
  if (typeof a.df === 'number') out.df = a.df;
  if (a.xScale === 'conc' || a.xScale === 'log10') out.xScale = a.xScale;
  if (a.outside === true) out.outside = true;
  return out;
}
