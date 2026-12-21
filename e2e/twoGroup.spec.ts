import { expect, test, type Page, type Route } from '@playwright/test';
import { TG_T_PAIRED_REPLY, TG_T_REPLY } from '../src/model/inference/__tests__/rReplies';
import { openApp } from './helpers';

/**
 * A test of two groups, in the browser: its settings are asked for when it is made, it runs in R at once, and it runs again
 * when its settings change. The browser tests run without R: the route answers with a reply R gave (the sleep data), the
 * comparisons renamed to the ones sent, and the options set to the ones sent.
 */
type Sent = {
  options: { paired: boolean; sides: string; normality: boolean; lognormality: boolean; variances: string; hedges: boolean; level: number };
  input: { comparisons: Array<{ id: string; a: { id: string; values: number[] }; b: { id: string; values: number[] } }> };
};
const answerLikeR = (sent: Sent[]) => async (route: Route) => {
  const request = route.request().postDataJSON() as Sent;
  sent.push(request);
  const reply = structuredClone(request.options.paired ? TG_T_PAIRED_REPLY : TG_T_REPLY) as { options: Record<string, unknown>; results: Array<Record<string, unknown> & { a: Record<string, unknown>; b: Record<string, unknown> }> };
  const pattern = reply.results[0];
  Object.assign(reply.options, { paired: request.options.paired, normality: request.options.normality, sides: request.options.sides, variances: request.options.variances, hedges: request.options.hedges });
  reply.results = request.input.comparisons.map((c) => {
    const { normality, lognormality, ...a } = pattern.a;
    const { normality: n2, lognormality: l2, ...b } = pattern.b;
    const keep = request.options.normality && !request.options.paired;
    const logs = request.options.lognormality && !request.options.paired;
    return { ...pattern, id: c.id, a: { ...a, id: c.a.id, n: c.a.values.length, ...(keep ? { normality } : {}), ...(logs ? { lognormality } : {}) }, b: { ...b, id: c.b.id, n: c.b.values.length, ...(keep ? { normality: n2 } : {}), ...(logs ? { lognormality: l2 } : {}) } };
  });
  await route.fulfill({ json: reply });
};

async function newTwoGroupTest(page: Page) {
  await page.getByRole('button', { name: /New Analysis…/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  await dialog.getByRole('radio', { name: /^Tests of groups/ }).click();
  await dialog.getByRole('radio', { name: /Test of two groups/ }).click();
  await dialog.getByRole('button', { name: 'Create analysis' }).click();
}
const settings = (page: Page) => page.getByRole('dialog', { name: 'Test of two groups' });
const report = (page: Page) => page.locator('.interpretation');

test('a test of two groups asks for its settings, compares the first two columns in R at once, and runs again when they change', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', answerLikeR(sent));
  await openApp(page);
  await newTwoGroupTest(page);

  await expect(settings(page)).toBeVisible();
  expect(sent).toHaveLength(0);
  await settings(page).getByRole('button', { name: 'Run' }).click();
  // The example table has 4 columns: only the first two are compared. The tests start with the Shapiro-Wilk results.
  await expect(page.getByRole('table').first()).toContainText("Cohen's d");
  expect(sent).toHaveLength(1);
  expect(sent[0].input.comparisons).toHaveLength(1);
  expect(sent[0].options).toMatchObject({ paired: false, variances: 'welch', hedges: false, sides: 'two', normality: true, lognormality: false });
  await expect(page.getByRole('table').first()).toContainText('Normality, Shapiro-Wilk W (first group)');
  // The one column of the sheet is the comparison, named by the table's own names, and a note says which columns are not used.
  await expect(page.getByRole('table').first().getByRole('columnheader').nth(1)).toContainText(' vs ');
  await expect(page.getByRole('list', { name: 'Notes' })).toContainText('Only the first two columns are compared; not used:');

  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page).locator('.interpretation-block-heading strong')).toHaveText(['In plain words', 'Conditions', "Welch's t test"]);
  await expect(report(page)).toContainText('compared by Welch\'s t test [1], two-sided');
  await expect(report(page).locator('p.interpretation-text:not(.interpretation-block-heading) strong').first()).toBeVisible();
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('t_test(data, value ~ group, paired = FALSE, var.equal = equal');

  // Options… sets the variances (chosen by Levene's test) and Hedges' g; the test runs again with them.
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze' }).click();
  await page.getByRole('menuitem', { name: 'Options…' }).click();
  await settings(page).getByRole('combobox', { name: 'Variances' }).selectOption('levene');
  await settings(page).getByRole('checkbox', { name: /Hedges/ }).check();
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page)).toContainText("Welch's or Student's t test");
  expect(sent).toHaveLength(2);
  expect(sent[1].options).toMatchObject({ variances: 'levene', hedges: true, paired: false });

  // Options… sets the pairing; the paired test sends the rows aligned and runs again.
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze' }).click();
  await page.getByRole('menuitem', { name: 'Options…' }).click();
  await settings(page).getByRole('checkbox', { name: /Paired groups/ }).check();
  await expect(settings(page).getByRole('combobox', { name: 'Compare' })).toHaveCount(0);
  await expect(settings(page).getByRole('combobox', { name: /^Adjust the p-values/ })).toHaveCount(0);
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page)).toContainText('a paired t test, two-sided');
  expect(sent).toHaveLength(3);
  expect(sent[2].options.paired).toBe(true);
  expect(sent[2].input.comparisons).toHaveLength(1);
  const first = sent[2].input.comparisons[0];
  expect(first.a.values).toHaveLength(first.b.values.length);

  // Undo shows the earlier settings (and the earlier results) again.
  await page.keyboard.press('Control+z');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page)).toContainText("compared by Welch's or Student's t test");
});

test('cancelling the first options window leaves no empty analysis', async ({ page }) => {
  await openApp(page);
  await newTwoGroupTest(page);
  await expect(settings(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.nav-item', { hasText: 'Test of two groups of' })).toHaveCount(0);
});
