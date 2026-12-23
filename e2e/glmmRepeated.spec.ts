import { expect, test, type Page } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import type { DataTable, Project } from '../src/model/types';
import { addAnalysis, addDataTable, setRepeatedTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * The generalised mixed model of repeated measures (contract 92): a yes/no outcome with a random intercept for each subject, chosen in the Options window, through the real R server. Runs only when
 * OCTAVA_R_URL names a server that runs the current scripts/plumber2.R
 * (for example OCTAVA_R_URL=http://127.0.0.1:51001 npx playwright test e2e/glmmRepeated.spec.ts).
 */
const R_URL = process.env.OCTAVA_R_URL;
test.skip(!R_URL, 'OCTAVA_R_URL names no R server');

const COLUMNS: Array<{ name: string; cells: Array<number | null> }> = [
  { name: "Week 1", cells: [1,1,1,1,0,0,0,0,0,0,0,1,1,0,1,1,1,1,0,1,null,0,1,0,1,0,0,0,0,0] },
  { name: "Week 2", cells: [0,1,1,null,1,0,0,1,1,0,0,0,0,1,1,1,1,1,0,1,0,1,1,0,0,1,1,0,1,0] },
  { name: "Week 3", cells: [1,1,1,1,1,1,0,1,0,0,1,null,1,1,1,1,1,1,0,1,1,1,1,1,0,0,1,1,0,1] },
];

function projectJson(): string {
  let p: Project = addDataTable('vi', 'column', { sample: false })(createEmptyProject());
  const base = p.dataTables.find((t) => t.id === 'vi') as DataTable;
  const table: DataTable = {
    ...base,
    name: 'Responses',
    rowCount: 30,
    rows: Array.from({ length: 30 }, (_, i) => ({ id: `vr${i}`, title: '' })),
    groups: COLUMNS.map((c, gi) => ({ ...base.groups[0], id: `vg${gi}`, name: c.name, observations: c.cells.map((v, ri) => ({ id: `vo${gi}-${ri}`, value: v })) })),
  };
  p = { ...p, dataTables: p.dataTables.map((t) => (t.id === 'vi' ? table : t)) };
  p = addAnalysis('rm', 'vi', 'repeated')(p);
  p = setRepeatedTest('rm', { procedure: 'rm_mixed', postHoc: 'pairwise' }, 0.95)(p);
  return stringifyProject({ ...p, name: 'glmm' });
}

async function viaRealR(page: Page) {
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
}

test('a yes/no outcome: the mixed logistic model chosen in the Options window', async ({ page }, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await viaRealR(page);
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: 'Repeated measures of Responses' }).first().click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Kenward-Roger', { timeout: 20000 });

  await page.getByRole('button', { name: /^Options/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Repeated measures' });
  await dialog.getByRole('combobox', { name: 'Outcome' }).selectOption('binomial');
  await expect(dialog.getByRole('combobox', { name: 'Correlation within a subject' })).toHaveCount(0);
  await dialog.screenshot({ path: info.outputPath('options.png') });
  await dialog.getByRole('button', { name: 'Run' }).click();
  // By hand (Gauss-Hermite quadrature, optim): SD of the subjects 1.248219, chi-squared 7.64525 on 2 df, week 1 probability 0.4303 (0.2246 to 0.6632).
  await expect(sheet).toContainText('Median odds ratio between two subjects', { timeout: 20000 });
  await expect(sheet).toContainText('1.248');
  await expect(sheet).toContainText('7.645');
  await expect(sheet).toContainText('0.4303 (0.2246 to 0.6632)');
  await expect(sheet).not.toContainText('Kenward-Roger');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.locator('#result-tab-panel')).toContainText('Week 3 against Week 1: odds ratio');
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.locator('#result-tab-panel')).toContainText('glmer(y ~ 0 + condition + (1 | subject)');
  await page.screenshot({ path: info.outputPath('glmm.png') });
  expect(errors).toEqual([]);
});
