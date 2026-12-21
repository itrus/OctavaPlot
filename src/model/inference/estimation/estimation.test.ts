import { describe, expect, it } from 'vitest';
import { estimationPlot } from '../../../chart/export/estimationPlot';
import { multiGroupRequest } from '../multiGroup';
import { readMultiGroupReply } from '../multiGroupReply';
import { estimationRScript } from '../rScript';
import { oneSampleRequest } from '../oneSample';
import { readOneSampleReply } from '../oneSampleReply';
import { twoGroupRequest } from '../twoGroup';
import { readTwoGroupReply } from '../twoGroupReply';
import { readEstimationEntry, withRanks, type EstimationResult } from './estimationReply';
import { estimationNotes, estimationOutput, withEstimation } from './estimationText';

/** What R answers for the control g1 and one group g2 (the density has 5 points). */
const ENTRY: unknown = {
  id: 'g1~g2',
  a: { id: 'g1', n: 4, mean: 2.5, sd: 1.29 },
  b: { id: 'g2', n: 4, mean: 6.5, sd: 1.29 },
  estimate: { name: 'mean difference', definition: 'd', value: 4, interval: [1.5, 6.5], level: 0.95, method: 'BCa bootstrap, 5000 resamples of each group, seed 2012' },
  bootstrap: { resamples: 5000, seed: 2012, bias: -0.02, acceleration: 0.01, mean: 4.01, sd: 1.2, density: { x: [0, 2, 4, 6, 8], y: [0.01, 0.1, 0.3, 0.1, 0.01] } },
  warnings: [],
  output: 'printed',
};
const NONE: unknown = { id: 'g1~g3', a: { id: 'g1', n: 1, mean: 1, sd: { special: 'NA', reason: 'r' } }, b: { id: 'g3', n: 4, mean: 1, sd: 1 }, unavailable: 'the control has fewer than 2 values', warnings: [], output: '' };

