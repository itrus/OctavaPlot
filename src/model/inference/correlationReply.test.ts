import { describe, expect, it } from 'vitest';
import { interpretationText, plain } from './methods';
import { readCorrelationReply, type CorrelationReply } from './correlationReply';
import { correlationFootnote, correlationInterpretation, correlationNotes, correlationSheet } from './correlationText';
import { COR_KENDALL_REPLY, COR_MATRIX_CONSTANT_REPLY, COR_MATRIX_CONSTANT_ROWS, COR_TINY_REPLY, COR_MATRIX_PEARSON_REPLY, COR_MATRIX_SPEARMAN_REPLY, COR_PEARSON_GREATER_REPLY, COR_PEARSON_REPLY, COR_SPEARMAN_REPLY } from './__tests__/rReplies';

const read = (reply: unknown): CorrelationReply => {
  const r = readCorrelationReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const LABELS = { a: 'Response', b: 'Noise', c: 'Short' };
const interpret = (reply: CorrelationReply, pooled = false) => correlationInterpretation(reply, LABELS, 'Dose', pooled);

// The reference values are R's own (cor.test of x = 1 to 10 against the two series, R 4.6.0, apart from this code).
describe('the reply of R to a correlation', () => {
  it("agrees with R for Pearson's r: r = 0.9806, t = 14.159 on 8 df, p = 6.022e-07, interval 0.9175 to 0.9956; the second series r = -0.7676, p = 0.009541", () => {
    const reply = read(COR_PEARSON_REPLY);
    expect(reply.status).toBe('partial');
    expect(reply.options).toMatchObject({ method: 'pearson', sides: 'two', level: 0.95, adjust: 'holm' });
    const [a, b, c] = reply.results;
    expect([a.id, a.n, b.n, c.n]).toEqual(['a', 10, 10, 2]);
    expect(a.estimate?.name).toBe('r');
    expect(a.estimate?.value.value).toBeCloseTo(0.980625475, 8);
    expect(a.estimate?.interval[0].value).toBeCloseTo(0.9174712, 6);
    expect(a.estimate?.interval[1].value).toBeCloseTo(0.9955634, 6);
    expect(a.statistic?.value.value).toBeCloseTo(14.15896, 5);
    expect(a.statistic?.df[0].value).toBe(8);
    expect(a.p?.raw.value).toBeCloseTo(6.022394e-7, 12);
    expect(a.p?.adjusted?.value).toBeCloseTo(1.2044788e-6, 12);
    expect(a.effect?.value.value).toBeCloseTo(0.980625475 ** 2, 8);
    expect(a.intervalMethod).toBe('Fisher z transformation');
    expect(b.estimate?.value.value).toBeCloseTo(-0.7675693, 7);
    expect(b.p?.raw.value).toBeCloseTo(0.009540865, 9);
    expect(c.unavailable).toMatch(/at least 3 pairs/);
  });

  it("agrees with R for Spearman's rho: S = 4, the Edgeworth series p, and with ties the t approximation (rho = -0.7768, p = 0.008213); the interval is the Bonett-Wright approximation", () => {
    const [a, b] = read(COR_SPEARMAN_REPLY).results;
    expect(a.estimate?.name).toBe('rho');
    expect(a.estimate?.value.value).toBeCloseTo(0.9757576, 7);
    expect(a.statistic).toMatchObject({ name: 'S' });
    expect(a.statistic?.value.value).toBeCloseTo(4, 8);
    expect(a.p?.calculation).toBe('Edgeworth series approximation');
    expect(a.estimate?.interval[0].value).toBeCloseTo(0.8617969, 6);
    expect(a.estimate?.interval[1].value).toBeCloseTo(0.9959519, 6);
    expect(a.intervalMethod).toMatch(/approximation.*Bonett-Wright/);
    expect(b.estimate?.value.value).toBeCloseTo(-0.7767911, 7);
    expect(b.statistic?.value.value).toBeCloseTo(293.1705, 3);
    expect(b.p?.raw.value).toBeCloseTo(0.008212941, 8);
    expect(b.p?.calculation).toMatch(/^t approximation/);
    expect(a.effect).toBeUndefined();
  });

  it("agrees with R for Kendall's tau: tau = 0.9111, T = 43, exact p = 2.976e-05; with ties tau-b = -0.6441, z = -2.535, p = 0.01124; no interval", () => {
    const [a, b] = read(COR_KENDALL_REPLY).results;
    expect(a.estimate?.value.value).toBeCloseTo(0.9111111, 7);
    expect(a.statistic).toMatchObject({ name: 'T' });
    expect(a.statistic?.value.value).toBe(43);
    expect(a.p?.raw.value).toBeCloseTo(2.97619e-5, 9);
    expect(a.p?.calculation).toBe('exact');
    expect(Number.isNaN(a.estimate?.interval[0].value)).toBe(true);
    expect(b.statistic).toMatchObject({ name: 'z' });
    expect(b.estimate?.value.value).toBeCloseTo(-0.6440612, 7);
    expect(b.p?.raw.value).toBeCloseTo(0.0112447, 7);
    expect(b.p?.calculation).toBe('normal approximation');
  });

  it('has the open end of a one-sided interval, and is refused with what cannot be read, not guessed', () => {
    const [a] = read(COR_PEARSON_GREATER_REPLY).results;
    expect(a.estimate?.sides).toBe('greater');
    expect(a.estimate?.interval[0].value).toBeCloseTo(0.9343898, 6);
    expect(a.estimate?.interval[1].value).toBe(1);
    expect(readCorrelationReply({ ...(COR_PEARSON_REPLY as object), procedure: 'one_sample_t' })).toMatchObject({ ok: false });
    const noMethod = structuredClone(COR_PEARSON_REPLY) as { options: Record<string, unknown> };
    delete noMethod.options.method;
    expect(readCorrelationReply(noMethod)).toMatchObject({ ok: false });
  });
});

describe('correlationSheet', () => {
  it("has one column for each series and the rows of Pearson's r: the pairs, the interval, r squared, t, df, the adjusted P value", () => {
    const sheet = correlationSheet(read(COR_PEARSON_REPLY), LABELS, { b: { incomplete: 3 } }, 'four');
    expect(sheet.corner).toBe('Pearson correlation');
    expect(sheet.columns.map((c) => c.label)).toEqual(['Response', 'Noise', 'Short']);
    const row = (label: string) => sheet.rows.find((r) => r.label === label)?.cells;
    expect(row('Number of pairs')).toEqual(['10', '10', '2']);
    expect(row('Cells left out: X or Y empty or excluded')).toEqual(['0', '3', '0']);
    expect(row("Pearson's r")).toEqual(['0.9806', '-0.7676', '']);
    expect(row('95% CI of r')?.[0]).toBe('0.9175 to 0.9956');
    expect(row('r squared')?.[0]).toBe('0.9616');
    expect(row('t')).toEqual(['14.16', '-3.387', '']);
    expect(row('df')?.[0]).toBe('8');
    expect(row('P value (two-sided)')).toEqual(['< 0.0001', '0.0095', '']);
    expect(row('P value, Holm-adjusted')?.[1]).toBe('0.0095');
    expect(row('P value summary (adjusted)')?.[0]).toBe('****');
    expect(row('Calculation of P')?.[0]).toBe('t distribution');
    expect(sheet.rows.find((r) => r.label === "Pearson's r")?.exact?.[0]).toBe('0.980625475144775');
  });

  it("has rho with its approximate interval and S for Spearman, and tau without an interval for Kendall; no r squared, no df", () => {
    const rho = correlationSheet(read(COR_SPEARMAN_REPLY), LABELS);
    expect(rho.corner).toBe('Spearman correlation');
    const row = (sheet: typeof rho, label: string) => sheet.rows.find((r) => r.label === label)?.cells;
    expect(row(rho, "Spearman's rho")?.slice(0, 2)).toEqual(['0.9758', '-0.7768']);
    expect(row(rho, '95% CI of rho (approximate)')?.[0]).toBe('0.8618 to 0.996');
    expect(row(rho, 'S')?.[1]).toBe('293.2');
    expect(rho.rows.some((r) => r.label === 'r squared' || r.label === 'df')).toBe(false);
    const tau = correlationSheet(read(COR_KENDALL_REPLY), LABELS);
    expect(row(tau, "Kendall's tau")?.slice(0, 2)).toEqual(['0.9111', '-0.6441']);
    expect(tau.rows.some((r) => r.label.includes('CI'))).toBe(false);
    expect(row(tau, 'Calculation of P')?.slice(0, 2)).toEqual(['exact', 'normal approximation']);
  });

  it('notes why there is no result, and how the interval of rho was calculated', () => {
    const [, , c] = read(COR_PEARSON_REPLY).results;
    expect(correlationNotes(c)).toEqual(['No test: the correlation needs at least 3 pairs.']);
    expect(correlationFootnote('spearman')).toMatch(/approximation/);
    expect(correlationFootnote('kendall')).toMatch(/no confidence interval/i);
    expect(correlationFootnote('pearson')).toBeUndefined();
  });
});

describe('correlationInterpretation', () => {
  it('reports each series in the style of a report, with the names in bold, and cites R and rstatix', () => {
    const i = interpret(read(COR_PEARSON_REPLY));
    expect(i.results.map((block) => plain(block.heading))).toEqual(['Pearson correlation']);
    const [a, b, c] = i.results[0].items.map(plain);
    expect(a).toBe('Dose vs. Response (n = 10 pairs): a statistically significant positive correlation (r = 0.981, 95% CI [0.9175, 0.9956], t(8) = 14.16, p < .001 (Holm-adjusted p < .001), r² = 0.962).');
    expect(b).toMatch(/^Dose vs\. Noise \(n = 10 pairs\): a statistically significant negative correlation \(r = -0\.768, /);
    expect(c).toBe('Dose vs. Short (n = 2 pairs): no test, because the correlation needs at least 3 pairs.');
    expect(i.results[0].items[0].some((s) => typeof s !== 'string' && s.bold === 'Dose')).toBe(true);
    expect(plain(i.methods)).toContain("Pearson's correlation");
    expect(plain(i.methods)).toContain("Fisher's z transformation");
    expect(plain(i.methods)).toContain('adjusted for the 2 series tested by Holm');
    // Fisher's z, Holm, then R and rstatix.
    expect(i.references).toHaveLength(4);
    expect(interpretationText(i)).toMatch(/Results\nPearson correlation\n- Dose vs\. Response/);
  });

  it('describes how Spearman and Kendall were calculated, and says the replicates were pooled when they were', () => {
    const rho = plain(interpret(read(COR_SPEARMAN_REPLY), true).methods);
    expect(rho).toContain("Spearman's rank correlation");
    expect(rho).toContain('Edgeworth series approximation');
    expect(rho).toContain('Bonett-Wright');
    expect(rho).toContain('The replicates of a series were pooled');
    const tau = plain(interpret(read(COR_KENDALL_REPLY)).methods);
    expect(tau).toContain("Kendall's rank correlation (tau-b)");
    expect(tau).toContain('There is no confidence interval');
    expect(tau).not.toContain('pooled');
    const bullet = plain(interpret(read(COR_SPEARMAN_REPLY)).results[0].items[0]);
    expect(bullet).toMatch(/\(rho = 0\.976, 95% CI \[0.8618, 0.996], S = 4, p < \.001 \(Edgeworth series approximation; Holm-adjusted p < \.001\)\)/);
  });

  it('words a one-sided test by its direction', () => {
    const text = plain(interpret(read(COR_PEARSON_GREATER_REPLY)).results[0].items[0]);
    expect(text).toMatch(/: a statistically significant positive correlation \(r = 0\.981, 95% CI \[0\.9344, 1\],/);
    expect(plain(interpret(read(COR_PEARSON_GREATER_REPLY)).methods)).toContain('one-sided (alternative: a positive correlation)');
  });
});

// The reference values are R's own (cor.test on the rows where both variables have a value, R 4.6.0, apart from this code).
describe('the reply of R to a correlation of every variable with every other', () => {
  const NAMES = { v1: 'Dose', v2: 'Response', v3: 'Noise', v4: 'Marker', v5: 'Few' };
  const VARIABLES = [{ id: 'v1', count: 8 }, { id: 'v2', count: 8 }, { id: 'v3', count: 7 }, { id: 'v4', count: 4 }, { id: 'v5', count: 2 }];
  const pairOf = (reply: CorrelationReply, a: string, b: string) => reply.results.find((g) => g.a === a && g.b === b);

  it("has a result for each pair of the five variables, each naming its two variables; agrees with R for Pearson's r on the rows both have", () => {
    const reply = read(COR_MATRIX_PEARSON_REPLY);
    expect(reply.options).toMatchObject({ method: 'pearson', design: 'matrix', adjust: 'holm' });
    expect(reply.results).toHaveLength(10);
    expect(reply.results.map((g) => g.id).slice(0, 4)).toEqual(['v1~v2', 'v1~v3', 'v1~v4', 'v1~v5']);
    const ab = pairOf(reply, 'v1', 'v2')!;
    expect(ab.n).toBe(8);
    expect(ab.estimate?.value.value).toBeCloseTo(0.9647033, 7);
    expect(ab.p?.raw.value).toBeCloseTo(0.0001070469, 10);
    expect(ab.p?.adjusted?.value).toBeCloseTo(0.000535234612, 10);
    const ac = pairOf(reply, 'v1', 'v3')!;
    expect([ac.n, ac.estimate?.value.value, ac.p?.raw.value]).toEqual([7, expect.closeTo(-0.6807025, 7), expect.closeTo(0.09232227, 8)]);
    expect(pairOf(reply, 'v3', 'v4')?.estimate?.value.value).toBeCloseTo(-0.8, 10);
    expect(pairOf(reply, 'v1', 'v5')?.unavailable).toMatch(/at least 3 pairs/);
    expect(reply.adjustment?.size).toBe(6);
  });

  it("agrees with R for Spearman's rho: exact p for 8 pairs, the t approximation with ties", () => {
    const reply = read(COR_MATRIX_SPEARMAN_REPLY);
    const ab = pairOf(reply, 'v1', 'v2')!;
    expect(ab.estimate?.value.value).toBeCloseTo(0.952381, 6);
    expect(ab.p?.raw.value).toBeCloseTo(0.001140873, 9);
    expect(ab.p?.calculation).toBe('exact');
    const ac = pairOf(reply, 'v1', 'v3')!;
    expect(ac.estimate?.value.value).toBeCloseTo(-0.648675, 6);
    expect(ac.p?.raw.value).toBeCloseTo(0.114996, 6);
    expect(ac.p?.calculation).toMatch(/^t approximation/);
    expect(pairOf(reply, 'v3', 'v4')?.p?.raw.value).toBeCloseTo(0.3333333, 6);
  });

  it('makes the matrices as tables one under the other, each with the lower left triangle only: no diagonal, no repeated half', () => {
    const sheet = correlationSheet(read(COR_MATRIX_PEARSON_REPLY), NAMES, {}, 'four', 4, VARIABLES);
    expect(sheet.corner).toBe('Pearson correlation matrix');
    // A column for each variable but the last, a row for each variable but the first.
    expect(sheet.columns.map((c) => c.label)).toEqual(['Dose', 'Response', 'Noise', 'Marker']);
    const row = (label: string) => sheet.rows.find((r) => r.label === label)?.cells;
    expect(row("Pearson's r: Dose")).toBeUndefined();
    expect(row("Pearson's r: Response")).toEqual(['0.9647', '', '', '']);
    expect(row("Pearson's r: Noise")).toEqual(['-0.6807', '-0.6025', '', '']);
    expect(row("Pearson's r: Marker")).toEqual(['1', '0.9664', '-0.8', '']);
    expect(row("Pearson's r: Few")).toEqual(['', '', '', '']);
    expect(row('P value: Response')).toEqual(['0.0001', '', '', '']);
    expect(row('P value: Marker')).toEqual(['< 0.0001', '0.0336', '0.2000', '']);
    expect(row('P value, Holm-adjusted: Noise')).toEqual(['0.2770', '0.3044', '', '']);
    expect(row('Number of pairs: Few')).toEqual(['2', '2', '1', '1']);
    // The screen shows the rounded value, the copy the exact one.
    expect(sheet.rows.find((r) => r.label === "Pearson's r: Response")?.exact?.[0]).toBe('0.96470329196415');
    // Nothing on or above the diagonal in any row of any table.
    const order = ['Dose', 'Response', 'Noise', 'Marker', 'Few'];
    for (const r of sheet.rows.filter((x) => !x.blank)) {
      const at = order.indexOf(r.label.split(': ')[1]);
      r.cells.forEach((cell, c) => { if (c >= at) expect(cell).toBe(''); });
    }
  });

  it('keeps the symbols of the P values out of the tables of numbers, in a table of their own (the adjusted P values with the Holm adjustment)', () => {
    const sheet = correlationSheet(read(COR_MATRIX_PEARSON_REPLY), NAMES, {}, 'four', 4, VARIABLES);
    const row = (label: string) => sheet.rows.find((r) => r.label === label)?.cells;
    for (const r of sheet.rows.filter((x) => x.label.startsWith('P value') && !x.label.startsWith('P value summary'))) for (const cell of r.cells) expect(cell).not.toMatch(/[*]|ns/);
    expect(row('P value summary (adjusted): Response')).toEqual(['***', '', '', '']);
    expect(row('P value summary (adjusted): Noise')).toEqual(['ns', 'ns', '', '']);
    expect(row('P value summary (adjusted): Marker')).toEqual(['****', 'ns', 'ns', '']);
    // With no adjustment the symbols are those of the P values themselves; with the convention none there is no such table.
    const plain = correlationSheet(read(COR_MATRIX_SPEARMAN_REPLY), NAMES, {}, 'three', 4, VARIABLES);
    expect(plain.rows.find((r) => r.label === 'P value summary: Response')?.cells).toEqual(['**', '', '', '']);
    expect(plain.rows.some((r) => r.label.startsWith('P value summary (adjusted)'))).toBe(false);
    const none = correlationSheet(read(COR_MATRIX_SPEARMAN_REPLY), NAMES, {}, 'none', 4, VARIABLES);
    expect(none.rows.some((r) => r.label.startsWith('P value summary'))).toBe(false);
  });

  it('shows one P value table without symbols when the convention is none and no adjustment was asked for', () => {
    const sheet = correlationSheet(read(COR_MATRIX_SPEARMAN_REPLY), NAMES, {}, 'none', 4, VARIABLES);
    expect(sheet.rows.some((r) => r.label.startsWith('P value, Holm-adjusted'))).toBe(false);
    expect(sheet.rows.find((r) => r.label === 'P value (two-sided): Noise')?.cells.slice(0, 2)).toEqual(['0.1150', '0.1591']);
    expect(correlationFootnote('spearman', 'matrix')).toMatch(/Bonett-Wright.*Each pair uses the rows where both values are present.*lower left triangle/);
  });

  it('says in the Interpretation how many pairs were significant and lists those, with the Holm-adjusted p-value', () => {
    const i = correlationInterpretation(read(COR_MATRIX_PEARSON_REPLY), NAMES, '', false);
    expect(i.results.map((block) => plain(block.heading))).toEqual(['Pearson correlation matrix']);
    const items = i.results[0].items.map(plain);
    expect(items[0]).toBe('Of the 6 pairs of the 5 variables tested, 2 were statistically significantly correlated (listed below). 4 pairs had fewer than 3 rows with both values.');
    expect(items).toHaveLength(3);
    expect(items[1]).toMatch(/^Dose vs\. Response \(n = 8 pairs\): a statistically significant positive correlation \(r = 0\.965, /);
    expect(items[1]).toContain('Holm-adjusted p < .001');
    expect(plain(i.methods)).toContain('The association between each pair of the 5 variables was tested by Pearson');
    expect(plain(i.methods)).toContain('Each pair used the rows where both values were present.');
    expect(plain(i.methods)).toContain('adjusted for the 6 comparisons tested by Holm');
  });

  it('says that no pair was significant when none was, and that the replicates were averaged when they were', () => {
    const none = structuredClone(COR_MATRIX_SPEARMAN_REPLY) as { results: Array<{ p?: { raw: number } }> };
    for (const g of none.results) if (g.p) g.p.raw = 0.5;
    const i = correlationInterpretation(read(none), NAMES, '', false, 4, true);
    expect(plain(i.results[0].items[0])).toBe('No pair of the 5 variables was statistically significantly correlated (6 pairs tested). 4 pairs had fewer than 3 rows with both values.');
    expect(i.results[0].items).toHaveLength(1);
    expect(plain(i.methods)).toContain('The replicates of a series were averaged for each row');
  });
});

describe('a matrix with a constant variable and a variable of two values', () => {
  const NAMES = { v1: 'Dose', v2: 'Response', v3: 'Flat', v4: 'Two', v5: 'Other' };
  const VARIABLES = [{ id: 'v1', count: 100, varies: true }, { id: 'v2', count: 100, varies: true }, { id: 'v3', count: 100, varies: false }, { id: 'v4', count: 2, varies: true }, { id: 'v5', count: 100, varies: true }];

  it('says why each pair has no result: R gives a code, and a constant variable of 100 rows is not "too few values"', () => {
    const reply = read(COR_MATRIX_CONSTANT_REPLY);
    const code = (id: string) => reply.results.find((g) => g.id === id)?.unavailableCode;
    expect(code('v1~v3')).toBe('constant_y');
    expect(code('v3~v5')).toBe('constant_x');
    expect(code('v1~v4')).toBe('too_few_pairs');
    expect(code('v1~v2')).toBeUndefined();
    expect(reply.results.find((g) => g.id === 'v1~v3')?.n).toBe(COR_MATRIX_CONSTANT_ROWS);
  });

  it('has no result for a pair with a constant variable, and no diagonal to show a 1 or an NA for it', () => {
    const sheet = correlationSheet(read(COR_MATRIX_CONSTANT_REPLY), NAMES, {}, 'four', 4, VARIABLES);
    const row = (label: string) => sheet.rows.find((r) => r.label === label)?.cells;
    // Flat (the third variable) correlates with nothing: its row and its column are empty, and the others are as R gave them.
    expect(row("Pearson's r: Flat")).toEqual(['', '', '', '']);
    expect(row("Pearson's r: Two")?.[2]).toBe('');
    expect(row("Pearson's r: Response")).toEqual(['0.988', '', '', '']);
    // Its number of values is still its own, in the pairs it has.
    expect(row('Number of pairs: Flat')).toEqual(['100', '100', '', '']);
  });

  it('explains the pairs without a result by their reason in the Interpretation: too few rows, and the variable that is the same in every row used', () => {
    const i = correlationInterpretation(read(COR_MATRIX_CONSTANT_REPLY), NAMES, '', false);
    const summary = plain(i.results[0].items[0]);
    expect(summary).toContain('4 pairs had fewer than 3 rows with both values.');
    expect(summary).toContain('Flat had the same value in every row used, so 3 pairs with it could not be tested.');
    expect(summary).not.toContain('too few values');
    expect(summary).toMatch(/^Of the 3 pairs of the 5 variables tested, /);
  });

  it('names the constant variable in the note of each of its pairs, not "every x value"', () => {
    const reply = read(COR_MATRIX_CONSTANT_REPLY);
    const notes = (id: string) => correlationNotes(reply.results.find((g) => g.id === id)!, NAMES);
    expect(notes('v1~v3')).toEqual(['No test: Flat has the same value in every row used.']);
    expect(notes('v3~v5')).toEqual(['No test: Flat has the same value in every row used.']);
    expect(notes('v1~v4')).toEqual(['No test: the correlation needs at least 3 pairs.']);
  });

  it('keeps counting old replies without a code: fewer than 3 rows is too few, another reason is untested for a reason of its own', () => {
    const old = structuredClone(COR_MATRIX_CONSTANT_REPLY) as { results: Array<Record<string, unknown>> };
    for (const g of old.results) delete g.unavailableCode;
    const summary = plain(correlationInterpretation(read(old), NAMES, '', false).results[0].items[0]);
    expect(summary).toContain('4 pairs had fewer than 3 rows with both values.');
    expect(summary).toContain('3 pairs could not be tested.');
  });
});

describe('a series of values near 1e-200', () => {
  it('is correlated by R (r = 0.9488, as for the values 1, 2, 3, 4, 9), and only a series with the same y in every row is constant', () => {
    const [a, b] = read(COR_TINY_REPLY).results;
    expect(a.unavailable).toBeUndefined();
    expect(a.estimate?.value.value).toBeCloseTo(0.9488174, 6);
    expect(b.unavailableCode).toBe('constant_y');
  });
});
