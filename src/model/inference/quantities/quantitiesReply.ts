import { isObj } from '../../../util/isObj';
import { num, readInterval, readNum, ShapeError, str, type RInterval, type RNum } from '../rReply';

/** Reading the own quantities of a nonlinear result (contract 81, scripts/plumber2.R). */
export interface QuantityResult {
  name: string;
  formula: string;
  value?: RNum;
  se?: RNum;
  interval?: RInterval;
  df?: number;
  unavailable?: string;
}

export function readQuantities(v: unknown, at: string): QuantityResult[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) throw new ShapeError(at);
  return v.map((q, i): QuantityResult => {
    if (!isObj(q)) throw new ShapeError(`${at}[${i}]`);
    const base = { name: str(q.name) ?? '', formula: str(q.formula) ?? '' };
    const why = str(q.unavailable);
    if (why !== undefined) return { ...base, unavailable: why };
    return {
      ...base, value: readNum(q.value, `${at}[${i}].value`),
      ...(q.se !== undefined ? { se: readNum(q.se, `${at}[${i}].se`) } : {}),
      ...(q.interval !== undefined ? { interval: readInterval(q.interval, `${at}[${i}].interval`) } : {}),
      ...(num(q.df) !== undefined ? { df: num(q.df) } : {}),
    };
  });
}
