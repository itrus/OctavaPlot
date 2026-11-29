import { expect, test, type Page, type Route } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import { RR_CLOPPER_PEARSON_REPLY } from '../src/model/inference/__tests__/rReplies';
import { addAnalysis, addChart, addDataTable, addLayout, setContingencyTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * Results on a page of a layout, in the browser: a part of an analysis (its table, Interpretation, R input or R output, with a title)
 * put in a panel in place of a graph. The browser tests run without R: the route answers with a reply R gave (the response rate of
 * three groups, here given to the groups of the table).
 */
type Sent = { input: { groups: Array<{ id: string; events: number; n: number }> } };
const answer = (sent: Sent[]) => async (route: Route) => {
  const request = route.request().postDataJSON() as Sent;
  sent.push(request);
  const fixture = RR_CLOPPER_PEARSON_REPLY as { results: Array<Record<string, unknown>> };
  await route.fulfill({ json: { ...fixture, results: request.input.groups.map((g) => ({ ...fixture.results[0], id: g.id, n: g.n, events: g.events })) } });
};

/** A project of a contingency table (the sample: 38, 21 and 12 in the column Cases), its response-rate analysis, a graph, and a page of two panels with the graph in the first. */
function projectJson(cols = 2, rows = 1): string {
  let p = createEmptyProject();
  p = addDataTable('ct', 'contingency', { sample: true })(p);
  p = addAnalysis('an', 'ct', 'contingency')(p);
  p = setContingencyTest('an', { procedure: 'response_rate', interval: 'wilson', comparison: 'fisher' }, 0.95)(p);
  p = addDataTable('col', 'column', { sample: true })(p);
  p = addChart('g1', 'col', undefined, 'bar')(p);
  p = addLayout('lay', { arrangement: { kind: 'grid', cols, rows } }, 'g1')(p);
  return stringifyProject({ ...p, name: 'results on a page' });
}

const settings = (page: Page) => page.getByRole('tabpanel');
const tab = (page: Page, name: 'Page' | 'Panels' | 'Graphs' | 'Legend' | 'Export') => page.getByRole('navigation', { name: 'Layout settings pages' }).getByRole('tab', { name }).click();
const pageSvg = (page: Page) => page.locator('.layout-page > svg');
const pageTexts = (page: Page) => pageSvg(page).evaluate((svg) => [...svg.querySelectorAll('text')].map((t) => t.textContent ?? ''));

test('a part of an analysis put in a panel is drawn there with its title, follows a change of part, and is taken off again', async ({ page }, info) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', answer(sent));
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: 'Layout' }).first().click();
  await expect(pageSvg(page)).toBeVisible();
  // The analysis has a part on no page yet: nothing is run for it.
  expect(sent).toHaveLength(0);

  await tab(page, 'Graphs');
  const section = settings(page);
  await section.getByLabel('Analysis').selectOption({ label: 'Contingency table analysis of Contingency 1' });
  await section.getByLabel('Show', { exact: true }).first().selectOption({ label: 'Results table' });
  await section.getByLabel('In panel').selectOption({ label: 'Panel B' });
  await section.getByLabel('Title of the result').fill('Response rate by group');
  await section.getByRole('button', { name: /^Put in Panel B/ }).click();

  // The analysis is run now, and its table is drawn in panel B under the title, next to the graph in panel A.
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  await expect.poll(async () => (await pageTexts(page)).includes('Response rate by group')).toBe(true);
  const texts = await pageTexts(page);
  expect(texts).toContain('With the outcome');
  expect(texts).toContain('Response rate, %');
  expect(texts).toContain('B');
  await page.locator('.layout-page').screenshot({ path: info.outputPath('page-with-table.png') });

  // The Interpretation instead of the table, and a new title.
  await section.getByRole('group', { name: /^Panel B:/ }).getByLabel('Show').selectOption({ label: 'Interpretation' });
  await expect.poll(async () => (await pageTexts(page)).includes('Methods')).toBe(true);
  expect((await pageTexts(page)).some((t) => t.includes('had the outcome'))).toBe(true);
  await page.locator('.layout-page').screenshot({ path: info.outputPath('page-with-interpretation.png') });

  // R input, in a fixed-width font.
  await section.getByRole('group', { name: /^Panel B:/ }).getByLabel('Show').selectOption({ label: 'R input' });
  await expect.poll(async () => (await pageTexts(page)).some((t) => t.includes('prop.test'))).toBe(true);
  await expect(pageSvg(page).locator('text[font-family*="Courier"]').first()).toBeVisible();
  await page.locator('.layout-page').screenshot({ path: info.outputPath('page-with-rinput.png') });

  // Taken off: the panel is empty and nothing of the analysis is left on the page.
  await section.getByRole('button', { name: /^Remove from Panel B/ }).click();
  await expect.poll(async () => (await pageTexts(page)).includes('Response rate by group')).toBe(false);
});

test('the page says, under it, when the text of a panel was shrunk to fit', async ({ page }) => {
  await page.route('**/api/stats/v1/run', answer([]));
  await openApp(page);
  await openProject(page, projectJson(3, 3));
  await page.locator('.nav-item').filter({ hasText: 'Layout' }).first().click();
  await tab(page, 'Graphs');
  const section = settings(page);
  await section.getByLabel('In panel').selectOption({ label: 'Panel B' });
  await section.getByLabel('Show', { exact: true }).first().selectOption({ label: 'Interpretation' });
  await section.getByRole('button', { name: /^Put in Panel B/ }).click();
  await expect.poll(async () => (await pageTexts(page)).includes('Methods')).toBe(true);
  await section.getByRole('group', { name: /^Panel B:/ }).getByRole('textbox', { name: 'Largest text size' }).fill('14');
  await section.getByRole('group', { name: /^Panel B:/ }).getByRole('textbox', { name: 'Largest text size' }).press('Tab');
  await expect(page.getByLabel('Layout warnings')).toContainText('to fit the panel');
});
