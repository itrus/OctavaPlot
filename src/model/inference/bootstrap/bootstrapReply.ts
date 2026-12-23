import { isObj } from '../../../util/isObj';
import { num, readInterval, readNum, ShapeError, str, type RInterval, type RNum } from '../rReply';

/** Reading the bootstrap of a nonlinear result (contract 82, scripts/plumber2.R). */
export interface BootstrapRow {
  name: string;
  kind: 'parameter' | 'quantity';
  formula?: string;
  estimate: RNum;
  bias: RNum;
  se: RNum;
  percentile: RInterval;
  bca?: RInterval;
  bcaUnavailable?: string;
  /** An end of the BCa interval is the smallest or the largest resample: the interval is cut short and the number of resamples too small for it. */
  bcaExtreme?: boolean;
}

export interface BootstrapResult {
  resamples: number;
  used: number;
  failed: number;
  seed?: number;
  jackknife?: boolean;
  rows: BootstrapRow[];
  unavailable?: string;
}

export function readBootstrap(v: unknown, at: string): BootstrapResult | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw new ShapeError(at);
  const head = { resamples: num(v.resamples) ?? 0, used: num(v.used) ?? 0, failed: num(v.failed) ?? 0, ...(num(v.seed) !== undefined ? { seed: num(v.seed) } : {}) };
  const why = str(v.unavailable);
  if (why !== undefined) return { ...head, rows: [], unavailable: why };
  if (!Array.isArray(v.rows)) throw new ShapeError(`${at}.rows`);
  const rows = v.rows.map((r, i): BootstrapRow => {
    const p = `${at}.rows[${i}]`;
    if (!isObj(r)) throw new ShapeError(p);
    const kind = r.kind === 'quantity' ? 'quantity' : 'parameter';
    return {
      name: str(r.name) ?? '', kind, ...(str(r.formula) !== undefined ? { formula: str(r.formula) } : {}),
      estimate: readNum(r.estimate, `${p}.estimate`), bias: readNum(r.bias, `${p}.bias`), se: readNum(r.se, `${p}.se`), percentile: readInterval(r.percentile, `${p}.percentile`),
      ...(r.bca !== undefined ? { bca: readInterval(r.bca, `${p}.bca`) } : {}),
      ...(str(r.bcaUnavailable) !== undefined ? { bcaUnavailable: str(r.bcaUnavailable) } : {}),
      ...(r.bcaExtreme === true ? { bcaExtreme: true } : {}),
    };
  });
  return { ...head, jackknife: v.jackknife === true, rows };
}
