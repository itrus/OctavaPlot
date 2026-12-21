import { expect, test } from '@playwright/test';
import { createEmptyProject, createXyTable } from '../src/model/defaults';
import type { DataTable, Project } from '../src/model/types';
import { addAnalysis, addDataTable, addLayout, setLayoutResult } from '../src/state/commands';
import { GROW_PROFILE } from '../src/model/inference/__tests__/contract40Replies';
import { stringifyProject } from '../src/state/serialize';
import { BOXCOX_REPLY, BOXCOX_SERIES } from '../src/model/inference/__tests__/boxCoxReply';
import { LM_CHECKS_REPLY, LM_CHECKS_X, LM_CHECKS_Y } from '../src/model/inference/__tests__/checksReplies';
import { openApp, openProject } from './helpers';

/**
 * The checks of a linear regression (contracts 36 and 37) in the browser, with R's reply for these numbers supplied: the tests under the analysis of
 * variance on the Results tab, each point on the Residuals tab, the two plots on the Residual plots tab, and the checks in words on the Interpretation tab;
 * and the Box-Cox power of Y (contract 39), its profile on the Residual plots tab and the plots on a page of a layout (contract 40).
 */
function projectJson(columns: number[][] = [LM_CHECKS_X, LM_CHECKS_Y], withLayout = false): string {
  let p: Project = createEmptyProject();
  p = addDataTable('xy', 'xy', { sample: false })(p);
  const base = p.dataTables.find((t) => t.id === 'xy') as DataTable;
  const n = columns[0].length;
  const table: DataTable = {
    ...createXyTable('T', false, { kind: 'single' }),
    ...base,
    rowCount: n,
    rows: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, title: '' })),
    groups: columns.map((cells, gi) => ({ ...base.groups[Math.min(gi, base.groups.length - 1)], id: `xy-g${gi}`, name: ['Dose', 'Signal'][gi], observations: cells.map((value, ri) => ({ id: `o${gi}-${ri}`, value })) })),
  };
  p = { ...p, dataTables: p.dataTables.map((t) => (t.id === 'xy' ? table : t)) };
  p = addAnalysis('reg', 'xy', 'regression')(p);
  if (withLayout) {
    p = addLayout('lay', { arrangement: { kind: 'grid', cols: 1, rows: 1 } })(p);
    p = setLayoutResult('lay', 0, 'r1', 'reg', 'residualPlots', 'Residual plots')(p);
  }
  return stringifyProject({ ...p, name: 'checks' });
}

test('a linear regression shows the checks of its fit, each point on the Residuals tab, and the checks in words', async ({ page }, info) => {
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { input: { series: Array<{ id: string }> } };
    const reply = JSON.parse(JSON.stringify(LM_CHECKS_REPLY)) as { results: Array<{ id: string }> };
    reply.results[0].id = request.input.series[0].id;
    await route.fulfill({ json: reply });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();

  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Checks of the fit');
  await expect(sheet).toContainText('Lack of fit (F, df 5, 5)');
  await expect(sheet).toContainText('P value (Bonferroni)');

  await page.getByRole('tab', { name: 'Residuals' }).click();
  const points = page.getByRole('table').first();
  await expect(points).toContainText("Cook's distance");
  await expect(points).toContainText('DFBETAS Slope');
  // The header row names the DFFITS column; the two points past its limit name it under Influential by.
  await expect(points.getByRole('row').filter({ hasText: 'DFFITS' })).toHaveCount(3);
  await page.locator('.results-scroller').screenshot({ path: info.outputPath('residuals-tab.png') });

  await page.getByRole('tab', { name: 'Residual plots' }).click();
  const plots = page.getByRole('img', { name: 'Plots of the residuals' });
  await expect(plots).toBeVisible();
  await expect(plots.locator('polygon')).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Save plot as SVG' })).toBeVisible();
  await page.locator('.results-scroller').screenshot({ path: info.outputPath('residual-plots.png') });

  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/2 points were influential \(the point at X = 6, Y = 12\.9; the point at X = 7, Y = 13\.1\)/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a linear regression shows the Box-Cox power of Y under its checks, and the transformation suggested in words', async ({ page }) => {
  const growth = BOXCOX_SERIES[0];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { input: { series: Array<{ id: string }> } };
    const reply = JSON.parse(JSON.stringify(BOXCOX_REPLY)) as { results: Array<{ id: string }> };
    reply.results = [{ ...reply.results[0], id: request.input.series[0].id }];
    await route.fulfill({ json: reply });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson([growth.x, growth.y]));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();

  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Box-Cox power of Y, λ (95% CI)');
  await expect(sheet).toContainText('0.0234 [-0.164, 0.216]');
  await expect(sheet).toContainText('Suggested transformation of Y');
  await expect(sheet).toContainText('log Y (λ = 0)');

  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/log Y \(λ = 0\) lay within it/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('the Box-Cox profile is the third plot of the residuals, and the plots go on a page of a layout', async ({ page }, info) => {
  const growth = BOXCOX_SERIES[0];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { input: { series: Array<{ id: string }> } };
    const reply = JSON.parse(JSON.stringify(GROW_PROFILE)) as { results: Array<{ id: string }> };
    reply.results[0].id = request.input.series[0].id;
    await route.fulfill({ json: reply });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson([growth.x, growth.y], true));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Residual plots' }).click();
  const plots = page.getByRole('img', { name: 'Plots of the residuals' });
  await expect(plots).toContainText('Power of Y, λ');
  await expect(plots.locator('polyline')).toHaveCount(1);
  await page.locator('.results-scroller').screenshot({ path: info.outputPath('box-cox-profile.png') });

  await page.locator('.nav-item').filter({ hasText: 'Layout' }).first().click();
  const texts = async () => page.locator('.layout-page > svg').evaluate((svg) => [...svg.querySelectorAll('text')].map((t) => t.textContent ?? ''));
  await expect.poll(async () => (await texts()).includes('Normal quantile')).toBe(true);
  expect(await texts()).toContain('Residual plots');
  expect(await texts()).toContain('Power of Y, λ');
  await page.locator('.layout-page').screenshot({ path: info.outputPath('layout-residual-plots.png') });
  expect(errors).toEqual([]);
});
