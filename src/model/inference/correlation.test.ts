import { describe, expect, it } from 'vitest';
import { createColumnTable, createGroupedTable, createSurvivalTable, createXyTable } from '../defaults';
import type { DataTable, ReplicateLayout } from '../types';
import { CORRELATION_INFO, DEFAULT_CORRELATION_TEST, correlationHeading, correlationInput, correlationRequest, correlationTestOf } from './correlation';
import { correlationRScript } from './rScript';
import { COR_MATRIX, COR_X, COR_Y1, COR_Y2 } from './__tests__/rReplies';

/** An XY table of the layout with the given columns of cells (null = empty), X first; a cell the list calls excluded is excluded. */
function table(columns: Array<Array<number | null>>, layout: ReplicateLayout = { kind: 'single' }, excluded: Array<[number, number]> = []): DataTable {
  const t = createXyTable('T', false, layout);
  return {
    ...t,
    groups: t.groups.map((g, gi) => ({
      ...g,
      observations: g.observations.map((o, ri) => ({ ...o, value: columns[gi]?.[ri] ?? null, ...(excluded.some(([c, r]) => c === gi && r === ri) ? { excluded: true } : {}) })),
    })),
  };
}

describe('correlationInput', () => {
  it('refuses a table that cannot be correlated, one that holds means and spreads, and one without a pair, with the reason', () => {
    expect(correlationInput(createSurvivalTable('S', true)).refusal).toMatch(/needs a column, XY or grouped table/);
    expect(correlationInput(createColumnTable('C', false)).refusal).toMatch(/at least 2 columns/);
    expect(correlationInput(createXyTable('S', false, { kind: 'summary', format: 'mean-sd-n' })).refusal).toMatch(/means and spreads/);
    expect(correlationInput(table([[1, 2, 3], []])).refusal).toMatch(/no pair/);
    expect(correlationInput(table([[1, 2, 3], [4, 5, 6]])).refusal).toBeNull();
  });

  it('pairs the values of a row, leaves out a row with X or Y empty or excluded (counted), and sets aside a series with no pair', () => {
    const input = correlationInput(table([[1, 2, null, 4, 5], [10, null, 30, 40, 50], [1, 2, 3, 4, 5]], { kind: 'single' }, [[2, 4]]));
    expect(input.xLabel).toBe('X');
    expect(input.series.map((s) => [s.x, s.y, s.incomplete])).toEqual([[[1, 4, 5], [10, 40, 50], 2], [[1, 2, 4], [1, 2, 4], 2]]);
    expect(input.empty).toEqual([]);
    expect(input.pooled).toBe(false);
    // A series with no value at all has no pair: it is not sent, and is named.
    const none = correlationInput(table([[1, 2, 3], [4, 5, 6], []]));
    expect(none.series).toHaveLength(1);
    expect(none.empty).toEqual(['Series B']);
  });

  it('pools the replicates: every replicate column is a point of its own, paired with the X of its row', () => {
    const input = correlationInput(table([[1, 2, 3], [10, 20, 30], [11, 21, null]], { kind: 'replicates', n: 2 }));
    expect(input.pooled).toBe(true);
    expect(input.series).toHaveLength(1);
    expect(input.series[0]).toMatchObject({ x: [1, 2, 3, 1, 2], y: [10, 20, 30, 11, 21], incomplete: 1 });
  });

  it('uses the Y column only when the table has a size or an X error beside it', () => {
    const input = correlationInput(table([[1, 2, 3], [4, 5, 6], [100, 200, 300]], { kind: 'sized' }));
    expect(input.series[0].y).toEqual([4, 5, 6]);
    expect(input.pooled).toBe(false);
  });
});

