import type { RepeatedPostHoc, RepeatedProcedure } from '../../types';
import { readTestPart, type ComparisonTestResult, type Part } from '../contingency/contingencyReply';
import { readPairs, type PairResult } from '../pvalues/pairwise';
import { need, num, readNum, readTestReply, ShapeError, str, strings, type RNum, type TestReply } from '../rReply';
import { isObj } from '../../../util/isObj';

/** Reading the reply of R to a repeated-measures request (protocol 1, scripts/plumber2.R), on the readers of rReply.ts and contingencyReply.ts. */

export interface RepeatedGroup {
  id: string;
  n: number;
  mean: RNum;
  sd: RNum;
  median: RNum;
  /** The mean rank of the condition within the subjects (the Friedman test). */
  meanRank?: RNum;
  /** The mixed-effects model's mean of the condition, with its Kenward-Roger standard error, degrees of freedom and interval. */
  modelMean?: { value: RNum; se: RNum; df: RNum; interval: [RNum, RNum] };
}

/** The effect sizes: the generalized and partial eta squared of the ANOVA, or Kendall's W of the Friedman test. */
interface RepeatedEffect {
  generalizedEtaSquared?: RNum;
  partialEtaSquared?: RNum;
  kendallW?: RNum;
}

/** A sphericity correction: the epsilon, the corrected degrees of freedom and the p-value. */
interface RepeatedCorrection {
  epsilon: RNum;
  df: [RNum, RNum];
  p: RNum;
}

export interface RepeatedResult {
  id: string;
  /** The subjects. */
  n: number;
  groups: RepeatedGroup[];
  test: Part<ComparisonTestResult>;
  effect?: RepeatedEffect;
  /** Mauchly's test of sphericity (three or more conditions). */
  sphericity?: Part<{ name: string; W: RNum; p: RNum }>;
  greenhouseGeisser?: Part<RepeatedCorrection>;
  huynhFeldt?: Part<RepeatedCorrection>;
  /** The mixed-effects model: the values used, the gaps of the subjects, and the SDs between and within subjects (singular: the first estimated as 0). */
  values?: number;
  missing?: number;
  model?: { sdSubjects: RNum; sdResidual: RNum; singular: boolean };
  /** Three or more conditions, post-test "pairwise": every pair of conditions, with a Holm adjustment. */
  pairwise?: PairResult[];
  warnings: string[];
  output: string;
}

export type RepeatedReply = TestReply<RepeatedProcedure, { level: number; postHoc: RepeatedPostHoc }, RepeatedResult>;

function readGroup(g: unknown, at: string): RepeatedGroup {
  if (!isObj(g)) throw new ShapeError(at);
  return {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    mean: readNum(g.mean, `${at}.mean`),
    sd: readNum(g.sd, `${at}.sd`),
    median: readNum(g.median, `${at}.median`),
    ...(g.meanRank === undefined ? {} : { meanRank: readNum(g.meanRank, `${at}.meanRank`) }),
    ...(isObj(g.modelMean) && Array.isArray(g.modelMean.interval)
      ? { modelMean: { value: readNum(g.modelMean.value, `${at}.modelMean.value`), se: readNum(g.modelMean.se, `${at}.modelMean.se`), df: readNum(g.modelMean.df, `${at}.modelMean.df`), interval: [readNum(g.modelMean.interval[0], `${at}.modelMean.interval`), readNum(g.modelMean.interval[1], `${at}.modelMean.interval`)] as [RNum, RNum] } }
      : {}),
  };
}

function readEffect(v: unknown, at: string): RepeatedEffect | undefined {
  if (!isObj(v)) return undefined;
  return {
    ...(v.generalizedEtaSquared === undefined ? {} : { generalizedEtaSquared: readNum(v.generalizedEtaSquared, `${at}.generalizedEtaSquared`) }),
    ...(v.partialEtaSquared === undefined ? {} : { partialEtaSquared: readNum(v.partialEtaSquared, `${at}.partialEtaSquared`) }),
    ...(v.kendallW === undefined ? {} : { kendallW: readNum(v.kendallW, `${at}.kendallW`) }),
  };
}

function readCorrection(v: unknown, at: string): Part<RepeatedCorrection> | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  const df = Array.isArray(v.df) ? v.df : [];
  return { epsilon: readNum(v.epsilon, `${at}.epsilon`), df: [readNum(df[0], `${at}.df`), readNum(df[1], `${at}.df`)], p: readNum(v.p, `${at}.p`) };
}

function readSphericity(v: unknown, at: string): RepeatedResult['sphericity'] {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  return { name: str(v.name) ?? '', W: readNum(v.W, `${at}.W`), p: readNum(v.p, `${at}.p`) };
}

function readRepeated(g: unknown, i: number): RepeatedResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const effect = readEffect(g.effect, `${at}.effect`);
  const sphericity = readSphericity(g.sphericity, `${at}.sphericity`);
  const gg = readCorrection(g.greenhouseGeisser, `${at}.greenhouseGeisser`);
  const hf = readCorrection(g.huynhFeldt, `${at}.huynhFeldt`);
  return {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    groups: (Array.isArray(g.groups) ? g.groups : []).map((x, k) => readGroup(x, `${at}.groups[${k}]`)),
    test: readTestPart(g.test, `${at}.test`),
    ...(effect ? { effect } : {}),
    ...(sphericity ? { sphericity } : {}),
    ...(gg ? { greenhouseGeisser: gg } : {}),
    ...(hf ? { huynhFeldt: hf } : {}),
    ...(g.pairwise === undefined ? {} : { pairwise: readPairs(g.pairwise, `${at}.pairwise`) }),
    ...(num(g.values) === undefined ? {} : { values: num(g.values) as number }),
    ...(num(g.missing) === undefined ? {} : { missing: num(g.missing) as number }),
    ...(isObj(g.model) ? { model: { sdSubjects: readNum(g.model.sdSubjects, `${at}.model.sdSubjects`), sdResidual: readNum(g.model.sdResidual, `${at}.model.sdResidual`), singular: g.model.singular === true } } : {}),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
}

const POST_HOCS: readonly RepeatedPostHoc[] = ['pairwise', 'none'];

/** The reply to a repeated-measures request as typed values, or what about its shape this version cannot read. */
export const readRepeatedReply = (reply: unknown) =>
  readTestReply(reply, ['rm_anova', 'friedman', 'rm_mixed'] as const, (o): RepeatedReply['options'] => ({ level: need(num(o.level), 'options.level'), postHoc: need(POST_HOCS.find((p) => p === o.postHoc), 'options.postHoc') }), readRepeated);
