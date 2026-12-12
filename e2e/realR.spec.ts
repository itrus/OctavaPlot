import { expect, test, type Page } from '@playwright/test';
import { createEmptyProject, createColumnTable, createContingencyTable } from '../src/model/defaults';
import type { DataTable, Project } from '../src/model/types';
import { addAnalysis, addChart, addDataTable, addLayout, setContingencyTest, setCorrelationTest, setLayoutResult, setMatchedTest, setMultiGroupTest, setLogRankTest, setRepeatedTest, setAssumptionsTest, setTwoWayTest, patchLook, renameItem, setOneSampleTest, setTwoGroupTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * Every analysis through the real R server, in the browser. Not part of the normal run: it needs R, so it runs only when OCTAVA_R_URL names
 * a server that runs the current scripts/plumber2.R (for example OCTAVA_R_URL=http://127.0.0.1:51001 npx playwright test e2e/realR.spec.ts).
 * The requests go to that server instead of the Vite proxy; each analysis is opened and must show results, with no error and no banner.
 */
const R_URL = process.env.OCTAVA_R_URL;
test.skip(!R_URL, 'OCTAVA_R_URL names no R server');

/** A table of the kind with these columns (null = empty cell) and the titles of the rows. */
function filled(base: DataTable, columns: Array<Array<number | null>>, titles: string[] = []): DataTable {
  const rows = Math.max(columns[0]?.length ?? 0, titles.length) + 1;
  return {
    ...base,
    rowCount: rows,
    rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, title: titles[i] ?? '' })),
    groups: columns.map((cells, gi) => ({
      ...base.groups[0],
      id: `${base.id}-g${gi}`,
      name: `Col ${gi + 1}`,
      observations: Array.from({ length: rows }, (_, ri) => ({ id: `${base.id}-o${gi}-${ri}`, value: cells[ri] ?? null })),
    })),
  };
}

