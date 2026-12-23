import { expect, test } from '@playwright/test';
import { CMP3_80, SERIES_80 } from '../src/model/inference/__tests__/lineComparisonReplies';
import { openApp, openProject } from './helpers';
import { regressionProjectJson } from './nonlinearProject';

/**
 * The comparison of the lines of the series (contract 80) in the browser: asked for in the setting, sent as an option, shown in a tab of its own. The first test supplies R's reply; the second runs only
 * when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const COLUMNS = [SERIES_80[0].x, SERIES_80[0].y, SERIES_80[1].y, SERIES_80[2].y];

test('the comparison of lines is sent when asked for and shown with the F tests, the common slope and the gaps', async ({ page }) => {
  const sent: Array<{ options: Record<string, unknown>; input: { series: Array<{ id: string }> } }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as (typeof sent)[number];
    sent.push(request);
    const ids = request.input.series.map((s) => s.id);
    const json = JSON.parse(JSON.stringify(CMP3_80)) as { results: Array<{ id: string }>; lineComparison: { series: string[]; reference: string; gaps: Array<{ series: string }> } };
    json.results.forEach((g, i) => (g.id = ids[i] ?? g.id));
    json.lineComparison.series = ids;
    json.lineComparison.reference = ids[0];
    json.lineComparison.gaps.forEach((g, i) => (g.series = ids[i + 1]));
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(COLUMNS, { origin: false, compareLines: true }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  expect(sent[0].options).toEqual({ level: 0.95, compareLines: true });
  await page.getByRole('tab', { name: 'Comparison of lines' }).click();
  const panel = page.locator('#result-tab-panel');
  await expect(panel).toContainText('Are the slopes equal?');
  await expect(panel).toContainText('132.7 (2, 18)');
  await expect(panel).toContainText('Common slope');
  await expect(panel).toContainText('Vertical distance of');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the lines of three series differ in slope (F 132.7 on 2 and 18 df)', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, regressionProjectJson(COLUMNS, { origin: false, compareLines: true }));
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await page.getByRole('tab', { name: 'Comparison of lines' }).click({ timeout: 30000 });
  const panel = page.locator('#result-tab-panel');
  // R by hand (analysis of covariance): slopes F 132.7257 (2, 18), common slope 1.178968, gap of the second series 4.9625.
  await expect(panel).toContainText('132.7 (2, 18)', { timeout: 30000 });
  await expect(panel).toContainText('1.179');
  expect(errors).toEqual([]);
});
