import { describe, expect, it } from 'vitest';
import { createColumnTable, createXyTable } from '../defaults';
import type { DataTable } from '../types';
import { DEFAULT_MULTI_GROUP_TEST, MULTI_GROUP_INFO, multiGroupHeading, multiGroupInput, multiGroupRequest, multiGroupTestOf } from './multiGroup';
import { multiGroupRScript } from './rScript';
import { PLANT_CTRL, PLANT_TRT1, PLANT_TRT2 } from './__tests__/rReplies';

/** A column table with the given columns of cells (null = empty), each cell with an ID of its own. */
function table(columns: Array<Array<number | null>>, excluded: Array<[number, number]> = []): DataTable {
  const t = createColumnTable('T', false);
  const rows = Math.max(...columns.map((c) => c.length)) + 3;
  return {
    ...t,
    rowCount: rows,
    rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, title: '' })),
    groups: columns.map((cells, gi) => ({
      ...t.groups[0],
      id: `g${gi + 1}`,
      name: `Column ${gi + 1}`,
      observations: Array.from({ length: rows }, (_, ri) => ({ id: `o${gi}-${ri}`, value: cells[ri] ?? null, ...(excluded.some(([g, r]) => g === gi && r === ri) ? { excluded: true } : {}) })),
    })),
  };
}

describe('multiGroupInput', () => {
  it('refuses a table that is not a column table, or with fewer than 2 columns that have values, with the reason', () => {
    expect(multiGroupInput(createXyTable('XY', false)).refusal).toMatch(/needs a column table/);
    expect(multiGroupInput(table([[1, 2, 3]])).refusal).toMatch(/at least 2 columns/);
    expect(multiGroupInput(table([[1, 2, 3], []])).refusal).toMatch(/at least 2 columns/);
    expect(multiGroupInput(table([[1, 2], [3, 4]])).refusal).toBeNull();
  });

  it('takes every column as a group, leaves out empty and excluded values (counted), and sets aside the columns without values', () => {
    const input = multiGroupInput(table([[1, null, 3, 4], [5, 6, 7], [], [8, 9]], [[0, 3]]));
    expect(input.columns.map((c) => [c.id, c.values, c.missing, c.excluded])).toEqual([['g1', [1, 3], 1, 1], ['g2', [5, 6, 7], 0, 0], ['g4', [8, 9], 0, 0]]);
    expect(input.empty).toEqual(['Column 3']);
  });
});

describe('multiGroupRequest', () => {
  const input = multiGroupInput(table([[1, 2, 3], [4, 5, 6], [7, 8, 9]]));

  it('sends the values of each group by its ID and the options; the variances only for the ANOVA', () => {
    expect(multiGroupRequest(DEFAULT_MULTI_GROUP_TEST, 0.9, input, true, true)).toEqual({
      protocol: 1,
      procedure: 'anova',
      options: { level: 0.9, normality: true, lognormality: true, postHoc: 'tukey', variances: 'classic' },
      input: { design: 'multi-group', groups: [{ id: 'g1', values: [1, 2, 3] }, { id: 'g2', values: [4, 5, 6] }, { id: 'g3', values: [7, 8, 9] }] },
    });
    const k = multiGroupRequest({ procedure: 'kruskal', variances: 'classic', postHoc: 'dunn' }, 0.95, input, false, false);
    expect(k?.options).toEqual({ level: 0.95, normality: false, lognormality: false, postHoc: 'dunn' });
  });

  it('has no request when the table is refused', () => {
    expect(multiGroupRequest(DEFAULT_MULTI_GROUP_TEST, 0.95, multiGroupInput(table([[1, 2]])), true, true)).toBeNull();
  });
});

describe('the settings', () => {
  it('start as the classic ANOVA with Tukey HSD, and every procedure allows its default post-test first', () => {
    expect(multiGroupTestOf({})).toEqual({ procedure: 'anova', variances: 'classic', postHoc: 'tukey' });
    expect(multiGroupTestOf({ multiGroup: { procedure: 'kruskal', variances: 'classic', postHoc: 'dunn' } }).procedure).toBe('kruskal');
    expect(MULTI_GROUP_INFO.anova.postHoc[0]).toBe('tukey');
    expect(MULTI_GROUP_INFO.kruskal.postHoc).toEqual(['dunn', 'conover', 'none']);
  });

  it('name the test', () => {
    expect(multiGroupHeading({ procedure: 'anova', variances: 'classic' })).toBe('One-way ANOVA');
    expect(multiGroupHeading({ procedure: 'anova', variances: 'welch' })).toBe("Welch's one-way ANOVA");
    expect(multiGroupHeading({ procedure: 'kruskal', variances: 'welch' })).toBe('Kruskal-Wallis test');
  });
});

describe('multiGroupRScript', () => {
  const labels = { g1: 'Control', g2: 'Treatment 1', g3: 'Treatment 2' };
  const columns = [{ id: 'g1', label: 'Control', values: PLANT_CTRL, missing: 0, excluded: 0 }, { id: 'g2', label: 'Treatment 1', values: PLANT_TRT1, missing: 0, excluded: 0 }, { id: 'g3', label: 'Treatment 2', values: PLANT_TRT2, missing: 0, excluded: 0 }];
  const input = { refusal: null, empty: [], skipped: [], grouped: false, families: [{ id: 'groups', label: '', columns }], columns };

  it('has the groups under the names of the table, and the rstatix calls the server makes, with the same options', () => {
    const script = multiGroupRScript(multiGroupRequest({ procedure: 'anova', variances: 'classic', postHoc: 'tukey' }, 0.9, input, true, true)!, labels, 'Plants');
    expect(script).toContain('library(rstatix)');
    expect(script).toContain('group = c(rep("Control", 10), rep("Treatment 1", 10), rep("Treatment 2", 10))');
    expect(script).toContain('value = c(4.17, 5.58, 5.18');
    expect(script).toContain('anova_test(data, value ~ group)');
    expect(script).toContain('oneway.test(value ~ group, data, var.equal = TRUE)');
    expect(script).toContain('tukey_hsd(data, value ~ group, conf.level = 0.9)');
    expect(script).toContain('levene_test(data, value ~ group)');
    expect(script).toContain('shapiro.test(log(x))');
  });

  it("runs Welch's ANOVA with Games-Howell, and Kruskal-Wallis with Dunn's test, as the server does", () => {
    const welch = multiGroupRScript(multiGroupRequest({ procedure: 'anova', variances: 'welch', postHoc: 'games_howell' }, 0.95, input, false, false)!, labels, 'Plants');
    expect(welch).toContain('welch_anova_test(data, value ~ group)');
    expect(welch).toContain('oneway.test(value ~ group, data, var.equal = FALSE)');
    expect(welch).toContain('games_howell_test(data, value ~ group, conf.level = 0.95)');
    expect(welch).not.toContain('shapiro.test');
    const kruskal = multiGroupRScript(multiGroupRequest({ procedure: 'kruskal', variances: 'classic', postHoc: 'dunn' }, 0.95, input, false, false)!, labels, 'Plants');
    expect(kruskal).toContain('kruskal_test(data, value ~ group)');
    expect(kruskal).toContain('kruskal_effsize(data, value ~ group)');
    expect(kruskal).toContain('dunn_test(data, value ~ group, p.adjust.method = "holm", detailed = TRUE)');
    const none = multiGroupRScript(multiGroupRequest({ procedure: 'anova', variances: 'classic', postHoc: 'none' }, 0.95, input, false, false)!, labels, 'Plants');
    expect(none).not.toContain('tukey_hsd');
    expect(none).toContain('no post-test');
  });
});
