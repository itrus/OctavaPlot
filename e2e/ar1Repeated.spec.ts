import { expect, test, type Page } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import type { DataTable, Project } from '../src/model/types';
import { addAnalysis, addDataTable, setRepeatedTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * The mixed model of repeated measures with AR(1) errors (contract 88), chosen in the Options window, through the real R server. Runs only when
 * OCTAVA_R_URL names a server that runs the current scripts/plumber2.R
 * (for example OCTAVA_R_URL=http://127.0.0.1:51001 npx playwright test e2e/ar1Repeated.spec.ts).
 */
const R_URL = process.env.OCTAVA_R_URL;
test.skip(!R_URL, 'OCTAVA_R_URL names no R server');

const COLUMNS: Array<{ name: string; cells: Array<number | null> }> = [
  { name: 'Visit 1', cells: [10.2, 12.9, 8.1, 11.4, 9.3, 13.0, 10.8, 9.9] },
  { name: 'Visit 2', cells: [11.0, 13.8, 9.5, null, 9.9, 14.1, 11.9, 10.4] },
  { name: 'Visit 3', cells: [11.9, null, 9.6, 12.9, 10.8, 14.2, 12.0, 11.8] },
  { name: 'Visit 4', cells: [13.5, 15.6, 11.5, 14.2, 12.5, null, 13.7, 12.6] },
];

function projectJson(): string {
  let p: Project = addDataTable('vi', 'column', { sample: false })(createEmptyProject());
  const base = p.dataTables.find((t) => t.id === 'vi') as DataTable;
  const table: DataTable = {
    ...base,
    name: 'Visits',
    rowCount: 8,
    rows: Array.from({ length: 8 }, (_, i) => ({ id: `vr${i}`, title: '' })),
    groups: COLUMNS.map((c, gi) => ({ ...base.groups[0], id: `vg${gi}`, name: c.name, observations: c.cells.map((v, ri) => ({ id: `vo${gi}-${ri}`, value: v })) })),
  };
  p = { ...p, dataTables: p.dataTables.map((t) => (t.id === 'vi' ? table : t)) };
  p = addAnalysis('rm', 'vi', 'repeated')(p);
  p = setRepeatedTest('rm', { procedure: 'rm_mixed', postHoc: 'pairwise' }, 0.95)(p);
  return stringifyProject({ ...p, name: 'ar1' });
}

async function viaRealR(page: Page) {
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
}

test('the mixed model of visits with a random intercept, then with AR(1) errors from the Options window', async ({ page }, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await viaRealR(page);
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: 'Repeated measures of Visits' }).first().click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Kenward-Roger', { timeout: 20000 });
  await expect(sheet).toContainText('SD between subjects');
  await expect(sheet).not.toContainText('AR(1) correlation');

  await page.getByRole('button', { name: /^Options/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Repeated measures' });
  await dialog.getByRole('combobox', { name: 'Correlation within a subject' }).selectOption('ar1');
  await dialog.screenshot({ path: info.outputPath('options.png') });
  await dialog.getByRole('button', { name: 'Run' }).click();
  await expect(sheet).toContainText('AR(1) correlation of neighbouring conditions', { timeout: 20000 });
  await expect(sheet).toContainText('0.9675');
  await expect(sheet).toContainText('likelihood-ratio test of the means');
  await expect(sheet).toContainText('AIC, independent errors (REML)');
  await expect(sheet).not.toContainText('SD between subjects');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.locator('#result-tab-panel')).toContainText('phi = 0.9675');
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.locator('#result-tab-panel')).toContainText('corAR1(form = ~ visit | subject)');
  await page.screenshot({ path: info.outputPath('ar1.png') });
  expect(errors).toEqual([]);
});
