import { expect, test } from '@playwright/test';
import { AREA_HYPERBOLA51, HYPERBOLA51 } from '../src/model/inference/__tests__/curveResultReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { projectJson } from './nonlinearProject';

/**
 * The area under the fitted curve (contract 51) in the browser: the limits typed in the Options of the nonlinear regression, the request that carries them, the Area under the curve
 * tab and its note. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const HYP = [HYPERBOLA51.x, HYPERBOLA51.y];
type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('area under the curve: typed in Options, sent with the request, and shown with its interval', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(AREA_HYPERBOLA51)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.results.forEach((g, i) => {
      g.id = request.input.series[i]?.id ?? g.id;
      if (!request.options.area) delete g.area;
    });
    if (!request.options.area) delete json.options.area;
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(HYP, { model: 'hyperbola', xScale: 'conc' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Bmax');
  expect(sent[0].options).not.toHaveProperty('area');
  await expect(page.getByRole('tab', { name: 'Area under the curve' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'Added results');
  await page.getByRole('textbox', { name: 'Area from X' }).fill('16');
  await page.getByRole('textbox', { name: 'Area to X' }).fill('1');
  await expect(page.getByText('The first limit must be below the second.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Area from X' }).fill('1');
  await page.getByRole('textbox', { name: 'Area to X' }).fill('16');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.area).toEqual({ from: 1, to: 16 });

  await page.getByRole('tab', { name: 'Area under the curve' }).click();
  const table = page.getByRole('table').first();
  await expect(table).toContainText('768.7');
  await expect(table).toContainText('736.4 to 801');
  await expect(page.getByText(/delta method/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the area under the hyperbola from 1 to 16', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(HYP, { model: 'hyperbola', xScale: 'conc', area: { from: 1, to: 16 } }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Area under the curve' }).click({ timeout: 30000 });
  // R by hand: 768.6724, SE 12.55911, 736.3882 to 800.9566.
  await expect(page.getByRole('table').first()).toContainText('768.7');
  expect(errors).toEqual([]);
});
