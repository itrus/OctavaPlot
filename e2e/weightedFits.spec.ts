import { expect, test } from '@playwright/test';
import { CURVE_W, DR45, LINE45, LINE_W } from '../src/model/inference/__tests__/weightedFitReplies';
import { openApp, openProject } from './helpers';
import { projectJson, regressionProjectJson } from './nonlinearProject';

/**
 * Fixed weights of the linear and the nonlinear regression (contract 45) in the browser: the choice in the Options, the request it sends and what the sheet and the
 * Interpretation say. The first two tests supply R's replies; the last two run only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DR = [DR45.x, DR45.y];
const LINE = [LINE45.x, LINE45.y];

type Reply = { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
const stub = (page: import('@playwright/test').Page, reply: unknown, sent: Array<{ options: Record<string, unknown> }>) =>
  page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };
    sent.push(request);
    const json = JSON.parse(JSON.stringify(reply)) as Reply;
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    if (!request.options.weighting) delete json.options.weighting;
    await route.fulfill({ json });
  });

test('weights of a nonlinear fit: the request asks for them, the sheet and the Interpretation say so, and the choice is kept', async ({ page }) => {
  const sent: Array<{ options: Record<string, unknown> }> = [];
  await stub(page, CURVE_W, sent);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DR, { model: 'dr4', xScale: 'conc' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('HillSlope');
  expect(sent[0].options).not.toHaveProperty('weighting');

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('tab', { name: 'Fit', exact: true }).click();
  await page.getByRole('combobox', { name: 'Weights' }).selectOption('1/y2');
  await expect(page.getByText(/Each point counts 1\/Y² of its own Y/)).toBeVisible();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText('weighted 1/Y²');
  expect(sent).toHaveLength(2);
  expect(sent[1].options.weighting).toBe('1/y2');

  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/The fit was weighted: each point counted 1\/Y²/).first()).toBeVisible();

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('tab', { name: 'Fit', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Weights' })).toHaveValue('1/y2');
  expect(errors).toEqual([]);
});

test('weights of a line: not offered with a power of Y, and sent when chosen', async ({ page }) => {
  const sent: Array<{ options: Record<string, unknown> }> = [];
  await stub(page, LINE_W, sent);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(LINE, { origin: false }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Intercept');
  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('combobox', { name: 'Weights' }).selectOption('1/y2');
  // A power of Y and weights do not go together: the weights are switched off while a power is chosen.
  await page.getByRole('combobox', { name: 'Fit to' }).selectOption('0');
  await expect(page.getByRole('combobox', { name: 'Weights' })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Fit to' }).selectOption('1');
  await expect(page.getByRole('combobox', { name: 'Weights' })).toBeEnabled();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText('weighted 1/Y²');
  expect(sent[sent.length - 1].options.weighting).toBe('1/y2');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;
const throughR = (page: import('@playwright/test').Page) =>
  page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });

test('with the real R: a line weighted by 1/y²', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await throughR(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(LINE, { origin: false, weighting: '1/y2' }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  // R: lm(y ~ x, weights = (1/y^2) / mean(1/y^2)): the slope 3.0698 (se 0.1307), sigma 0.8252.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('weighted 1/Y²', { timeout: 30000 });
  await expect(sheet).toContainText('3.07');
  await expect(sheet).toContainText('0.8252');
  expect(errors).toEqual([]);
});

test('with the real R: a dose-response curve weighted by 1/y²', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await throughR(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DR, { model: 'dr4', xScale: 'conc', weighting: '1/y2' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  // R: nls(..., weights = w): Bottom 4.5232 (se 0.4670), EC50 0.49344, sigma 1.2247.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('weighted 1/Y²', { timeout: 30000 });
  await expect(sheet).toContainText('4.523');
  await expect(sheet).toContainText('0.4934');
  await expect(sheet).toContainText('1.225');
  expect(errors).toEqual([]);
});
