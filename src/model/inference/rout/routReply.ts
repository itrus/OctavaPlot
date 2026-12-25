import { isObj } from '../../../util/isObj';
import { need, num, readNum, ShapeError, str, type RNum } from '../rReply';

/** Reading what ROUT removed from a series before its fit (contract 95, scripts/plumber2.R). */
export interface RoutResult {
  /** Q, in percent. */
  q: number;
  /** The robust SD of the residuals of the robust fit. */
  rsdr?: RNum;
  converged?: boolean;
  /** The points left out of the fit; `position` counts the values sent. */
  removed: Array<{ position: number; x: RNum; y: RNum }>;
  /** Why ROUT was not done; every point is then fitted. */
  unavailable?: string;
}

/** The weights of a robust fit (contract 95, options.irls). */
export interface IrlsFit {
  rsdr: RNum;
  converged: boolean;
  /** The steps taken; absent from a server before 25 December 2026. */
  iterations?: number;
  points: Array<{ position: number; x: RNum; y: RNum; fitted: RNum; residual: RNum; weight: RNum }>;
}

export function readIrls(v: unknown, at: string): IrlsFit | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw new ShapeError(at);
  return {
    rsdr: readNum(v.rsdr, `${at}.rsdr`),
    converged: v.converged === true,
    ...(num(v.iterations) !== undefined ? { iterations: num(v.iterations) as number } : {}),
    points: (Array.isArray(v.points) ? v.points : []).map((p, i) => {
      const here = `${at}.points[${i}]`;
      if (!isObj(p)) throw new ShapeError(here);
      return { position: need(num(p.position), `${here}.position`), x: readNum(p.x, `${here}.x`), y: readNum(p.y, `${here}.y`), fitted: readNum(p.fitted, `${here}.fitted`), residual: readNum(p.residual, `${here}.residual`), weight: readNum(p.weight, `${here}.weight`) };
    }),
  };
}

export function readRout(r: unknown, at: string): RoutResult | undefined {
  if (r === undefined) return undefined;
  if (!isObj(r)) throw new ShapeError(at);
  const q = need(num(r.q), `${at}.q`);
  const why = str(r.unavailable);
  if (why !== undefined) return { q, unavailable: why, removed: [] };
  return {
    q,
    rsdr: readNum(r.rsdr, `${at}.rsdr`),
    converged: r.converged === true,
    removed: (Array.isArray(r.removed) ? r.removed : []).map((p, i) => {
      if (!isObj(p)) throw new ShapeError(`${at}.removed[${i}]`);
      return { position: need(num(p.position), `${at}.removed[${i}].position`), x: readNum(p.x, `${at}.removed[${i}].x`), y: readNum(p.y, `${at}.removed[${i}].y`) };
    }),
  };
}
