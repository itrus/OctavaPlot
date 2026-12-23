import { expect, test } from '@playwright/test';
import { QUANTILE54, SPREAD54 } from '../src/model/inference/__tests__/robustQuantileReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { regressionProjectJson } from './nonlinearProject';

/**
 * The quantile regression (contract 54) in the browser: the percentiles typed in the Options of the linear regression, the request that carries them, the Quantile regression tab and
 * the Quantile plot tab. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [SPREAD54.x, SPREAD54.y];
type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('quantile regression: percentiles typed in Options, sent with the request, and shown as a table and a plot', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(QUANTILE54)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.results.forEach((g, i) => {
      g.id = request.input.series[i]?.id ?? g.id;
      if (!request.options.quantiles) delete g.quantile;
    });
    if (!request.options.quantiles) delete json.options.quantiles;
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(DATA, { origin: false }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Intercept');
  expect(sent[0].options).not.toHaveProperty('quantiles');
  await expect(page.getByRole('tab', { name: 'Quantile regression' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'Added analyses');
  await page.getByRole('textbox', { name: 'Quantile regression percentiles' }).fill('10 50 100');
  await expect(page.getByText('100 is not a percentile')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Quantile regression percentiles' }).fill('90 10 50');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.quantiles).toEqual([0.1, 0.5, 0.9]);

  await page.getByRole('tab', { name: 'Quantile regression' }).click();
  const table = page.getByRole('table').first();
  await expect(table).toContainText('50th percentile (median): Slope');
  await expect(table).toContainText('1.846');
  await page.getByRole('tab', { name: 'Quantile plot' }).click();
  await expect(page.locator('svg').filter({ hasText: '50th percentile (median)' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the lines at the 10th, 50th and 90th percentiles of twenty points', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(DATA, { origin: false, quantiles: [0.1, 0.5, 0.9] }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Quantile regression' }).click({ timeout: 30000 });
  // R by hand (quantreg::rq): slopes 1.586667, 1.846154, 2.578571.
  await expect(page.getByRole('table').first()).toContainText('1.587');
  await expect(page.getByRole('table').first()).toContainText('2.579');
  expect(errors).toEqual([]);
});
