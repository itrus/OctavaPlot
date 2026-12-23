import { expect, test, type Page } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import type { DataTable, Project } from '../src/model/types';
import { addAnalysis, addDataTable, setTwoWayTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * The two-way design with repeated measures that keeps the subjects with missing values (a mixed-effects model, Kenward-Roger F tests), through the real R
 * server. Runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R
 * (for example OCTAVA_R_URL=http://127.0.0.1:51001 npx playwright test e2e/mixedTwoWay.spec.ts).
 */
const R_URL = process.env.OCTAVA_R_URL;
test.skip(!R_URL, 'OCTAVA_R_URL names no R server');

function projectJson(): string {
  let p: Project = addDataTable('gr', 'grouped', { sample: true, layout: { kind: 'replicates', n: 5 } })(createEmptyProject());
  // One replicate (subject) of the first series misses its value in the first category.
  const t = p.dataTables.find((x) => x.id === 'gr') as DataTable;
  const blank: DataTable = { ...t, groups: t.groups.map((g, i) => (i === 0 ? { ...g, observations: g.observations.map((o, k) => (k === 0 ? { ...o, value: null } : o)) } : g)) };
  p = { ...p, dataTables: p.dataTables.map((x) => (x.id === 'gr' ? blank : x)) };
  p = addAnalysis('tw', 'gr', 'twoway')(p);
  p = setTwoWayTest('tw', { ssType: 'III', postHoc: 'series', repeated: true }, 0.95)(p);
  return stringifyProject({ ...p, name: 'mixed two-way' });
}

async function viaRealR(page: Page) {
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
}

test('the subjects that miss a value are left out by the classical design and kept by the mixed-effects model', async ({ page }, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await viaRealR(page);
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: 'Two-way ANOVA' }).first().click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Two-way ANOVA, repeated measures', { timeout: 20000 });
  await expect(sheet).toContainText('Sum of squares');

  await page.getByRole('button', { name: /^Options/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Two-way ANOVA' });
  await dialog.getByRole('checkbox', { name: /Keep the subjects that miss some values/ }).check();
  await dialog.screenshot({ path: info.outputPath('options.png') });
  await dialog.getByRole('button', { name: 'Run' }).click();
  await expect(sheet).toContainText('Two-way mixed-effects model', { timeout: 20000 });
  await expect(sheet).toContainText('df (error, Kenward-Roger)');
  await expect(sheet).toContainText('Intraclass correlation (ICC)');
  await expect(sheet).not.toContainText('Sum of squares');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.locator('#result-tab-panel')).toContainText('The model kept');
  await page.screenshot({ path: info.outputPath('mixed.png') });
  expect(errors).toEqual([]);
});
