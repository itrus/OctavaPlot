import { need, num, readInterval, readNum, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';
import { isObj } from '../../../util/isObj';

/** Reading the estimation part of the reply of R to a test of two groups or of three or more groups (protocol 1, scripts/plumber2.R), on the readers of rReply.ts. */

interface Side {
  id: string;
  n: number;
  mean: RNum;
  sd: RNum;
}

/** One comparison: a group against the control, with the difference of means and its bootstrap interval, or why there is none. */
export interface EstimationResult {
  /** "control~group". */
  id: string;
  control: Side;
  group: Side;
  /** Paired values: the difference is the mean of the differences of the pairs, and the plot joins each pair by a line. */
  paired?: boolean;
  unavailable?: string;
  difference?: { value: RNum; interval: RInterval; level: number; method: string };
  bootstrap?: { resamples: number; seed: number; bias: RNum; acceleration: RNum; mean: RNum; sd: RNum; density: { x: number[]; y: number[] } };
  warnings: string[];
  output: string;
}

function readSide(v: unknown, at: string): Side {
  if (!isObj(v)) throw new ShapeError(at);
  return { id: need(str(v.id), `${at}.id`), n: need(num(v.n), `${at}.n`), mean: readNum(v.mean, `${at}.mean`), sd: readNum(v.sd, `${at}.sd`) };
}

const numbers = (v: unknown, at: string): number[] => {
  if (!Array.isArray(v)) throw new ShapeError(at);
  return v.map((x) => need(num(x), at));
};

/** One comparison with the control as R sent it (`at` names the place for a message). */
export function readEstimationEntry(g: unknown, at: string): EstimationResult {
  if (!isObj(g)) throw new ShapeError(at);
  const out: EstimationResult = { id: need(str(g.id), `${at}.id`), control: readSide(g.a, `${at}.a`), group: readSide(g.b, `${at}.b`), warnings: strings(g.warnings), output: str(g.output) ?? '' };
  if (g.paired === true) out.paired = true;
  if (typeof g.unavailable === 'string') {
    out.unavailable = g.unavailable;
    return out;
  }
  const e = g.estimate;
  if (!isObj(e)) throw new ShapeError(`${at}.estimate`);
  out.difference = { value: readNum(e.value, `${at}.estimate.value`), interval: readInterval(e.interval, `${at}.estimate.interval`), level: need(num(e.level), `${at}.estimate.level`), method: str(e.method) ?? '' };
  const b = g.bootstrap;
  if (!isObj(b) || !isObj(b.density)) throw new ShapeError(`${at}.bootstrap`);
  out.bootstrap = {
    resamples: need(num(b.resamples), `${at}.bootstrap.resamples`),
    seed: need(num(b.seed), `${at}.bootstrap.seed`),
    bias: readNum(b.bias, `${at}.bootstrap.bias`),
    acceleration: readNum(b.acceleration, `${at}.bootstrap.acceleration`),
    mean: readNum(b.mean, `${at}.bootstrap.mean`),
    sd: readNum(b.sd, `${at}.bootstrap.sd`),
    density: { x: numbers(b.density.x, `${at}.bootstrap.density.x`), y: numbers(b.density.y, `${at}.bootstrap.density.y`) },
  };
  return out;
}

/** The comparisons of a test of three or more groups, each group against the first. */
export const readEstimationList = (v: unknown, at: string): EstimationResult[] => {
  if (!Array.isArray(v)) throw new ShapeError(at);
  return v.map((x, i) => readEstimationEntry(x, `${at}[${i}]`));
};

/** What the estimation plot draws: the groups with their values (the control first) and what R calculated for each against the control. */
export interface EstimationData {
  groups: Array<{ id: string; label: string; values: number[] }>;
  results: EstimationResult[];
  /** A one-sample test: its test value, which every group is compared with (there is no control group). */
  reference?: number;
  /** Paired groups. */
  paired?: boolean;
}

/** The random seed of the bootstrap when nothing else is chosen (Settings → General), and what a seed may be: a whole number that R's set.seed takes (the server checks the same). */
export const ESTIMATION_SEED_DEFAULT = 2012;
export const SEED_MAX = 2147483647;
export const isSeed = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= SEED_MAX;

/** The seed R used, from its answer (the default when there is none). */
export const seedOf = (results: readonly EstimationResult[]): number => results.find((g) => g.bootstrap)?.bootstrap?.seed ?? ESTIMATION_SEED_DEFAULT;
