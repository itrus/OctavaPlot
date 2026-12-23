import { expect, test } from '@playwright/test';
import { POISSON_OFFSET61, VARIABLES61 } from '../src/model/inference/__tests__/multipleFamiliesReplies';
import { openApp, openProject } from './helpers';
import { multipleProjectJson } from './nonlinearProject';

/**
 * The multiple Poisson regression (contract 61) in the browser: the Model and the exposure chosen in the Options of the multiple regression, the request that carries them, the rate ratios and
 * the likelihood-ratio tests of the Results tab. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

// X = dose, the Y series: the count, the temperature and the days of exposure.
const COLUMNS = [VARIABLES61[1].values, VARIABLES61[0].values, VARIABLES61[2].values, VARIABLES61[3].values];
type Sent = { procedure: string; options: { dependent: string; predictors: string[]; offset?: string; origin?: boolean; power?: number }; input: { variables: Array<{ id: string }> } };

test('multiple Poisson regression: chosen as the Model with an exposure, sent as its own procedure, and shown with rate ratios', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(POISSON_OFFSET61)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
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
  await expect(page.getByRole('checkbox', { name: /Through the origin/ })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Exposure' }).selectOption({ index: 3 });
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].procedure).toBe('multiple_poisson');
  expect(sent[0].options).not.toHaveProperty('origin');
  expect(sent[0].options.offset).toBeTruthy();
  expect(sent[0].options.predictors).toHaveLength(2);
  expect(sent[0].options.predictors).not.toContain(sent[0].options.offset);
  expect(sent[0].input.variables.map((v) => v.id)).toContain(sent[0].options.offset);
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Rate ratio');
  await expect(table).toContainText('LR chi-squared');
  await expect(table).toContainText('1.46');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/adjusted|rate ratio/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the Poisson regression of the count on dose and temperature, days as the exposure', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Run' }).click();
  // R by hand (glm, poisson, offset = log(days); profile confint, drop1): dose B 0.37828, rate ratio 1.4598 (1.3298 to 1.6047), likelihood-ratio chi-squared 64.89, P 7.9e-16; dispersion 1.2879.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('1.46', { timeout: 30000 });
  await expect(table).toContainText('1.33 to 1.605');
  await expect(table).toContainText('1.288');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/rate of .* per /).first()).toBeVisible();
  expect(errors).toEqual([]);
});
