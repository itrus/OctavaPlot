import { expect, test } from '@playwright/test';
import { PLAIN81, QUANT81, SERIES_81 } from '../src/model/inference/__tests__/curveResultReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { projectJson } from './nonlinearProject';

/**
 * The own quantities of a nonlinear fit (contract 81) in the browser: formulas typed in the Options, checked, sent, and shown in a tab of their own. The first test supplies R's reply; the second runs
 * only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DATA = [SERIES_81[0].x, SERIES_81[0].y, SERIES_81[1].y];
type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('own quantities typed in Options are checked, sent with the request and shown with their intervals', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(request.options.quantities ? QUANT81 : PLAIN81)) as { results: Array<{ id: string }> };
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DATA, { model: 'dr4', xScale: 'conc' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Bottom');
  expect(sent[0].options).not.toHaveProperty('quantities');
  await expect(page.getByRole('tab', { name: 'Own quantities' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Options…' }).first().click();
  await optionsTab(page, 'Added results');
  await page.getByRole('textbox', { name: 'Own quantities' }).fill('top - bottom');
  await expect(page.getByText(/Line 1: write name = formula/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await page.getByRole('textbox', { name: 'Own quantities' }).fill('Span = top - bottom\nRatio = top / bottom');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.quantities).toEqual([{ name: 'Span', formula: 'top - bottom' }, { name: 'Ratio', formula: 'top / bottom' }]);

  await page.getByRole('tab', { name: 'Own quantities' }).click();
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Span = top - bottom');
  await expect(table).toContainText('97.66');
  await expect(table).toContainText('95.8 to 99.52');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the span and the log EC50 of two dose-response curves, with delta-method intervals', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DATA, { model: 'dr4', xScale: 'conc', quantities: [{ name: 'Span', formula: 'top - bottom' }, { name: 'ln EC50', formula: 'log(ec50)' }] }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Own quantities' }).click({ timeout: 30000 });
  // R by hand (nls, gradients worked out on paper): Span 97.66216, SE 0.7238414, 95.80147 to 99.52285; ln EC50 0.3049680, SE 0.02080552.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('97.66', { timeout: 30000 });
  await expect(table).toContainText('0.305');
  expect(errors).toEqual([]);
});
