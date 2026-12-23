import { expect, test } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import { GROWTH_94_SLOPE, GROWTH_94_UNEVEN } from '../src/model/inference/__tests__/growthReplies';
import type { DataTable, Project } from '../src/model/types';
import { addAnalysis, addDataTable } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * Growth curves with random slopes (contract 94) in the browser: the choice in the Options of the linear regression, the request that carries the subjects (each replicate column of a series), and the Results,
 * Subjects and Interpretation tabs. The first test supplies R's reply; the second runs only when OCTAVA_R_URL names a server that runs the current scripts/plumber2.R
 * (for example OCTAVA_R_URL=http://127.0.0.1:51001 npx playwright test e2e/growthCurves.spec.ts).
 */

type Sent = { procedure: string; options: { random: string }; input: { design: string; groups: Array<{ id: string; subjects: Array<{ x: number[]; y: number[] }> }> } };

// X = the time, then 8 replicate columns (subjects) for each of the 2 groups; a subject seen at a time of its own has a row of its own, the other subjects' cells of that row are empty.
function projectJson(): string {
  let p: Project = addDataTable('xy', 'xy', { sample: false, layout: { kind: 'replicates', n: 8 } })(createEmptyProject());
  const base = p.dataTables.find((t) => t.id === 'xy') as DataTable;
  const entries = GROWTH_94_UNEVEN.flatMap((g, gi) => g.subjects.flatMap((s, si) => s.x.map((x, k) => ({ col: gi * 8 + si, x, y: s.y[k] }))));
  const cols = 1 + GROWTH_94_UNEVEN.length * 8;
  const cells: Array<Array<number | null>> = Array.from({ length: cols }, () => entries.map(() => null));
  entries.forEach((e, i) => { cells[0][i] = e.x; cells[1 + e.col][i] = e.y; });
  const table: DataTable = {
    ...base,
    rowCount: entries.length,
    rows: entries.map((_, i) => ({ id: `r${i}`, title: '' })),
    groups: cells.map((values, gi) => ({ ...base.groups[Math.min(gi, base.groups.length - 1)], id: `xy-g${gi}`, name: gi === 0 ? 'Day' : `Y${gi}`, title: gi === 0 ? '' : (gi - 1) % 8 === 0 ? GROWTH_94_UNEVEN[(gi - 1) / 8].id : '', observations: values.map((value, ri) => ({ id: `o${gi}-${ri}`, value })) })),
  };
  p = { ...p, dataTables: p.dataTables.map((t) => (t.id === 'xy' ? table : t)) };
  p = addAnalysis('an', 'xy', 'regression')(p);
  return stringifyProject({ ...p, name: 'growth' });
}

test('growth curves: chosen in the Options with the random effects, sent with the subjects of each group, and shown with its tabs', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as Sent;
    sent.push(request);
    if (request.procedure !== 'growth') return route.fulfill({ status: 500, json: {} });
    const json = JSON.parse(JSON.stringify(GROWTH_94_SLOPE)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
    json.options.random = request.options.random;
    return route.fulfill({ json });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await page.getByRole('button', { name: /^Options/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Linear regression' });
  await dialog.getByRole('checkbox', { name: /Growth curves/ }).check();
  await expect(dialog.getByRole('tab', { name: 'Added analyses' })).toHaveCount(0);
  await expect(dialog.getByRole('combobox', { name: 'Random effects of the subjects' })).toHaveValue('slope');
  await dialog.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.filter((s) => s.procedure === 'growth').length).toBe(1);
  const request = sent.find((s) => s.procedure === 'growth')!;
  expect(request.options.random).toBe('slope');
  expect(request.input.design).toBe('growth');
  expect(request.input.groups.map((g) => g.id)).toHaveLength(2);
  expect(request.input.groups[0].subjects).toHaveLength(8);
  expect(request.input.groups[0].subjects.reduce((n, s) => n + s.x.length, 0)).toBe(GROWTH_94_UNEVEN[0].subjects.reduce((n, s) => n + s.x.length, 0));
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('slope (change per unit of X)');
  await expect(sheet).toContainText('Slopes equal in every group');
  await expect(sheet).toContainText('0.8851');
  await page.getByRole('tab', { name: 'Subjects', exact: true }).click();
  await expect(page.getByRole('table').first().getByRole('row')).toHaveCount(17);
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.getByText(/lme4/).first()).toBeVisible();

  // Options: the choice is kept; the intercept alone is sent as such.
  await page.getByRole('button', { name: /^Options/ }).first().click();
  await expect(page.getByRole('checkbox', { name: /Growth curves/ })).toBeChecked();
  await page.getByRole('combobox', { name: 'Random effects of the subjects' }).selectOption('intercept');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.filter((s) => s.procedure === 'growth').length).toBe(2);
  expect(sent.filter((s) => s.procedure === 'growth')[1].options.random).toBe('intercept');
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: the growth curves of two groups of mice with random slopes', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(120000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: /Linear regression/i }).first().click();
  await page.getByRole('button', { name: /^Options/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Linear regression' });
  await dialog.getByRole('checkbox', { name: /Growth curves/ }).check();
  await dialog.getByRole('button', { name: 'Run' }).click();
  // By hand (the restricted likelihood written out per subject and maximised with optim): slopes 0.885122 and 1.888191, SD of the slope 0.263899, SD of the intercept 1.672668, residual SD 1.112463.
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('slope (change per unit of X)', { timeout: 60000 });
  await expect(sheet).toContainText('0.885');
  await expect(sheet).toContainText('1.888');
  await expect(sheet).toContainText('0.2639');
  await expect(sheet).toContainText('1.673');
  await expect(sheet).toContainText('1.112');
  await page.getByRole('tab', { name: 'Subjects', exact: true }).click();
  await expect(page.getByRole('table').first().getByRole('row')).toHaveCount(17);
  expect(errors).toEqual([]);
});
