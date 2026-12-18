import { b, r, type Rich } from '../methods';
import { exact, pCell, pText, type ResultNote } from '../report';
import { need, readNum, ShapeError, str, type RNum } from '../rReply';
import { isObj } from '../../../util/isObj';

/**
 * The pairs of groups (or conditions) tested after an overall test, as R sent them: every pair tested in the same way, with the p-values
 * adjusted by Holm's method over the pairs. Used after a test of a whole table of counts, Cochran's Q test and the log-rank test.
 */

/** One pair, with its statistic and p-values, or why it has no test. */
export interface PairResult {
  a: string;
  b: string;
  unavailable?: string;
  statistic?: RNum;
  p?: { raw: RNum; adjusted?: RNum };
  /** The difference (second minus first) with its standard error, degrees of freedom and interval, when the test gives one (the mixed-effects model). */
  estimate?: RNum;
  se?: RNum;
  df?: RNum;
  interval?: [RNum, RNum];
}

function readPair(x: unknown, at: string): PairResult {
  if (!isObj(x)) throw new ShapeError(at);
  const out: PairResult = { a: need(str(x.a), `${at}.a`), b: need(str(x.b), `${at}.b`) };
  if (typeof x.unavailable === 'string') return { ...out, unavailable: x.unavailable };
  if (!isObj(x.p)) throw new ShapeError(`${at}.p`);
  const extra = {
    ...(x.estimate === undefined ? {} : { estimate: readNum(x.estimate, `${at}.estimate`) }),
    ...(x.se === undefined ? {} : { se: readNum(x.se, `${at}.se`) }),
    ...(x.df === undefined ? {} : { df: readNum(x.df, `${at}.df`) }),
    ...(Array.isArray(x.interval) && x.interval.length === 2 ? { interval: [readNum(x.interval[0], `${at}.interval`), readNum(x.interval[1], `${at}.interval`)] as [RNum, RNum] } : {}),
  };
  return { ...out, ...extra, ...(x.statistic === undefined || x.statistic === null ? {} : { statistic: readNum(x.statistic, `${at}.statistic`) }), p: { raw: readNum(x.p.raw, `${at}.p.raw`), ...(x.p.adjusted === undefined ? {} : { adjusted: readNum(x.p.adjusted, `${at}.p.adjusted`) }) } };
}

/** The pairs of a result, or undefined when R sent none (fewer than three groups, or an older reply). */
export const readPairs = (v: unknown, at: string): PairResult[] | undefined => (Array.isArray(v) ? v.map((x, k) => readPair(x, `${at}[${k}]`)) : undefined);

/** The p-value used for a pair: the adjusted one. */
const pairP = (p: PairResult): RNum | undefined => p.p?.adjusted ?? p.p?.raw;

/** The label of the row of a pair in a sheet, and its cell (the adjusted P value, NA when there is no test) in short and in full. */
export const pairLabel = (p: PairResult, labels: Record<string, string>): string => `${labels[p.a] ?? p.a} vs ${labels[p.b] ?? p.b}: P value (Holm)`;
export const pairCell = (p: PairResult): string => (pairP(p) ? pCell(pairP(p)?.value ?? NaN) : p.unavailable ? 'NA' : '');
export const pairExact = (p: PairResult): string => (pairP(p) ? exact(pairP(p)) : '');

/** One sentence for each pair for the Interpretation. */
export const pairItems = (pairs: readonly PairResult[], labels: Record<string, string>): Rich[] =>
  pairs.map((p): Rich => {
    const x = b(labels[p.a] ?? p.a);
    const y = b(labels[p.b] ?? p.b);
    const pv = pairP(p);
    return pv ? r`${x} against ${y}: ${pText(pv.value)} (Holm-adjusted).` : r`${x} against ${y}: no test, because ${p.unavailable ?? 'R gave no result'}.`;
  });

/** A note for each pair that has no test. */
export const pairNotes = (id: string, pairs: readonly PairResult[] | undefined, labels: Record<string, string>): ResultNote[] =>
  (pairs ?? []).filter((p) => p.unavailable).map((p) => ({ id, label: `${labels[p.a] ?? p.a} vs ${labels[p.b] ?? p.b}`, text: `No test: ${p.unavailable}.` }));
