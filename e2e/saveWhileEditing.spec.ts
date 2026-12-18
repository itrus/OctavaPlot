import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { cell, openApp } from './helpers';

test.describe('saving while a cell is being edited', () => {
  test('Ctrl+S saves the value that is still in the cell editor', async ({ page }) => {
    await openApp(page);
    await cell(page, 0, 0).dblclick();
    const editor = page.locator('input.cell-input');
    await editor.fill('987654.25');
    const download = page.waitForEvent('download');
    await page.keyboard.press('Control+s');
    const file = await download;
    const text = await readFile((await file.path()) ?? '', 'utf8');
    expect(text).toContain('987654.25');
    await expect(editor).toHaveCount(0);
    await expect(cell(page, 0, 0)).toHaveText('987654.25');
  });

  test('a value that is not a number stays in the editor and nothing is saved', async ({ page }) => {
    await openApp(page);
    await cell(page, 0, 0).dblclick();
    const editor = page.locator('input.cell-input');
    await editor.fill('abc');
    let saved = false;
    page.on('download', () => (saved = true));
    await page.keyboard.press('Control+s');
    await page.waitForTimeout(400);
    expect(saved).toBe(false);
    await expect(editor).toHaveValue('abc');
    await expect(page.getByText(/is not a number|not a valid/i).first()).toBeVisible();
  });
});
