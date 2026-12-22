import { isObj } from '../../../util/isObj';
import { need, num, readInterval, readNum, ShapeError, str, strings, type RNum } from '../rReply';
import type { Coefficient } from '../regressionReply';
import { normalRobust, type RobustPsi } from './robust';

/** Reading the robust fit of a linear result (contract 53, scripts/plumber2.R). */
interface RobustPoint {
  x: RNum;
  y: RNum;
  fitted: RNum;
  residual: RNum;
  /** The final weight of the iteratively reweighted fit: 1 counts fully, 0 not at all. */
  weight: RNum;
  /** The weight is below 0.5. */
  downweighted: boolean;
}

export interface RobustResult {
  psi?: RobustPsi;
  /** The tuning constant of the psi function (1.345 for Huber, 4.685 for the bisquare). */
  tuning?: number;
  coefficients?: Coefficient[];
  /** The residual scale (the MAD of the residuals, as rlm iterates it). */
  scale?: RNum;
  df?: number;
  converged?: boolean;
  downweighted?: number;
  points?: RobustPoint[];
  warnings?: string[];
  output?: string;
  unavailable?: string;
}

function readCoefficient(c: unknown, at: string): Coefficient {
  if (!isObj(c)) throw new ShapeError(at);
  return { name: need(str(c.name), `${at}.name`), estimate: readNum(c.estimate, `${at}.estimate`), se: readNum(c.se, `${at}.se`), statistic: readNum(c.statistic, `${at}.statistic`), p: readNum(c.p, `${at}.p`), interval: readInterval(c.interval, `${at}.interval`) };
}

function readPoint(p: unknown, at: string): RobustPoint {
  if (!isObj(p)) throw new ShapeError(at);
  return { x: readNum(p.x, `${at}.x`), y: readNum(p.y, `${at}.y`), fitted: readNum(p.fitted, `${at}.fitted`), residual: readNum(p.residual, `${at}.residual`), weight: readNum(p.weight, `${at}.weight`), downweighted: p.downweighted === true };
}

export function readRobust(r: unknown, at: string): RobustResult | undefined {
  if (r === undefined) return undefined;
  if (!isObj(r)) throw new ShapeError(at);
  const why = str(r.unavailable);
  if (why !== undefined) return { unavailable: why };
  return {
    psi: need(normalRobust(r.psi), `${at}.psi`),
    ...(num(r.tuning) !== undefined ? { tuning: num(r.tuning) } : {}),
    coefficients: (Array.isArray(r.coefficients) ? r.coefficients : []).map((c, i) => readCoefficient(c, `${at}.coefficients[${i}]`)),
    scale: readNum(r.scale, `${at}.scale`),
    ...(num(r.df) !== undefined ? { df: num(r.df) } : {}),
    converged: r.converged === true,
    ...(num(r.downweighted) !== undefined ? { downweighted: num(r.downweighted) } : {}),
    points: (Array.isArray(r.points) ? r.points : []).map((p, i) => readPoint(p, `${at}.points[${i}]`)),
    warnings: strings(r.warnings),
    ...(str(r.output) !== undefined ? { output: str(r.output) } : {}),
  };
}
