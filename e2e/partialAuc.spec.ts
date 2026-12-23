import { expect, test } from '@playwright/test';
import { DATA77, PART77, PLAIN77 } from '../src/model/inference/__tests__/rocReplies';
import { openApp, openProject } from './helpers';
import { rocProjectJson } from './nonlinearProject';

/**
 * The partial area under the ROC curve (contract 77) in the browser: the choice in the Options (a range of the false positive rate, checked), the request, and the rows of the sheet. The first test supplies
 * R's replies; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [DATA77.x, DATA77.y];

test('the partial AUC chosen in Options: the range is checked, sent, and shown with its bootstrap intervals', async ({ page }) => {
  const sent: Array<{ options: Record<string, unknown>; input: { series: Array<{ id: string }> } }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as (typeof sent)[number];
    sent.push(request);
    const json = JSON.parse(JSON.stringify(request.options.partialAuc === undefined ? PLAIN77 : PART77)) as { results: Array<{ id: string }> };
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, rocProjectJson(DATA, { direction: 'higher' }));
  await page.locator('.nav-item').filter({ hasText: /ROC curve/i }).first().click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('DeLong');
  await expect(sheet).not.toContainText('Partial AUC');

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('checkbox', { name: /Partial area under the curve/ }).check();
  await expect(page.getByRole('textbox', { name: 'Partial AUC to' })).toHaveValue('0.2');
  await page.getByRole('textbox', { name: 'Partial AUC to' }).fill('-1');
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Partial AUC to' }).fill('0.2');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options).toEqual({ level: 0.95, direction: 'higher', partialAuc: { from: 0, to: 0.2 } });
  await expect(sheet).toContainText('Partial AUC, false positive rate');
  await expect(sheet).toContainText('0.09778');
  await expect(sheet).toContainText('0.716');
  await page.getByRole('button', { name: 'Options…' }).click();
  await expect(page.getByRole('checkbox', { name: /Partial area under the curve/ })).toBeChecked();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the partial AUC of thirty points over the false positive rates 0 to 0.2', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, rocProjectJson(DATA, { direction: 'higher', partialAuc: { from: 0, to: 0.2 } }));
  await page.locator('.nav-item').filter({ hasText: /ROC curve/i }).first().click();
  // R by hand (integrate over the pieces of the curve): area 0.0977778, McClish 0.716049, bootstrap CI of the area 0.0444444 to 0.164444.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('0.09778', { timeout: 30000 });
  await expect(sheet).toContainText('0.04444');
  expect(errors).toEqual([]);
});
