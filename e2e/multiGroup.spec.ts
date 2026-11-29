import { expect, test, type Page, type Route } from '@playwright/test';
import { MG_ANOVA_TUKEY_REPLY, MG_KRUSKAL_DUNN_REPLY } from '../src/model/inference/__tests__/rReplies';
import { openApp } from './helpers';

/**
 * A test of three or more groups, in the browser: its settings are asked for when it is made, it runs in R at once, and it runs
 * again when its settings change. The browser tests run without R: the route answers with a reply R gave (the PlantGrowth data),
 * the groups renamed to the first three columns sent.
 */
type Sent = {
  procedure: string;
  options: { postHoc: string; variances?: string; normality: boolean; lognormality: boolean; level: number };
  input: { design: string; groups: Array<{ id: string; values: number[] }> };
};
const answerLikeR = (sent: Sent[]) => async (route: Route) => {
  const request = route.request().postDataJSON() as Sent;
  sent.push(request);
  let text = JSON.stringify(request.procedure === 'kruskal' ? MG_KRUSKAL_DUNN_REPLY : MG_ANOVA_TUKEY_REPLY);
  ['ctrl', 'trt1', 'trt2'].forEach((id, i) => {
    text = text.replaceAll(`"${id}"`, JSON.stringify(request.input.groups[i].id));
  });
  // The Shapiro-Wilk results are in the reply only for the tests the request asked for.
  const reply = JSON.parse(text) as { results: Array<{ groups: Array<Record<string, unknown>> }> };
  for (const g of reply.results[0].groups) {
    if (!request.options.normality) delete g.normality;
    if (!request.options.lognormality) delete g.lognormality;
  }
  await route.fulfill({ json: reply });
};

async function newMultiGroupTest(page: Page) {
  await page.getByRole('button', { name: /New Analysis…/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  await dialog.getByRole('radio', { name: /^Tests of groups/ }).click();
  await dialog.getByRole('radio', { name: /Test of three or more groups/ }).click();
  await dialog.getByRole('button', { name: 'Create analysis' }).click();
}
const settings = (page: Page) => page.getByRole('dialog', { name: 'Test of three or more groups' });
const report = (page: Page) => page.locator('.interpretation');

test('a test of three or more groups asks for its settings, runs in R at once with Tukey HSD, and runs again when they change', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', answerLikeR(sent));
  await openApp(page);
  await newMultiGroupTest(page);

  await expect(settings(page)).toBeVisible();
  expect(sent).toHaveLength(0);
  await settings(page).getByRole('button', { name: 'Run' }).click();
  // The example table has 4 columns: all of them are groups.
  await expect(page.getByRole('table').first()).toContainText('Eta squared');
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ procedure: 'anova', input: { design: 'multi-group' }, options: { postHoc: 'tukey', variances: 'classic', normality: true, lognormality: false } });
  expect(sent[0].input.groups).toHaveLength(4);
  await expect(page.getByRole('table').first().getByRole('columnheader').nth(1)).toContainText('All');
  await expect(page.getByRole('table').first().getByRole('columnheader').nth(2)).toContainText(' vs ');

  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page).locator('.interpretation-block-heading strong').nth(1)).toHaveText('One-way ANOVA');
  await expect(report(page)).toContainText("Tukey's honest significant difference test");
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('tukey_hsd(data, value ~ group, conf.level = 0.95)');

  // Options… chooses the Kruskal-Wallis test: the post-test goes back to Dunn's, which it allows, and the test runs again.
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze' }).click();
  await page.getByRole('menuitem', { name: 'Options…' }).click();
  await settings(page).getByRole('radio', { name: /Kruskal-Wallis/ }).click();
  await expect(settings(page).getByRole('combobox', { name: 'Post-test' })).toHaveValue('dunn');
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page)).toContainText('Kruskal-Wallis rank-sum test');
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({ procedure: 'kruskal', options: { postHoc: 'dunn' } });
  expect(sent[1].options.variances).toBeUndefined();

  // Undo shows the earlier settings (and the earlier results) again.
  await page.keyboard.press('Control+z');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page)).toContainText("Tukey's honest significant difference test");
});

test('cancelling the first options window leaves no empty analysis', async ({ page }) => {
  await openApp(page);
  await newMultiGroupTest(page);
  await expect(settings(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.nav-item', { hasText: 'Test of three or more groups of' })).toHaveCount(0);
});
