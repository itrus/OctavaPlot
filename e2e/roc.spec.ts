import { expect, test } from '@playwright/test';
import { ROC, ROC_CUT, SCORES46 } from '../src/model/inference/__tests__/contract46Replies';
import { openApp, openProject } from './helpers';
import { pagedPlotJson, rocProjectJson } from './nonlinearProject';

/**
 * The ROC curve (contract 46) in the browser: the Options, the request, the sheet, the ROC curve tab and the Interpretation. The first test supplies R's replies; the
 * last runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [SCORES46.x, SCORES46.y];

test('a ROC curve: the request carries the direction and the cutoff, and the tab, the sheet and the Interpretation show the result', async ({ page }) => {
  const sent: Array<{ options: Record<string, unknown>; input: { series: Array<{ id: string }> } }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as (typeof sent)[number];
    sent.push(request);
    const json = JSON.parse(JSON.stringify(request.options.cutoff === undefined ? ROC : ROC_CUT)) as { results: Array<{ id: string }> };
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, rocProjectJson(DATA, { direction: 'higher' }));
  await page.locator('.nav-item').filter({ hasText: /ROC curve/i }).first().click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('0.7578');
  await expect(sheet).toContainText('DeLong');
  expect(sent[0].options).toEqual({ level: 0.95, direction: 'higher' });

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('textbox', { name: 'Cutoff' }).fill('8');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(sheet).toContainText('At the cutoff 8');
  expect(sent[1].options).toEqual({ level: 0.95, direction: 'higher', cutoff: 8 });

  await page.getByRole('tab', { name: 'ROC curve' }).click();
  await expect(page.locator('#result-tab-panel svg').first()).toBeVisible();
  await expect(page.locator('#result-tab-panel svg polyline')).toHaveCount(1);
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/separated 8 events from 8 non-events/)).toBeVisible();
  await expect(page.getByText(/DeLong ER/)).toBeVisible();

  await page.getByRole('button', { name: 'Options…' }).click();
  await expect(page.getByRole('combobox', { name: 'Direction of the score' })).toHaveValue('higher');
  await expect(page.getByRole('textbox', { name: 'Cutoff' })).toHaveValue('8');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the AUC, DeLong and the best cutoff of the sixteen points', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, rocProjectJson(DATA, { direction: 'higher', cutoff: 8 }));
  await page.locator('.nav-item').filter({ hasText: /ROC curve/i }).first().click();
  // R: AUC 0.7578125, U 48.5, DeLong SE 0.130928, z 1.96912; best cutoff 10 (sensitivity 0.625, specificity 0.875).
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('0.7578', { timeout: 30000 });
  await expect(sheet).toContainText('0.1309');
  await expect(sheet).toContainText('0.625');
  await expect(sheet).toContainText('At the cutoff 8');
  expect(errors).toEqual([]);
});

test('the ROC curve goes on a page of a layout', async ({ page }) => {
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { input: { series: Array<{ id: string }> } };
    const json = JSON.parse(JSON.stringify(ROC)) as { results: Array<{ id: string }> };
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, pagedPlotJson(DATA, 'roc'));
  await page.locator('.nav-item').filter({ hasText: 'Layout' }).first().click();
  const texts = async () => page.locator('.layout-page > svg').evaluate((svg) => [...svg.querySelectorAll('text')].map((t) => t.textContent ?? ''));
  await expect.poll(async () => (await texts()).some((t) => t.includes('AUC 0.7578'))).toBe(true);
  expect(await texts()).toContain('ROC curve');
  expect(await texts()).toContain('Sensitivity (true positive rate)');
  expect(errors).toEqual([]);
});
