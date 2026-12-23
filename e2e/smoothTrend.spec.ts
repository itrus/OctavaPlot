import { expect, test } from '@playwright/test';
import { SMOOTH_WAVE55, WAVE55 } from '../src/model/inference/__tests__/trendReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { regressionProjectJson } from './nonlinearProject';

/**
 * The smooth trend (contract 55) in the browser: chosen in the Options of the linear regression, the request that carries it, the Smooth trend tab and the Smooth trend plot tab. The first
 * test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [WAVE55.x, WAVE55.y];
type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('smooth trend: chosen in Options, sent with the request, and shown as a table and a plot with its band', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(SMOOTH_WAVE55)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.results.forEach((g, i) => {
      g.id = request.input.series[i]?.id ?? g.id;
      if (!request.options.smooth) delete g.smooth;
    });
    if (!request.options.smooth) delete json.options.smooth;
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(DATA, { origin: false }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Intercept');
  expect(sent[0].options).not.toHaveProperty('smooth');
  await expect(page.getByRole('tab', { name: 'Smooth trend' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('combobox', { name: 'Weights' }).selectOption('1/x');
  await optionsTab(page, 'Added analyses');
  await expect(page.getByRole('checkbox', { name: /Smooth trend/ })).toBeDisabled();
  await optionsTab(page, 'Model');
  await page.getByRole('combobox', { name: 'Weights' }).selectOption('none');
  await optionsTab(page, 'Added analyses');
  await page.getByRole('checkbox', { name: /Smooth trend/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.smooth).toBe(true);

  await page.getByRole('tab', { name: 'Smooth trend', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('6.534');
  await expect(page.getByRole('table').first()).toContainText('Effective degrees of freedom');
  await page.getByRole('tab', { name: 'Smooth trend plot' }).click();
  await expect(page.locator('svg').filter({ hasText: '95% confidence band' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the smooth trend of thirty points on a wave', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(DATA, { origin: false, smooth: true }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Smooth trend', exact: true }).click({ timeout: 30000 });
  // R by hand (mgcv::gam, REML): edf 6.534466, F 71.76262.
  await expect(page.getByRole('table').first()).toContainText('6.534');
  expect(errors).toEqual([]);
});
