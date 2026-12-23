import { expect, test } from '@playwright/test';
import { GAMMA63, VARIABLES63 } from '../src/model/inference/__tests__/multipleFamiliesReplies';
import { openApp, openProject } from './helpers';
import { multipleProjectJson } from './nonlinearProject';

/**
 * The Gamma regression (contract 63) in the browser: the Model chosen in the Options of the multiple regression, the request that carries it, the ratios of means and the F tests of the Results tab.
 * The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

// X = dose, the Y series: the concentration and the temperature.
const COLUMNS = [VARIABLES63[1].values, VARIABLES63[0].values, VARIABLES63[2].values];
type Sent = { procedure: string; options: { dependent: string; predictors: string[]; origin?: boolean; power?: number } };

test('Gamma regression: chosen as the Model, sent as its own procedure, and shown with ratios of means', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(GAMMA63)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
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
  await page.getByRole('combobox', { name: 'Model' }).selectOption('gamma');
  await expect(page.getByRole('checkbox', { name: /Through the origin/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].procedure).toBe('multiple_gamma');
  expect(sent[0].options).not.toHaveProperty('origin');
  expect(sent[0].options.predictors).toHaveLength(2);
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Ratio of means');
  await expect(table).toContainText('P value (F)');
  await expect(table).toContainText('1.352');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/ratio of means/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the Gamma regression of the concentration on dose and temperature', async ({ page }) => {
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
  await page.getByRole('combobox', { name: 'Model' }).selectOption('gamma');
  await page.getByRole('button', { name: 'Run' }).click();
  // R by hand (glm, Gamma("log"); profile confint, drop1(test = "F")): dose B 0.30146, ratio of means 1.3518 (1.1974 to 1.5225), F 20.82, P 5.39e-05; model F 12.75; dispersion 0.1786.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('1.352', { timeout: 30000 });
  await expect(table).toContainText('1.197 to 1.523');
  await expect(table).toContainText('0.1786');
  expect(errors).toEqual([]);
});
