import { expect, test } from '@playwright/test';
import { VARIABLES59, G5_78 } from '../src/model/inference/__tests__/multipleLogisticReplies';
import { openApp, openProject, optionsTab } from './helpers';
import { multipleProjectJson } from './nonlinearProject';

/**
 * The number of groups of the calibration (contract 78) in the browser: the choice in the Options of the logistic model (checked, 4 to 20), the request, and the groups shown. The first test supplies R's
 * reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R.
 */

const COLUMNS = [VARIABLES59[1].values, VARIABLES59[0].values, VARIABLES59[2].values, VARIABLES59[3].values];
type Sent = { procedure: string; options: Record<string, unknown> & { dependent: string; predictors: string[] } };

test('the calibration groups chosen in Options: checked, sent with the logistic model, and shown as that many columns', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    const json = JSON.parse(JSON.stringify(G5_78)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.options.dependent = request.options.dependent;
    json.options.predictors = request.options.predictors;
    json.results[0].id = request.options.dependent;
    (json.results[0].coefficients as Array<Record<string, unknown>>).forEach((c, i) => { if (i > 0) c.name = request.options.predictors[i - 1]; });
    await route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, multipleProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Multiple regression/i }).first().click();
  await expect(page.getByRole('textbox', { name: 'Calibration groups' })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Model' }).selectOption('logistic');
  await optionsTab(page, 'More');
  const groups = page.getByRole('textbox', { name: 'Calibration groups' });
  await expect(groups).toHaveValue('10');
  await groups.fill('3');
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await groups.fill('5');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].options.calibrationGroups).toBe(5);
  await page.getByRole('tab', { name: 'Calibration', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('Group 5');
  await expect(page.getByRole('table').first()).not.toContainText('Group 6');
  await page.getByRole('button', { name: 'Options…' }).click();
  await optionsTab(page, 'More');
  await expect(page.getByRole('textbox', { name: 'Calibration groups' })).toHaveValue('5');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: five groups of eight rows', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, multipleProjectJson(COLUMNS));
  await page.locator('.nav-item').filter({ hasText: /Multiple regression/i }).first().click();
  await page.getByRole('combobox', { name: 'Model' }).selectOption('logistic');
  await optionsTab(page, 'More');
  await page.getByRole('textbox', { name: 'Calibration groups' }).fill('5');
  await page.getByRole('button', { name: 'Run' }).click();
  // R by hand (five groups of eight rows): observed 1 1 4 5 6, Hosmer-Lemeshow chi-squared 1.0280 on 3 df, P 0.7945.
  await page.getByRole('tab', { name: 'Calibration', exact: true }).click();
  await expect(page.getByRole('table').first()).toContainText('Group 5', { timeout: 30000 });
  await expect(page.locator('body')).toContainText('1.028 on 3 df');
  expect(errors).toEqual([]);
});
