import { expect, test } from '@playwright/test';
import { DATA74, TWOPHASE74, TWOSITE74 } from '../src/model/inference/__tests__/curveFitReplies';
import { openApp, openProject } from './helpers';
import { projectJson } from './nonlinearProject';

/**
 * The two-phase decay and the two-site binding curve (contract 74) in the browser: chosen in the Options, the request that carries the model, and the tables with the derived values. The first
 * test supplies R's replies; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

type Sent = { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };

test('two-phase decay and two-site binding: chosen in Options, sent as the model, and shown with their derived values', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(request.options.model === 'twoSite' ? TWOSITE74 : TWOPHASE74)) as { results: Array<Record<string, unknown>> };
    json.results.forEach((g, i) => { g.id = request.input.series[i]?.id ?? g.id; });
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson([DATA74.xs, DATA74.tp], { model: 'hyperbola', xScale: 'conc' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect.poll(() => sent.length).toBe(1);

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('radio', { name: /Two-phase decay/ }).click();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.model).toBe('twoPhase');
  const table = page.getByRole('table').first();
  await expect(table).toContainText('K fast - K slow');
  await expect(table).toContainText('Half-life slow');
  await expect(table).toContainText('Percent fast');

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('radio', { name: /Two-site binding/ }).click();
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2].options.model).toBe('twoSite');
  await expect(table).toContainText('Kd1 (high affinity)');
  await expect(table).toContainText('Total Bmax');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the two-site binding curve of thirteen points', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson([DATA74.ts, DATA74.ty], { model: 'twoSite', xScale: 'conc' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  // nls by hand: Bmax1 39.60336, Kd1 0.487342, Bmax2 60.33556, dKd 19.63161, total Bmax 99.93892.
  const table = page.getByRole('table').first();
  await expect(table).toContainText('39.6', { timeout: 30000 });
  await expect(table).toContainText('99.94');
  expect(errors).toEqual([]);
});
