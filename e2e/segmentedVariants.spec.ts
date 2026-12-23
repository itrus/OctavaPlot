import { expect, test } from '@playwright/test';
import { JUMP_GIVEN71, STEP71 } from '../src/model/inference/__tests__/trendReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { regressionProjectJson } from './nonlinearProject';

/**
 * The given breakpoint and the jump of the segmented regression (contract 71) in the browser: typed in the Options, sent with the request, and shown in the table. The first test supplies
 * R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [STEP71.x, STEP71.y];
type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('a breakpoint typed and a jump allowed in Options: sent with the request, and the table says given and shows the jump', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(JUMP_GIVEN71)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.results.forEach((g, i) => {
      g.id = request.input.series[i]?.id ?? g.id;
      if (!request.options.segmented) delete g.segmented;
    });
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(DATA, { origin: false }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Intercept');

  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'Added analyses');
  await page.getByRole('checkbox', { name: /Segmented regression/ }).check();
  const at = page.getByRole('textbox', { name: 'Segmented breakpoint given' });
  await expect(at).toHaveValue('');
  await at.fill('ten');
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await at.fill('10');
  await page.getByRole('checkbox', { name: /Allow a jump/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options).toMatchObject({ segmented: true, segmentedAt: 10, segmentedJump: true });

  await page.getByRole('tab', { name: 'Segmented regression', exact: true }).click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Jump at the breakpoint');
  await expect(sheet).toContainText('2.92');
  await expect(sheet).toContainText('given');
  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'Added analyses');
  await expect(page.getByRole('textbox', { name: 'Segmented breakpoint given' })).toHaveValue('10');
  await expect(page.getByRole('checkbox', { name: /Allow a jump/ })).toBeChecked();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: a breakpoint given at 10 with a jump', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(DATA, { origin: false, segmented: true, segmentedAt: 10, segmentedJump: true }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Segmented regression', exact: true }).click({ timeout: 30000 });
  // lm(y ~ x + pmax(0, x - 10) + I(x > 10)) by hand: jump 2.9206061, F 761.27 on 2 and 16 df.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('2.92');
  await expect(sheet).toContainText('761.3');
  expect(errors).toEqual([]);
});
