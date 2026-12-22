import { expect, test } from '@playwright/test';
import { LINES48 } from '../src/model/inference/__tests__/contract48Replies';
import { BLAND, PAIRS47 } from '../src/model/inference/__tests__/contract47Replies';
import { openApp, openProject } from './helpers';
import { blandProjectJson } from './nonlinearProject';

/**
 * The lines of the comparison of two methods (contract 48) in the browser: the Options (Deming with its error ratio, Passing-Bablok), the request, the rows of the sheet, the Comparison plot tab and
 * the Interpretation. The first test supplies R's replies; the last runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [PAIRS47.x, PAIRS47.y];

test('the lines are asked for in Options: the request carries them, and the sheet, the plot tab and the Interpretation show them', async ({ page }) => {
  const sent: Array<{ options: Record<string, unknown>; input: { series: Array<{ id: string }> } }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as (typeof sent)[number];
    sent.push(request);
    const json = JSON.parse(JSON.stringify(request.options.deming === undefined && request.options.passingBablok === undefined ? BLAND : LINES48)) as { results: Array<{ id: string }> };
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, blandProjectJson(DATA, { scale: 'difference' }));
  await page.locator('.nav-item').filter({ hasText: /Bland-Altman/i }).first().click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Lower limit of agreement');
  expect(sent[0].options).toEqual({ level: 0.95, scale: 'difference' });
  await expect(page.getByRole('tab', { name: 'Comparison plot' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('checkbox', { name: /Deming regression/ }).check();
  await page.getByRole('textbox', { name: 'Error ratio' }).fill('0');
  await expect(page.getByText('The error ratio must be a number above 0.')).toBeVisible();
  await page.getByRole('textbox', { name: 'Error ratio' }).fill('1');
  await page.getByRole('checkbox', { name: /Passing-Bablok regression/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(sheet).toContainText('Deming regression: slope (error ratio 1)');
  await expect(sheet).toContainText('Passing-Bablok regression: slope');
  expect(sent[1].options).toEqual({ level: 0.95, scale: 'difference', deming: 1, passingBablok: true });

  await page.getByRole('tab', { name: 'Comparison plot' }).click();
  await expect(page.locator('#result-tab-panel svg circle')).toHaveCount(10);
  await expect(page.locator('#result-tab-panel svg')).toContainText('Passing-Bablok');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/Deming regression \(error ratio 1\): slope 1\.11/)).toBeVisible();
  await expect(page.getByText(/Passing H, Bablok W\./)).toBeVisible();

  await page.getByRole('button', { name: 'Options…' }).click();
  await expect(page.getByRole('checkbox', { name: /Deming regression/ })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'Error ratio' })).toHaveValue('1');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the Deming and Passing-Bablok lines of the ten pairs', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, blandProjectJson(DATA, { scale: 'difference', deming: 1, passingBablok: true }));
  await page.locator('.nav-item').filter({ hasText: /Bland-Altman/i }).first().click();
  // R: Deming slope 1.11097 (jackknife SE 0.01208), Passing-Bablok slope 1.11111 (CI 1.075 to 1.12667) from 45 slopes.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('1.111', { timeout: 30000 });
  await expect(sheet).toContainText('45 (0)');
  await page.getByRole('tab', { name: 'Comparison plot' }).click();
  await expect(page.locator('#result-tab-panel svg circle')).toHaveCount(10);
  expect(errors).toEqual([]);
});
