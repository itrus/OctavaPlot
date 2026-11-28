import type { OneSampleProcedure, TestSides } from '../types';
import {
  isObj, need, num, readAdjustment, readEffect, readEstimate, readErrors, readNormality, readNum, readP, readProvenance, readStatistic, readStatus, sidesOf, ShapeError, str, strings,
  type NormalityResult, type Provenance, type RAdjustment, type RNum,
} from './rReply';

/** Reading the reply of R to a one-sample request (protocol 1, scripts/plumber2.R), on the readers of rReply.ts. */

export interface GroupResult {
  id: string;
  n: number;
  /** Wilcoxon: the values equal to the test value, and what the test did with them (ranked, or left out). */
  zeros?: number;
  zerosHandling?: string;
  describe: { mean: RNum; sd: RNum; median: RNum };
  /** Why there is no test result for this group (then only `describe` and `normality` are there). */
  unavailable?: string;
  method?: string;
  statistic?: ReturnType<typeof readStatistic>;
  p?: ReturnType<typeof readP>;
  estimate?: ReturnType<typeof readEstimate>;
  effect?: ReturnType<typeof readEffect>;
  /** Shapiro-Wilk of the values, and of their logarithms (lognormality); present when the option normality was on. */
  normality?: NormalityResult;
  lognormality?: NormalityResult;
  warnings: string[];
  /** R's printed output, word for word. */
  output: string;
}

export interface OneSampleReply {
  status: 'ok' | 'partial' | 'failed';
  procedure: OneSampleProcedure;
  options: { mu: number; sides: TestSides; level: number; adjust: 'none' | 'holm'; normality: boolean };
  results: GroupResult[];
  adjustment: RAdjustment | null;
  errors: Array<{ code: string; message: string }>;
  provenance: Provenance;
}

function readGroup(g: unknown, i: number): GroupResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const d = isObj(g.describe) ? g.describe : {};
  const out: GroupResult = {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    describe: { mean: readNum(d.mean ?? { special: 'NA' }), sd: readNum(d.sd ?? { special: 'NA' }), median: readNum(d.median ?? { special: 'NA' }) },
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
  if (typeof g.zeros === 'number') out.zeros = g.zeros;
  if (typeof g.zerosHandling === 'string') out.zerosHandling = g.zerosHandling;
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  if (typeof g.method === 'string') out.method = g.method;
  if (isObj(g.statistic)) out.statistic = readStatistic(g.statistic, `${at}.statistic`);
  if (isObj(g.p)) out.p = readP(g.p, `${at}.p`);
  if (isObj(g.estimate)) out.estimate = readEstimate(g.estimate, `${at}.estimate`);
  if (isObj(g.effect)) out.effect = readEffect(g.effect, `${at}.effect`);
  if (isObj(g.normality)) out.normality = readNormality(g.normality, `${at}.normality`);
  if (isObj(g.lognormality)) out.lognormality = readNormality(g.lognormality, `${at}.lognormality`);
  return out;
}

const PROCEDURES: readonly OneSampleProcedure[] = ['one_sample_t', 'wilcoxon_signed_rank'];

/** The reply as typed values, or what about its shape this version cannot read. */
export function readOneSampleReply(reply: unknown): { ok: true; reply: OneSampleReply } | { ok: false; error: string } {
  try {
    if (!isObj(reply)) throw new ShapeError('the reply');
    const o = isObj(reply.options) ? reply.options : {};
    return {
      ok: true,
      reply: {
        status: readStatus(reply),
        procedure: need(PROCEDURES.find((x) => x === reply.procedure), 'procedure'),
        options: {
          mu: need(num(o.mu), 'options.mu'),
          sides: sidesOf(o.sides, 'options.sides'),
          level: need(num(o.level), 'options.level'),
          adjust: o.adjust === 'holm' ? 'holm' : 'none',
          normality: o.normality === true,
        },
        results: (Array.isArray(reply.results) ? reply.results : []).map(readGroup),
        adjustment: readAdjustment(reply.adjustment),
        errors: readErrors(reply.errors),
        provenance: readProvenance(reply.provenance),
      },
    };
  } catch (e) {
    if (e instanceof ShapeError) return { ok: false, error: `This version cannot read ${e.message} of the reply.` };
    throw e;
  }
}
