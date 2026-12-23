import { expect, test, type Page } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import type { Project } from '../src/model/types';
import { addAnalysis, addDataTable, setTwoWayTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * Nested replicates (contract 89), chosen in the Options of the two-way ANOVA of a grouped table, through the real R server. Runs only when OCTAVA_R_URL names a
 * server that runs the current scripts/plumber2.R (for example OCTAVA_R_URL=http://127.0.0.1:51001 npx playwright test e2e/nestedReplicates.spec.ts).
 */
const R_URL = process.env.OCTAVA_R_URL;
test.skip(!R_URL, 'OCTAVA_R_URL names no R server');

function projectJson(): string {
  let p: Project = addDataTable('gr', 'grouped', { sample: true, layout: { kind: 'replicates', n: 5 } })(createEmptyProject());
  p = addAnalysis('tw', 'gr', 'twoway')(p);
  p = setTwoWayTest('tw', { ssType: 'III', postHoc: 'series', repeated: false }, 0.95)(p);
  return stringifyProject({ ...p, name: 'nested' });
}

async function viaRealR(page: Page) {
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
}

test('the two-way ANOVA, then the nested-replicates model chosen in Options, with its two standard errors', async ({ page }, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await viaRealR(page);
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: 'Two-way ANOVA' }).first().click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Sum of squares', { timeout: 20000 });

  await page.getByRole('button', { name: /^Options/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Two-way ANOVA' });
  await dialog.getByRole('checkbox', { name: /Nested replicates/ }).check();
  await expect(dialog.getByRole('checkbox', { name: /Repeated measures/ })).toBeDisabled();
  await dialog.screenshot({ path: info.outputPath('options.png') });
  await dialog.getByRole('button', { name: 'Run' }).click();
  await expect(sheet).toContainText('Nested replicates (mixed-effects model)', { timeout: 20000 });
  await expect(sheet).toContainText('SE if every well were independent');
  await expect(sheet).toContainText('SD between plates within experiments');
  await expect(sheet).not.toContainText('Sum of squares');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.locator('#result-tab-panel')).toContainText('Wells are not independent samples');
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.locator('#result-tab-panel')).toContainText('(1 | experiment) + (1 | plate)');
  await page.screenshot({ path: info.outputPath('nested.png') });

  // Back to the two-way ANOVA.
  await page.getByRole('tab', { name: 'Results' }).click();
  await page.getByRole('button', { name: /^Options/ }).first().click();
  await dialog.getByRole('checkbox', { name: /Nested replicates/ }).uncheck();
  await dialog.getByRole('button', { name: 'Run' }).click();
  await expect(sheet).toContainText('Sum of squares', { timeout: 20000 });
  expect(errors).toEqual([]);
});