function projectJson(): string {
  let p: Project = createEmptyProject();
  const put = (t: DataTable) => ({ ...p, dataTables: [...p.dataTables.filter((x) => x.id !== t.id), t] });
  // Measurements: three columns of ten values; binary outcomes of twelve subjects under three conditions; counts of three groups; pair counts.
  p = addDataTable('m', 'column', { sample: false })(p);
  p = put(filled(p.dataTables.find((t) => t.id === 'm') ?? createColumnTable('M', false), [[4.2, 5.1, 3.9, 6.2, 5.5, 4.8, 5.9, 4.1, 5.3, 6.0], [5.5, 6.1, 5.2, 7.3, 6.4, 5.9, 7.0, 5.6, 6.2, 7.1], [6.8, 7.4, 6.1, 8.2, 7.7, 6.9, 8.1, 6.5, 7.2, 8.4]]));
  p = addDataTable('b', 'column', { sample: false })(p);
  p = put(filled(p.dataTables.find((t) => t.id === 'b') ?? createColumnTable('B', false), [[1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1], [0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0], [0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0]]));
  p = addDataTable('c', 'contingency', { sample: false })(p);
  p = put(filled(p.dataTables.find((t) => t.id === 'c') ?? createContingencyTable('C', false), [[20, 10, 5], [12, 15, 8], [6, 14, 15]], ['Cured', 'Improved', 'No change']));
  p = addDataTable('q', 'contingency', { sample: false })(p);
  p = put(filled(p.dataTables.find((t) => t.id === 'q') ?? createContingencyTable('Q', false), [[20, 4], [12, 4]], ['Before +', 'Before -']));
  // A grouped table of two categories and two series with five replicates: the tests of groups are made for each category.
  p = addDataTable('gr', 'grouped', { sample: true, layout: { kind: 'replicates', n: 5 } })(p);
  const add = (id: string, table: string, kind: Parameters<typeof addAnalysis>[2]) => (p = addAnalysis(id, table, kind)(p));
  add('desc', 'm', 'descriptive');
  // An XY table: a linear regression of each series, and a graph that draws the line with its band from the same answer.
  p = addDataTable('xy', 'xy', { sample: true, layout: { kind: 'replicates', n: 3 } })(p);
  add('reg', 'xy', 'regression');
  p = addChart('gfit', 'xy', undefined, 'xyScatter')(p);
  p = renameItem('chart', 'gfit', 'Fitted line graph')(p);
  p = patchLook('gfit', { fit: { analysisId: 'reg', band: 'confidence', extend: false, showParameters: true } })(p);
  add('gone', 'gr', 'onesample');
  p = setOneSampleTest('gone', { procedure: 'one_sample_t', mu: 3, sides: 'two', adjust: 'holm' }, 0.95)(p);
  add('gtwo', 'gr', 'twogroup');
  p = setTwoGroupTest('gtwo', { procedure: 'two_sample_t', paired: false, variances: 'welch', hedges: false, sides: 'two', adjust: 'holm' }, 0.95)(p);
  add('gmany', 'gr', 'multigroup');
  p = setMultiGroupTest('gmany', { procedure: 'kruskal', variances: 'classic', postHoc: 'dunn' }, 0.95)(p);
  add('one', 'm', 'onesample');
  p = setOneSampleTest('one', { procedure: 'one_sample_t', mu: 5, sides: 'two', adjust: 'holm' }, 0.95)(p);
  add('two', 'm', 'twogroup');
  p = setTwoGroupTest('two', { procedure: 'two_sample_t', paired: true, variances: 'welch', hedges: true, sides: 'two' }, 0.95)(p);
  add('twoi', 'm', 'twogroup');
  p = setTwoGroupTest('twoi', { procedure: 'two_sample_t', paired: false, variances: 'welch', hedges: false, sides: 'two' }, 0.95)(p);
  add('many', 'm', 'multigroup');
  p = setMultiGroupTest('many', { procedure: 'anova', variances: 'classic', postHoc: 'tukey' }, 0.95)(p);
  add('cor', 'm', 'correlation');
  p = setCorrelationTest('cor', { method: 'spearman', sides: 'two', adjust: 'holm', pairs: 'all' }, 0.95)(p);
  for (const [id, procedure, comparison, interval] of [['rate', 'response_rate', 'fisher', 'wilson'], ['pair', 'two_by_two', 'chisq', 'wilson'], ['whole', 'table_test', 'fisher', 'wilson'], ['trend', 'proportion_trend', 'fisher', 'wilson']] as const) {
    add(id, 'c', 'contingency');
    p = setContingencyTest(id, { procedure, comparison, interval }, 0.9)(p);
  }
  add('mc', 'b', 'matched');
  p = setMatchedTest('mc', { procedure: 'mcnemar', test: 'exact' }, 0.95)(p);
  add('cq', 'b', 'matched');
  p = setMatchedTest('cq', { procedure: 'cochran_q', test: 'chisq' }, 0.95)(p);
  add('mp', 'q', 'matched');
  p = setMatchedTest('mp', { procedure: 'mcnemar', test: 'chisq' }, 0.95)(p);
  // The analyses added on 12 Dec 2026: log-rank (a survival table), repeated measures (the ANOVA and Friedman's test), assumption checks, a two-way ANOVA (the grouped table, with every comparison afterwards).
  p = addDataTable('sv', 'survival', { sample: true })(p);
  add('lr', 'sv', 'logrank');
  p = setLogRankTest('lr', { weights: 'logrank' }, 0.95)(p);
  add('rm', 'm', 'repeated');
  p = setRepeatedTest('rm', { procedure: 'rm_anova', postHoc: 'pairwise' }, 0.95)(p);
  add('fr', 'm', 'repeated');
  p = setRepeatedTest('fr', { procedure: 'friedman', postHoc: 'pairwise' }, 0.95)(p);
  add('as', 'm', 'assumptions');
  p = setAssumptionsTest('as', { center: 'median' }, 0.95)(p);
  add('tw', 'gr', 'twoway');
  p = setTwoWayTest('tw', { ssType: 'III', postHoc: 'series', repeated: false }, 0.95)(p);
  add('tw2', 'gr', 'twoway');
  p = setTwoWayTest('tw2', { ssType: 'II', postHoc: 'tukey', repeated: false }, 0.95)(p);
  add('tw3', 'gr', 'twoway');
  p = setTwoWayTest('tw3', { ssType: 'III', postHoc: 'categories', repeated: true }, 0.95)(p);
  // The sign test (one sample, and pairs), the Conover-Iman post-test of Kruskal-Wallis (the standardised residuals are in the test of the whole table above).
  add('sign1', 'm', 'onesample');
  p = setOneSampleTest('sign1', { procedure: 'sign_test', mu: 5, sides: 'two', adjust: 'none' }, 0.95)(p);
  add('sign2', 'm', 'twogroup');
  p = setTwoGroupTest('sign2', { procedure: 'paired_sign_test', paired: true, variances: 'welch', hedges: false, sides: 'two', adjust: 'none' }, 0.95)(p);
  add('kw', 'm', 'multigroup');
  p = setMultiGroupTest('kw', { procedure: 'kruskal', variances: 'classic', postHoc: 'conover' }, 0.95)(p);
  // A graph and a page with a part of two analyses.
  p = addChart('g', 'm', undefined, 'bar')(p);
  p = addLayout('lay', { arrangement: { kind: 'grid', cols: 4, rows: 1 } }, 'g')(p);
  p = setLayoutResult('lay', 1, 'r1', 'many', 'table', 'ANOVA')(p);
  p = setLayoutResult('lay', 2, 'r2', 'cq', 'interpretation', "Cochran's Q")(p);
  p = setLayoutResult('lay', 3, 'r3', 'many', 'plot', 'Estimation plot')(p);
  return stringifyProject({ ...p, name: 'real R' });
}

async function viaRealR(page: Page, sent: string[]) {
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    sent.push(path);
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
}

