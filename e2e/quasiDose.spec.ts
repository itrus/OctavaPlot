import { expect, test } from '@playwright/test';
import { DATA_A79, QUASI_A79 } from '../src/model/inference/__tests__/logisticDoseReplies';
import { openApp, openProject } from './helpers';
import { logisticProjectJson } from './nonlinearProject';

/**
 * The quasi-binomial dose-response (contract 79) in the browser: the choice in the Options of grouped data, the request, and the t and F tests of the Results tab. The first test supplies R's reply; the second
 * runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const COLUMNS = [DATA_A79.dose, DATA_A79.resp, DATA_A79.n];
type Sent = { procedure: string; options: Record<string, unknown> & { responders: string } };

test('quasi-binomial chosen with grouped data: sent, and shown with the F test and t tests', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(QUASI_A79)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    Object.assign(json.options, request.options);
    json.results[0].id = request.options.responders;
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, logisticProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Logistic regression/i }).first().click();
  await expect(page.getByRole('checkbox', { name: /Quasi-binomial/ })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Data' }).selectOption('grouped');
  await page.getByRole('checkbox', { name: /Quasi-binomial/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].procedure).toBe('dose_proportion');
  expect(sent[0].options.quasi).toBe(true);
  const table = page.getByRole('table').first();
  await expect(table).toContainText('F test of the slope');
  await expect(table).toContainText('55.17');
  await expect(table).toContainText('t (df 6)');
  await expect(table).not.toContainText('AIC');
  await page.getByRole('button', { name: 'Options…' }).click();
  await expect(page.getByRole('checkbox', { name: /Quasi-binomial/ })).toBeChecked();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the quasi-binomial fit of the eight doses, F 55.17 and ED50 21.08 with Fieller 14.77 to 33.33', async ({ page }) => {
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
  await page.getByRole('checkbox', { name: /Quasi-binomial/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  // R by hand (glm quasibinomial, anova F, MASS::dose.p, Fieller roots): dispersion 1.403587, F 55.16927 on 1 and 6 df, ED50 21.08079 (SE 3.103213, Fieller 14.77409 to 33.32780).
  const table = page.getByRole('table').first();
  await expect(table).toContainText('21.08', { timeout: 30000 });
  await expect(table).toContainText('14.77 to 33.33');
  await expect(table).toContainText('55.17');
  expect(errors).toEqual([]);
});
