import { expect, test } from '@playwright/test';
import { COX91_DATA, COX91_TWO } from '../src/model/inference/__tests__/coxReplies';
import { openApp, openProject } from './helpers';
import { multipleProjectJson } from './nonlinearProject';

/**
 * The Cox regression with several predictors (contract 91) in the browser: the Model chosen in the Options of the multiple regression with the column that holds the events, the request that carries
 * it, the hazard ratios of the Results tab and the Proportional hazards tab. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

// X = age, Y = the time (explained at first), Y2 = the dose, Y3 = the event (1) or censoring (0).
const COLUMNS = [COX91_DATA.age, COX91_DATA.time, COX91_DATA.dose, COX91_DATA.event];
type Sent = { procedure: string; options: { dependent: string; predictors: string[]; event?: string; origin?: boolean; power?: number } };

test('Cox regression: chosen as the Model with its event column, sent as its own procedure, and shown with its tab', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(COX91_TWO)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.options.dependent = request.options.dependent;
    json.options.predictors = request.options.predictors;
    json.options.event = request.options.event;
    json.results[0].id = request.options.dependent;
    (json.results[0].coefficients as Array<Record<string, unknown>>).forEach((c, i) => { c.name = request.options.predictors[i]; });
    const ph = json.results[0].proportionalHazards as { byPredictor: Array<Record<string, unknown>> };
    ph.byPredictor.forEach((p, i) => { p.name = request.options.predictors[i]; });
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, multipleProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Multiple regression/i }).first().click();
  await page.getByRole('combobox', { name: 'Model' }).selectOption('cox');
  await expect(page.getByRole('checkbox', { name: /Through the origin/ })).toBeDisabled();
  // Without the column of events the window cannot be run.
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Event' }).selectOption({ label: 'Y3' });
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].procedure).toBe('multiple_cox');
  expect(sent[0].options).not.toHaveProperty('origin');
  expect(sent[0].options.predictors).toHaveLength(2);
  expect(sent[0].options.event).toBeTruthy();
  expect(sent[0].options.predictors).not.toContain(sent[0].options.event);
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Hazard ratio');
  await expect(table).toContainText('1.141');
  await page.getByRole('tab', { name: 'Proportional hazards', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('All predictors together');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/multiplies the hazard by/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the Cox regression of the time on age and dose', async ({ page }) => {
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
  await page.getByRole('combobox', { name: 'Model' }).selectOption('cox');
  await page.getByRole('combobox', { name: 'Event' }).selectOption({ label: 'Y3' });
  await page.getByRole('button', { name: 'Run' }).click();
  // By hand (the Efron partial likelihood maximised with optim): age B 0.13197 (SE 0.04085), hazard ratio 1.141; dose B 0.35751 (SE 0.13906), hazard ratio 1.43; model chi-squared 15.14 on 2 df.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('1.141', { timeout: 30000 });
  await expect(table).toContainText('1.43');
  await expect(table).toContainText('15.14');
  await page.getByRole('tab', { name: 'Proportional hazards', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('All predictors together');
  expect(errors).toEqual([]);
});
