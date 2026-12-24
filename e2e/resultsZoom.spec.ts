import { expect, test, type Locator } from '@playwright/test';
import { BLAND, PAIRS47 } from '../src/model/inference/__tests__/blandReplies';
import { openApp, openProject } from './helpers';
import { blandProjectJson } from './nonlinearProject';

/** The zoom of the status bar on a results page: it scales every tab, the plot and the texts as well as the sheet. */
test('the zoom scales the plot, the Interpretation, the R input and the R output', async ({ page }) => {
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { input: { series: Array<{ id: string }> } };
    const json = JSON.parse(JSON.stringify(BLAND)) as { results: Array<{ id: string }> };
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    await route.fulfill({ json });
  });
  await openApp(page);
  await openProject(page, blandProjectJson([PAIRS47.x, PAIRS47.y], { scale: 'difference' }));
  await page.locator('.nav-item').filter({ hasText: /Bland-Altman/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('Lower limit of agreement');

  const panel = page.locator('#result-tab-panel');
  const fontSize = (l: Locator) => l.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const width = async (l: Locator) => (await l.boundingBox())!.width;
  const tabs: Array<[string, Locator, (l: Locator) => Promise<number>]> = [
    ['Results', panel.getByRole('table').first(), fontSize],
    ['Bland-Altman plot', panel.locator('figure svg'), width],
    ['Interpretation', panel.locator('.interpretation-text').first(), fontSize],
    ['R input', panel.locator('pre'), fontSize],
    ['R output', panel.locator('pre'), fontSize],
  ];
  for (const [name, target, measure] of tabs) {
    await page.getByRole('tab', { name, exact: true }).click();
    const before = await measure(target);
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(async () => (await measure(target)) / before, name).toBeCloseTo(1.5, 1);
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom out' }).click();
    await expect.poll(async () => (await measure(target)) / before, name).toBeCloseTo(0.5, 1);
    await page.getByRole('button', { name: 'Back to 100%' }).click();
  }
});
