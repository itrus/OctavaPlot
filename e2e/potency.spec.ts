import { expect, test } from '@playwright/test';
import { POTENCY50, REF50, TEST50 } from '../src/model/inference/__tests__/curveResultReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { projectJson } from './nonlinearProject';

/**
 * Relative potency of dose-response curves (contract 50) in the browser: the reference chosen in the Options of the nonlinear regression, the request that carries it, the Relative
 * potency tab and the note of a curve that is not parallel. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const COLUMNS = [REF50.x, REF50.y, TEST50.y];
type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('relative potency: the reference is chosen in Options, sent with the request, and shown with its interval and parallelism', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(POTENCY50)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>>; potency?: { reference: string; rows: Array<{ id: string }> } };
    json.results.forEach((g, i) => { g.id = request.input.series[i]?.id ?? g.id; });
    if (request.options.potency) {
      json.potency = { ...json.potency!, reference: request.input.series[0].id, rows: [{ ...json.potency!.rows[0], id: request.input.series[1].id }] };
      json.options.potency = request.options.potency;
    } else {
      delete json.potency;
      delete json.options.potency;
    }
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(COLUMNS, { model: 'dr4', xScale: 'log10' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Bottom');
  expect(sent[0].options).not.toHaveProperty('potency');
  await expect(page.getByRole('tab', { name: 'Relative potency' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'Added results');
  await page.getByRole('combobox', { name: 'Reference series of the relative potency' }).selectOption({ index: 1 });
  await optionsTab(page, 'Curve');
  await page.getByRole('tab', { name: 'Fit', exact: true }).click();
  await page.getByRole('combobox', { name: 'Weights' }).selectOption('1/y');
  await optionsTab(page, 'Added results');
  await page.getByRole('tab', { name: 'Added results', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Reference series of the relative potency' })).toBeDisabled();
  await optionsTab(page, 'Curve');
  await page.getByRole('tab', { name: 'Fit', exact: true }).click();
  await page.getByRole('combobox', { name: 'Weights' }).selectOption('none');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.potency).toEqual({ reference: sent[1].input.series[0].id });

  await page.getByRole('tab', { name: 'Relative potency' }).click();
  const table = page.getByRole('table').first();
  await expect(table).toContainText('3.191');
  await expect(table).toContainText('2.903 to 3.507');
  await expect(table).toContainText('Not rejected');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the potency of a parallel curve with its test of parallelism', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(COLUMNS, { model: 'dr4', xScale: 'log10', potency: { reference: 'xy-g1' } }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Relative potency' }).click({ timeout: 30000 });
  // R by hand: potency 3.190671 (2.90293 to 3.506932), parallelism P = 0.995.
  await expect(page.getByRole('table').first()).toContainText('3.191');
  await expect(page.getByRole('table').first()).toContainText('Not rejected');
  expect(errors).toEqual([]);
});
