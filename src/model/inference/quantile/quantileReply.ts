import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';

/** Reading the quantile regression of a linear result (contract 54, scripts/plumber2.R). */
interface QuantileCoefficient {
  name: string;
  estimate: RNum;
  /** The Hendricks-Koenker (nid) standard error, and the t statistic and P from it (t on n - p df). */
  se: RNum;
  statistic: RNum;
  p: RNum;
  /** By the inversion of the rank test, or by nid when `intervalMethod` says so; an end may be infinite. */
  interval: RInterval;
}

interface QuantileLine {
  tau: number;
  coefficients?: QuantileCoefficient[];
  /** The value of the objective the fit minimised (the sum of the check function of the residuals). */
  objective?: RNum;
  intervalMethod?: 'rank' | 'nid';
  warnings?: string[];
  unavailable?: string;
}

export interface QuantileResult {
  lines?: QuantileLine[];
  df?: number;
  points?: { x: number[]; y: number[] };
  unavailable?: string;
}

function readCoefficient(c: unknown, at: string): QuantileCoefficient {
  if (!isObj(c)) throw new ShapeError(at);
  return { name: need(str(c.name), `${at}.name`), estimate: readNum(c.estimate, `${at}.estimate`), se: readNum(c.se, `${at}.se`), statistic: readNum(c.statistic, `${at}.statistic`), p: readNum(c.p, `${at}.p`), interval: readInterval(c.interval, `${at}.interval`) };
}

function readLine(l: unknown, at: string): QuantileLine {
  if (!isObj(l)) throw new ShapeError(at);
  const out: QuantileLine = { tau: need(num(l.tau), `${at}.tau`) };
  const why = str(l.unavailable);
  if (why !== undefined) return { ...out, unavailable: why };
  out.coefficients = (Array.isArray(l.coefficients) ? l.coefficients : []).map((c, i) => readCoefficient(c, `${at}.coefficients[${i}]`));
  if (l.objective !== undefined) out.objective = readNum(l.objective, `${at}.objective`);
  if (l.intervalMethod === 'rank' || l.intervalMethod === 'nid') out.intervalMethod = l.intervalMethod;
  out.warnings = strings(l.warnings);
  return out;
}

const finite = (v: unknown): number[] => (Array.isArray(v) ? v.map((q) => (typeof q === 'number' ? q : NaN)) : []);

export function readQuantile(q: unknown, at: string): QuantileResult | undefined {
  if (q === undefined) return undefined;
  if (!isObj(q)) throw new ShapeError(at);
  const why = str(q.unavailable);
  if (why !== undefined) return { unavailable: why };
  const out: QuantileResult = { lines: (Array.isArray(q.rows) ? q.rows : []).map((l, i) => readLine(l, `${at}.rows[${i}]`)) };
  if (typeof q.df === 'number') out.df = q.df;
  if (isObj(q.points)) out.points = { x: finite(q.points.x), y: finite(q.points.y) };
  return out;
}
