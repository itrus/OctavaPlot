import { expect, test, type Page } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import type { DataTable, Project } from '../src/model/types';
import { addAnalysis, addChart, addDataTable, renameItem, setNonlinearTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * The curve of a nonlinear regression drawn on a graph, through the real R server: with Draw on a graph in the bar of the results (a new graph),
 * and with Points with a fitted curve in the Type tab of a graph that has none. Runs only when OCTAVA_R_URL names a server that runs the current
 * scripts/plumber2.R (for example OCTAVA_R_URL=http://127.0.0.1:51001 npx playwright test e2e/fittedCurve.spec.ts).
 */
const R_URL = process.env.OCTAVA_R_URL;
test.skip(!R_URL, 'OCTAVA_R_URL names no R server');

const DOSES = [0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100];
/** A four-parameter curve with a little scatter that repeats (no random numbers: the test is the same every time). */
const curve = (ec50: number) => DOSES.map((x, i) => 5 + 95 / (1 + (ec50 / x) ** 1.1) + [1.5, -2, 0.5, -1, 2, -1.5, 1, -0.5, 0][i]);

function projectJson(): string {
  let p: Project = createEmptyProject();
  p = addDataTable('xy', 'xy', { sample: false })(p);
  const base = p.dataTables.find((t) => t.id === 'xy') as DataTable;
  const columns = [DOSES, curve(1), curve(6)];
  const rows = DOSES.length;
  const table: DataTable = {
    ...base,
    name: 'Dose response',
    rowCount: rows,
    rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, title: '' })),
    groups: columns.map((cells, gi) => ({ ...base.groups[Math.min(gi, base.groups.length - 1)], id: `xy-g${gi}`, name: ['Dose', 'Drug A', 'Drug B'][gi], observations: cells.map((value, ri) => ({ id: `o${gi}-${ri}`, value })) })),
  };
  p = { ...p, dataTables: p.dataTables.map((t) => (t.id === 'xy' ? table : t)) };
  p = addAnalysis('nl', 'xy', 'nonlinear')(p);
  p = setNonlinearTest('nl', { model: 'dr4', xScale: 'conc' }, 0.95)(p);
  p = addChart('g', 'xy', undefined, 'xyScatter')(p);
  p = renameItem('chart', 'g', 'Points only')(p);
  return stringifyProject({ ...p, name: 'curve' });
}

async function viaRealR(page: Page) {
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
}

test('the curve of a nonlinear regression is drawn from its results and from the Type tab of a graph', async ({ page }, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await viaRealR(page);
  await openApp(page);
  await openProject(page, projectJson());

  // From the results: Draw on a graph makes a new graph with the points, the curve and its band.
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Draw on a graph' }).click();
  await expect(page.locator('[id*="fitCurve"]').first()).toBeAttached({ timeout: 20000 });
  await expect(page.locator('[id*="fitBand"]').first()).toBeAttached();
  await expect(page.getByText('Waiting for R…')).toHaveCount(0);
  await page.locator('.chart-scroller').screenshot({ path: info.outputPath('from-results.png') });

  // From a graph of points only: its Type tab has Points with a fitted curve, which draws the same analysis.
  await page.locator('.nav-item').filter({ hasText: 'Points only' }).first().click();
  await expect(page.locator('[id*="fitCurve"]')).toHaveCount(0);
  const choice = page.getByRole('radio', { name: 'Points with a fitted curve' });
  if (!(await choice.isVisible())) await page.getByRole('button', { name: /^Graph$/ }).first().click();
  await choice.click();
  await expect(page.locator('[id*="fitCurve"]').first()).toBeAttached({ timeout: 20000 });
  await expect(choice).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('radio', { name: 'Points with a fitted line' })).toHaveAttribute('aria-checked', 'false');
  await page.locator('.chart-scroller').screenshot({ path: info.outputPath('from-type-tab.png') });
  expect(errors).toEqual([]);
});
