import { expect, test, type Page } from '@playwright/test';
import { createEmptyProject, createXyTable } from '../src/model/defaults';
import type { DataTable, NonlinearTest, Project, RegressionTest } from '../src/model/types';
import { addAnalysis, addDataTable, setNonlinearTest, setRegressionTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { EXP41, GROWTH_VS_DECAY, LINE_VS_QUADRATIC, QUAD } from '../src/model/inference/__tests__/curveFitReplies';
import { openApp, openProject } from './helpers';

/**
 * The comparison of two models of the same data (contract 41) in the browser: Compare with in the Options of a linear and a nonlinear regression, the request
 * it sends, the rows of the sheet, the Interpretation and (a nonlinear fit) the covariance ratio and DFBETAS of the Residuals tab. The first two tests supply R's
 * reply; the last runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R (for example OCTAVA_R_URL=http://127.0.0.1:51001).
 */

/** A project with one XY table of the columns given and an analysis of the kind given, with its settings. */
function projectJson(columns: number[][], kind: 'regression' | 'nonlinear', setting?: RegressionTest | NonlinearTest): string {
  let p: Project = createEmptyProject();
  p = addDataTable('xy', 'xy', { sample: false })(p);
  const base = p.dataTables.find((t) => t.id === 'xy') as DataTable;
  const rowCount = columns[0].length;
  const table: DataTable = {
    ...createXyTable('T', false, { kind: 'single' }),
    ...base,
    rowCount,
    rows: Array.from({ length: rowCount }, (_, i) => ({ id: `r${i}`, title: '' })),
    groups: columns.map((cells, gi) => ({ ...base.groups[Math.min(gi, base.groups.length - 1)], id: `xy-g${gi}`, name: ['X', 'Y'][gi], observations: cells.map((value, ri) => ({ id: `o${gi}-${ri}`, value })) })),
  };
  p = { ...p, dataTables: p.dataTables.map((t) => (t.id === 'xy' ? table : t)) };
  p = addAnalysis('an', 'xy', kind)(p);
  if (kind === 'regression' && setting) p = setRegressionTest('an', setting as RegressionTest, 0.95)(p);
  if (kind === 'nonlinear') p = setNonlinearTest('an', setting as NonlinearTest, 0.95)(p);
  return stringifyProject({ ...p, name: 'compare' });
}

/** Answers every request with the reply given for it (its series named as the request names it), and keeps the requests. */
async function answer(page: Page, reply: (options: Record<string, unknown>) => unknown) {
  const sent: Array<{ options: Record<string, unknown> }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };
    sent.push(request);
    const json = JSON.parse(JSON.stringify(reply(request.options))) as { results: Array<{ id: string }> };
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    await route.fulfill({ json });
  });
  return sent;
}

/** R's reply without the comparison: the answer to the analysis before a model is chosen to compare with. */
function withoutComparison(source: unknown): unknown {
  const reply = JSON.parse(JSON.stringify(source)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
  delete reply.options.compareWith;
  for (const g of reply.results) delete g.modelComparison;
  return reply;
}

test('Compare with in the Options of a linear regression: the request names the quadratic, the sheet and the Interpretation say which model the data support', async ({ page }, info) => {
  const sent = await answer(page, (options) => (options.compareWith ? LINE_VS_QUADRATIC : withoutComparison(LINE_VS_QUADRATIC)));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson([QUAD.x, QUAD.y], 'regression'));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Slope');
  await expect(page.getByRole('table').first()).not.toContainText('Comparison of models');
  expect(sent[0].options).toEqual({ level: 0.95 });

  await page.getByRole('button', { name: 'Options…' }).click();
  const compare = page.getByRole('combobox', { name: 'Compare with' });
  await expect(compare).toHaveValue('none');
  // The model fitted is not offered.
  await expect(compare.locator('option[value="1"]')).toHaveCount(0);
  await compare.selectOption('2');
  await expect(page.getByText(/extra sum-of-squares F test decides at 5%/)).toBeVisible();
  await page.getByRole('button', { name: 'Run' }).click();

  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Comparison of models');
  await expect(sheet).toContainText('F test of a straight line within a polynomial of degree 2 (df1, df2)');
  await expect(sheet).toContainText('495.2 (1, 5)');
  await expect(sheet).toContainText('A polynomial of degree 2 (F test)');
  expect(sent).toHaveLength(2);
  expect(sent[1].options).toEqual({ level: 0.95, compareWith: { origin: false, degree: 2 } });
  await page.locator('.results-scroller').screenshot({ path: info.outputPath('comparison-sheet.png') });

  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/the data support a polynomial of degree 2 over a straight line/)).toBeVisible();
  await expect(page.getByText(/Akaike weight/).first()).toBeVisible();

  // The choice is kept: the window opens with it.
  await page.getByRole('button', { name: 'Options…' }).click();
  await expect(page.getByRole('combobox', { name: 'Compare with' })).toHaveValue('2');
  expect(errors).toEqual([]);
});

test('a nonlinear regression compared with another curve: the comparison, and the covariance ratio and DFBETAS of each point', async ({ page }) => {
  const sent = await answer(page, () => GROWTH_VS_DECAY);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson([EXP41.x, EXP41.y], 'nonlinear', { model: 'expGrowth', xScale: 'conc', compareWith: 'expDecay' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();

  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Comparison of models');
  await expect(sheet).toContainText('The exponential growth (fitted): sum of squares (df)');
  await expect(sheet).toContainText('F test of the exponential growth within the exponential decay (df1, df2)');
  expect(sent[0].options).toEqual({ level: 0.95, model: 'expGrowth', xScale: 'conc', compareWith: { model: 'expDecay' } });

  await page.getByRole('tab', { name: 'Residuals' }).click();
  const points = page.getByRole('table').first();
  await expect(points).toContainText('Cov. ratio');
  await expect(points).toContainText('DFBETAS K');

  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/special case of it/).first()).toBeVisible();

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('tab', { name: 'Compare', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Curve to compare with' })).toHaveValue('expDecay');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: a four-parameter dose-response curve against three parameters, and a line against a quadratic', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const x = [0.01, 0.01, 0.03, 0.03, 0.1, 0.1, 0.3, 0.3, 1, 1, 3, 3, 10, 10, 30, 30];
  const y = [6.4538, 4.4538, 6.8036, 4.8036, 14.489, 12.089, 31.6564, 34.6564, 72.1917, 69.2917, 90.8664, 88.8664, 93.0049, 94.9049, 95.1068, 94.2068];
  await openApp(page);
  await openProject(page, projectJson([x, y], 'nonlinear', { model: 'dr4', xScale: 'conc', compareWith: 'dr3' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  const sheet = page.getByRole('table').first();
  // R: F(1, 12) = 92.30, P = 5.5e-7 (anova of the two nls fits).
  await expect(sheet).toContainText('92.3 (1, 12)', { timeout: 30000 });
  await expect(sheet).toContainText('The four-parameter dose-response curve (F test)');

  await openProject(page, projectJson([QUAD.x, QUAD.y], 'regression', { origin: false, compareWith: { origin: false, degree: 2 } }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('495.2 (1, 5)', { timeout: 30000 });
  expect(errors).toEqual([]);
});
