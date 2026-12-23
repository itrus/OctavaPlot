import { expect, test } from '@playwright/test';
import { DATA75, INTER75 } from '../src/model/inference/__tests__/multipleReplies';
import { openApp, openProject } from './helpers';
import { multipleProjectJson } from './nonlinearProject';

/**
 * The interactions of the multiple linear regression (contract 75) in the browser: the choice in the Options, the request that carries it and the product terms in the table. The first test
 * supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

// X = a, the first Y series = y (explained), then b and c.
const COLUMNS = [DATA75.a, DATA75.y, DATA75.b, DATA75.c];
type Sent = { options: { dependent: string; predictors: string[]; interactions?: boolean } };

test('interactions chosen in Options: sent with the request, and the product terms are in the table', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(INTER75)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    // The reply names the predictors a, b and c; the request names them by the IDs of the columns.
    const rename = (name: string) => name.split(' \u00d7 ').map((id) => (({ a: request.options.predictors[0], b: request.options.predictors[1], c: request.options.predictors[2] }) as Record<string, string>)[id] ?? id).join(' \u00d7 ');
    json.options.dependent = request.options.dependent;
    json.options.predictors = request.options.predictors;
    if (!request.options.interactions) delete json.options.interactions;
    json.results[0].id = request.options.dependent;
    (json.results[0].coefficients as Array<{ name: string }>).forEach((c) => { if (c.name !== 'Intercept') c.name = rename(c.name); });
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, multipleProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Multiple regression/i }).first().click();
  // The window of the settings opens by itself on the first visit.
  await page.getByRole('checkbox', { name: /Interactions/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.some((s) => s.options.interactions === true)).toBe(true);
  const table = page.getByRole('table').first();
  await expect(table).toContainText('\u00d7');
  await expect(table).toContainText('1.487');
  await page.getByRole('button', { name: 'Options…' }).first().click();
  await expect(page.getByRole('checkbox', { name: /Interactions/ })).toBeChecked();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the interactions of y with a, b and c', async ({ page }) => {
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
  // The window of the settings opens by itself on the first visit.
  await page.getByRole('checkbox', { name: /Interactions/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  // lm of the centred variables by hand: a x b 1.4868756 (SE 0.0330148), R squared 0.9987224.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('1.487', { timeout: 30000 });
  await expect(table).toContainText('18.53');
  expect(errors).toEqual([]);
});
