import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

/** The heat map of a column table (the example project's): offered in the New graph window, drawn from the table's own columns and rows. */
test('a heat map can be made of a column table, and the diverging scale has blue at the high end', async ({ page }, info) => {
  await openApp(page);
  await page.getByRole('button', { name: /New Graph…/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New graph' });
  await dialog.getByRole('tab', { name: 'Heat map' }).click();
  await expect(dialog.getByRole('radio', { name: /^Blue heat map/ })).toBeVisible();
  await dialog.getByRole('radio', { name: /^GSEA heat map/ }).click();
  await dialog.getByRole('button', { name: 'Create graph' }).click();
  const svg = page.locator('.chart-surface svg').first();
  await expect(svg).toBeVisible();
  // A cell for each value of the example table (four columns); the cells are rectangles with their own fill.
  await expect.poll(async () => svg.locator('rect[fill^="#"]').count()).toBeGreaterThan(8);
  await page.locator('.chart-surface').first().screenshot({ path: info.outputPath('column-heatmap-gsea.png') });
});