describe('correlationRequest', () => {
  const input = correlationInput(table([[1, 2, 3, 4], [2, 4, 5, 9]]));

  it('sends the pairs of each series by its ID, with the options, and no names', () => {
    const request = correlationRequest({ method: 'spearman', sides: 'greater', adjust: 'holm', pairs: 'xy' }, 0.9, input);
    expect(request).toEqual({
      protocol: 1,
      procedure: 'correlation',
      options: { method: 'spearman', sides: 'greater', level: 0.9, adjust: 'holm' },
      input: { design: 'xy', series: [{ id: input.series[0].id, x: [1, 2, 3, 4], y: [2, 4, 5, 9] }] },
    });
    expect(JSON.stringify(request)).not.toContain('Series A');
  });

  it('has no request when the table is refused', () => {
    expect(correlationRequest(DEFAULT_CORRELATION_TEST, 0.95, correlationInput(createColumnTable('C', false)))).toBeNull();
  });
});

describe('the settings', () => {
  it('start as the two-sided Pearson correlation without adjustment, and keep what the analysis chose', () => {
    expect(correlationTestOf({})).toEqual({ method: 'pearson', sides: 'two', adjust: 'none', pairs: 'xy' });
    expect(correlationTestOf({ correlation: { method: 'kendall', sides: 'less', adjust: 'holm', pairs: 'all' } }).method).toBe('kendall');
    expect(correlationHeading('spearman')).toBe('Spearman correlation');
    expect(Object.keys(CORRELATION_INFO)).toEqual(['pearson', 'spearman', 'kendall']);
  });
});

describe('correlationRScript', () => {
  const series = [{ id: 's1', x: COR_X, y: COR_Y1, incomplete: 0, label: 'Response' }, { id: 's2', x: COR_X, y: COR_Y2, incomplete: 0, label: 'Noise' }];
  const labels = { s1: 'Response', s2: 'Noise' };
  const script = (method: 'pearson' | 'spearman' | 'kendall', adjust: 'none' | 'holm' = 'none', sides: 'two' | 'greater' | 'less' = 'two') =>
    correlationRScript(correlationRequest({ method, sides, adjust, pairs: 'xy' }, 0.9, { design: 'xy', xLabel: 'Dose', series, variables: [], empty: [], pooled: false, averaged: false, refusal: null })!, labels, 'Plants', 'Dose');

  it('has the series under the names of the table, and the rstatix and stats calls the server makes, with the same options', () => {
    const text = script('pearson', 'holm', 'greater');
    expect(text).toContain('library(rstatix)');
    expect(text).toContain('"Response" = data.frame(x = c(1, 2, 3, 4, 5, 6, 7, 8, 9, 10), y = c(2.1, 2.9, 4.2');
    expect(text).toContain('cor_test(d, vars = "x", vars2 = "y", method = "pearson", alternative = "greater", conf.level = 0.9)');
    expect(text).toContain('cor.test(d$x, d$y, method = "pearson", alternative = "greater", conf.level = 0.9)');
    expect(text).toContain('adjust_pvalue(tests, method = "holm")');
    expect(text).not.toContain('bonett_wright');
  });

  it("has the approximate interval of Spearman's rho, and no adjustment when none is asked for", () => {
    const text = script('spearman');
    expect(text).toContain('method = "spearman"');
    expect(text).toContain('bonett_wright <- function(d, level, alternative)');
    expect(text).toContain('sqrt((1 + rho^2 / 2) / (n - 3))');
    expect(text).not.toContain('adjust_pvalue');
    expect(script('kendall')).toContain('method = "kendall"');
  });
});