test('every analysis is calculated by the real R, shows results with no error, and the pages that hold their parts draw them', async ({ page }, info) => {
  test.setTimeout(120000);
  const sent: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await viaRealR(page, sent);
  await openApp(page);
  await openProject(page, projectJson());
  const names = await page.locator('.nav-item').evaluateAll((els) => els.map((e) => e.textContent ?? ''));
  const analyses = names.filter((n) => /analysis of|test of|statistics of|Correlation of|outcomes of|regression of|measures of|checks of|ANOVA of/i.test(n));
  expect(analyses.length).toBeGreaterThanOrEqual(25);
  for (const name of analyses) {
    await page.locator('.nav-item').filter({ hasText: name }).first().click();
    await expect(page.getByRole('table').first(), name).toBeVisible({ timeout: 20000 });
    await expect(page.locator('.field-error'), `${name}: an error is shown`).toHaveCount(0);
    await expect(page.locator('.test-running'), `${name}: still running`).toHaveCount(0, { timeout: 20000 });
    await page.locator('.analysis-view').screenshot({ path: info.outputPath(`${analyses.indexOf(name) + 1}-${name.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40)}.png`) });
  }
  expect(errors).toEqual([]);
  // The tests of groups of a column table draw the estimation plot above their sheet (a paired test joins each pair by a line).
  await page.locator('.nav-item').filter({ hasText: /three or more groups of Data 2/ }).first().click();
  await expect(page.locator('figure.estimation-plot svg')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Estimation plot' }).click();
  await expect(page.locator('figure.estimation-plot svg')).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole('tab')).toHaveText(['Results', 'Estimation plot', 'Interpretation', 'R input', 'R output']);
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.locator('.interpretation')).toContainText('Efron B.');
  await expect(page.locator('.interpretation')).toContainText('Cumming G.');
  // The graph draws the line and its band of the regression from the answer of R (its parameters are written on it).
  await page.locator('.nav-item').filter({ hasText: 'Fitted line graph' }).first().click();
  await expect(page.locator('[id*="fitCurve"]').first()).toBeAttached({ timeout: 20000 });
  await expect(page.locator('[id*="fitBand"]').first()).toBeAttached();
  await expect(page.getByText('Waiting for R…')).toHaveCount(0);
  await page.locator('.chart-scroller').screenshot({ path: info.outputPath('fitted-line-graph.png') });
  // The request of each analysis was sent once (the same request again is kept).
  expect(sent.filter((p) => p === '/v1/run').length).toBeGreaterThanOrEqual(15);
  // The page draws a part of two analyses from what R answered.
  await page.locator('.nav-item').filter({ hasText: 'Layout' }).first().click();
  await expect.poll(async () => (await page.locator('.layout-page > svg').evaluate((svg) => [...svg.querySelectorAll('text')].map((t) => t.textContent ?? ''))).includes('ANOVA')).toBe(true);
  await page.locator('.layout-page').screenshot({ path: info.outputPath('layout.png') });
  const texts = await page.locator('.layout-page > svg').evaluate((svg) => [...svg.querySelectorAll('text')].map((t) => t.textContent ?? ''));
  expect(texts.some((t) => t.includes("Cochran's Q test"))).toBe(true);
  // The estimation plot of the test of three groups, from the same answer.
  expect(texts.some((t) => t.includes('Mean difference'))).toBe(true);
  // The one-sample test of a column table has the plot too: each column minus the test value.
  await page.locator('.nav-item').filter({ hasText: /One-sample test of Data 2/i }).first().click();
  await page.getByRole('tab', { name: 'Estimation plot' }).click();
  await expect(page.locator('figure.estimation-plot svg')).toContainText('minus test value', { timeout: 20000 });
  // The paired test (the first of the two-group tests of this table) has the plot too: a line joins each pair.
  await page.locator('.nav-item').filter({ hasText: /test of two groups of Data 2/i }).first().click();
  await page.getByRole('tab', { name: 'Estimation plot' }).click();
  await expect(page.locator('figure.estimation-plot svg line[stroke="#808080"]:not([stroke-dasharray])').first()).toBeVisible({ timeout: 20000 });
  // Leaving the analysis and coming back keeps the tab it was left on.
  await page.locator('.nav-item').filter({ hasText: /three or more groups of Data 2/ }).first().click();
  await page.locator('.nav-item').filter({ hasText: /One-sample test of Data 2/i }).first().click();
  await expect(page.getByRole('tab', { name: 'Estimation plot' })).toHaveAttribute('aria-selected', 'true');
  // Back on the test of three groups, the plot is switched off in Options: the tab and its lines are gone, and so is the plot on the page.
  await page.locator('.nav-item').filter({ hasText: /three or more groups of Data 2/ }).first().click();
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('tab', { name: 'More' }).click();
  await page.getByRole('checkbox', { name: /Estimation plot tab/ }).uncheck();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('tab')).toHaveText(['Results', 'Interpretation', 'R input', 'R output'], { timeout: 20000 });
  await expect(page.locator('.interpretation')).not.toContainText('Efron B.');
});
