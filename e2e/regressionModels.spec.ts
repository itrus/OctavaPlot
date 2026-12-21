import { expect, test, type Page } from '@playwright/test';
import { createEmptyProject, createXyTable } from '../src/model/defaults';
import type { DataTable, Project, RegressionTest } from '../src/model/types';
import { addAnalysis, addChart, addDataTable, patchLook, renameItem, setRegressionTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { POLY_REPLY, POLY_X, POLY_Y } from '../src/model/inference/__tests__/polynomialReply';
import { LM_ORIGIN_REPLY } from '../src/model/inference/__tests__/rReplies';
import { openApp, openProject } from './helpers';

/**
 * The models of a linear regression in the browser, with R's reply supplied (the replies of the real server for these numbers): a line forced through the
 * origin (contract 34) and a polynomial (contract 35). The Model of its Options, the request it sends (origin or degree only when chosen), the sheet, and
 * the fit on a graph: a line from the origin, a curve over the data.
 */
const ORIGIN_DATA = [[1, 2, 3, 4, 5], [2.1, 3.9, 6.2, 7.8, 10.1]];

function projectJson(columns: number[][], setting?: RegressionTest): string {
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
  p = addAnalysis('reg', 'xy', 'regression')(p);
  p = addChart('g', 'xy', undefined, 'xyScatter')(p);
  p = renameItem('chart', 'g', 'Fit graph')(p);
  p = patchLook('g', { fit: { analysisId: 'reg', band: 'confidence', extend: false, showParameters: false } })(p);
  if (setting) p = setRegressionTest('reg', setting, 0.95)(p);
  return stringifyProject({ ...p, name: 'models' });
}

/** A reply of R taken as the answer to a straight line with an intercept: the options and coefficients of the reply made into those of a line. */
function asStraightLine(source: unknown): unknown {
  const reply = JSON.parse(JSON.stringify(source)) as { options: Record<string, unknown>; results: Array<{ coefficients: Array<{ name: string }> }> };
  delete reply.options.origin;
  delete reply.options.degree;
  const coefficient = (name: string) => ({ name, estimate: 0.5, se: 0.2, statistic: 2.5, p: 0.04, interval: [0.05, 0.95] }) as never;
  reply.results[0].coefficients = [coefficient('Intercept'), coefficient('Slope')];
  return reply;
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

const openRegression = (page: Page) => page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
const model = (page: Page) => page.getByRole('combobox', { name: 'Model' });

test('the Options of a linear regression force the line through the origin: the request says so, and the sheet has the slope alone', async ({ page }) => {
  const sent = await answer(page, (options) => (options.origin === true ? LM_ORIGIN_REPLY : asStraightLine(LM_ORIGIN_REPLY)));
  await openApp(page);
  await openProject(page, projectJson(ORIGIN_DATA));

  await openRegression(page);
  await expect(page.getByRole('table').first()).toContainText('Intercept');
  expect(sent).toHaveLength(1);
  expect(sent[0].options).toEqual({ level: 0.95 });

  await page.getByRole('button', { name: 'Options…' }).click();
  await expect(model(page)).toHaveValue('line');
  await model(page).selectOption('origin');
  await expect(page.getByText(/R squared is then measured about 0/)).toBeVisible();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText('R squared (about 0)');
  await expect(page.getByRole('table').first()).not.toContainText('Intercept');
  expect(sent).toHaveLength(2);
  expect(sent[1].options).toEqual({ level: 0.95, origin: true });
});

test('the Options of a linear regression fit a polynomial: the request has the degree, the sheet a row for each power, and the graph a curve over the data', async ({ page }) => {
  const sent = await answer(page, (options) => (options.degree === 2 ? POLY_REPLY : asStraightLine(POLY_REPLY)));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson([POLY_X, POLY_Y]));

  await openRegression(page);
  await expect(page.getByRole('table').first()).toContainText('Slope');
  expect(sent[0].options).toEqual({ level: 0.95 });

  await page.getByRole('button', { name: 'Options…' }).click();
  await model(page).selectOption('2');
  await expect(page.getByText(/not to be trusted beyond the data/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Run' }).click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('x^2');
  await expect(sheet).toContainText('ANOVA: Polynomial (X, X^2)');
  await expect(sheet).not.toContainText('Slope');
  expect(sent).toHaveLength(2);
  expect(sent[1].options).toEqual({ level: 0.95, degree: 2 });

  // The graph draws the stored fit (no new request): 101 points of R's grid lie over the data, x = 0 to 10.
  await page.locator('.nav-item').filter({ hasText: 'Fit graph' }).first().click();
  const curve = page.locator('[id*="fitCurve"]').first();
  await expect(curve).toBeAttached({ timeout: 20000 });
  const d = await curve.evaluate((el) => el.getAttribute('d') ?? el.querySelector('path')?.getAttribute('d') ?? '');
  expect(d.match(/[ML]/g)?.length).toBe(101);
  expect(sent).toHaveLength(2);
  expect(errors).toEqual([]);
});

/** Through the real R server (OCTAVA_R_URL, for example http://127.0.0.1:51001 with the current scripts/plumber2.R). */
for (const [name, columns, setting, file] of [
  ['a graph draws the line through the origin from (0, 0), with R\'s own answer', ORIGIN_DATA, { origin: true }, 'through-origin.png'],
  ['a graph draws the polynomial of degree 3 over the data, with R\'s own answer', [POLY_X, POLY_Y], { origin: false, degree: 3 }, 'polynomial.png'],
] as const) {
  test(name, async ({ page }, info) => {
    const R_URL = process.env.OCTAVA_R_URL;
    test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
    test.setTimeout(60000);
    await page.route('**/api/stats/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
      await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openApp(page);
    await openProject(page, projectJson(columns.map((c) => [...c]), setting));
    await page.locator('.nav-item').filter({ hasText: 'Fit graph' }).first().click();
    await expect(page.locator('[id*="fitCurve"]').first()).toBeAttached({ timeout: 20000 });
    await expect(page.getByText('Waiting for R…')).toHaveCount(0);
    await page.locator('.chart-scroller').screenshot({ path: info.outputPath(file) });
    expect(errors).toEqual([]);
  });
}
