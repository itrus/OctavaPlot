import type { MultiGroupProcedure, PostHoc } from '../types';
import { readEstimationList, type EstimationResult } from './estimation/estimationReply';
import { need, num, readDescribed, readInterval, readLevene, readNum, readTestFields, readTestReply, ShapeError, str, strings, type Described, type LeveneResult, type RInterval, type RNum, type TestFields, type TestReply } from './rReply';
import { isObj, type Obj } from '../../util/isObj';

/** Reading the reply of R to a request of a test of three or more groups (protocol 1, scripts/plumber2.R), on the readers of rReply.ts. */

/** One pair of groups of a post-test; the difference is the second group minus the first. */
export interface PostHocRow {
  a: string;
  b: string;
  n1: number;
  n2: number;
  /** The difference of the means (Tukey, Games-Howell, pairwise t) or of the mean ranks (Dunn). */
  estimate?: RNum;
  /** The interval of the difference at the confidence level (Tukey, Games-Howell). */
  interval?: RInterval;
  /** Dunn's z. */
  statistic?: { name: string; value: RNum };
  /** The p-value of the pair: raw when the test gives one, and always the adjusted one. */
  p: { raw?: RNum; adjusted: RNum };
}

interface PostHocResult {
  method: PostHoc;
  label: string;
  /** How the p-values were adjusted, in words. */
  adjustment: string;
  /** What the estimate is, in words. */
  estimateName: string;
  /** The confidence level of the intervals, when the test has them. */
  level?: number;
  comparisons: PostHocRow[];
  /** Why there is no post-test. */
  unavailable?: string;
  warnings: string[];
  output: string;
}

/** The one result of a test of groups: the groups as R described them, the test of them all (as the other tests have it), Levene's test and the post-test. */
export interface GroupsResult extends TestFields {
  id: string;
  groups: Described[];
  levene?: LeveneResult;
  postHoc?: PostHocResult;
  /** Column table: each group against the first (the control), the difference of means with its BCa bootstrap interval (the estimation plot). */
  estimation?: EstimationResult[];
}

export type MultiGroupReply = TestReply<MultiGroupProcedure, { level: number; normality: boolean; postHoc: PostHoc; variances: 'classic' | 'welch' }, GroupsResult>;

const POST_HOCS: readonly PostHoc[] = ['tukey', 'games_howell', 'pairwise_t', 'dunn', 'conover', 'none'];
function readRow(row: unknown, at: string): PostHocRow {
  if (!isObj(row) || !isObj(row.p)) throw new ShapeError(at);
  const out: PostHocRow = { a: need(str(row.a), `${at}.a`), b: need(str(row.b), `${at}.b`), n1: need(num(row.n1), `${at}.n1`), n2: need(num(row.n2), `${at}.n2`), p: { adjusted: readNum(row.p.adjusted, `${at}.p.adjusted`) } };
  if (row.p.raw !== undefined) out.p.raw = readNum(row.p.raw, `${at}.p.raw`);
  if (row.estimate !== undefined) out.estimate = readNum(row.estimate, `${at}.estimate`);
  if (row.interval !== undefined) out.interval = readInterval(row.interval, `${at}.interval`);
  if (isObj(row.statistic)) out.statistic = { name: str(row.statistic.name) ?? '', value: readNum(row.statistic.value, `${at}.statistic.value`) };
  return out;
}

function readPostHoc(h: Obj, at: string): PostHocResult {
  const out: PostHocResult = {
    method: need(POST_HOCS.find((m) => m === h.method), `${at}.method`),
    label: str(h.label) ?? '',
    adjustment: str(h.adjustment) ?? '',
    estimateName: str(h.estimateName) ?? '',
    comparisons: (Array.isArray(h.comparisons) ? h.comparisons : []).map((r, i) => readRow(r, `${at}.comparisons[${i}]`)),
    warnings: strings(h.warnings),
    output: str(h.output) ?? '',
  };
  if (typeof h.level === 'number') out.level = h.level;
  if (typeof h.unavailable === 'string') out.unavailable = h.unavailable;
  return out;
}

function readGroups(g: unknown, i: number): GroupsResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: GroupsResult = {
    ...readTestFields(g, at),
    id: need(str(g.id), `${at}.id`),
    groups: (Array.isArray(g.groups) ? g.groups : []).map((x, k) => {
      if (!isObj(x)) throw new ShapeError(`${at}.groups[${k}]`);
      return readDescribed(x, `${at}.groups[${k}]`);
    }),
  };
  if (isObj(g.levene)) out.levene = readLevene(g.levene, `${at}.levene`);
  if (isObj(g.postHoc)) out.postHoc = readPostHoc(g.postHoc, `${at}.postHoc`);
  if (g.estimation !== undefined) out.estimation = readEstimationList(g.estimation, `${at}.estimation`);
  return out;
}

const PROCEDURES: readonly MultiGroupProcedure[] = ['anova', 'kruskal'];

/** The reply as typed values, or what about its shape this version cannot read. */
export const readMultiGroupReply = (reply: unknown) =>
  readTestReply(
    reply,
    PROCEDURES,
    (o): MultiGroupReply['options'] => ({
      level: need(num(o.level), 'options.level'),
      normality: o.normality === true,
      postHoc: POST_HOCS.find((m) => m === o.postHoc) ?? 'none',
      variances: o.variances === 'welch' ? 'welch' : 'classic',
    }),
    readGroups,
  );
