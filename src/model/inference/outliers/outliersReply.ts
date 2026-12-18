import { isObj } from '../../../util/isObj';
import type { OutlierMethod } from '../../types';
import { need, num, readDescribed, readNum, readTestReply, ShapeError, str, strings, type Described, type RNum } from '../rReply';

/** Reading the reply of R to the outliers of the columns of a table (protocol 1, procedure "outliers", scripts/plumber2.R), on the readers of rReply.ts. */

/** One step of Grubbs' test: the values left, the one farthest from their mean (its position in the values sent), G, the critical G and the p-value. */
interface GrubbsStep {
  n: number;
  position: number;
  value: RNum;
  mean: RNum;
  sd: RNum;
  G: RNum;
  critical: RNum;
  p: RNum;
  outlier: boolean;
}

export interface OutliersResult extends Described {
  /** The outliers, by their position in the values sent (from 0), in the order of the column. */
  outliers: Array<{ position: number; value: RNum }>;
  /** The values without the outliers. */
  kept?: { n: number; describe: { mean: RNum; sd: RNum; median: RNum } };
  /** Grubbs' test: each step. */
  steps?: GrubbsStep[];
  /** ROUT: the robust centre, the robust SD of the residuals (RSDR) and how many of the farthest values were tested. */
  robust?: { centre: RNum; rsdr: RNum; tested: number };
  unavailable?: string;
  warnings: string[];
  output: string;
}

export type OutliersOptions = { level: number; method: OutlierMethod; alpha?: number; q?: number; iterate?: boolean };

function readStep(v: unknown, at: string): GrubbsStep {
  if (!isObj(v)) throw new ShapeError(at);
  return {
    n: need(num(v.n), `${at}.n`),
    position: need(num(v.position), `${at}.position`),
    value: readNum(v.value, `${at}.value`),
    mean: readNum(v.mean, `${at}.mean`),
    sd: readNum(v.sd, `${at}.sd`),
    G: readNum(v.G, `${at}.G`),
    critical: readNum(v.critical, `${at}.critical`),
    p: readNum(v.p, `${at}.p`),
    outlier: v.outlier === true,
  };
}

function readResult(g: unknown, i: number): OutliersResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: OutliersResult = {
    ...readDescribed(g, at),
    outliers: (Array.isArray(g.outliers) ? g.outliers : []).map((o, k) => {
      if (!isObj(o)) throw new ShapeError(`${at}.outliers[${k}]`);
      return { position: need(num(o.position), `${at}.outliers[${k}].position`), value: readNum(o.value, `${at}.outliers[${k}].value`) };
    }),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  if (isObj(g.kept)) {
    const d = isObj(g.kept.describe) ? g.kept.describe : {};
    const na = (v: unknown) => readNum(v ?? { special: 'NA' });
    out.kept = { n: need(num(g.kept.n), `${at}.kept.n`), describe: { mean: na(d.mean), sd: na(d.sd), median: na(d.median) } };
  }
  if (Array.isArray(g.steps)) out.steps = g.steps.map((s, k) => readStep(s, `${at}.steps[${k}]`));
  if (isObj(g.robust)) out.robust = { centre: readNum(g.robust.centre, `${at}.robust.centre`), rsdr: readNum(g.robust.rsdr, `${at}.robust.rsdr`), tested: need(num(g.robust.tested), `${at}.robust.tested`) };
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readOutliersReply = (reply: unknown) =>
  readTestReply(
    reply,
    ['outliers'] as const,
    (o): OutliersOptions => ({
      level: need(num(o.level), 'options.level'),
      method: need((['grubbs', 'rout'] as const).find((m) => m === o.method), 'options.method'),
      ...(num(o.alpha) === undefined ? {} : { alpha: num(o.alpha) }),
      ...(num(o.q) === undefined ? {} : { q: num(o.q) }),
      ...(typeof o.iterate === 'boolean' ? { iterate: o.iterate } : {}),
    }),
    readResult,
  );
export type OutliersReply = Extract<ReturnType<typeof readOutliersReply>, { ok: true }>['reply'];
