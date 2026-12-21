import { expect, test } from '@playwright/test';
import { createEmptyProject, createXyTable } from '../src/model/defaults';
import type { DataTable, Project } from '../src/model/types';
import { addAnalysis, addDataTable, setNonlinearTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { NL_CHECKS_REPLY, NL_CHECKS_X, NL_CHECKS_Y } from '../src/model/inference/__tests__/nonlinearChecksReply';
import { openApp, openProject } from './helpers';

/**
 * The checks of a nonlinear fit (contract 38) in the browser, with R's reply for these numbers supplied (a hyperbola; X = -1 is left out): the tests
 * on the Results tab, without the outlier test of a linear fit; each point with its leverage on the Residuals tab; the plots; the checks in words.
 */
function projectJson(): string {
  let p: Project = createEmptyProject();
  p = addDataTable('xy', 'xy', { sample: false })(p);
  const base = p.dataTables.find((t) => t.id === 'xy') as DataTable;
  const columns = [NL_CHECKS_X, NL_CHECKS_Y];
  const n = NL_CHECKS_X.length;
  const table: DataTable = {
    ...createXyTable('T', false, { kind: 'single' }),
    ...base,
    rowCount: n,
    rows: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, title: '' })),
    groups: columns.map((cells, gi) => ({ ...base.groups[Math.min(gi, base.groups.length - 1)], id: `xy-g${gi}`, name: ['Ligand', 'Bound'][gi], observations: cells.map((value, ri) => ({ id: `o${gi}-${ri}`, value })) })),
  };
  p = { ...p, dataTables: p.dataTables.map((t) => (t.id === 'xy' ? table : t)) };
  p = addAnalysis('nl', 'xy', 'nonlinear')(p);
  p = setNonlinearTest('nl', { model: 'hyperbola', xScale: 'conc' }, 0.95)(p);
  return stringifyProject({ ...p, name: 'nonlinear checks' });
}

test('a nonlinear regression shows the checks of its curve, each point with its leverage, the plots and the checks in words', async ({ page }, info) => {
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { input: { series: Array<{ id: string }> } };
    const reply = JSON.parse(JSON.stringify(NL_CHECKS_REPLY)) as { results: Array<{ id: string }> };
    reply.results[0].id = request.input.series[0].id;
    await route.fulfill({ json: reply });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();

  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Checks of the fit');
  await expect(sheet).toContainText('Constant spread (Breusch-Pagan on the fitted value, df 1)');
  await expect(sheet).toContainText('Lack of fit (F, df 7, 3)');
  await expect(sheet).toContainText('Points of high leverage');
  await expect(sheet).not.toContainText('Bonferroni');

  await page.getByRole('tab', { name: 'Residuals' }).click();
  const points = page.getByRole('table').first();
  await expect(points).toContainText('High leverage');
  await expect(points).not.toContainText("Cook's distance");
  // Twelve points and the header; the first point is the second value sent (X = 0).
  await expect(points.getByRole('row')).toHaveCount(13);
  await expect(page.getByText(/leverage of the tangent plane/)).toBeVisible();
  await page.locator('.results-scroller').screenshot({ path: info.outputPath('nonlinear-residuals-tab.png') });

  await page.getByRole('tab', { name: 'Residual plots' }).click();
  const plots = page.getByRole('img', { name: 'Plots of the residuals' });
  await expect(plots).toBeVisible();
  await expect(plots).toContainText('a diamond has a high leverage');
  // No point has a high leverage: the only diamond is the one of the legend.
  await expect(plots.locator('polygon')).toHaveCount(1);
  await page.locator('.results-scroller').screenshot({ path: info.outputPath('nonlinear-residual-plots.png') });

  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/no point had a high leverage/)).toBeVisible();
  await expect(page.getByText(/the leverage of the tangent plane/)).toBeVisible();
  expect(errors).toEqual([]);
});
