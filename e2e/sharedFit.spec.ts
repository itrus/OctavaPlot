import { expect, test } from '@playwright/test';
import { DR69, DR69_2, TWO_SERIES69 } from '../src/model/inference/__tests__/curveFitReplies';
import { openApp, openProject } from './helpers';
import { projectJson } from './nonlinearProject';

/**
 * The shared fit as a result (contract 69) in the browser: with two or more series the sheet shows, under each F test, the value the series have in common with its
 * standard error and interval, and the Interpretation gives it when the test did not reject sharing it. The first test supplies R's reply; the second runs only
 * when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const TWO = [DR69.x, DR69.y, DR69_2.y];

type Reply = { results: Array<Record<string, unknown>> };

test('the common value of a shared parameter is on the sheet and in the Interpretation', async ({ page }) => {
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { input: { series: Array<{ id: string }> } };
    const json = JSON.parse(JSON.stringify(TWO_SERIES69)) as Reply;
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(TWO, { model: 'dr4', xScale: 'conc', compareSeries: true }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Shared HillSlope: estimate (SE)');
  await expect(sheet).toContainText('1.48 (0.04153)');
  await expect(sheet).toContainText('Shared Bottom: estimate (SE)');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/The common HillSlope was 1\.48/).first()).toBeVisible();
  await expect(page.getByText(/The common Top was/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the Hill slope shared by two curves', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(TWO, { model: 'dr4', xScale: 'conc', compareSeries: true }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  // nls(y ~ b[g] + (t[g] - b[g]) / (1 + (e[g] / x)^h)): the common Hill slope 1.47996 (se 0.04153); one curve for both: Top 100.47 (se 1.489).
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Shared HillSlope: estimate (SE)', { timeout: 30000 });
  await expect(sheet).toContainText('1.48 (0.04153)');
  await expect(sheet).toContainText('100.5 (1.489)');
  expect(errors).toEqual([]);
});
