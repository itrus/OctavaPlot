import { expect, test, type Page } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import type { DataTable, Project } from '../src/model/types';
import { addAnalysis, addDataTable, setOutliersTest, setRepeatedTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * The outliers of a column (ROUT, then Grubbs' test from the Options window) and the mixed-effects model of repeated measures with missing values,
 * through the real R server. Runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R
 * (for example OCTAVA_R_URL=http://127.0.0.1:51001 npx playwright test e2e/outliersMixed.spec.ts).
 */
const R_URL = process.env.OCTAVA_R_URL;
test.skip(!R_URL, 'OCTAVA_R_URL names no R server');

/** A column table of the given columns (null = empty cell). */
function columnTable(p: Project, id: string, name: string, columns: Array<{ name: string; cells: Array<number | null> }>): Project {
  p = addDataTable(id, 'column', { sample: false })(p);
  const base = p.dataTables.find((t) => t.id === id) as DataTable;
  const rows = Math.max(...columns.map((c) => c.cells.length));
  const table: DataTable = {
    ...base,
    name,
    rowCount: rows,
    rows: Array.from({ length: rows }, (_, i) => ({ id: `${id}r${i}`, title: '' })),
    groups: columns.map((c, gi) => ({ ...base.groups[0], id: `${id}g${gi}`, name: c.name, observations: Array.from({ length: rows }, (_, ri) => ({ id: `${id}o${gi}-${ri}`, value: c.cells[ri] ?? null })) })),
  };
  return { ...p, dataTables: p.dataTables.map((t) => (t.id === id ? table : t)) };
}

function projectJson(): string {
  let p: Project = createEmptyProject();
  p = columnTable(p, 'as', 'Assay', [{ name: 'Plate 1', cells: [9.1, 10.2, 9.8, 10.5, 9.9, 10.1, 25.0, 10.3, 9.7, 10.0, 18.2] }]);
  p = addAnalysis('ol', 'as', 'outliers')(p);
  p = setOutliersTest('ol', { method: 'rout', alpha: 0.05, iterate: true, q: 1 }, 0.95)(p);
  p = columnTable(p, 'vi', 'Visits', [
    { name: 'Before', cells: [10.2, 8.9, 12.1, 9.5, 11.0, 7.8, 10.6, 9.9] },
    { name: 'Week 1', cells: [12.5, 10.1, null, 11.2, 13.4, 9.0, 12.2, 11.8] },
    { name: 'Week 2', cells: [null, 9.6, 12.9, 10.0, 12.5, null, 11.0, 10.7] },
  ]);
  p = addAnalysis('rm', 'vi', 'repeated')(p);
  p = setRepeatedTest('rm', { procedure: 'rm_mixed', postHoc: 'pairwise' }, 0.95)(p);
  return stringifyProject({ ...p, name: 'section 4' });
}

async function viaRealR(page: Page) {
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
}

test('outliers by ROUT and Grubbs, and the mixed-effects model of subjects with missing values', async ({ page }, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await viaRealR(page);
  await openApp(page);
  await openProject(page, projectJson());

  await page.locator('.nav-item').filter({ hasText: 'Outliers of Assay' }).first().click();
  const sheet = page.getByRole('table').first();
  const found = sheet.getByRole('row', { name: /^Outliers found/ });
  await expect(found).toContainText('2', { timeout: 20000 });
  await expect(sheet).toContainText('ROUT (Q = 1%)');
  await expect(sheet).not.toContainText('Row 7');
  await page.screenshot({ path: info.outputPath('rout.png') });
  // The outliers, and the values without them, each in a table of its own.
  await page.getByRole('tab', { name: 'Outliers', exact: true }).click();
  await expect(sheet.getByRole('row')).toHaveCount(3);
  await expect(sheet.getByRole('row', { name: /^Row 7/ })).toContainText('25');
  await expect(sheet.getByRole('row', { name: /^Row 11/ })).toContainText('18.2');
  await page.getByRole('tab', { name: 'Cleaned data' }).click();
  await expect(sheet.getByRole('row')).toHaveCount(10);
  await expect(sheet).not.toContainText('Row 7');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  const words = page.locator('#result-tab-panel');
  await expect(words).toContainText('2 outliers among 11 values (the Outliers tab gives them with their rows)');
  await expect(words).not.toContainText('Row 7');
  await page.getByRole('tab', { name: 'Results' }).click();

  // Grubbs' test, once only, from the Options window.
  await page.getByRole('button', { name: /^Options/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Outliers' });
  await dialog.getByRole('radio', { name: /^Grubbs' test/ }).click();
  await dialog.getByRole('checkbox', { name: /Repeat without each outlier/ }).uncheck();
  await dialog.screenshot({ path: info.outputPath('options.png') });
  await dialog.getByRole('button', { name: 'Run' }).click();
  await expect(sheet).toContainText("Grubbs' test (alpha = 0.05)", { timeout: 20000 });
  await expect(found).toContainText('1');
  await page.getByRole('tab', { name: 'Outliers', exact: true }).click();
  await expect(sheet.getByRole('row')).toHaveCount(2);
  await expect(sheet.getByRole('row', { name: /^Row 7/ })).toContainText('25');
  await page.getByRole('tab', { name: 'Results' }).click();

  await page.locator('.nav-item').filter({ hasText: 'Repeated measures of Visits' }).first().click();
  await expect(sheet).toContainText('Mixed-effects model', { timeout: 20000 });
  await expect(sheet).toContainText('Model mean');
  await expect(sheet).toContainText('11.75');
  await expect(sheet).toContainText('Kenward-Roger');
  await expect(sheet).toContainText('Intraclass correlation (ICC)');
  await expect(sheet).toContainText('profile CI');
  await expect(sheet).toContainText('R squared, marginal');
  await page.getByRole('tab', { name: 'Model comparison' }).click();
  await expect(page.getByRole('table').first()).toContainText('Without the subject effect');
  await expect(page.getByRole('table').first()).toContainText('Likelihood-ratio chi-squared');
  await page.screenshot({ path: info.outputPath('mixed.png') });
  expect(errors).toEqual([]);
});
