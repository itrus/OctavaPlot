import { expect, test } from '@playwright/test';
import { SEGMENTED_BENT56, BENT56 } from '../src/model/inference/__tests__/trendReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { regressionProjectJson } from './nonlinearProject';

/**
 * The segmented regression (contract 56) in the browser: chosen in the Options of the linear regression, the request that carries it, the Segmented regression tab and the Segmented plot tab. The first
 * test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [BENT56.x, BENT56.y];
type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('segmented regression: chosen in Options, sent with the request, and shown as a table and a plot with the breakpoint', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(SEGMENTED_BENT56)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.results.forEach((g, i) => {
      g.id = request.input.series[i]?.id ?? g.id;
      if (!request.options.segmented) delete g.segmented;
    });
    if (!request.options.segmented) delete json.options.segmented;
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(DATA, { origin: false }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Intercept');
  expect(sent[0].options).not.toHaveProperty('segmented');
  await expect(page.getByRole('tab', { name: 'Segmented regression' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('combobox', { name: 'Weights' }).selectOption('1/x');
  await optionsTab(page, 'Added analyses');
  await expect(page.getByRole('checkbox', { name: /Segmented regression/ })).toBeDisabled();
  await optionsTab(page, 'Model');
  await page.getByRole('combobox', { name: 'Weights' }).selectOption('none');
  await optionsTab(page, 'Added analyses');
  await page.getByRole('checkbox', { name: /Segmented regression/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.segmented).toBe(true);

  await page.getByRole('tab', { name: 'Segmented regression', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('10.82');
  await expect(page.getByRole('table').first()).toContainText('Breakpoint (X)');
  await page.getByRole('tab', { name: 'Segmented plot' }).click();
  await expect(page.locator('svg').filter({ hasText: 'Breakpoint 10.82' }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the segmented regression of twenty-four points on two lines', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(DATA, { origin: false, segmented: true }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Segmented regression', exact: true }).click({ timeout: 30000 });
  // R by hand (a profile over the breakpoint, then nls): breakpoint 10.8217882, F 158.2915.
  await expect(page.getByRole('table').first()).toContainText('10.82');
  expect(errors).toEqual([]);
});
