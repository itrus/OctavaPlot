import { expect, test } from '@playwright/test';
import { OVER_NEGBIN62, VARIABLES62 } from '../src/model/inference/__tests__/multipleFamiliesReplies';
import { openApp, openProject } from './helpers';
import { multipleProjectJson } from './nonlinearProject';

/**
 * Overdispersed counts (contract 62) in the browser: the Distribution chosen in the Options of the Poisson regression, the request that carries it, the theta and the test of overdispersion of the Results tab.
 * The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

// X = dose, the Y series: the count, the temperature and the days of exposure.
const COLUMNS = [VARIABLES62[1].values, VARIABLES62[0].values, VARIABLES62[2].values, VARIABLES62[3].values];
type Sent = { procedure: string; options: { dependent: string; predictors: string[]; offset?: string; family?: string } };

test('negative binomial regression: chosen as the Distribution, sent with its family, and shown with theta', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(OVER_NEGBIN62)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.options.dependent = request.options.dependent;
    json.options.predictors = request.options.predictors;
    json.options.offset = request.options.offset;
    json.results[0].id = request.options.dependent;
    (json.results[0].coefficients as Array<Record<string, unknown>>).forEach((c, i) => { if (i > 0) c.name = request.options.predictors[i - 1]; });
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, multipleProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Multiple regression/i }).first().click();
  await page.getByRole('combobox', { name: 'Model' }).selectOption('poisson');
  await page.getByRole('combobox', { name: 'Distribution' }).selectOption('negbin');
  await page.getByRole('combobox', { name: 'Exposure' }).selectOption({ index: 3 });
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].procedure).toBe('multiple_poisson');
  expect(sent[0].options.family).toBe('negbin');
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Theta of the negative binomial');
  await expect(table).toContainText('1.585');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/Theta of the negative binomial is 1.585/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: quasi-Poisson and the negative binomial of the overdispersed counts', async ({ page }) => {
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
  await page.getByRole('combobox', { name: 'Model' }).selectOption('poisson');
  await page.getByRole('combobox', { name: 'Exposure' }).selectOption({ index: 3 });
  await page.getByRole('combobox', { name: 'Distribution' }).selectOption('quasipoisson');
  await page.getByRole('button', { name: 'Run' }).click();
  // R by hand (glm, quasipoisson, offset = log(days)): dose B 0.31269 (SE 0.14585), rate ratio 1.367 (profile 1.0304 to 1.8296), F 5.688, P 0.0223; dispersion 6.563; overdispersion test t 2.069, P 0.0226.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('P value (F)', { timeout: 30000 });
  await expect(table).toContainText('1.03 to 1.83');
  await expect(table).toContainText('2.069');
  // R by hand (MASS::glm.nb): theta 1.5848 (SE 0.45005), dose rate ratio 1.3673 (1.0901 to 1.7216), chi-squared 7.330.
  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('combobox', { name: 'Distribution' }).selectOption('negbin');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(table).toContainText('1.585', { timeout: 30000 });
  await expect(table).toContainText('1.09 to 1.722');
  expect(errors).toEqual([]);
});
