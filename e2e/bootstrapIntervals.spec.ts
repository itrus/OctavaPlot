import { expect, test } from '@playwright/test';
import { BOOT82, PLAIN82, SERIES_82 } from '../src/model/inference/__tests__/curveResultReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { projectJson } from './nonlinearProject';

/**
 * The bootstrap intervals of a nonlinear fit (contract 82) in the browser: chosen in the Options with a number of resamples (checked), sent with the request, and shown in a tab of their own. The first
 * test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [SERIES_82[0].x, SERIES_82[0].y];
type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('bootstrap intervals chosen in Options: the number of resamples is checked, sent, and the percentile and BCa intervals shown', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(request.options.bootstrap ? BOOT82 : PLAIN82)) as { results: Array<{ id: string }> };
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DATA, { model: 'hyperbola', xScale: 'conc' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Bmax');
  expect(sent[0].options).not.toHaveProperty('bootstrap');
  await expect(page.getByRole('tab', { name: 'Bootstrap' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Options…' }).first().click();
  await optionsTab(page, 'More');
  await page.getByRole('checkbox', { name: /Bootstrap intervals/ }).check();
  await expect(page.getByRole('textbox', { name: 'Bootstrap resamples' })).toHaveValue('1000');
  await page.getByRole('textbox', { name: 'Bootstrap resamples' }).fill('50');
  await expect(page.getByText('The number of resamples must be a whole number from 200 to 5000.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Bootstrap resamples' }).fill('1000');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.bootstrap).toBe(1000);

  await page.getByRole('tab', { name: 'Bootstrap' }).click();
  const table = page.getByRole('table').first();
  await expect(table).toContainText('BCa CI');
  await expect(table).toContainText('97.52 to 107.7');
  await expect(table).toContainText('1000 of 1000');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the BCa interval of Bmax of twenty-one points from 1000 resamples', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(120000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DATA, { model: 'hyperbola', xScale: 'conc', bootstrap: 1000, quantities: [{ name: 'ratio', formula: 'bmax / kd' }] }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Bootstrap' }).click({ timeout: 60000 });
  // boot::boot.ci by hand (the same draws): Bmax percentile 97.52 to 107.7, BCa 97.52 to 107.7; the ratio BCa 15.55 to 19.56.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('97.52 to 107.7', { timeout: 30000 });
  await expect(table).toContainText('15.55 to 19.56');
  expect(errors).toEqual([]);
});
