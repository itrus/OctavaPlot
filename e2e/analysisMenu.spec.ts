import { expect, test, type Locator, type Page } from '@playwright/test';
import { menuItem, openApp, openTable } from './helpers';

/**
 * Which analyses are offered. The Analyze menu has eight entries: the analyses that belong together (the tests of groups, the regressions,
 * the data checks, the counts) are one entry each with the choice in a submenu. It greys an entry that does not suit the table on screen; the
 * New analysis window does not list it at all, and under a family lists only the analyses that suit the table.
 */
const analyzeMenu = (page: Page) => page.getByRole('menu', { name: 'Analyze' });
async function openAnalyze(page: Page) {
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze', exact: true }).click();
}
/** The submenu of a family: opens at the side of its row when the pointer rests on it. */
async function openFamily(page: Page, name: RegExp, title: string): Promise<Locator> {
  await analyzeMenu(page).getByRole('menuitem', { name }).hover();
  const sub = page.getByRole('menu', { name: title });
  await expect(sub).toBeVisible();
  return sub;
}

test('for a column table the Analyze menu lists ten entries; the log-rank test, the ROC curve, the Bland-Altman agreement and the area under the curve are grey, and every entry has an icon', async ({ page }) => {
  await openApp(page);
  await openTable(page);
  await openAnalyze(page);
  const menu = analyzeMenu(page);
  const entries = [/^Descriptive statistics/, /^Data checks/, /^Tests of groups/, /^Correlation/, /^Regression/, /^Counts and proportions/, /^Log-rank test/, /^ROC curve/, /^Bland-Altman/, /^Area under the curve/];
  // The ten and "New analysis…": not eighteen.
  await expect(menu.getByRole('menuitem')).toHaveCount(entries.length + 1);
  for (const name of [/^Log-rank test/, /^ROC curve/, /^Bland-Altman/, /^Area under the curve/]) await expect(menu.getByRole('menuitem', { name })).toBeDisabled();
  for (const name of [/^Descriptive statistics/, /^Data checks/, /^Tests of groups/, /^Correlation/, /^Regression/, /^Counts and proportions/]) await expect(menu.getByRole('menuitem', { name })).toBeEnabled();
  for (const name of entries) await expect(menu.getByRole('menuitem', { name }).locator('svg')).toHaveCount(1);
  // The analyses that were entries of their own are not any more.
  for (const name of [/^One-sample test/, /^Test of two groups/, /^Linear regression/, /^Nonlinear regression/, /^Contingency table analysis/, /^Two-way ANOVA/, /^Outliers/]) await expect(menu.getByRole('menuitem', { name })).toHaveCount(0);
});

test('the icons of the analyses are larger than the 16 px of the other menus, in the menu and in the New analysis window', async ({ page }) => {
  await openApp(page);
  await openTable(page);
  await openAnalyze(page);
  const size = async (icon: Locator) => (await icon.boundingBox())?.width ?? 0;
  expect(await size(analyzeMenu(page).getByRole('menuitem', { name: /^Tests of groups/ }).locator('svg'))).toBeGreaterThanOrEqual(20);
  const sub = await openFamily(page, /^Regression/, 'Regression');
  expect(await size(sub.getByRole('menuitem', { name: /^Multiple regression/ }).locator('svg'))).toBeGreaterThanOrEqual(20);
  // An icon of another menu keeps its size.
  await page.keyboard.press('Escape');
  await menuItem(page, 'Analyze', 'New analysis…');
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  expect(await size(dialog.getByRole('radio', { name: /^Tests of groups/ }).locator('svg'))).toBeGreaterThanOrEqual(28);
});

