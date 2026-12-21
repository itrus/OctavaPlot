import { expect, test } from '@playwright/test';
import { BLAND, BLAND_RATIO, PAIRS47 } from '../src/model/inference/__tests__/contract47Replies';
import { openApp, openProject } from './helpers';
import { blandProjectJson, pagedPlotJson } from './nonlinearProject';

/**
 * The Bland-Altman agreement (contract 47) in the browser: the Options, the request, the sheet, the plot tab and the Interpretation. The first test supplies R's replies; the
 * last runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [PAIRS47.x, PAIRS47.y];

test('an agreement analysis: the request carries the scale, and the tab, the sheet and the Interpretation show the result', async ({ page }) => {
  const sent: Array<{ options: Record<string, unknown>; input: { series: Array<{ id: string }> } }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as (typeof sent)[number];
    sent.push(request);
    const json = JSON.parse(JSON.stringify(request.options.scale === 'ratio' ? BLAND_RATIO : BLAND)) as { results: Array<{ id: string }> };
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
  await expect(sheet).toContainText('2.04');
  expect(sent[0].options).toEqual({ level: 0.95, scale: 'difference' });

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('combobox', { name: 'Scale of the differences' }).selectOption('ratio');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(sheet).toContainText('mean ratio B / A');
  expect(sent[1].options).toEqual({ level: 0.95, scale: 'ratio' });

  await page.getByRole('tab', { name: 'Bland-Altman plot' }).click();
  await expect(page.locator('#result-tab-panel svg circle')).toHaveCount(10);
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/on average it read 1\.076 times/)).toBeVisible();

  await page.getByRole('button', { name: 'Options…' }).click();
  await expect(page.getByRole('combobox', { name: 'Scale of the differences' })).toHaveValue('ratio');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the bias, the limits and the proportional bias of the ten pairs', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, blandProjectJson(DATA, { scale: 'difference' }));
  await page.locator('.nav-item').filter({ hasText: /Bland-Altman/i }).first().click();
  // R: bias 2.04 (1.0602 to 3.0198), SD 1.36967, limits -0.6445 and 4.7245, slope 0.10512 (P 3.5e-06).
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('1.37', { timeout: 30000 });
  await expect(sheet).toContainText('-0.6445');
  await expect(sheet).toContainText('4.725');
  await expect(sheet).toContainText('0.1051');
  expect(errors).toEqual([]);
});

test('the Bland-Altman plot goes on a page of a layout', async ({ page }) => {
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { input: { series: Array<{ id: string }> } };
    const json = JSON.parse(JSON.stringify(BLAND)) as { results: Array<{ id: string }> };
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, pagedPlotJson(DATA, 'bland'));
  await page.locator('.nav-item').filter({ hasText: 'Layout' }).first().click();
  const texts = async () => page.locator('.layout-page > svg').evaluate((svg) => [...svg.querySelectorAll('text')].map((t) => t.textContent ?? ''));
  await expect.poll(async () => (await texts()).includes('Difference B − A')).toBe(true);
  expect(await texts()).toContain('Bland-Altman plot');
  expect(errors).toEqual([]);
});
