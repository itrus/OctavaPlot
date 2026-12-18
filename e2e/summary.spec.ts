import { expect, test, type Page } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import type { DataTable, Project } from '../src/model/types';
import { DEFAULT_MULTI_GROUP_TEST } from '../src/model/inference/multiGroup';
import { DEFAULT_TWO_GROUP_TEST } from '../src/model/inference/twoGroup';
import { addAnalysis, addDataTable, setMultiGroupTest, setRepeatedTest, setTwoGroupTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * The summary at the start of the Interpretation (what was analysed, the conclusion in plain words, the conditions) of a test of two groups, of
 * three groups and of repeated measures, through the real R server. Runs only when OCTAVA_R_URL names a server that runs the
 * current scripts/plumber2.R (for example OCTAVA_R_URL=http://127.0.0.1:51001 npx playwright test e2e/summary.spec.ts).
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
  // The sleep data of Student (1908): the two drugs as independent groups.
  p = columnTable(p, 'sl', 'Sleep', [
    { name: 'Drug 1', cells: [0.7, -1.6, -0.2, -1.2, -0.1, 3.4, 3.7, 0.8, 0, 2] },
    { name: 'Drug 2', cells: [1.9, 0.8, 1.1, 0.1, -0.1, 4.4, 5.5, 1.6, 4.6, 3.4] },
  ]);
  p = addAnalysis('tg', 'sl', 'twogroup')(p);
  p = setTwoGroupTest('tg', DEFAULT_TWO_GROUP_TEST, 0.95)(p);
  // PlantGrowth (R datasets): three groups.
  p = columnTable(p, 'pg', 'Plants', [
    { name: 'ctrl', cells: [4.17, 5.58, 5.18, 6.11, 4.5, 4.61, 5.17, 4.53, 5.33, 5.14] },
    { name: 'trt1', cells: [4.81, 4.17, 4.41, 3.59, 5.87, 3.83, 6.03, 4.89, 4.32, 4.69] },
    { name: 'trt2', cells: [6.31, 5.12, 5.54, 5.5, 5.37, 5.29, 4.92, 6.15, 5.8, 5.26] },
  ]);
  p = addAnalysis('mg', 'pg', 'multigroup')(p);
  p = setMultiGroupTest('mg', DEFAULT_MULTI_GROUP_TEST, 0.95)(p);
  p = columnTable(p, 'vi', 'Visits', [
    { name: 'Before', cells: [10.2, 8.9, 12.1, 9.5, 11.0, 7.8, 10.6, 9.9] },
    { name: 'Week 1', cells: [12.5, 10.1, 12.4, 11.2, 13.4, 9.0, 12.2, 11.8] },
    { name: 'Week 2', cells: [11.1, 9.6, 12.9, 10.0, 12.5, 8.1, 11.0, 10.7] },
  ]);
  p = addAnalysis('rm', 'vi', 'repeated')(p);
  p = setRepeatedTest('rm', { procedure: 'rm_anova', postHoc: 'pairwise' }, 0.95)(p);
  return stringifyProject({ ...p, name: 'section 5' });
}

async function viaRealR(page: Page) {
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
}

test('the summary: analysed, the conclusion in plain words, and the conditions', async ({ page }, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await viaRealR(page);
  await openApp(page);
  await openProject(page, projectJson());

  const summary = page.locator('.interpretation');
  const open = async (name: string) => {
    await page.locator('.nav-item').filter({ hasText: name }).first().click();
    await page.getByRole('tab', { name: 'Interpretation' }).click();
  };
  await open('Test of two groups of Sleep');
  await expect(summary).toContainText('Analysed: Drug 1 (n = 10) vs Drug 2 (n = 10), independent groups.', { timeout: 20000 });
  await expect(summary).toContainText("The data don't show a difference between the means of Drug 1 and Drug 2 (p = .079). That doesn't prove there is none: the difference of the means (Drug 1 − Drug 2) could be anywhere from -3.365 to 0.2055 (95% CI).");
  await expect(summary).toContainText('Conditions');
  await expect(summary).toContainText('Equal SDs (Levene)');
  await expect(summary).not.toContainText('the same');
  await page.screenshot({ path: info.outputPath('twogroup.png') });
  // The Results tab has the sheet only.
  await expect(summary.locator('.interpretation-block').first()).toContainText('In plain words');
  await page.getByRole('tab', { name: 'Results' }).click();
  await expect(page.getByRole('region', { name: 'Summary' })).toHaveCount(0);

  await open('Test of three or more groups of Plants');
  await expect(summary).toContainText('The data show that the means of ctrl, trt1 and trt2 are not all equal (p = .016).', { timeout: 20000 });
  await expect(summary).toContainText('trt1 vs trt2');
  await page.screenshot({ path: info.outputPath('multigroup.png') });

  await open('Repeated measures of Visits');
  await expect(summary).toContainText('Analysed: 8 subjects, each under Before, Week 1 and Week 2; the repeated-measures ANOVA.', { timeout: 20000 });
  await expect(summary).toContainText('The data show that the means of Before, Week 1 and Week 2 are not all equal');
  await expect(summary).toContainText('The pairwise post-test finds 3 of 3 pairs that differ: Before vs Week 1 (adjusted p < .001)');
  await expect(summary).toContainText("Sphericity (Mauchly's test)");
  await page.screenshot({ path: info.outputPath('repeated.png') });
  expect(errors).toEqual([]);
});
