import type { TestSides, TwoGroupProcedure } from '../types';
import {
  isObj, need, num, readAdjustment, readEffect, readEstimate, readErrors, readNormality, readNum, readP, readProvenance, readStatistic, readStatus, sidesOf, ShapeError, str, strings,
  type NormalityResult, type Provenance, type RAdjustment, type RNum,
} from './rReply';

/** Reading the reply of R to a request of a test of two groups (protocol 1, scripts/plumber2.R), on the readers of rReply.ts. */

/** One of the two groups of a comparison: its ID, its number of values, its description and its Shapiro-Wilk tests when asked for. */
interface GroupSide {
  id: string;
  n: number;
  describe: { mean: RNum; sd: RNum; median: RNum };
  normality?: NormalityResult;
  lognormality?: NormalityResult;
}

export interface ComparisonResult {
  /** The ID of the comparison, as the browser sent it. */
  id: string;
  a: GroupSide;
  b: GroupSide;
  /** Paired Wilcoxon: the differences equal to 0 and what the test did with them (ranked, or left out). */
  zeros?: number;
  zerosHandling?: string;
  /** Why there is no test result for this comparison (then only the two groups are there). */
  unavailable?: string;
  method?: string;
  statistic?: ReturnType<typeof readStatistic>;
  p?: ReturnType<typeof readP>;
  estimate?: ReturnType<typeof readEstimate>;
  effect?: ReturnType<typeof readEffect>;
  /** The t test of independent groups: which test was used (the variances taken as equal or not), and Levene's test of them. */
  variances?: 'welch' | 'student';
  levene?: { statistic?: RNum; df: RNum[]; p?: RNum; unavailable?: string };
  /** Paired: the Shapiro-Wilk test of the differences (A - B), when asked for. */
  differences?: { normality?: NormalityResult };
  warnings: string[];
  /** R's printed output, word for word. */
  output: string;
}

export interface TwoGroupReply {
  status: 'ok' | 'partial' | 'failed';
  procedure: TwoGroupProcedure;
  options: { sides: TestSides; level: number; adjust: 'none' | 'holm'; normality: boolean; paired: boolean; variances: 'welch' | 'student' | 'levene'; hedges: boolean };
  results: ComparisonResult[];
  adjustment: RAdjustment | null;
  errors: Array<{ code: string; message: string }>;
  provenance: Provenance;
}

function readSide(s: unknown, at: string): GroupSide {
  if (!isObj(s)) throw new ShapeError(at);
  const d = isObj(s.describe) ? s.describe : {};
  const out: GroupSide = {
    id: need(str(s.id), `${at}.id`),
    n: need(num(s.n), `${at}.n`),
    describe: { mean: readNum(d.mean ?? { special: 'NA' }), sd: readNum(d.sd ?? { special: 'NA' }), median: readNum(d.median ?? { special: 'NA' }) },
  };
  if (isObj(s.normality)) out.normality = readNormality(s.normality, `${at}.normality`);
  if (isObj(s.lognormality)) out.lognormality = readNormality(s.lognormality, `${at}.lognormality`);
  return out;
}

function readComparison(g: unknown, i: number): ComparisonResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: ComparisonResult = {
    id: need(str(g.id), `${at}.id`),
    a: readSide(g.a, `${at}.a`),
    b: readSide(g.b, `${at}.b`),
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
  if (g.variances === 'welch' || g.variances === 'student') out.variances = g.variances;
  if (isObj(g.levene)) {
    out.levene = typeof g.levene.unavailable === 'string' ? { df: [], unavailable: g.levene.unavailable } : { statistic: readNum(g.levene.statistic, `${at}.levene.statistic`), df: (Array.isArray(g.levene.df) ? g.levene.df : []).map((x) => readNum(x, `${at}.levene.df`)), p: readNum(g.levene.p, `${at}.levene.p`) };
  }
  if (isObj(g.differences) && isObj(g.differences.normality)) out.differences = { normality: readNormality(g.differences.normality, `${at}.differences.normality`) };
  return out;
}

const PROCEDURES: readonly TwoGroupProcedure[] = ['two_sample_t', 'two_sample_wilcoxon'];

/** The reply as typed values, or what about its shape this version cannot read. */
export function readTwoGroupReply(reply: unknown): { ok: true; reply: TwoGroupReply } | { ok: false; error: string } {
  try {
    if (!isObj(reply)) throw new ShapeError('the reply');
    const o = isObj(reply.options) ? reply.options : {};
    return {
      ok: true,
      reply: {
        status: readStatus(reply),
        procedure: need(PROCEDURES.find((x) => x === reply.procedure), 'procedure'),
        options: {
          sides: sidesOf(o.sides, 'options.sides'),
          level: need(num(o.level), 'options.level'),
          adjust: o.adjust === 'holm' ? 'holm' : 'none',
          normality: o.normality === true,
          paired: o.paired === true,
          variances: o.variances === 'student' || o.variances === 'levene' ? o.variances : 'welch',
          hedges: o.hedges === true,
        },
        results: (Array.isArray(reply.results) ? reply.results : []).map(readComparison),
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