describe('correlationInput of every variable against every other', () => {
  it('takes the columns of a column table as the variables, one value per row (null = empty or excluded), and sets aside a column without value', () => {
    const t = createColumnTable('C', false);
    const input = correlationInput({
      ...t,
      groups: t.groups.slice(0, 3).map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: gi === 2 ? null : [[1, 2, null, 4], [5, null, 7, 8]][gi]?.[ri] ?? null, ...(gi === 0 && ri === 3 ? { excluded: true } : {}) })) })),
    }, 'all');
    expect(input.design).toBe('matrix');
    expect(input.refusal).toBeNull();
    expect(input.variables.map((v) => [v.label, v.count, v.values.slice(0, 4)])).toEqual([[t.groups[0].name, 2, [1, 2, null, null]], [t.groups[1].name, 3, [5, null, 7, 8]]]);
    expect(input.empty).toEqual([t.groups[2].name]);
    expect(input.averaged).toBe(false);
  });

  it('takes X and every Y series of an XY table, the mean of the replicates of a row as the value of a series, and says so', () => {
    const xy = table([[1, 2, 3], [10, 20, 30], [12, 22, null]], { kind: 'replicates', n: 2 });
    const input = correlationInput(xy, 'all');
    expect(input.variables.map((v) => v.values)).toEqual([[1, 2, 3], [11, 21, 30]]);
    expect(input.averaged).toBe(true);
    expect(input.pooled).toBe(false);
    // The default is still X against each Y.
    expect(correlationInput(xy).design).toBe('xy');
  });

  it('takes the series of a grouped table as the variables, a value for each category (row)', () => {
    const g = createGroupedTable('G', true);
    const input = correlationInput(g, 'all');
    expect(input.refusal).toBeNull();
    expect(input.variables).toHaveLength(2);
    expect(input.variables.every((v) => v.values.length === g.rows.length || v.values.length > 0)).toBe(true);
  });

  it('refuses a table of another kind, one of means and spreads, fewer than 2 variables, and more than 30', () => {
    expect(correlationInput(createXyTable('S', false, { kind: 'summary', format: 'mean-sd-n' }), 'all').refusal).toMatch(/means and spreads/);
    expect(correlationInput(table([[1, 2, 3], []]), 'all').refusal).toMatch(/at least 2/);
    const wide = createColumnTable('W', false);
    const many = { ...wide, groups: Array.from({ length: 31 }, (_, i) => ({ ...wide.groups[0], id: 'g' + i, name: 'V' + i, observations: wide.groups[0].observations.map((o, r) => ({ ...o, value: r + i })) })) };
    expect(correlationInput(many, 'all').refusal).toMatch(/at most 30/);
  });
});

describe('correlationRequest and the script of a matrix', () => {
  const variables = Object.entries(COR_MATRIX).map(([id, values]) => ({ id, label: id.toUpperCase(), values, count: values.filter((v) => v !== null).length, varies: true }));
  const input = { design: 'matrix' as const, xLabel: '', series: [], variables, empty: [], pooled: false, averaged: false, refusal: null };

  it('sends the variables by ID with a null for each empty cell, and no names', () => {
    const request = correlationRequest({ method: 'spearman', sides: 'two', adjust: 'holm', pairs: 'all' }, 0.95, input);
    expect(request?.input).toEqual({ design: 'matrix', variables: variables.map((v) => ({ id: v.id, values: v.values })) });
    expect(JSON.stringify(request)).toContain('[5,null,6,2,4,1,3,2]');
    expect(JSON.stringify(request)).not.toContain('V1');
  });

  it('writes the same rstatix and stats calls for every pair, with NA for an empty cell', () => {
    const labels = Object.fromEntries(variables.map((v) => [v.id, 'Var ' + v.id.slice(1)]));
    const text = correlationRScript(correlationRequest({ method: 'spearman', sides: 'two', adjust: 'holm', pairs: 'all' }, 0.9, input)!, labels, 'Table', '');
    expect(text).toContain('"Var 3" = c(5, NA, 6, 2, 4, 1, 3, 2),');
    expect(text).toContain('pairs <- combn(names(data), 2, simplify = FALSE)');
    expect(text).toContain('cor_test(data, vars = p[1], vars2 = p[2], method = "spearman", alternative = "two.sided", conf.level = 0.9)');
    expect(text).toContain('cor_mat(data, method = "spearman")');
    expect(text).toContain('adjust_pvalue(tests, method = "holm")');
    expect(text).toContain('complete.cases(data[p])');
    expect(text).toContain('bonett_wright');
    expect(correlationRScript(correlationRequest({ method: 'pearson', sides: 'two', adjust: 'none', pairs: 'all' }, 0.95, input)!, labels, 'Table', '')).not.toContain('bonett_wright');
  });
});

