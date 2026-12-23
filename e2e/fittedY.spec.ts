import { expect, test } from '@playwright/test';
import { HYPERBOLA52, PREDICT_HYPERBOLA52 } from '../src/model/inference/__tests__/curveResultReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { projectJson } from './nonlinearProject';

/**
 * The fitted Y at chosen X (contract 52) in the browser: the values typed in the Options of the nonlinear regression, the request that carries them and the Fitted Y tab. The first test
 * supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const HYP = [HYPERBOLA52.x, HYPERBOLA52.y];
type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('fitted Y at chosen X: typed in Options, sent with the request, and shown with both intervals', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(PREDICT_HYPERBOLA52)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.results.forEach((g, i) => {
      g.id = request.input.series[i]?.id ?? g.id;
      if (!request.options.predict) delete g.predicted;
    });
    if (!request.options.predict) delete json.options.predict;
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(HYP, { model: 'hyperbola', xScale: 'conc' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Bmax');
  expect(sent[0].options).not.toHaveProperty('predict');
  await expect(page.getByRole('tab', { name: 'Fitted Y' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'Added results');
  await page.getByRole('textbox', { name: 'Fitted Y at X' }).fill('3 10 abc');
  await expect(page.getByText('"abc" is not a number.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Fitted Y at X' }).fill('3 10 64');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.predict).toEqual([3, 10, 64]);

  await page.getByRole('tab', { name: 'Fitted Y' }).click();
  const table = page.getByRole('table').first();
  await expect(table).toContainText('34.32 to 39.78');
  await expect(table).toContainText('31.41 to 42.69');
  await expect(table).toContainText('Beyond the X of the data');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the fitted Y of the hyperbola at X = 3', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(HYP, { model: 'hyperbola', xScale: 'conc', predict: [3] }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Fitted Y' }).click({ timeout: 30000 });
  // R by hand: y 37.04793, CI 34.31518 to 39.78069, prediction 31.41061 to 42.68525.
  await expect(page.getByRole('table').first()).toContainText('37.05');
  expect(errors).toEqual([]);
});
