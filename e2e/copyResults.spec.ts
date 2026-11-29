import { expect, test, type Page } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import { contingencyInput, contingencyRequest } from '../src/model/inference/contingency/contingency';
import { RR_WILSON_REPLY } from '../src/model/inference/__tests__/rReplies';
import type { ContingencyTest } from '../src/model/types';
import { addAnalysis, addDataTable, setAnalysisResult, setContingencyTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/** Ctrl+C in the results of an analysis: what is selected is copied; with nothing selected, the whole tab, as the Copy button does. */
const TEST: ContingencyTest = { procedure: 'response_rate', interval: 'wilson', comparison: 'fisher' };

function projectJson(): string {
  let p = createEmptyProject();
  p = addDataTable('ct', 'contingency', { sample: true })(p);
  p = addAnalysis('an', 'ct', 'contingency')(p);
  p = setContingencyTest('an', TEST, 0.95)(p);
  const table = p.dataTables.find((t) => t.id === 'ct')!;
  const group = contingencyInput(table, TEST).groups[0];
  const fixture = RR_WILSON_REPLY as { results: Array<Record<string, unknown>> };
  const reply = { ...fixture, results: [{ ...fixture.results[0], id: group.id, n: group.n, events: group.events }] };
  return stringifyProject(setAnalysisResult('an', { key: JSON.stringify(contingencyRequest(TEST, 0.95, contingencyInput(table, TEST))), reply })(p));
}

async function open(page: Page, context: { grantPermissions: (p: string[]) => Promise<void> }) {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: 'Contingency table analysis' }).click();
  await expect(page.getByRole('table').first()).toContainText('Response rate');
}
const SENTINEL = 'NOTHING COPIED';
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());
const reset = (page: Page) => page.evaluate((s) => navigator.clipboard.writeText(s), SENTINEL);
const select = (page: Page, tab: 'Results' | 'Interpretation' | 'R input' | 'R output') => page.getByRole('tab', { name: tab }).click();

test('Ctrl+C on the Results tab copies the selected cells, or all the results when no cell is selected', async ({ page, context }) => {
  await open(page, context);
  await reset(page);
  await page.locator('.results-table td').nth(2).click();
  await page.keyboard.press('Control+c');
  await expect.poll(() => clipboard(page)).toBe('71');
  // Nothing selected (Escape clears the selection): the whole sheet, as tab-separated text with its headings.
  await reset(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await clipboard(page)).startsWith('Response rate\tCases')).toBe(true);
  expect(await clipboard(page)).toContain('Number of subjects\t71');
});

test('Ctrl+C with the focus on a tab, not in the results, copies the whole tab', async ({ page, context }) => {
  await open(page, context);
  await select(page, 'R input');
  await reset(page);
  // The tab button has the focus after the click.
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await clipboard(page)).includes('prop.test(x, n, conf.level = 0.95, correct = FALSE)')).toBe(true);
  await select(page, 'R output');
  await reset(page);
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await clipboard(page)).includes('confidence interval')).toBe(true);
  await select(page, 'Interpretation');
  await reset(page);
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await clipboard(page)).startsWith('Results')).toBe(true);
  expect(await clipboard(page)).toContain('Methods');
  expect(await clipboard(page)).toContain('References');
});

test('on a text tab, selected text is copied as selected, and Ctrl+A selects the text of the tab', async ({ page, context }) => {
  await open(page, context);
  await select(page, 'Interpretation');
  await reset(page);
  await page.locator('.interpretation-text').first().click({ clickCount: 3 });
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await clipboard(page)).length).toBeGreaterThan(SENTINEL.length - 1);
  const part = await clipboard(page);
  expect(part).not.toBe(SENTINEL);
  expect(part).not.toContain('References');
  // Ctrl+A in the tab selects all its text; Ctrl+C then copies all of it.
  await page.locator('#result-tab-panel').focus();
  await page.keyboard.press('Control+a');
  await reset(page);
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await clipboard(page)).includes('References')).toBe(true);
  expect(await clipboard(page)).toContain('Methods');
});

test('cells selected on the Results tab are not what Ctrl+C copies from another tab', async ({ page, context }) => {
  await open(page, context);
  await page.locator('.results-table td').nth(2).click();
  await select(page, 'R input');
  await reset(page);
  await page.locator('#result-tab-panel').focus();
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await clipboard(page)).includes('prop.test')).toBe(true);
});
