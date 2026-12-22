import { isObj } from '../../../util/isObj';
import { need, readInterval, readNum, ShapeError, str, type RInterval, type RNum } from '../rReply';

/** Reading the Y at chosen X of a nonlinear result (contract 52, scripts/plumber2.R). */
interface PredictedValue {
  x: RNum;
  y?: RNum;
  se?: RNum;
  /** The confidence interval of the fitted Y (the mean curve). */
  interval?: RInterval;
  /** The interval of a new measurement at this X. */
  predictionInterval?: RInterval;
  /** X is beyond the X of the data. */
  outside?: boolean;
  unavailable?: string;
}

export interface PredictedResult {
  values: PredictedValue[];
  df?: number;
  xScale?: 'conc' | 'log10';
}

function readValue(v: unknown, at: string): PredictedValue {
  if (!isObj(v)) throw new ShapeError(at);
  const out: PredictedValue = { x: readNum(v.x, `${at}.x`) };
  const why = str(v.unavailable);
  if (why !== undefined) return { ...out, unavailable: why };
  out.y = readNum(v.y, `${at}.y`);
  if (v.se !== undefined) out.se = readNum(v.se, `${at}.se`);
  for (const k of ['interval', 'predictionInterval'] as const) if (v[k] !== undefined) out[k] = readInterval(v[k], `${at}.${k}`);
  if (v.outside === true) out.outside = true;
  return out;
}

export function readPredicted(p: unknown, at: string): PredictedResult | undefined {
  if (p === undefined) return undefined;
  if (!isObj(p)) throw new ShapeError(at);
  const out: PredictedResult = { values: (Array.isArray(p.values) ? p.values : []).map((v, i) => readValue(v, `${at}.values[${i}]`)) };
  if (typeof p.df === 'number') out.df = p.df;
  if (p.xScale === 'conc' || p.xScale === 'log10') out.xScale = p.xScale;
  need(out.values, `${at}.values`);
  return out;
}
