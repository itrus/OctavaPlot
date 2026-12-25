import { expect, test } from '@playwright/test';
import { openApp, openProject } from './helpers';
import { regressionProjectJson } from './nonlinearProject';

/** ROUT before a fit (contract 95), with a real R: runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R. */
const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the outlier is removed from a line, listed, and the Options keep Q', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  const x = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  await openProject(page, regressionProjectJson([x, [5.1, 7.9, 11.2, 30, 17.1, 19.8, 23.1, 26.2, 28.9, 32.1]], { origin: false }));
  await page.locator('.nav-item').filter({ hasText: /regression/i }).first().click();
  await page.getByRole('button', { name: 'Options…' }).click();
  // A saved analysis that says nothing is least squares.
  await expect(page.getByRole('radio', { name: 'Least squares (OLS)' })).toBeChecked();
  await page.getByRole('radio', { name: /ROUT/ }).click();
  await page.getByRole('button', { name: 'Run' }).click();
  await page.getByRole('tab', { name: 'Removed outliers' }).click({ timeout: 30000 });
  // The tab is laid out as the table of data: row 4, with its X and the removed Y, and no other Y.
  await expect(page.getByRole('table').first().getByRole('row', { name: /^4 / })).toHaveText('4430');
  await expect(page.getByRole('table').first().getByRole('row', { name: /^5 / })).toHaveText('55');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/1 point was removed/)).toBeVisible();
  await page.getByRole('tab', { name: 'R output' }).click();
  await expect(page.locator('#result-tab-panel pre')).toContainText('1 outlier removed');
  await page.getByRole('button', { name: 'Options…' }).click();
  await expect(page.getByRole('textbox', { name: 'ROUT Q (%)' })).toHaveValue('1');

  // The robust fit alone: estimates and weights, no standard errors.
  await page.getByRole('radio', { name: 'Robust (IRLS)' }).click();
  await page.getByRole('button', { name: 'Run' }).click();
  await page.getByRole('tab', { name: 'Robust weights' }).click({ timeout: 30000 });
  await expect(page.getByRole('table').first()).toContainText('Point 4');
  await page.getByRole('tab', { name: 'R output' }).click();
  await expect(page.locator('#result-tab-panel pre')).toContainText('No standard errors');
  await expect(page.getByRole('tab', { name: 'Removed outliers' })).toHaveCount(0);
  expect(errors).toEqual([]);
});
