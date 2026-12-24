import { starsOf, stars as starsText } from '../inference/display';
import { multiGroupInput, multiGroupRequest, multiGroupTestOf } from '../inference/multiGroup';
import { readMultiGroupReply } from '../inference/multiGroupReply';
import { twoGroupComparisons, twoGroupInput, twoGroupRequest, twoGroupTestOf } from '../inference/twoGroup';
import { readTwoGroupReply } from '../inference/twoGroupReply';
import { twoWayInput, twoWayRequest, twoWayTestOf } from '../inference/twoway/twoway';
import { readTwoWayReply } from '../inference/twoway/twowayReply';
import { analysesOf } from '../project/analysis';
import { oneOf, record } from '../sanitize';
import type { Analysis, Chart, ChartComparisons, DataTable, Project, ResolvedComparisons } from '../types';

/**
 * The comparisons of groups a column or grouped graph shows as brackets: the pairs and P values of an analysis of its table (a
 * test of two groups, the post-test of a test of three or more, or the comparisons of cells of a two-way ANOVA), drawn only
 * while the stored result answers the data as they are. The groups of a grouped table are its cells ("category§series").
 */

const SHOW: ReadonlyArray<ChartComparisons['show']> = ['significant', 'all'];
const LABELS: ReadonlyArray<ChartComparisons['label']> = ['p', 'asterisks', 'threshold'];
const SIGNIFICANT = 0.05;

/** The setting as read from a file; undefined when it names no analysis. */
export function sanitizeComparisons(raw: unknown): ChartComparisons | undefined {
  const c = record(raw);
  if (typeof c.analysisId !== 'string' || c.analysisId === '') return undefined;
  return { analysisId: c.analysisId, show: oneOf(SHOW, c.show, 'significant'), label: oneOf(LABELS, c.label, 'p'), ...(c.stars === 'three' ? { stars: 'three' as const } : {}) };
}

/** Whether an analysis gives pairs to draw, its options chosen: a test of two groups, one of more groups with a post-test, or a two-way ANOVA that compares cells. */
export function hasPairs(a: Analysis): boolean {
  if (a.kind === 'twogroup') return a.twoGroup !== undefined;
  if (a.kind === 'multigroup') return a.multiGroup !== undefined && a.multiGroup.postHoc !== 'none';
  if (a.kind !== 'twoway' || !a.twoWay || a.twoWay.nested || (a.twoWay.repeated && a.twoWay.keepMissing)) return false;
  return a.twoWay.postHoc === 'series' || a.twoWay.postHoc === 'categories';
}

/** The request the analysis would send now, without what changes no P value (the checks and the estimation plot). */
function currentRequest(a: Analysis, table: DataTable) {
  if (a.kind === 'twogroup') {
    const test = twoGroupTestOf(a);
    const input = twoGroupInput(table);
    return input.refusal ? null : twoGroupRequest(test, a.level, twoGroupComparisons(input, test), false, false, null);
  }
  if (a.kind === 'twoway') {
    const test = twoWayTestOf(a);
    return twoWayRequest(test, a.level, twoWayInput(table, test.repeated ?? false, test.keepMissing === true));
  }
  return multiGroupRequest(multiGroupTestOf(a), a.level, multiGroupInput(table), false, false, null);
}

const essence = (r: { procedure?: unknown; input?: unknown; options?: object }): string =>
  JSON.stringify([r.procedure, r.input, { ...r.options, normality: undefined, lognormality: undefined, estimation: undefined, seed: undefined }]);

/** The pairs of a reply with their P values (adjusted when the test adjusts them); null when it cannot be read. */
function pairsOf(a: Analysis, reply: unknown): ResolvedComparisons['pairs'] | null {
  if (a.kind === 'twogroup') {
    const read = readTwoGroupReply(reply);
    return read.ok ? read.reply.results.flatMap((g) => (g.p ? [{ a: g.a.id, b: g.b.id, p: (g.p.adjusted ?? g.p.raw).value }] : [])) : null;
  }
  if (a.kind === 'twoway') {
    const read = readTwoWayReply(reply);
    return read.ok ? (read.reply.results[0]?.simple?.comparisons ?? []).map((c) => ({ a: c.a, b: c.b, p: c.p.adjusted.value })) : null;
  }
  const read = readMultiGroupReply(reply);
  // One result for a column table, one for each category of a grouped one.
  return read.ok ? read.reply.results.flatMap((g) => g.postHoc?.comparisons ?? []).map((c) => ({ a: c.a, b: c.b, p: c.p.adjusted.value })) : null;
}

export function resolveComparisons(chart: Pick<Chart, 'comparisons' | 'dataTableId'>, p: Pick<Project, 'analyses' | 'dataTables'>): ResolvedComparisons | undefined {
  const c = chart.comparisons;
  if (!c) return undefined;
  const a = analysesOf(p).find((x) => x.id === c.analysisId && x.dataTableId === chart.dataTableId && hasPairs(x));
  const table = p.dataTables.find((t) => t.id === chart.dataTableId);
  const none = (state: ResolvedComparisons['state']): ResolvedComparisons => ({ ...c, state, pairs: [] });
  if (!a || !table || (table.kind !== 'column' && table.kind !== 'grouped')) return none('cannot');
  const request = currentRequest(a, table);
  if (!request) return none('cannot');
  if (!a.result || essence(JSON.parse(a.result.key)) !== essence(request)) return none('waiting');
  const pairs = pairsOf(a, a.result.reply);
  return pairs ? { ...c, state: 'ready', pairs: pairs.filter((x) => Number.isFinite(x.p)) } : none('cannot');
}

/** What is written over a bracket. */
export function comparisonLabel(p: number, c: Pick<ChartComparisons, 'label' | 'stars'>): string {
  if (c.label === 'asterisks') return starsText(p, c.stars ?? 'four');
  if (c.label === 'threshold') {
    const level = [0.0001, 0.001, 0.01, SIGNIFICANT].find((l) => p <= l);
    return level === undefined ? 'ns' : `P < ${level}`;
  }
  return p < 0.0001 ? 'P < 0.0001' : `P = ${p < 0.001 ? p.toFixed(4) : p.toFixed(3)}`;
}

export const isShown = (p: number, show: ChartComparisons['show']): boolean => show === 'all' || p <= SIGNIFICANT;

/** The asterisks a new set of brackets takes: those of its analysis, and four levels when it shows none. */
export const starsForBrackets = (a: Pick<Analysis, 'stars'> | undefined, defaults: Parameters<typeof starsOf>[1]): ChartComparisons['stars'] => (starsOf(a ?? {}, defaults) === 'three' ? 'three' : undefined);
