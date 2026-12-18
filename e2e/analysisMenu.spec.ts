import { expect, test, type Page } from '@playwright/test';
import { menuItem, openApp, openTable } from './helpers';

/**
 * Which analyses are offered. The Analyze menu greys an analysis that does not suit the table on screen; the New analysis window does not
 * list it at all. The three tests of groups are one entry, which asks which of them.
 */
const analyzeMenu = (page: Page) => page.getByRole('menu', { name: 'Analyze' });
async function openAnalyze(page: Page) {
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze', exact: true }).click();
}

test('for a column table the Analyze menu greys the regression and contingency analyses, and the tests of groups are one entry', async ({ page }) => {
  await openApp(page);
  await openTable(page);
  await openAnalyze(page);
  const menu = analyzeMenu(page);
  for (const name of [/^Linear regression/, /^Contingency table analysis/]) await expect(menu.getByRole('menuitem', { name })).toBeDisabled();
  for (const name of [/^Descriptive statistics/, /^Tests of groups/, /^Correlation/, /^Matched binary outcomes/]) await expect(menu.getByRole('menuitem', { name })).toBeEnabled();
  // Every analysis has an icon.
  for (const name of [/^Descriptive statistics/, /^Tests of groups/, /^Correlation/, /^Matched binary outcomes/, /^Contingency table analysis/, /^Linear regression/]) await expect(menu.getByRole('menuitem', { name }).locator('svg')).toHaveCount(1);
  // The three tests are no longer separate entries.
  for (const name of [/^One-sample test/, /^Test of two groups/, /^Test of three or more groups/]) await expect(menu.getByRole('menuitem', { name })).toHaveCount(0);
});

test('Tests of groups opens the window with the three tests to choose from, none chosen for the user, and has an icon in the menu', async ({ page }) => {
  await openApp(page);
  await openTable(page);
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze', exact: true }).click();
  await expect(page.getByRole('menu', { name: 'Analyze' }).getByRole('menuitem', { name: /^Tests of groups/ }).locator('svg')).toHaveCount(1);
  await page.getByRole('menu', { name: 'Analyze' }).getByRole('menuitem', { name: /^Tests of groups/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  await expect(dialog.getByRole('radio', { name: /^Tests of groups/ })).toHaveAttribute('aria-checked', 'true');
  // The example table has four columns, but no test is chosen for the user: the three are listed under the entry and the window cannot be confirmed yet.
  for (const name of [/^One-sample test/, /^Test of two groups/, /^Test of three or more groups/]) await expect(dialog.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'false');
  await expect(dialog.getByRole('button', { name: 'Create analysis' })).toBeDisabled();
  // The three are one choice under "Tests of groups": no other entry of the list is a test of groups.
  await expect(dialog.locator('[aria-label="Analysis"] > button.choice-card').filter({ hasText: /^(One-sample test|Test of two groups|Test of three or more groups)/ })).toHaveCount(0);
  await expect(dialog.locator('[aria-label="Analysis"] > button.choice-card')).toHaveCount(8);   // descriptive statistics, tests of groups, correlation, matched outcomes, assumption checks, outliers, repeated measures, multiple regression
  await dialog.getByRole('radio', { name: /^One-sample test/ }).click();
  await expect(dialog.getByRole('button', { name: 'Create analysis' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create analysis' }).click();
  await expect(page.getByRole('dialog', { name: 'One-sample test' })).toBeVisible();
});

test('the New analysis window does not list what does not suit the table it was opened from', async ({ page }) => {
  await openApp(page);
  await openTable(page);
  await menuItem(page, 'Analyze', 'New analysis…');
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  for (const name of [/^Descriptive statistics/, /^Tests of groups/, /^Correlation/, /^Matched binary outcomes/]) await expect(dialog.getByRole('radio', { name })).toHaveCount(1);
  for (const name of [/^Linear regression/, /^Contingency table analysis/]) await expect(dialog.getByRole('radio', { name })).toHaveCount(0);
});

test('for a contingency table the column analyses are grey and absent', async ({ page }) => {
  await openApp(page);
  await menuItem(page, 'Edit', /New data table/);
  const created = page.getByRole('dialog', { name: 'New data table' });
  await created.getByRole('tab', { name: /^Contingency/ }).click();
  await created.getByRole('button', { name: 'Create table' }).click();
  await openAnalyze(page);
  const menu = analyzeMenu(page);
  for (const name of [/^Descriptive statistics/, /^Tests of groups/, /^Correlation/, /^Linear regression/]) await expect(menu.getByRole('menuitem', { name })).toBeDisabled();
  for (const name of [/^Contingency table analysis/, /^Matched binary outcomes/]) await expect(menu.getByRole('menuitem', { name })).toBeEnabled();
  await page.keyboard.press('Escape');
  await menuItem(page, 'Analyze', 'New analysis…');
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  await expect(dialog.getByRole('radio')).toHaveCount(2);
  await expect(dialog.getByRole('radio', { name: /^Contingency table analysis/ })).toHaveAttribute('aria-checked', 'true');
});
