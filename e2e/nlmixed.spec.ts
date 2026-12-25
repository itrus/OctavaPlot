import { expect, test } from '@playwright/test';
import { NLMIXED_93_SERIES, NLMIXED_93_TOP } from '../src/model/inference/__tests__/nlmixedReplies';
import { openApp, openProject } from './helpers';
import { projectJson } from './nonlinearProject';

/**
 * The nonlinear mixed-effects model (contract 93) in the browser: the choice in the Options of the nonlinear regression, the random parameters, the request that carries them, and the Results, Subjects
 * and Interpretation tabs. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R
 * (for example OCTAVA_R_URL=http://127.0.0.1:51001 npx playwright test e2e/nlmixed.spec.ts).
 */

// X = the log10 of the dose, Y... = six subjects (series) of 16 points.
const COLUMNS = [NLMIXED_93_SERIES[0].x, ...NLMIXED_93_SERIES.map((s) => s.y)];
type Sent = { procedure: string; options: { model: string; xScale: string; random: string[] }; input: { series: unknown[] } };

test('nonlinear mixed-effects model: chosen in the Options with its random parameters, sent as its own procedure, and shown with its tabs', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    sent.push(route.request().postDataJSON() as Sent);
    await route.fulfill({ json: NLMIXED_93_TOP });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(COLUMNS, { model: 'dr4', xScale: 'log10', mixed: { random: ['top'] } }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].procedure).toBe('nonlinear_mixed');
  expect(sent[0].options).toMatchObject({ model: 'dr4', xScale: 'log10', random: ['top'] });
  expect(sent[0].input.series).toHaveLength(6);
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Top (average)');
  await expect(sheet).toContainText('SD of Top between subjects');
  await expect(sheet).toContainText('95.53');
  await expect(sheet).toContainText('12.63');
  await page.getByRole('tab', { name: 'Subjects', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('Top (varies)');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/nlme/).first()).toBeVisible();

  // Options: the choice is kept; a second random parameter is sent as such, and the other options are gone while it is on.
  await page.getByRole('button', { name: /^Options/ }).first().click();
  await page.getByRole('tab', { name: 'Fit', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Mixed-effects model/ })).toBeChecked();
  await page.getByRole('tab', { name: 'Parameters', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Top' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Top' })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'LogEC50' }).check();
  await expect(page.getByRole('tab', { name: 'Added results' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1].options.random).toEqual(['top', 'logec50']);
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the mixed-effects dose-response model with a random Top', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(120000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(COLUMNS, { model: 'dr4', xScale: 'log10', mixed: { random: ['top'] } }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  // By hand (the exact Gaussian marginal likelihood with optim): Top 95.545, LogEC50 -6.5125, SD of Top 12.627, log-likelihood -246.19; nlme agrees in three digits.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Top (average)', { timeout: 60000 });
  await expect(sheet).toContainText('95.53');
  await expect(sheet).toContainText('-6.513');
  await expect(sheet).toContainText('12.63');
  await expect(sheet).toContainText('-246.2');
  await page.getByRole('tab', { name: 'Subjects', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('Top (varies)');
  expect(errors).toEqual([]);
});
