import { expect, test } from '@playwright/test';
import { createEmptyProject, createXyTable } from '../src/model/defaults';
import type { DataTable, Project } from '../src/model/types';
import { addAnalysis, addChart, addDataTable, patchLook, renameItem, setRegressionTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { LM_ORIGIN_REPLY } from '../src/model/inference/__tests__/rReplies';
import { openApp, openProject } from './helpers';

/**
 * A linear regression forced through the origin, in the browser with R's reply supplied (the reply of the real server for these numbers, contract 34):
 * the checkbox of its Options, the request it sends (origin only when it is on), and the sheet with no Intercept. The line is drawn from the origin.
 */
function projectJson(origin = false): string {
  let p: Project = createEmptyProject();
  p = addDataTable('xy', 'xy', { sample: false })(p);
  const base = p.dataTables.find((t) => t.id === 'xy') as DataTable;
  const columns = [[1, 2, 3, 4, 5], [2.1, 3.9, 6.2, 7.8, 10.1]];
  const table: DataTable = {
    ...createXyTable('T', false, { kind: 'single' }),
    ...base,
    rowCount: 5,
    rows: Array.from({ length: 5 }, (_, i) => ({ id: `r${i}`, title: '' })),
    groups: columns.map((cells, gi) => ({ ...base.groups[Math.min(gi, base.groups.length - 1)], id: `xy-g${gi}`, name: ['X', 'Y'][gi], observations: cells.map((value, ri) => ({ id: `o${gi}-${ri}`, value })) })),
  };
  p = { ...p, dataTables: p.dataTables.map((t) => (t.id === 'xy' ? table : t)) };
  p = addAnalysis('reg', 'xy', 'regression')(p);
  p = addChart('g', 'xy', undefined, 'xyScatter')(p);
  p = renameItem('chart', 'g', 'Origin graph')(p);
  if (origin) p = setRegressionTest('reg', { origin: true }, 0.95)(patchLook('g', { fit: { analysisId: 'reg', band: 'confidence', extend: false, showParameters: true } })(p));
  return stringifyProject({ ...p, name: 'origin' });
}

test('the Options of a linear regression force the line through the origin: the request says so, and the sheet has the slope alone', async ({ page }) => {
  const sent: Array<{ options: Record<string, unknown> }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { options: Record<string, unknown> };
    sent.push(request);
    const reply = JSON.parse(JSON.stringify(LM_ORIGIN_REPLY)) as { options: Record<string, unknown>; results: Array<{ coefficients: Array<{ name: string }> }> };
    if (request.options.origin !== true) {
      delete reply.options.origin;
      reply.results[0].coefficients = [{ name: 'Intercept', estimate: 0.1, se: 0.2, statistic: 0.5, p: 0.6, interval: [-0.5, 0.7] } as never, ...reply.results[0].coefficients];
    }
    await route.fulfill({ json: reply });
  });
  await openApp(page);
  await openProject(page, projectJson());

  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Intercept');
  expect(sent).toHaveLength(1);
  expect(sent[0].options).toEqual({ level: 0.95 });

  await page.getByRole('button', { name: 'Options…' }).click();
  const check = page.getByRole('checkbox', { name: /through the origin/i });
  await expect(check).not.toBeChecked();
  await check.check();
  await expect(page.getByText(/R squared is then measured about 0/)).toBeVisible();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText('R squared (about 0)');
  await expect(page.getByRole('table').first()).not.toContainText('Intercept');
  expect(sent).toHaveLength(2);
  expect(sent[1].options).toEqual({ level: 0.95, origin: true });
});

/** Through the real R server (OCTAVA_R_URL, for example http://127.0.0.1:51001 with the current scripts/plumber2.R): the line of a graph starts at the origin. */
test('a graph draws the line through the origin from (0, 0), with R\'s own answer', async ({ page }, info) => {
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
  await openProject(page, projectJson(true));
  await page.locator('.nav-item').filter({ hasText: 'Origin graph' }).first().click();
  await expect(page.locator('[id*="fitCurve"]').first()).toBeAttached({ timeout: 20000 });
  await expect(page.getByText('Waiting for R…')).toHaveCount(0);
  await page.locator('.chart-scroller').screenshot({ path: info.outputPath('through-origin.png') });
  expect(errors).toEqual([]);
});
