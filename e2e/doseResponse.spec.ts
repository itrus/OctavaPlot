import { expect, test } from '@playwright/test';
import { DOSE_PROBIT66, VARIABLES66 } from '../src/model/inference/__tests__/logisticDoseReplies';
import { openApp, openProject } from './helpers';
import { logisticProjectJson } from './nonlinearProject';

/**
 * The dose-response of proportions (contract 66) in the browser: Grouped data chosen in the Options of the logistic regression, the request that carries the dose, the responders and the group size,
 * the ED values of the Results tab, the doses table and the Dose-response curve tab. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const COLUMNS = ['dose', 'resp', 'n'].map((id) => (VARIABLES66.find((v) => v.id === id)?.values ?? []) as number[]);
type Sent = { procedure: string; options: { dose: string; responders: string; total: string; link?: string; xAt?: number } };

test('dose-response of proportions: chosen as grouped data, sent as its own procedure, and shown with its tabs', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(DOSE_PROBIT66)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    Object.assign(json.options, request.options);
    json.results[0].id = request.options.responders;
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, logisticProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Logistic regression/i }).first().click();
  await page.getByRole('combobox', { name: 'Data' }).selectOption('grouped');
  await page.getByRole('combobox', { name: 'Link' }).selectOption('probit');
  await page.getByRole('textbox', { name: 'Response for the dose' }).fill('90');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].procedure).toBe('dose_proportion');
  expect(sent[0].options).toMatchObject({ link: 'probit', xAt: 90 });
  expect(new Set([sent[0].options.dose, sent[0].options.responders, sent[0].options.total]).size).toBe(3);
  const table = page.getByRole('table').first();
  await expect(table).toContainText('ED50');
  await expect(table).toContainText('22.47');
  await expect(table).toContainText('ED90');
  await page.getByRole('tab').nth(1).click();
  await expect(page.getByRole('table').first()).toContainText('Observed rate');
  await page.getByRole('tab', { name: 'Dose-response curve' }).click();
  await expect(page.locator('svg').filter({ hasText: 'Proportion of responders' }).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/Fieller interval/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the logit dose-response of the eight doses, ED50 21.08 with Fieller 16.65 to 27.81', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, logisticProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Logistic regression/i }).first().click();
  await page.getByRole('combobox', { name: 'Data' }).selectOption('grouped');
  await page.getByRole('button', { name: 'Run' }).click();
  // R by hand (glm, MASS::dose.p, a brute-force Fieller interval): B1 0.1041811, ED50 21.08079 (SE 2.619341, Fieller 16.6482 to 27.80606), LR chi-squared 77.43487, deviance 9.301289 on 6 df.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('21.08', { timeout: 30000 });
  await expect(table).toContainText('16.65 to 27.81');
  await expect(table).toContainText('77.43');
  await expect(table).toContainText('9.301');
  await page.getByRole('tab', { name: 'Dose-response curve' }).click();
  await expect(page.locator('svg').filter({ hasText: 'Proportion of responders' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});
