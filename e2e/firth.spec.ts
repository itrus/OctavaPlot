import { expect, test } from '@playwright/test';
import { FIRTH_SEPARATED67, SEPARATED67 } from '../src/model/inference/__tests__/logisticDoseReplies';
import { openApp, openProject } from './helpers';
import { logisticProjectJson } from './nonlinearProject';

/**
 * Firth's logistic regression (contract 67) in the browser: the ordinary fit of separated data is refused with a hint, the option in the Options of the logistic regression sends options.firth, and the finite
 * estimates and the penalised tests are shown. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const COLUMNS = [SEPARATED67.x, SEPARATED67.y];

test('Firth regression: chosen in Options, sent as options.firth, and shown with penalised tests', async ({ page }) => {
  const sent: Array<{ procedure: string; options: { firth?: boolean } }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    sent.push(route.request().postDataJSON());
    const json = JSON.parse(JSON.stringify(FIRTH_SEPARATED67)) as { results: Array<Record<string, unknown>> };
    json.results[0].id = (route.request().postDataJSON() as { input: { series: Array<{ id: string }> } }).input.series[0].id;
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, logisticProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Logistic regression/i }).first().click();
  await page.getByRole('checkbox', { name: /Firth/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].procedure).toBe('logistic');
  expect(sent[0].options.firth).toBe(true);
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Penalised LR chi-squared');
  await expect(table).toContainText('Penalised log-likelihood');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/Firth penalised logistic regression/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: separated data are refused, and Firth gives B1 0.9706 with a profile interval 0.196 to 5.564', async ({ page }) => {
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
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByText(/Choose Firth's penalised regression/).first()).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Options…' }).first().click();
  await page.getByRole('checkbox', { name: /Firth/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  // R by hand (the penalised likelihood maximised with optim, its profile by brute force): B1 0.970656, penalised LR chi-squared 7.758753 (P 0.0053453), interval 0.196158 to 5.564239.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('0.9706', { timeout: 30000 });
  await expect(table).toContainText('0.1962 to 5.564');
  await expect(table).toContainText('7.759');
  expect(errors).toEqual([]);
});
