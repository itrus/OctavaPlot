import { expect, test } from '@playwright/test';
import { DATA76, REGLIM76 } from '../src/model/inference/__tests__/blandReplies';
import { openApp, openProject } from './helpers';
import { blandProjectJson } from './nonlinearProject';

/**
 * The limits of agreement from a regression on the mean (contract 76) in the browser: the choice in the Options, the request, the rows of the sheet and the sloped lines in the plot. The first test
 * supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [DATA76.x, DATA76.y];

test('regression limits chosen in Options: sent, shown in the sheet and drawn as sloped lines', async ({ page }) => {
  const sent: Array<{ options: Record<string, unknown>; input: { series: Array<{ id: string }> } }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as (typeof sent)[number];
    sent.push(request);
    const json = JSON.parse(JSON.stringify(REGLIM76)) as { results: Array<{ id: string }> };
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
  await page.getByRole('checkbox', { name: /Limits of agreement from a regression/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options).toEqual({ level: 0.95, scale: 'difference', regressionLimits: true });

  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Spread line');
  await expect(sheet).toContainText('0.677 to 2.279');
  await page.getByRole('tab', { name: 'Bland-Altman plot' }).click();
  await expect(page.locator('#result-tab-panel svg line title', { hasText: 'Lower limit from the regression on the mean' }).first()).toBeAttached();
  await page.getByRole('button', { name: 'Options…' }).click();
  await expect(page.getByRole('checkbox', { name: /Limits of agreement from a regression/ })).toBeChecked();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: thirty pairs whose spread grows with the size', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, blandProjectJson(DATA, { scale: 'difference', regressionLimits: true }));
  await page.locator('.nav-item').filter({ hasText: /Bland-Altman/i }).first().click();
  // R by hand (lm of d on m, lm of |residual| on m): limits at the smallest mean 0.677 to 2.279, at the largest -3.358 to 15.411.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('0.677 to 2.279', { timeout: 30000 });
  await expect(sheet).toContainText('15.41');
  expect(errors).toEqual([]);
});
