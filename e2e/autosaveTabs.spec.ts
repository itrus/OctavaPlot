import { expect, test } from '@playwright/test';
import { cell, menuItem, openApp, openTable } from './helpers';

/**
 * Autosave switched off in one tab (which deletes the recovery copy) stays off: a second tab of the same browser that still shows it on
 * follows the setting and does not write the copy again.
 */
test('Autosave switched off in one tab is not undone by an edit in another', async ({ context }) => {
  const first = await context.newPage();
  await openApp(first);
  await openTable(first);
  await cell(first, 0, 0).click();
  await first.keyboard.type('41');
  await first.keyboard.press('Enter');
  const copy = (p: typeof first) => p.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('autosave')));
  await expect.poll(() => copy(first)).not.toHaveLength(0);

  const second = await context.newPage();
  await openApp(second);
  await openTable(second);

  first.on('dialog', (d) => void d.accept());
  await menuItem(first, 'File', /^Settings/);
  await first.getByRole('checkbox', { name: 'Autosave' }).uncheck();
  await expect.poll(() => copy(first)).toHaveLength(0);

  // The second tab edits: it must not write the copy again.
  await cell(second, 1, 0).click();
  await second.keyboard.type('42');
  await second.keyboard.press('Enter');
  await second.waitForTimeout(1500);
  expect(await copy(second)).toHaveLength(0);
});
