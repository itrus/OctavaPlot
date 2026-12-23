import { expect, test } from '@playwright/test';
import { PROFILE_FREE, DR42 } from '../src/model/inference/__tests__/curveFitReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { projectJson } from './nonlinearProject';

/**
 * Profile-likelihood intervals of a nonlinear regression (contract 43) in the browser: the choice in the Options, the request it sends, the rows of the sheet and the
 * Interpretation. The first test supplies R's reply; the last runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const DR = [DR42.x, DR42.y];

test('profile intervals in the Options: the request asks for them, the sheet shows them beside the t intervals', async ({ page }, info) => {
  const sent: Array<{ options: Record<string, unknown> }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };
    sent.push(request);
    const json = JSON.parse(JSON.stringify(PROFILE_FREE)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    if (!request.options.profile) { delete json.options.profile; for (const g of json.results) delete g.profile; }
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DR, { model: 'dr4', xScale: 'conc' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('HillSlope');
  await expect(page.getByRole('table').first()).not.toContainText('(profile)');
  expect(sent[0].options).not.toHaveProperty('profile');

  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'More');
  await page.getByRole('checkbox', { name: /profile-likelihood intervals/ }).check();
  await page.getByRole('button', { name: 'Run' }).click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('95% CI (profile)');
  await expect(sheet).toContainText('3.437 to 6.69');
  expect(sent).toHaveLength(2);
  expect(sent[1].options.profile).toBe(true);
  await page.locator('.results-scroller').screenshot({ path: info.outputPath('profile-sheet.png') });

  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/the profile-likelihood 95% intervals are Bottom/).first()).toBeVisible();

  // The choice is kept.
  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'More');
  await expect(page.getByRole('checkbox', { name: /profile-likelihood intervals/ })).toBeChecked();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the profile intervals of a four-parameter curve', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DR, { model: 'dr4', xScale: 'conc', profile: true }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  // R: confint(nls(...)): Bottom 3.4372 to 6.6898, EC50 0.47438 to 0.54596.
  await expect(page.getByRole('table').first()).toContainText('3.437 to 6.69', { timeout: 30000 });
  await expect(page.getByRole('table').first()).toContainText('0.4744 to 0.546');
  expect(errors).toEqual([]);
});
