import { expect, test, type Page } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import type { Project } from '../src/model/types';
import { addAnalysis, addDataTable, setLogRankTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * A parametric survival model (contract 90) chosen in the Options of the log-rank analysis, through the real R server. Runs only when OCTAVA_R_URL names a
 * server that runs the current scripts/plumber2.R (for example OCTAVA_R_URL=http://127.0.0.1:51001 npx playwright test e2e/parametricSurvival.spec.ts).
 */
const R_URL = process.env.OCTAVA_R_URL;
test.skip(!R_URL, 'OCTAVA_R_URL names no R server');

function projectJson(): string {
  let p: Project = addDataTable('sv', 'survival', { sample: true })(createEmptyProject());
  p = addAnalysis('lr', 'sv', 'logrank')(p);
  p = setLogRankTest('lr', { weights: 'logrank' }, 0.95)(p);
  return stringifyProject({ ...p, name: 'parametric survival' });
}

async function viaRealR(page: Page) {
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
}

test('the log-rank analysis, then a Weibull model of the groups chosen in Options', async ({ page }, info) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await viaRealR(page);
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: 'Log-rank' }).first().click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Median survival', { timeout: 20000 });
  await expect(sheet).not.toContainText('Time ratio');

  await page.getByRole('button', { name: /^Options/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Log-rank test' });
  await dialog.getByRole('combobox', { name: 'Parametric model' }).selectOption('weibull');
  await dialog.screenshot({ path: info.outputPath('options.png') });
  await dialog.getByRole('button', { name: 'Run' }).click();
  await expect(sheet).toContainText('Median survival, Weibull model', { timeout: 20000 });
  await expect(sheet).toContainText('Time ratio');
  await expect(sheet).toContainText('Weibull shape');
  await expect(sheet).toContainText('AIC, log-normal');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.locator('#result-tab-panel')).toContainText('accelerated failure time');
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.locator('#result-tab-panel')).toContainText('survreg(Surv(time, event) ~ group, data = d2, dist = "weibull")');
  await page.screenshot({ path: info.outputPath('weibull.png') });
  expect(errors).toEqual([]);
});
