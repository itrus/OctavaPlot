import { expect, test } from '@playwright/test';
import { BOTH72, PAIRS72 } from '../src/model/inference/__tests__/blandReplies';
import { openApp, openProject } from './helpers';
import { blandProjectJson } from './nonlinearProject';

/**
 * The bootstrap intervals of the Deming and Passing-Bablok lines (contract 72) in the browser: the choice in the Options (offered only with a line), the request, and the rows of the sheet. The first
 * test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [PAIRS72.x, PAIRS72.y];

test('bootstrap intervals chosen in Options: offered with a line, validated, sent, and shown beside the jackknife intervals', async ({ page }) => {
  const sent: Array<{ options: Record<string, unknown>; input: { series: Array<{ id: string }> } }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as (typeof sent)[number];
    sent.push(request);
    const json = JSON.parse(JSON.stringify(BOTH72)) as { results: Array<{ id: string }> };
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, blandProjectJson(DATA, { scale: 'difference' }));
  await page.locator('.nav-item').filter({ hasText: /Bland-Altman/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Lower limit of agreement');

  await page.getByRole('button', { name: 'Options…' }).click();
  await expect(page.getByRole('checkbox', { name: /Bootstrap intervals/ })).toBeDisabled();
  await page.getByRole('checkbox', { name: /Deming regression/ }).check();
  await page.getByRole('checkbox', { name: /Passing-Bablok regression/ }).check();
  await page.getByRole('checkbox', { name: /Bootstrap intervals/ }).check();
  const resamples = page.getByRole('textbox', { name: 'Bootstrap resamples' });
  await expect(resamples).toHaveValue('1000');
  await resamples.fill('50');
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await resamples.fill('1000');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options).toEqual({ level: 0.95, scale: 'difference', deming: 1, passingBablok: true, bootstrap: 1000 });

  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('bootstrap CI of the slope (1000 resamples)');
  await expect(sheet).toContainText('1.084');
  await expect(sheet).toContainText('Cusum: H');
  await page.getByRole('button', { name: 'Options…' }).click();
  await expect(page.getByRole('textbox', { name: 'Bootstrap resamples' })).toHaveValue('1000');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: 1000 resamples of the ten pairs', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, blandProjectJson(DATA, { scale: 'difference', deming: 1, passingBablok: true, bootstrap: 1000 }));
  await page.locator('.nav-item').filter({ hasText: /Bland-Altman/i }).first().click();
  // R by hand (set.seed(20261222L), sample.int): Deming slope 1.084337 to 1.130631; Passing-Bablok slope 1.075 to 1.133333.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('1.084', { timeout: 30000 });
  await expect(sheet).toContainText('1.133');
  expect(errors).toEqual([]);
});
