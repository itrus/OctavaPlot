import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

/** The logo and the name of the app can be folded away: by the button at the right of the menu bar, and by View → Compact mode. Both show the same state. */
test('View → Compact mode folds the logo and the name away and back, as the button does', async ({ page }) => {
  await openApp(page);
  const app = page.locator('.app');
  const toggle = page.locator('.head-toggle');
  const viewItem = () => page.getByRole('menu', { name: 'View' }).getByRole('menuitemcheckbox', { name: /^Compact mode/ });
  const openView = () => page.getByRole('menubar').getByRole('menuitem', { name: 'View', exact: true }).click();

  await expect(app).toHaveAttribute('data-head', 'open');
  await openView();
  await expect(viewItem()).toHaveAttribute('aria-checked', 'false');
  await viewItem().click();
  await expect(app).toHaveAttribute('data-head', 'closed');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await openView();
  await expect(viewItem()).toHaveAttribute('aria-checked', 'true');
  // The button and the menu are one switch: the button brings it back, and the menu shows Compact mode unticked again.
  await page.keyboard.press('Escape');
  await toggle.click();
  await expect(app).toHaveAttribute('data-head', 'open');
  await openView();
  await expect(viewItem()).toHaveAttribute('aria-checked', 'false');
});

test('the choice of the logo is remembered by the browser, whichever way it was made', async ({ page }) => {
  await openApp(page);
  await page.getByRole('menubar').getByRole('menuitem', { name: 'View', exact: true }).click();
  await page.getByRole('menu', { name: 'View' }).getByRole('menuitemcheckbox', { name: /^Compact mode/ }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('octavaplot.head'))).toBe('closed');
});
