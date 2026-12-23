import { expect, test } from '@playwright/test';
import { OUTLIER53, ROBUST_HUBER53 } from '../src/model/inference/__tests__/robustQuantileReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { regressionProjectJson } from './nonlinearProject';

/**
 * The robust regression (contract 53) in the browser: chosen in the Options of the linear regression, the request that carries it, the Robust fit and Robust weights tabs. The first
 * test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [OUTLIER53.x, OUTLIER53.y];
type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('robust fit: chosen in Options, sent with the request, and shown with the weights of the points', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(ROBUST_HUBER53)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.results.forEach((g, i) => {
      g.id = request.input.series[i]?.id ?? g.id;
      if (!request.options.robust) delete g.robust;
    });
    if (!request.options.robust) delete json.options.robust;
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(DATA, { origin: false }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Intercept');
  expect(sent[0].options).not.toHaveProperty('robust');
  await expect(page.getByRole('tab', { name: 'Robust fit' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'Added analyses');
  await page.getByRole('combobox', { name: 'Robust fit' }).selectOption('huber');
  await optionsTab(page, 'Model');
  await page.getByRole('combobox', { name: 'Weights' }).selectOption('1/x');
  await optionsTab(page, 'Added analyses');
  await expect(page.getByRole('combobox', { name: 'Robust fit' })).toBeDisabled();
  await optionsTab(page, 'Model');
  await page.getByRole('combobox', { name: 'Weights' }).selectOption('none');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.robust).toBe('huber');

  await page.getByRole('tab', { name: 'Robust fit' }).click();
  await expect(page.getByRole('table').first()).toContainText('2.015');
  await expect(page.getByRole('table').first()).toContainText('2.459');
  await page.getByRole('tab', { name: 'Robust weights' }).click();
  await expect(page.getByRole('table').first()).toContainText('Downweighted');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the robust line of ten points with an outlier', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(DATA, { origin: false, robust: 'huber' }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Robust fit' }).click({ timeout: 30000 });
  // R by hand (MASS::rlm, Huber): intercept 1.003195, slope 2.014737.
  await expect(page.getByRole('table').first()).toContainText('2.015');
  await page.getByRole('tab', { name: 'Robust weights' }).click();
  await expect(page.getByRole('table').first()).toContainText('Downweighted');
  expect(errors).toEqual([]);
});
