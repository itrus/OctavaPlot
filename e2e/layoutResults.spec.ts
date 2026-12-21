import { expect, test, type Page, type Route } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import { RR_CLOPPER_PEARSON_REPLY } from '../src/model/inference/__tests__/rReplies';
import { addAnalysis, addChart, addDataTable, addLayout, setContingencyTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * Results on a page of a layout, in the browser: the table of an analysis, with a title, put in a panel in place of a graph (chosen from the same
 * list as the graphs; the title and the largest text size are under "Analysis tables"). The browser tests run without R: the route answers with a reply R gave (the response rate of
 * three groups, here given to the groups of the table).
 */
type Sent = { input: { groups: Array<{ id: string; events: number; n: number }> } };
/** Chooses what a panel of the page holds from its list: a group of the list (null = an item of the list itself) and then the choice in it. */
async function choose(page: Page, panel: string, group: string | null, choice: string): Promise<void> {
  await page.getByRole('button', { name: panel, exact: true }).click();
  if (group) {
    await page.getByRole('menuitem', { name: group, exact: true }).click();
    await page.getByRole('menu', { name: group }).getByRole('menuitem', { name: choice }).click();
  } else await page.getByRole('menuitem', { name: choice, exact: true }).click();
}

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

test('the table of an analysis put in a panel is drawn there with its title, and is taken off again', async ({ page }, info) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', answer(sent));
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: 'Layout' }).first().click();
  await expect(pageSvg(page)).toBeVisible();
  // The analysis has a part on no page yet: nothing is run for it.
  expect(sent).toHaveLength(0);

  // Panel B takes the analysis from the same list as the graphs; its title and text size are under "Analysis tables".
  await tab(page, 'Graphs');
  const section = settings(page);
  await choose(page, 'Panel B', 'Analysis', 'Contingency table analysis of Contingency 1');
  const held = section.getByRole('group', { name: /^Panel B:/ });
  await held.getByRole('textbox', { name: 'Title of the table in Panel B' }).fill('Response rate by group');

  // The analysis is run now, and its table is drawn in panel B under the title, next to the graph in panel A.
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  await expect.poll(async () => (await pageTexts(page)).includes('Response rate by group')).toBe(true);
  const texts = await pageTexts(page);
  expect(texts).toContain('With the outcome');
  expect(texts).toContain('Response rate, %');
  expect(texts).toContain('B');
  await page.locator('.layout-page').screenshot({ path: info.outputPath('page-with-table.png') });

  // Taken off: the panel is empty and nothing of the analysis is left on the page.
  await choose(page, 'Panel B', null, '(empty)');
  await expect(held).toHaveCount(0);
  await expect.poll(async () => (await pageTexts(page)).includes('Response rate by group')).toBe(false);
  expect(await pageTexts(page)).not.toContain('With the outcome');
});

test('the page says, under it, when the text of a panel was shrunk to fit', async ({ page }) => {
  await page.route('**/api/stats/v1/run', answer([]));
  await openApp(page);
  await openProject(page, projectJson(3, 3));
  await page.locator('.nav-item').filter({ hasText: 'Layout' }).first().click();
  await tab(page, 'Graphs');
  const section = settings(page);
  await choose(page, 'Panel B', 'Analysis', 'Contingency table analysis of Contingency 1');
  await expect.poll(async () => (await pageTexts(page)).includes('With the outcome')).toBe(true);
  const size = section.getByRole('group', { name: /^Panel B:/ }).getByRole('textbox', { name: 'Largest text size' });
  await size.fill('14');
  await size.press('Tab');
  await expect(page.getByLabel('Layout warnings')).toContainText('to fit the panel');
});

test('the list of a panel groups the analyses by table: the group opens to the left, the table name is bold and the test name is in the normal font', async ({ page }) => {
  await page.route('**/api/stats/v1/run', answer([]));
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: 'Layout' }).first().click();
  await tab(page, 'Graphs');
  await page.getByRole('button', { name: 'Panel B', exact: true }).click();
  const list = page.getByRole('menu', { name: 'Panel B' });
  // The graphs are listed as they were; the analyses are a group of their own, not a line each.
  await expect(list.getByRole('menuitem', { name: '(empty)', exact: true })).toBeVisible();
  await expect(list.getByRole('menuitem', { name: /^Analysis:/ })).toHaveCount(0);
  const group = list.getByRole('menuitem', { name: 'Analysis', exact: true });
  await group.hover();
  const sub = page.getByRole('menu', { name: 'Analysis' });
  await expect(sub).toBeVisible();
  const [a, b] = [await list.boundingBox(), await sub.boundingBox()];
  expect(b!.x + b!.width).toBeLessThanOrEqual(a!.x + 1);
  const heading = sub.locator('.cascade-heading').first();
  const test = sub.getByRole('menuitem').first();
  await expect(heading).toHaveText(/\S/);
  expect(await heading.evaluate((e) => Number(getComputedStyle(e).fontWeight))).toBeGreaterThanOrEqual(600);
  expect(await test.evaluate((e) => Number(getComputedStyle(e).fontWeight))).toBeLessThan(600);
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
});
