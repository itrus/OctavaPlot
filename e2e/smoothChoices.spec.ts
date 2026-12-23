import { expect, test } from '@playwright/test';
import { LOESS70, WAVE70 } from '../src/model/inference/__tests__/trendReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { regressionProjectJson } from './nonlinearProject';

/**
 * The choices of the smooth trend (contract 70) in the browser: k of the spline, loess with its span, the request that carries them, and the tables. The first test
 * supplies R's reply; the others run only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [WAVE70.x, WAVE70.y];
type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('loess in the Options: the span is typed, sent with the request, and the table has no test', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(LOESS70)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.results.forEach((g, i) => {
      g.id = request.input.series[i]?.id ?? g.id;
      if (!request.options.smooth) delete g.smooth;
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
  await page.getByRole('checkbox', { name: /Smooth trend/ }).check();
  await expect(page.getByRole('textbox', { name: 'Smooth basis dimension k' })).toHaveValue('10');
  await page.getByRole('combobox', { name: 'Smooth method' }).selectOption('loess');
  const span = page.getByRole('textbox', { name: 'Smooth span' });
  await expect(span).toHaveValue('0.75');
  await span.fill('1.5');
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await span.fill('0.5');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options).toMatchObject({ smooth: true, smoothMethod: 'loess', smoothSpan: 0.5 });

  await page.getByRole('tab', { name: 'Smooth trend', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('Equivalent number of parameters');
  await expect(page.getByRole('table').first()).toContainText('6.426');
  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'Added analyses');
  await expect(page.getByRole('combobox', { name: 'Smooth method' })).toHaveValue('loess');
  await expect(page.getByRole('textbox', { name: 'Smooth span' })).toHaveValue('0.5');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;
const throughR = (page: import('@playwright/test').Page) =>
  page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });

test('with the real R: the spline with k = 6 and its F test against a straight line', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await throughR(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(DATA, { origin: false, smooth: true, smoothK: 6 }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Smooth trend', exact: true }).click({ timeout: 30000 });
  // R: anova(gam(y ~ x), gam(y ~ s(x, k = 6)), test = "F"): F 82.51 on 4.019 df, edf 4.811.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('F against a straight line');
  await expect(sheet).toContainText('82.51');
  await expect(sheet).toContainText('4.811');
  expect(errors).toEqual([]);
});

test('with the real R: loess with a span of 0.5', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await throughR(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(DATA, { origin: false, smooth: true, smoothMethod: 'loess', smoothSpan: 0.5 }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Smooth trend', exact: true }).click({ timeout: 30000 });
  // R: loess(y ~ x, span = 0.5, degree = 2): enp 6.426, trace 7.096, residual SE 0.9745.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('6.426');
  await expect(sheet).toContainText('7.096');
  await expect(sheet).toContainText('0.9745');
  expect(errors).toEqual([]);
});
