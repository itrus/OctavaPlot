import { expect, test } from '@playwright/test';
import { MULTI64, VARIABLES64 } from '../src/model/inference/__tests__/multipleFamiliesReplies';
import { openApp, openProject } from './helpers';
import { multipleProjectJson } from './nonlinearProject';

/**
 * The multinomial regression (contract 64) in the browser: the Model and the reference category chosen in the Options of the multiple regression, the request that carries them, the coefficients of each
 * category, and the Predictors and Classification tabs. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

// X = dose, the Y series: the type (1, 2 or 3) and the age.
const COLUMNS = [VARIABLES64[1].values, VARIABLES64[0].values, VARIABLES64[2].values];
type Sent = { procedure: string; options: { dependent: string; predictors: string[]; reference?: number; origin?: boolean; power?: number } };

test('multinomial regression: chosen as the Model with a reference, sent as its own procedure, and shown with its tabs', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(MULTI64)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.options.dependent = request.options.dependent;
    json.options.predictors = request.options.predictors;
    json.results[0].id = request.options.dependent;
    const names = ['Intercept', ...request.options.predictors];
    for (const m of json.results[0].models as Array<{ coefficients: Array<Record<string, unknown>> }>) m.coefficients.forEach((c, i) => { c.name = names[i]; });
    (json.results[0].predictors as Array<Record<string, unknown>>).forEach((p, i) => { p.name = request.options.predictors[i]; });
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, multipleProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Multiple regression/i }).first().click();
  await page.getByRole('combobox', { name: 'Model' }).selectOption('multinomial');
  await expect(page.getByRole('checkbox', { name: /Through the origin/ })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Reference category' }).selectOption('2');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].procedure).toBe('multiple_multinomial');
  expect(sent[0].options.reference).toBe(2);
  expect(sent[0].options).not.toHaveProperty('origin');
  expect(sent[0].options.predictors).toHaveLength(2);
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Relative risk ratio');
  await expect(table).toContainText('2.202');
  await page.getByRole('tab', { name: 'Predictors', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('13.46');
  await page.getByRole('tab', { name: 'Classification', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('Predicted 3');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/relative risk ratios/i).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the multinomial regression of the type on dose and age', async ({ page }) => {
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
  await page.getByRole('combobox', { name: 'Model' }).selectOption('multinomial');
  await page.getByRole('button', { name: 'Run' }).click();
  // R by hand (nnet::multinom, reference 1): dose of type 2 against 1: B 0.78920 (SE 0.23421), relative risk ratio 2.202; model chi-squared 15.107 on 4 df; dose 13.457 on 2 df; 64.4% classified correctly.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('2.202', { timeout: 30000 });
  await expect(table).toContainText('15.11');
  await expect(table).toContainText('64.4%');
  await page.getByRole('tab', { name: 'Predictors', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('13.46');
  expect(errors).toEqual([]);
});
