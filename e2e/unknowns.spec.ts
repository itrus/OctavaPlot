import { expect, test } from '@playwright/test';
import { HYPERBOLA49, HYPERBOLA_UNKNOWNS49, LINE49, LINE_UNKNOWNS49 } from '../src/model/inference/__tests__/unknownsReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { projectJson, regressionProjectJson } from './nonlinearProject';

/**
 * Unknowns read off a standard curve (contract 49) in the browser: the values typed in the Options of the linear and the nonlinear regression, the request that carries them, the
 * Unknowns tab and the notes. The first two tests supply R's replies; the last runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const LINE = [LINE49.x, LINE49.y];
const HYP = [HYPERBOLA49.x, HYPERBOLA49.y];

type Sent = { options: Record<string, unknown> };
const stub = (page: import('@playwright/test').Page, reply: unknown, sent: Sent[]) =>
  page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent & { input: { series: Array<{ id: string }> } };
    sent.push(request);
    const json = JSON.parse(JSON.stringify(reply)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.results.forEach((g, i) => {
      g.id = request.input.series[i]?.id ?? g.id;
      if (!request.options.unknowns) delete g.unknowns;
    });
    if (!request.options.unknowns) delete json.options.unknowns;
    await route.fulfill({ json });
  });

test('unknowns of a line: typed in Options, sent with the request, and shown on an Unknowns tab with their positions', async ({ page }) => {
  const sent: Sent[] = [];
  await stub(page, LINE_UNKNOWNS49, sent);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(LINE, { origin: false }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Intercept');
  expect(sent[0].options).not.toHaveProperty('unknowns');
  await expect(page.getByRole('tab', { name: 'Unknowns' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'Added analyses');
  await page.getByRole('textbox', { name: 'Unknowns' }).fill('5 1 13 8.5 abc');
  await expect(page.getByText('"abc" is not a number.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Unknowns' }).fill('5 1 13 8.5');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.unknowns).toEqual([5, 1, 13, 8.5]);

  await page.getByRole('tab', { name: 'Unknowns' }).click();
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Below the standards');
  await expect(table).toContainText('Above the standards');
  await expect(table).toContainText('Within the standards');
  await expect(page.getByText(/2 values lie outside the range of the curve/)).toBeVisible();

  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'Added analyses');
  await expect(page.getByRole('textbox', { name: 'Unknowns' })).toHaveValue('5\n1\n13\n8.5');
  await optionsTab(page, 'Model');
  await page.getByRole('combobox', { name: 'Weights' }).selectOption('1/x');
  await optionsTab(page, 'Added analyses');
  await expect(page.getByRole('textbox', { name: 'Unknowns' })).toBeDisabled();
  await expect(page.getByText(/Not read off a weighted fit/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('unknowns of a curve: the request carries them and the tab shows the X with its interval', async ({ page }) => {
  const sent: Sent[] = [];
  await stub(page, HYPERBOLA_UNKNOWNS49, sent);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(HYP, { model: 'hyperbola', xScale: 'conc', unknowns: [30, 5, 70] }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Bmax');
  expect(sent[0].options.unknowns).toEqual([30, 5, 70]);
  await page.getByRole('tab', { name: 'Unknowns' }).click();
  await expect(page.getByRole('table').first()).toContainText('2.048');
  await expect(page.getByText(/delta method/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the unknowns of the line and of the hyperbola', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(LINE, { origin: false, unknowns: [5, 8.5] }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Unknowns' }).click({ timeout: 30000 });
  // R: y 5 gives x 2.48733 (2.23145 to 2.73716), y 8.5 gives 4.24486 (3.99702 to 4.49714).
  await expect(page.getByRole('table').first()).toContainText('2.487');
  await expect(page.getByRole('table').first()).toContainText('4.245');
  expect(errors).toEqual([]);
});
