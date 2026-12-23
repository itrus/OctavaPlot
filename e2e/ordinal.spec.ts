import { expect, test } from '@playwright/test';
import { ORD65, VARIABLES65 } from '../src/model/inference/__tests__/multipleFamiliesReplies';
import { openApp, openProject } from './helpers';
import { multipleProjectJson } from './nonlinearProject';

/**
 * The ordinal regression (contract 65) in the browser: the Model chosen in the Options of the multiple regression, the request that carries it, the odds ratios and thresholds of the Results tab, and the
 * Proportional odds and Classification tabs. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

// X = dose, the Y series: the grade (1 to 4) and the age.
const COLUMNS = [VARIABLES65[1].values, VARIABLES65[0].values, VARIABLES65[2].values];
type Sent = { procedure: string; options: { dependent: string; predictors: string[]; origin?: boolean; power?: number } };

test('ordinal regression: chosen as the Model, sent as its own procedure, and shown with its tabs', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(ORD65)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.options.dependent = request.options.dependent;
    json.options.predictors = request.options.predictors;
    json.results[0].id = request.options.dependent;
    (json.results[0].coefficients as Array<Record<string, unknown>>).forEach((c, i) => { c.name = request.options.predictors[i]; });
    const po = json.results[0].proportionalOdds as { byPredictor: Array<Record<string, unknown>> };
    po.byPredictor.forEach((p, i) => { p.name = request.options.predictors[i]; });
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, multipleProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Multiple regression/i }).first().click();
  await page.getByRole('combobox', { name: 'Model' }).selectOption('ordinal');
  await expect(page.getByRole('checkbox', { name: /Through the origin/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].procedure).toBe('multiple_ordinal');
  expect(sent[0].options).not.toHaveProperty('origin');
  expect(sent[0].options.predictors).toHaveLength(2);
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Odds ratio');
  await expect(table).toContainText('Threshold 1|2');
  await expect(table).toContainText('2.558');
  await page.getByRole('tab', { name: 'Proportional odds', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('All predictors together');
  await page.getByRole('tab', { name: 'Classification', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('Predicted 4');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/higher category rather than a lower one/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the ordinal regression of the grade on dose and age', async ({ page }) => {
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
  await page.getByRole('combobox', { name: 'Model' }).selectOption('ordinal');
  await page.getByRole('button', { name: 'Run' }).click();
  // R by hand (MASS::polr): dose B 0.93941 (SE 0.16112), odds ratio 2.558 (1.881 to 3.545); model chi-squared 39.59 on 2 df; thresholds -1.597, -0.092, 1.447.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('2.558', { timeout: 30000 });
  await expect(table).toContainText('1.881 to 3.545');
  await expect(table).toContainText('39.59');
  await page.getByRole('tab', { name: 'Proportional odds', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('1.462');
  expect(errors).toEqual([]);
});
