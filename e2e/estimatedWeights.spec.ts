import { expect, test } from '@playwright/test';
import { DR68, LINE68, LINE_POWER } from '../src/model/inference/__tests__/weightedFitReplies';
import { openApp, openProject } from './helpers';
import { projectJson, regressionProjectJson } from './nonlinearProject';

/**
 * Weights estimated from the data (contract 68) in the browser: the choice in the Options (which switches the comparison of models off), the request it sends
 * and what the sheet and the Interpretation say. The first test supplies R's reply; the last two run only when OCTAVA_R_URL names a server that runs the
 * current scripts/plumber2.R.
 */

const LINE = [LINE68.x, LINE68.y];
const DR = [DR68.x, DR68.y];

type Reply = { options: Record<string, unknown>; results: Array<Record<string, unknown>> };

test('estimated weights of a line: the request asks for them, the comparison is switched off, and the sheet and the Interpretation say so', async ({ page }) => {
  const sent: Array<{ options: Record<string, unknown> }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };
    sent.push(request);
    const json = JSON.parse(JSON.stringify(LINE_POWER)) as Reply;
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    if (!request.options.weighting) {
      delete json.options.weighting;
      json.results.forEach((g) => delete g.variancePower);
    }
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(LINE, { origin: false }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Intercept');
  expect(sent[0].options).not.toHaveProperty('weighting');

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('combobox', { name: 'Compare with' }).selectOption('2');
  await page.getByRole('combobox', { name: 'Weights' }).selectOption('power');
  await expect(page.getByText(/θ is estimated from the data|θ estimated from the data|the weights follow the spread/).first()).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Compare with' })).toBeDisabled();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText('Variance power θ');
  expect(sent[sent.length - 1].options.weighting).toBe('power');
  expect(sent[sent.length - 1].options).not.toHaveProperty('compareWith');

  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/θ = 1\.664/).first()).toBeVisible();
  await expect(page.getByText(/weighted by an estimated power of the fitted value/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;
const throughR = (page: import('@playwright/test').Page) =>
  page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });

test('with the real R: a line with the variance power estimated', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await throughR(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(LINE, { origin: false, weighting: 'power' }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  // nlme::gls(y ~ x, weights = varPower(form = ~ fitted(.)), method = "ML"): theta 1.6636, slope 2.9939 (se 0.1272), chi-squared of theta = 0 12.68.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Variance power θ', { timeout: 30000 });
  await expect(sheet).toContainText('1.664');
  await expect(sheet).toContainText('2.994');
  await expect(sheet).toContainText('12.68');
  expect(errors).toEqual([]);
});

test('with the real R: a dose-response curve with the variance power estimated', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await throughR(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DR, { model: 'dr4', xScale: 'conc', weighting: 'power' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  // nlme::gnls: theta -0.03185 (an even spread), Bottom 5.1156, EC50 0.50915.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Variance power θ', { timeout: 30000 });
  await expect(sheet).toContainText('-0.03185');
  await expect(sheet).toContainText('5.116');
  await expect(sheet).toContainText('0.5091');
  expect(errors).toEqual([]);
});

