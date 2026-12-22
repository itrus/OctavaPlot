import { expect, test } from '@playwright/test';
import { BETA58, VARIABLES58 } from '../src/model/inference/__tests__/contract58Replies';
import { openApp, openProject } from './helpers';
import { multipleProjectJson } from './nonlinearProject';

/**
 * The standardised coefficients and partial correlations of the multiple regression (contract 58) in the browser: the three columns of the Results tab and the sentence of the
 * Interpretation. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

// X = a, the first Y series = y, the second = b: y is explained by X and b.
const COLUMNS = [VARIABLES58[1].values, VARIABLES58[0].values, VARIABLES58[2].values];

test('multiple regression: shows the standardised coefficients and partial correlations', async ({ page }) => {
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { options: { dependent: string; predictors: string[] } };
    const json = JSON.parse(JSON.stringify(BETA58)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.options.dependent = request.options.dependent;
    json.options.predictors = request.options.predictors;
    json.results[0].id = request.options.dependent;
    (json.results[0].coefficients as Array<Record<string, unknown>>).forEach((c, i) => { if (i > 0) c.name = request.options.predictors[i - 1]; });
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, multipleProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Multiple regression/i }).first().click();
  await page.getByRole('button', { name: 'Run' }).click();
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Std. beta');
  await expect(table).toContainText('Semipartial r');
  await expect(table).toContainText('1.005');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/has the largest effect on/)).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the standardised coefficients of y on a and b', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, multipleProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Multiple regression/i }).first().click();
  await page.getByRole('button', { name: 'Run' }).click();
  // R by hand (lm, coefficients times sd(x) / sd(y)): beta 1.005055 for a and -0.006383 for b, partial 0.991589 and -0.048597.
  await expect(page.getByRole('table').first()).toContainText('1.005', { timeout: 30000 });
  await expect(page.getByRole('table').first()).toContainText('0.9916');
  expect(errors).toEqual([]);
});