test('the tests of groups are a submenu: the analysis chosen in it is made at once', async ({ page }) => {
  await openApp(page);
  await openTable(page);
  await openAnalyze(page);
  const sub = await openFamily(page, /^Tests of groups/, 'Tests of groups');
  // Five tests in the family; a grouped table's two-way ANOVA does not suit a column table.
  await expect(sub.getByRole('menuitem')).toHaveCount(5);
  for (const name of [/^One-sample test/, /^Test of two groups/, /^Test of three or more groups/, /^Repeated measures/]) await expect(sub.getByRole('menuitem', { name })).toBeEnabled();
  await expect(sub.getByRole('menuitem', { name: /^Two-way ANOVA/ })).toBeDisabled();
  for (const name of [/^One-sample test/, /^Test of two groups/, /^Test of three or more groups/, /^Two-way ANOVA/, /^Repeated measures/]) await expect(sub.getByRole('menuitem', { name }).locator('svg')).toHaveCount(1);
  await sub.getByRole('menuitem', { name: /^One-sample test/ }).click();
  await expect(page.getByRole('dialog', { name: 'One-sample test' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'New analysis' })).toHaveCount(0);
});

test('the keyboard opens a submenu with the right arrow and picks in it with Enter', async ({ page }) => {
  await openApp(page);
  await openTable(page);
  await openAnalyze(page);
  await analyzeMenu(page).getByRole('menuitem', { name: /^Tests of groups/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('menu', { name: 'Tests of groups' }).getByRole('menuitem', { name: /^One-sample test/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'One-sample test' })).toBeVisible();
});

test('a family offers under it only the analyses that suit the table: a column table has the multiple regression, not the regression of X and Y', async ({ page }) => {
  await openApp(page);
  await openTable(page);
  await openAnalyze(page);
  const sub = await openFamily(page, /^Regression/, 'Regression');
  await expect(sub.getByRole('menuitem')).toHaveCount(4);
  for (const name of [/^Linear regression/, /^Nonlinear regression/, /^Logistic regression/]) await expect(sub.getByRole('menuitem', { name })).toBeDisabled();
  await expect(sub.getByRole('menuitem', { name: /^Multiple regression/ })).toBeEnabled();
  const counts = await openFamily(page, /^Counts and proportions/, 'Counts and proportions');
  await expect(counts.getByRole('menuitem', { name: /^Contingency table analysis/ })).toBeDisabled();
  await expect(counts.getByRole('menuitem', { name: /^Matched binary outcomes/ })).toBeEnabled();
});

test('New analysis lists the families as one choice each, none chosen under Tests of groups, and has an icon on each card', async ({ page }) => {
  await openApp(page);
  await openTable(page);
  await menuItem(page, 'Analyze', 'New analysis…');
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  await dialog.getByRole('radio', { name: /^Tests of groups/ }).click();
  await expect(dialog.getByRole('radio', { name: /^Tests of groups/ })).toHaveAttribute('aria-checked', 'true');
  // The example table has four columns, but no test is chosen for the user: the tests are listed under the entry and the window cannot be confirmed yet.
  for (const name of [/^One-sample test/, /^Test of two groups/, /^Test of three or more groups/, /^Repeated measures/]) await expect(dialog.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'false');
  await expect(dialog.getByRole('radio', { name: /^Two-way ANOVA/ })).toHaveCount(0);
  await expect(dialog.getByText('Which test?')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Create analysis' })).toBeDisabled();
  // The tests are one choice under "Tests of groups": no other entry of the list is one of them.
  await expect(dialog.locator('[aria-label="Analysis"] > button.choice-card').filter({ hasText: /^(One-sample test|Test of two groups|Test of three or more groups|Repeated measures)/ })).toHaveCount(0);
  await expect(dialog.locator('[aria-label="Analysis"] > button.choice-card')).toHaveCount(6);   // descriptive statistics, data checks, tests of groups, correlation, regression, counts and proportions
  await expect(dialog.locator('button.choice-card .choice-icon svg')).toHaveCount(6 + 4);   // the six cards and the four tests under the one chosen
  await dialog.getByRole('radio', { name: /^One-sample test/ }).click();
  await expect(dialog.getByRole('button', { name: 'Create analysis' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Create analysis' }).click();
  await expect(page.getByRole('dialog', { name: 'One-sample test' })).toBeVisible();
});

test('the New analysis window does not list what does not suit the table it was opened from, and keeps under a family only what does', async ({ page }) => {
  await openApp(page);
  await openTable(page);
  await menuItem(page, 'Analyze', 'New analysis…');
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  for (const name of [/^Descriptive statistics/, /^Data checks/, /^Tests of groups/, /^Correlation/, /^Regression/, /^Counts and proportions/]) await expect(dialog.getByRole('radio', { name })).toHaveCount(1);
  for (const name of [/^Log-rank test/, /^ROC curve/, /^Bland-Altman/, /^Area under the curve/]) await expect(dialog.getByRole('radio', { name })).toHaveCount(0);
  await dialog.getByRole('radio', { name: /^Regression/ }).click();
  await expect(dialog.getByRole('radio', { name: /^Multiple regression/ })).toHaveCount(1);
  for (const name of [/^Linear regression/, /^Nonlinear regression/, /^Logistic regression/]) await expect(dialog.getByRole('radio', { name })).toHaveCount(0);
});

test('for a contingency table the column analyses are grey and absent, and the counts have both analyses under their entry', async ({ page }) => {
  await openApp(page);
  await menuItem(page, 'Edit', /New data table/);
  const created = page.getByRole('dialog', { name: 'New data table' });
  await created.getByRole('tab', { name: /^Contingency/ }).click();
  await created.getByRole('button', { name: 'Create table' }).click();
  await openAnalyze(page);
  const menu = analyzeMenu(page);
  for (const name of [/^Descriptive statistics/, /^Data checks/, /^Tests of groups/, /^Correlation/, /^Regression/, /^Log-rank test/, /^ROC curve/, /^Bland-Altman/, /^Area under the curve/]) await expect(menu.getByRole('menuitem', { name })).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: /^Counts and proportions/ })).toBeEnabled();
  const sub = await openFamily(page, /^Counts and proportions/, 'Counts and proportions');
  for (const name of [/^Contingency table analysis/, /^Matched binary outcomes/]) await expect(sub.getByRole('menuitem', { name })).toBeEnabled();
  await page.keyboard.press('Escape');
  await menuItem(page, 'Analyze', 'New analysis…');
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  // The one entry is chosen, with its two analyses under it (none chosen).
  await expect(dialog.locator('[aria-label="Analysis"] > button.choice-card')).toHaveCount(1);
  await expect(dialog.getByRole('radio', { name: /^Counts and proportions/ })).toHaveAttribute('aria-checked', 'true');
  for (const name of [/^Contingency table analysis/, /^Matched binary outcomes/]) await expect(dialog.getByRole('radio', { name })).toHaveAttribute('aria-checked', 'false');
  await expect(dialog.getByRole('button', { name: 'Create analysis' })).toBeDisabled();
});

test('for an XY table the Regression submenu offers all four, and the linear regression chosen in it is made at once', async ({ page }) => {
  await openApp(page);
  await menuItem(page, 'Edit', /New data table/);
  const created = page.getByRole('dialog', { name: 'New data table' });
  await created.getByRole('tab', { name: /^XY/ }).click();
  await created.getByRole('button', { name: 'Create table' }).click();
  await openAnalyze(page);
  const sub = await openFamily(page, /^Regression/, 'Regression');
  for (const name of [/^Linear regression/, /^Nonlinear regression/, /^Logistic regression/, /^Multiple regression/]) await expect(sub.getByRole('menuitem', { name })).toBeEnabled();
  await sub.getByRole('menuitem', { name: /^Linear regression/ }).click();
  await expect(page.getByRole('dialog', { name: 'New analysis' })).toHaveCount(0);
  await expect(page.locator('.nav-item').filter({ hasText: /Linear regression/ })).toHaveCount(1);
  // A new linear regression asks for its options before R is asked anything; Cancel takes it back and shows the table again.
  await expect(page.getByRole('dialog', { name: /regression/i })).toBeVisible();
  await expect(page.getByText('Choose the options, and the test runs in R.')).toBeVisible();
  await page.getByRole('dialog', { name: /regression/i }).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.nav-item').filter({ hasText: /Linear regression/ })).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Made again and Run: now R is asked.
  const sent: unknown[] = [];
  await page.route('**/api/stats/v1/run', (route) => {
    sent.push(route.request().postDataJSON());
    return route.abort();
  });
  await openAnalyze(page);
  await (await openFamily(page, /^Regression/, 'Regression')).getByRole('menuitem', { name: /^Linear regression/ }).click();
  await page.waitForTimeout(300);
  expect(sent).toHaveLength(0);
  await page.getByRole('dialog', { name: /regression/i }).getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(1);
});
