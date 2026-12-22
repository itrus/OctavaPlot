import { expect, test } from '@playwright/test';
import { GAUSSIAN57, POINTS57 } from '../src/model/inference/__tests__/contract57Replies';
import { openApp, openProject } from './helpers';
import { projectJson } from './nonlinearProject';

/**
 * The curves added to the nonlinear regression (contract 57) in the browser: chosen in the Options, the request that carries the model, and the table of the Gaussian peak with its
 * width at half maximum. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [POINTS57.gaussian.x, POINTS57.gaussian.y];
type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('Gaussian peak: chosen in Options, sent as the model, and shown with its FWHM', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(GAUSSIAN57)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.results.forEach((g, i) => { g.id = request.input.series[i]?.id ?? g.id; });
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DATA, { model: 'hyperbola', xScale: 'conc' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].options.model).toBe('hyperbola');

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('radio', { name: /Gaussian peak/ }).click();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.model).toBe('gaussian');
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Amplitude');
  await expect(table).toContainText('FWHM');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the Gaussian peak of twenty noisy points', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DATA, { model: 'gaussian', xScale: 'conc' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  // R by hand (nls from the true values): amplitude 50.22157, mean 14.01134, SD 3.98272.
  await expect(page.getByRole('table').first()).toContainText('50.22', { timeout: 30000 });
  await expect(page.getByRole('table').first()).toContainText('3.983');
  expect(errors).toEqual([]);
});
