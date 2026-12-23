import { isObj } from '../../../util/isObj';
import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { b, r, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, pct, pText, PRECISION_DEFAULT, span, spanExact, type ResultNote } from '../report';
import { num, readInterval, readNum, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';

/**
 * The comparison of the lines of two or more series of an XY table (contract 80, plan item 3.2), as R sent it: the F tests of equal slopes, of equal heights given a common slope and of coincident
 * lines, the common slope and the vertical gap of each series from the first. Read, and put in a table, a note and the words of the Interpretation.
 */

interface FTest {
  statistic?: RNum;
  df1?: number;
  df2?: number;
  p?: RNum;
  unavailable?: string;
}

interface Estimate {
  estimate: RNum;
  se: RNum;
  statistic: RNum;
  p: RNum;
  interval: RInterval;
}

export interface LineComparison {
  series: string[];
  reference: string;
  n: number;
  groups: number;
  slopes: FTest;
  heights: FTest;
  coincident: FTest;
  commonSlope: Estimate & { df: number };
  gaps: Array<Estimate & { series: string }>;
  unavailable?: string;
}

const readTest = (v: unknown, at: string): FTest => {
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  const df1 = num(v.df1), df2 = num(v.df2);
  if (df1 === undefined || df2 === undefined) throw new ShapeError(`${at}.df1`);
  return { statistic: readNum(v.statistic, `${at}.statistic`), df1, df2, p: readNum(v.p, `${at}.p`) };
};

const readEstimate = (v: unknown, at: string): Estimate => {
  if (!isObj(v)) throw new ShapeError(at);
  return { estimate: readNum(v.estimate, `${at}.estimate`), se: readNum(v.se, `${at}.se`), statistic: readNum(v.statistic, `${at}.statistic`), p: readNum(v.p, `${at}.p`), interval: readInterval(v.interval, `${at}.interval`) };
};

/** The comparison in the reply, or undefined when the reply has none (a reply from before contract 80, or one that did not ask). */
export function readLineComparison(v: unknown): LineComparison | undefined {
  if (!isObj(v)) return undefined;
  if (typeof v.unavailable === 'string') return { series: [], reference: '', n: 0, groups: 0, slopes: {}, heights: {}, coincident: {}, commonSlope: { ...readEstimateNone(), df: 0 }, gaps: [], unavailable: v.unavailable };
  const at = 'lineComparison';
  const cs = readEstimate(v.commonSlope, `${at}.commonSlope`);
  return {
    series: strings(v.series), reference: str(v.reference) ?? '', n: num(v.n) ?? 0, groups: num(v.groups) ?? 0,
    slopes: readTest(v.slopes, `${at}.slopes`), heights: readTest(v.heights, `${at}.heights`), coincident: readTest(v.coincident, `${at}.coincident`),
    commonSlope: { ...cs, df: num((v.commonSlope as { df?: unknown }).df) ?? 0 },
    gaps: (Array.isArray(v.gaps) ? v.gaps : []).map((g, i) => ({ ...readEstimate(g, `${at}.gaps[${i}]`), series: str((g as { series?: unknown }).series) ?? '' })),
  };
}

function readEstimateNone(): Estimate {
  const nan: RNum = { value: Number.NaN };
  return { estimate: nan, se: nan, statistic: nan, p: nan, interval: [nan, nan] };
}

type Labels = Record<Id, string>;
const has = (c: LineComparison | undefined): c is LineComparison => c !== undefined && c.unavailable === undefined;

/** The tests, the common slope and the gaps as a table of one column (a tab of its own after Results), with its note. */
export function lineComparisonTables(c: LineComparison | undefined, labels: Labels, level: number, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  if (!has(c)) return [];
  const lv = pct(level);
  const row = (key: string, label: string, value: string, ex = value, indent = false) => ({ key, label, cells: [value], exact: [ex], ...(indent ? { indent: true } : {}) });
  const test = (key: string, label: string, t: FTest) => [
    row(key, `${label}: F (df1, df2)`, t.statistic ? `${n(t.statistic, precision)} (${t.df1}, ${t.df2})` : '', t.statistic ? exact(t.statistic) : ''),
    row(`${key}p`, 'P value', t.p ? pCell(t.p.value) : t.unavailable ?? '', t.p ? exact(t.p) : '', true),
  ];
  const label = (id: Id) => labels[id] ?? id;
  const rows = [
    row('series', 'Series compared', String(c.groups)),
    row('n', 'Points', String(c.n)),
    ...test('slopes', 'Are the slopes equal?', c.slopes),
    row('common', 'Common slope', n(c.commonSlope.estimate, precision), exact(c.commonSlope.estimate)),
    row('commonse', 'Std. error', n(c.commonSlope.se, precision), exact(c.commonSlope.se), true),
    row('commonci', `${lv} CI`, span(c.commonSlope.interval, precision), spanExact(c.commonSlope.interval), true),
    ...test('heights', 'With a common slope, are the lines at the same height?', c.heights),
    ...c.gaps.flatMap((g, i) => [
      row(`gap${i}`, `Vertical distance of ${label(g.series)} from ${label(c.reference)}`, n(g.estimate, precision), exact(g.estimate)),
      row(`gap${i}se`, 'Std. error', n(g.se, precision), exact(g.se), true),
      row(`gap${i}ci`, `${lv} CI`, span(g.interval, precision), spanExact(g.interval), true),
      row(`gap${i}p`, 'P value', pCell(g.p.value), exact(g.p), true),
    ]),
    ...test('coincident', 'Are the lines one and the same line (slopes and heights)?', c.coincident),
  ];
  const sheet: Sheet = { corner: 'Comparison of the lines of the series', columns: [{ id: 'cmp', label: 'Value' }], rows };
  const note = `One model of y on x with a line for each series (separate), one with a common slope and a height for each series (parallel), and one line for all (the usual ANCOVA, F tests of nested least-squares fits). The slopes are compared first: when they differ, the vertical distance depends on X and the gaps are not a single number. The gaps are the distance of each series from ${label(c.reference)} at any X, from the parallel lines, with t intervals on ${c.commonSlope.df} df.`;
  return [{ label: 'Comparison of lines', sheet, note }];
}

/** What to tell beside the numbers: why there is no comparison, a significant difference of slopes beside a gap, and a test with too few degrees of freedom. */
export function lineComparisonNotes(c: LineComparison | undefined): ResultNote[] {
  if (c === undefined) return [];
  if (c.unavailable !== undefined) return [{ id: 'lines', label: 'Comparison of lines', text: `No comparison of the lines: ${c.unavailable}.` }];
  const out: ResultNote[] = [];
  const bad = (t: FTest, name: string) => { if (t.unavailable) out.push({ id: 'lines', label: 'Comparison of lines', text: `No test of ${name}: ${t.unavailable}.` }); };
  bad(c.slopes, 'the slopes'); bad(c.heights, 'the heights'); bad(c.coincident, 'coincident lines');
  if (c.slopes.p && c.slopes.p.value < ALPHA && c.gaps.length > 0) out.push({ id: 'lines', label: 'Comparison of lines', text: 'The slopes differ, so the lines are not parallel: the vertical distances given are those of lines forced to be parallel and are not a fair summary; compare the lines at a chosen X instead.' });
  return out;
}

/** A sentence for the Interpretation, and the paragraph of the methods. */
export function lineComparisonWords(c: LineComparison | undefined, labels: Labels, level: number, precision = PRECISION_DEFAULT): { items: Rich[]; methods: Rich[] } | null {
  if (!has(c) || !c.slopes.statistic || !c.slopes.p) return null;
  const F = (v: number) => fmt(v, precision);
  const lv = pct(level);
  const names = c.series.map((id) => labels[id] ?? id).join(', ');
  const sl = c.slopes;
  const slopeText = sl.p!.value <= ALPHA ? `the slopes differ statistically significantly (F(${sl.df1}, ${sl.df2}) = ${F(sl.statistic!.value)}, ${pText(sl.p!.value)})` : `the slopes were not shown to differ (F(${sl.df1}, ${sl.df2}) = ${F(sl.statistic!.value)}, ${pText(sl.p!.value)})`;
  const common = `The common slope was ${F(c.commonSlope.estimate.value)} (${lv} CI ${F(c.commonSlope.interval[0].value)} to ${F(c.commonSlope.interval[1].value)}).`;
  const h = c.heights;
  const heightText = sl.p!.value <= ALPHA || !h.statistic || !h.p ? '' : ` With a common slope the lines ${h.p.value <= ALPHA ? 'were at different heights' : 'were not shown to be at different heights'} (F(${h.df1}, ${h.df2}) = ${F(h.statistic.value)}, ${pText(h.p.value)}); ${c.gaps.map((g) => `${labels[g.series] ?? g.series} lies ${F(g.estimate.value)} (${lv} CI ${F(g.interval[0].value)} to ${F(g.interval[1].value)}) above ${labels[c.reference] ?? c.reference}`).join(', ')}.`;
  const items = [r`Lines of ${names} (${c.n} points): ${slopeText}. ${sl.p!.value <= ALPHA ? '' : common}${heightText}`];
  const methods = [r`The lines of the series were compared by ${b('analysis of covariance')}: the F test of the ${b('slopes')} compares a model with a line for each series with one whose lines are parallel; if the slopes are not shown to differ, the F test of the ${b('heights')} compares the parallel lines with a single line, and the ${b('vertical distance')} of each series from the first is read from the parallel lines, with t intervals on the residual degrees of freedom. A non-significant test does not show that the slopes or heights are equal, above all with few points per series; the tests assume independent points, straight lines and the same scatter in every series.`];
  return { items, methods };
}
