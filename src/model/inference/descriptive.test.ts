import { describe, expect, it } from 'vitest';
import { describeValues } from '../../stats/summary';
import { createColumnTable } from '../defaults';
import { descriptiveInput, descriptiveInterpretation, descriptiveRequest, descriptiveRScript, descriptiveSheet, readDescriptiveReply, type DescriptiveReply } from './descriptive';
import { plain } from './methods';
import { D_EXTREME_REPLY, D_REPLY, SLEEP_1 } from './__tests__/rReplies';

const read = (): DescriptiveReply => {
  const r = readDescriptiveReply(D_REPLY);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const COLUMNS: Record<string, number[]> = { a: [1.1, 1.2, 1.2, 1.3, 1.4], b: [-1, 2, 5], c: [7], d: [], e: SLEEP_1 };

describe('descriptive statistics from R', () => {
  it('agree with the app\'s own calculation (stats/summary.ts, written without R) for every statistic both have', () => {
    for (const g of read().results) {
      const d = describeValues(COLUMNS[g.id], 0.95);
      const pairs: Array<[string, number | null | undefined]> = [
        ['n', d.n], ['min', d.min], ['q1', d.q1], ['median', d.median], ['q3', d.q3], ['max', d.max], ['range', d.range],
        ['mean', d.mean], ['sd', d.sd], ['sem', d.sem], ['ciLow', d.meanCi?.lower], ['ciHigh', d.meanCi?.upper], ['cv', d.cv],
        ['geoMean', d.geoMean], ['geoSdFactor', d.geoSdFactor], ['geoCiLow', d.geoMeanCi?.lower], ['geoCiHigh', d.geoMeanCi?.upper],
        ['skewness', d.skewness], ['kurtosis', d.kurtosis], ['sum', d.sum],
      ];
      for (const [key, mine] of pairs) {
        const r = g.stats[key]?.value;
        if (mine === null || mine === undefined) expect(r === undefined || Number.isNaN(r), `${g.id} ${key}`).toBe(true);
        else expect(r, `${g.id} ${key}`).toBeCloseTo(mine, 10);
      }
    }
  });

  it('make a sheet with the rows of the R script, empty where R gives NA, and the percent sign on the CV', () => {
    // The geometric statistics are off unless asked for.
    expect(descriptiveSheet(read(), {}).rows.some((r) => r.label.includes('eometric') || r.label.includes('geo.'))).toBe(false);
    const sheet = descriptiveSheet(read(), { a: 'Group A', e: 'Drug 1' }, 'four', true);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Group A', 'b', 'c', 'd', 'Drug 1']);
    const row = (label: string) => sheet.rows.find((r) => r.label === label);
    expect(row('Number of values')?.cells).toEqual(['5', '3', '1', '0', '10']);
    expect(row('Lower 95% CI of mean')?.cells[0]).toBe('1.098');
    expect(row('Coefficient of variation')?.cells[0]).toBe('9.195%');
    expect(row('Geometric mean')?.cells.slice(0, 2)).toEqual(['1.236', '']);
    expect(row('Kurtosis')?.cells[2]).toBe('');
    // b (-1, 2, 5) is symmetric: R's skewness is 0 or a rounding error, shown as 0.
    expect(row('Skewness')?.cells[1]).toBe('0');
    expect(row('Std. Deviation')?.exact?.[0]).toBe('0.114017542509914');
  });

  it('has the heading Descriptive statistics and an item for each column in the style of a report, then the methods and the software with its citation', () => {
    const { results, methods, references } = descriptiveInterpretation(read(), { a: 'Group A', b: 'B', c: 'C', d: 'D', e: 'Drug 1' });
    expect(results[0].heading).toEqual([{ bold: 'Descriptive statistics' }]);
    const items = results[0].items.map(plain);
    expect(items[0]).toBe('Group A (n = 5): M = 1.24, SD = 0.114, SEM = 0.05099, 95% CI [1.098, 1.382]; median = 1.2, IQR 1.15 to 1.35, range 1.1 to 1.4; CV = 9.19%; skewness = 0.405; kurtosis = -0.178. Shapiro-Wilk test: normality W = 0.961, p = .814; lognormality W = 0.966, p = .846.');
    expect(items[1]).toMatch(/^B \(n = 3\): M = 2, SD = 3, /);
    expect(items[2]).toBe('C has one value, 7: there is no spread.');
    expect(items[3]).toBe('D has no values.');
    // The names of the columns are bold.
    expect(results[0].items[0][0]).toEqual({ bold: 'Group A' });
    // One list: the Shapiro-Wilk results are added to the bullet of their column.
    expect(results.map((block) => plain(block.heading))).toEqual(['Descriptive statistics']);
    expect(items[0]).toMatch(/ Shapiro-Wilk test: normality W = 0.961, p = .814; lognormality W = 0.966, p = .846.$/);
    const text = plain(methods);
    expect(text).toMatch(/^Descriptive statistics were calculated for each column; percentiles are of R's quantile type 6, and the confidence intervals \(95%\) use the t distribution\./);
    expect(methods.filter((x) => typeof x !== 'string')).toEqual([{ bold: '95%' }]);
    expect(text).not.toContain('Percentiles are the');
    // Base R only: R is cited, rstatix is not.
    expect(text).toMatch(/Analyses were performed through OctavaPlot using R version 4\.6\.0 \[2\]\.$/);
    // Shapiro-Wilk, then R.
    expect(references).toHaveLength(2);
    expect(references[1]).toMatch(/^R Core Team\. R: a language and environment/);
  });

  it('show the numbers with the significant digits chosen, in the sheet and in the interpretation (the secondary numbers one fewer)', () => {
    const row = (digits: number) => descriptiveSheet(read(), { a: 'A' }, 'four', false, digits).rows.find((r) => r.label === 'Lower 95% CI of mean')?.cells[0];
    expect([row(3), row(4), row(6)]).toEqual(['1.10', '1.098', '1.09843'].map((s) => String(Number(s))));
    const item = (digits: number) => plain(descriptiveInterpretation(read(), { a: 'A' }, false, digits).results[0].items[0]);
    expect(item(6)).toContain('SD = 0.114018');
    expect(item(6)).toMatch(/skewness = 0\.40\d+;/);
    expect(item(2)).toContain('SD = 0.11');
  });

  it('has the Shapiro-Wilk tests of the values and of their logarithms, with asterisks by the convention, only when asked for', () => {
    const sheet = descriptiveSheet(read(), { a: 'Group A' }, 'four');
    const row = (key: string) => sheet.rows.find((r) => r.key === key);
    expect(row('sw')?.cells[0]).toBe('0.9609');
    expect(row('sw')?.cells[2]).toBe('');
    expect(row('swp')?.cells[0]).toBe('0.8140');
    expect(row('sws')?.cells[0]).toBe('ns');
    // b has a negative value: no lognormality; c has one value: neither test.
    expect(row('lsw')?.cells.slice(1, 4)).toEqual(['', '', '']);
    expect(row('lsws')?.cells[0]).toBe('ns');
    expect(descriptiveSheet(read(), {}, 'none').rows.some((r) => r.key === 'sws' || r.key === 'lsws')).toBe(false);
    const asked = readDescriptiveReply({ ...(D_REPLY as object), options: { level: 0.95, normality: false }, results: (D_REPLY as { results: Array<{ id: string; stats: unknown }> }).results.map((g) => ({ id: g.id, stats: g.stats })) });
    expect(asked.ok && descriptiveSheet(asked.reply, {}).rows.some((r) => r.key === 'sw')).toBe(false);
  });

  it('send the columns of the table by ID, with the confidence level, and write an R script with the names', () => {
    const t = createColumnTable('T', true);
    const input = descriptiveInput(t);
    const request = descriptiveRequest(input, 0.9, true, true);
    expect(request?.procedure).toBe('descriptive');
    expect(request?.options).toEqual({ level: 0.9, normality: true, lognormality: true });
    expect(JSON.stringify(request)).not.toContain(t.groups[0].name);
    const script = descriptiveRScript(request!, Object.fromEntries(input.columns.map((c) => [c.id, c.label])));
    expect(script).toContain(`"${t.groups[0].name}" = c(`);
    expect(script).toContain('qt(0.95, df = n - 1)');
    expect(readDescriptiveReply({ procedure: 'other' }).ok).toBe(false);
  });
});

// The reference values are plain R's, at the scale of 1, 2, 3, 4, 9: SD 3.114482, SEM 1.392839, skewness G1 1.549131, kurtosis G2 2.675098.
describe('descriptive statistics of values of any magnitude, from R', () => {
  const reply = (() => {
    const r = readDescriptiveReply(D_EXTREME_REPLY);
    if (!r.ok) throw new Error(r.error);
    return r.reply;
  })();
  const stats = (id: string) => reply.results.find((g) => g.id === id)!.stats;

  it('gives the same SD, SEM, CV, skewness and kurtosis for values times 1e-200 (not an SD of 0 and equal values) and times 1e200 (not Infinity)', () => {
    for (const [id, scale] of [['plain', 1], ['tiny', 1e-200], ['big', 1e200]] as const) {
      const s = stats(id);
      expect(s.sd.value / scale).toBeCloseTo(3.114482, 5);
      expect(s.sem.value / scale).toBeCloseTo(1.392839, 5);
      expect(s.cv.value).toBeCloseTo(81.96006, 4);
      expect(s.skewness.value).toBeCloseTo(1.549131, 5);
      expect(s.kurtosis.value).toBeCloseTo(2.675098, 5);
    }
  });

  it('gives the SD of -1e308 and 1e308 (1e308 times the root of 2), and says "all values are equal" only for values that are', () => {
    expect(stats('opposite').sd.value).toBeCloseTo(Math.SQRT2 * 1e308, -302);
    expect(stats('opposite').mean.value).toBe(0);
    expect(stats('opposite').median.value).toBe(0);
    expect(stats('equal').sd.value).toBe(0);
    expect(stats('equal').skewness.reason).toBe('all values are equal');
    expect(stats('tiny').skewness.reason).toBeUndefined();
  });

  it('writes tiny values in the interpretation as they are, not as 0 (only a skewness or kurtosis that is a rounding error is 0)', () => {
    const items = descriptiveInterpretation(reply, { tiny: 'Tiny' }).results[0].items.map(plain);
    const tiny = items[reply.results.findIndex((g) => g.id === 'tiny')];
    expect(tiny).toMatch(/M = 3\.8e-200, SD = 3\.11\d*e-200, SEM = 1\.39\d*e-200/);
    expect(tiny).not.toMatch(/M = 0,|SD = 0,/);
    expect(tiny).toMatch(/skewness = 1\.5\d*;/);
  });
});