describe('the estimation of a test of groups', () => {
  it('is read from the entry of R, with a comparison that has no result', () => {
    const e = readEstimationEntry(ENTRY, 'x');
    expect(e.difference?.interval.map((v) => v.value)).toEqual([1.5, 6.5]);
    expect(e.bootstrap?.density.x).toHaveLength(5);
    expect(readEstimationEntry(NONE, 'x').unavailable).toMatch(/fewer than 2/);
    expect(() => readEstimationEntry({ ...(ENTRY as object), bootstrap: undefined }, 'x')).toThrow();
  });

  it('is asked for by the request of a test of independent groups of a column table, and by that of three or more groups', () => {
    const comparison = { id: 'a~b', a: { id: 'a', label: 'A', values: [1, 2], missing: 0, excluded: 0 }, b: { id: 'b', label: 'B', values: [3, 4], missing: 0, excluded: 0 }, pairsLeftOut: 0 };
    const test = { procedure: 'two_sample_t', paired: false, variances: 'welch', hedges: false, sides: 'two', adjust: 'none' } as const;
    expect(twoGroupRequest(test, 0.95, [comparison], false, false, 2012)?.options).toMatchObject({ estimation: true });
    expect(twoGroupRequest(test, 0.95, [comparison], false, false)?.options).not.toHaveProperty('estimation');
    expect(twoGroupRequest(test, 0.95, [comparison], false, false, 77)?.options).toMatchObject({ estimation: true, seed: 77 });
    expect(twoGroupRequest({ ...test, paired: true }, 0.95, [comparison], false, false, 2012)?.options).toHaveProperty('estimation', true);
    const input = { columns: [{ id: 'a', label: 'A', values: [1, 2], missing: 0, excluded: 0 }, { id: 'b', label: 'B', values: [3, 4], missing: 0, excluded: 0 }, { id: 'c', label: 'C', values: [5, 6], missing: 0, excluded: 0 }], families: [], grouped: false, skipped: [], empty: [], refusal: null };
    const multi = multiGroupRequest({ procedure: 'anova', variances: 'classic', postHoc: 'tukey' }, 0.95, input as never, false, false, 2012);
    expect(multi?.options).toMatchObject({ estimation: true });
  });

  it('is read in the replies of both tests', () => {
    const base = { status: 'ok', options: { sides: 'two', level: 0.95, paired: false, variances: 'welch', hedges: false, normality: false, postHoc: 'tukey' }, adjustment: null, errors: [], provenance: { packages: {} } };
    const two = readTwoGroupReply({ ...base, procedure: 'two_sample_t', results: [{ id: 'g1~g2', a: { id: 'g1', n: 4, describe: {} }, b: { id: 'g2', n: 4, describe: {} }, estimation: ENTRY, warnings: [], output: '' }] });
    expect(two.ok && two.reply.results[0].estimation?.group.id).toBe('g2');
    const many = readMultiGroupReply({ ...base, procedure: 'anova', results: [{ id: 'groups', groups: [], estimation: [ENTRY, NONE], warnings: [], output: '' }] });
    expect(many.ok && many.reply.results[0].estimation).toHaveLength(2);
  });

  it('adds a block and a method to the Interpretation, notes, and R output', () => {
    const results: EstimationResult[] = [readEstimationEntry(ENTRY, 'x'), readEstimationEntry(NONE, 'x')];
    const labels = { g1: 'Control', g2: 'Drug', g3: 'Other' };
    const base = { results: [{ heading: [{ bold: 'Test' }], items: [['x']] }], methods: ['Methods.'], references: [] };
    const out = withEstimation(base as never, results, labels);
    expect(out.results).toHaveLength(2);
    expect(JSON.stringify(out.results[1])).toContain('does not include');
    expect(JSON.stringify(out.methods)).toContain('BCa');
    // Cited in order after the references already there: Cumming [1], Efron [2].
    expect(out.references).toHaveLength(2);
    expect(out.references[0]).toMatch(/^Cumming G./);
    expect(out.references[1]).toMatch(/^Efron B./);
    expect(JSON.stringify(out.methods)).toMatch(/[1].*[2]/);
    const withSoftware = withEstimation({ ...base, references: ['R Core Team.', 'Kassambara A.'] } as never, results, labels);
    expect(JSON.stringify(withSoftware.methods)).toMatch(/[3].*[4]/);
    expect(withEstimation(base as never, [], labels)).toBe(base);
    expect(estimationNotes(results, labels)).toHaveLength(1);
    expect(estimationOutput(results, labels)).toContain('# Estimation: Drug against Control');
  });

  it('is drawn, with the names escaped, and not when no group has values', () => {
    const results = [readEstimationEntry(ENTRY, 'x')];
    const plot = estimationPlot([{ id: 'g1', label: 'Control', values: [1, 2, 3, 4] }, { id: 'g2', label: 'Drug <1>', values: [5, 6, 7, 8] }], results);
    expect(plot?.svg).toContain('<polygon');
    expect(plot?.svg).toContain('Drug &lt;1&gt;');
    expect(plot?.svg.match(/<circle/g)?.length).toBe(8 + 1 + 3); // the points, the difference, and three circles of the legends
    // Two legends: the marks of the values under the left panel, those of the differences under the right one, with nothing in common.
    const textX = (t: string) => Number(new RegExp(`<text x="([0-9.]+)"[^>]*>${t}`).exec(plot?.svg ?? '')?.[1]);
    const rightAxisX = Number(/<text transform="translate\(([0-9.]+) [0-9.]+\) rotate\(-90\)"[^>]*>Mean difference</.exec(plot?.svg ?? '')?.[1]);
    expect(textX('Values of each group')).toBeLessThan(rightAxisX);
    expect(textX('Mean of the control')).toBe(textX('Values of each group'));
    expect(textX('Difference of means')).toBeGreaterThan(rightAxisX);
    expect(textX('Zero: the mean of the control')).toBe(textX('Difference of means'));
    expect(plot?.svg).not.toMatch(/zero of the difference scale/);
    expect(estimationPlot([{ id: 'g1', label: 'A', values: [] }, { id: 'g2', label: 'B', values: [] }], results)).toBeNull();
  });

  it('has an R script with the data by name and the fixed method', () => {
    const script = estimationRScript([{ id: 'g1', values: [1, 2] }, { id: 'g2', values: [3, 4] }], 0.95, { g1: 'Control', g2: 'Drug 1' }, 'T');
    expect(script).toContain('"Control" = c(1, 2)');
    expect(script).toContain('set.seed(2012)');
    expect(script).toContain('B <- 5000');
  });

  it('has a one-sample form: the test value in the place of the control', () => {
    const entry = { ...(ENTRY as object), id: 'reference~g2', a: { id: 'reference', n: 0, mean: 5, sd: { special: 'NA', reason: 'a test value' } } };
    const res = readEstimationEntry(entry, 'x');
    const plot = estimationPlot([{ id: 'g2', label: 'Drug', values: [5, 6, 7, 8] }], [res], '', 5);
    expect(plot?.svg).toContain('>test<');
    expect(plot?.svg).not.toContain('>control<');
    expect(estimationPlot([{ id: 'g2', label: 'Drug', values: [] }], [res], '', 5)).toBeNull();
    const input = { columns: [{ id: 'g2', label: 'Drug', values: [5, 6, 7, 8], missing: 0, excluded: 0 }], refusal: null };
    expect(oneSampleRequest({ procedure: 'one_sample_t', mu: 5, sides: 'two', adjust: 'none' }, 0.95, input as never, false, false, 2012).options).toMatchObject({ estimation: true });
    expect(oneSampleRequest({ procedure: 'one_sample_t', mu: 5, sides: 'two', adjust: 'none' }, 0.95, input as never, false, false).options).not.toHaveProperty('estimation');
    expect(readOneSampleReply).toBeTypeOf('function');
    expect(estimationRScript([{ id: 'g2', values: [5, 6] }], 0.95, { g2: 'Drug' }, 'T', 5)).toContain('mu <- 5');
  });

  it('has a paired form: lines join the pairs, and the words say pairs', () => {
    const res = readEstimationEntry({ ...(ENTRY as object), paired: true }, 'x');
    expect(res.paired).toBe(true);
    const plot = estimationPlot([{ id: 'g1', label: 'Before', values: [1, 2, 3, 4] }, { id: 'g2', label: 'After', values: [5, 6, 7, 8] }], [res]);
    expect(plot?.svg.match(/<line [^>]*stroke="#808080" stroke-width="1.5"\/>/g)?.length).toBeGreaterThanOrEqual(4);
    expect(withEstimation({ heading: [], results: [], methods: [], references: [], software: '' } as never, [res], { g1: 'Before', g2: 'After' }).results.at(-1)?.items.join(' ')).toContain('pairs');
    const script = estimationRScript([{ id: 'g1', values: [1, 2] }, { id: 'g2', values: [3, 4] }], 0.95, { g1: 'A', g2: 'B' }, 'T', undefined, true);
    expect(script).toContain('x <- second - first');
  });

  it('is of ranks for a rank test: the plot draws the ranks R sent, with axes named for them, and the script ranks the values first', () => {
    const entry = { ...(ENTRY as Record<string, unknown>), ranked: 'pooled' };
    const withRanksOf = { ...entry, a: { ...(ENTRY as { a: object }).a, ranks: [1, 2, 4.5] }, b: { ...(ENTRY as { b: object }).b, ranks: [4.5, 6, 3] } };
    const res = readEstimationEntry(withRanksOf, 'x');
    expect(res.ranked).toBe('pooled');
    const data = withRanks({ groups: [{ id: 'g1', label: 'A', values: [10, 20, 30] }, { id: 'g2', label: 'B', values: [30, 40, 25] }], results: [res] });
    expect(data.ranked).toBe('pooled');
    expect(data.groups.map((g) => g.values)).toEqual([[1, 2, 4.5], [4.5, 6, 3]]);
    const svg = estimationPlot(data.groups, data.results, '', undefined, data.ranked)?.svg ?? '';
    expect(svg).toContain('>Mean rank difference<');
    expect(svg).toContain('>Rank<');
    expect(estimationRScript([{ id: 'g1', values: [1, 2] }, { id: 'g2', values: [3, 4] }], 0.95, { g1: 'A', g2: 'B' }, 'T', undefined, false, 2012, 'pooled')).toContain('rank(unlist(groups');
    expect(estimationRScript([{ id: 'g1', values: [1, 2] }], 0.95, { g1: 'A' }, 'T', 1, false, 2012, 'signed')).toContain('sign(x - mu) * rank(abs(x - mu))');
  });

describe('the bootstrap of the scripts', () => {
  it('draws its resamples a batch at a time, in all three scripts: no matrix of every value of every resample', () => {
    const two = [{ id: 'g1', values: [1, 2] }, { id: 'g2', values: [3, 4] }];
    for (const script of [estimationRScript(two, 0.95, { g1: 'A', g2: 'B' }, 'T'), estimationRScript(two.slice(0, 1), 0.95, { g1: 'A' }, 'T', 1), estimationRScript(two, 0.95, { g1: 'A', g2: 'B' }, 'T', undefined, true)]) {
      expect(script).toContain('boot_means <- function(x, B, batch_values = 1e6)');
      expect(script).toMatch(/boot <- boot_means\(/);
      expect(script).not.toContain('sample(x, n * B');
      expect(script).not.toContain('n2 * B');
    }
  });
});
});
