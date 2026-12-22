import { expect, test } from '@playwright/test';
import { VARIABLES59 } from '../src/model/inference/__tests__/contract59Replies';
import { CAL60 } from '../src/model/inference/__tests__/contract60Replies';
import { openApp, openProject } from './helpers';
import { multipleProjectJson } from './nonlinearProject';

/**
 * The multiple logistic regression (contract 59) in the browser: the Model chosen in the Options of the multiple regression, the request that carries it, the odds ratios and the likelihood-ratio tests
 * of the Results tab. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

// X = age, the Y series: the event, the dose and the marker: the event is explained by X and the others.
const COLUMNS = [VARIABLES59[1].values, VARIABLES59[0].values, VARIABLES59[2].values, VARIABLES59[3].values];
type Sent = { procedure: string; options: { dependent: string; predictors: string[]; origin?: boolean; power?: number } };

test('multiple logistic regression: chosen as the Model, sent as its own procedure, and shown with odds ratios', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(CAL60)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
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
  await page.getByRole('combobox', { name: 'Model' }).selectOption('logistic');
  await expect(page.getByRole('checkbox', { name: /Through the origin/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].procedure).toBe('multiple_logistic');
  expect(sent[0].options).not.toHaveProperty('origin');
  expect(sent[0].options.predictors).toHaveLength(3);
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Odds ratio');
  await expect(table).toContainText('LR chi-squared');
  await expect(table).toContainText('1.494');
  await page.getByRole('tab', { name: 'Calibration', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('Events expected');
  await page.getByRole('tab', { name: 'Calibration plot' }).click();
  await expect(page.locator('svg').filter({ hasText: 'Perfect calibration' }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/adjusted odds ratio/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the logistic regression of the event on age, dose and marker', async ({ page }) => {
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
  await page.getByRole('combobox', { name: 'Model' }).selectOption('logistic');
  await page.getByRole('button', { name: 'Run' }).click();
  // R by hand (glm, profile confint, drop1): dose B 0.40127, odds ratio 1.4937 (1.1115 to 2.1370), likelihood-ratio chi-squared 7.398, P 0.0065.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('1.494', { timeout: 30000 });
  await expect(table).toContainText('1.111 to 2.137');
  // R by hand (eight groups of five rows): Hosmer-Lemeshow chi-squared 3.2298 on 6 df, P 0.7795.
  await page.getByRole('tab', { name: 'Calibration', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('Events observed');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/Hosmer-Lemeshow chi-squared\(6\) = 3.23/).first()).toBeVisible();
  expect(errors).toEqual([]);
});