describe('the scripts skip a pair that cannot be tested, as the server does', () => {
  it('a matrix: only the pairs with 3 rows and some variation are tested, and an error of one pair does not stop the others', () => {
    const variables = Object.entries(COR_MATRIX).map(([id, values]) => ({ id, label: id, values, count: values.filter((v) => v !== null).length, varies: true }));
    const text = correlationRScript(correlationRequest({ method: 'pearson', sides: 'two', adjust: 'holm', pairs: 'all' }, 0.95, { design: 'matrix', xLabel: '', series: [], variables, empty: [], pooled: false, averaged: false, refusal: null })!, {}, 'T', '');
    expect(text).toContain('usable <- function(x, y) { ok <- complete.cases(x, y); sum(ok) >= 3 && sd(x[ok]) > 0 && sd(y[ok]) > 0 }');
    expect(text).toContain('if (usable(data[[p[1]]], data[[p[2]]])) cor_test(data, vars = p[1]');
    expect(text).toContain('if (!usable(data[[p[1]]], data[[p[2]]])) { cat("no test:');
    expect(text).toContain('tryCatch(print(cor.test(');
    expect(text).toContain('if (!is.null(tests)) tests <- adjust_pvalue(tests, method = "holm")');
    expect(text).toContain('tryCatch(print(cor_mat(');
  });

  it('X against each Y, and the interval of rho is for 4 pairs or more only', () => {
    const series = [{ id: 's1', label: 'A', x: [1, 2, 3], y: [3, 1, 2], incomplete: 0 }];
    const text = correlationRScript(correlationRequest({ method: 'spearman', sides: 'two', adjust: 'holm', pairs: 'xy' }, 0.95, { design: 'xy', xLabel: 'X', series, variables: [], empty: [], pooled: false, averaged: false, refusal: null })!, { s1: 'A' }, 'T', 'X');
    expect(text).toContain('if (usable(d$x, d$y)) cbind(series = name');
    expect(text).toContain('if (!usable(d$x, d$y)) { cat("no test: fewer than 3 pairs, or no variation in x or y');
    expect(text).toContain('if (n < 4) return(NULL)');
    expect(text).toContain('if (!is.null(tests)) tests <- adjust_pvalue');
  });
});

describe('values near the largest number in the input', () => {
  it('averages replicates of 1e308 to 1e308, not to Infinity (which JSON would turn into an empty cell for R)', () => {
    const xy = table([[1, 2, 3], [1e308, 1e308, 1e308], [1e308, 1e308, -1e308]], { kind: 'replicates', n: 2 });
    const input = correlationInput(xy, 'all');
    expect(input.variables.map((v) => v.values)).toEqual([[1, 2, 3], [1e308, 1e308, 0]]);
    const request = correlationRequest({ ...DEFAULT_CORRELATION_TEST, pairs: 'all' }, 0.95, input);
    expect(request?.input).toMatchObject({ design: 'matrix' });
    expect(JSON.stringify(request?.input)).not.toContain('null');
    expect(input.variables.every((v) => v.count === 3)).toBe(true);
  });

  it('says a variable varies by its values, not by the size of their spread: values near 1e-200 are not constant', () => {
    const t = createColumnTable('C', false);
    const tiny = [1, 2, 3, 4, 9].map((v) => v * 1e-200);
    const input = correlationInput({ ...t, groups: t.groups.slice(0, 2).map((g, gi) => ({ ...g, observations: g.observations.map((o, ri) => ({ ...o, value: gi === 0 ? tiny[ri] ?? null : [5, 5, 5, 5, 5][ri] ?? null })) })) }, 'all');
    expect(input.variables.map((v) => v.varies)).toEqual([true, false]);
  });
});
