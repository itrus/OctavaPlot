import { expect, test, type Page, type Route } from '@playwright/test';
import { T_REPLY } from '../src/model/inference/__tests__/rReplies';
import { openApp } from './helpers';

/**
 * A one-sample test, in the browser: its settings are asked for when it is made, it runs in R at once, and it runs again
 * when its settings change. The browser tests run without R: the route answers with a reply R gave (the sleep data), its
 * groups renamed to the columns sent and its test value set to the one sent.
 */
type Sent = { options: { mu: number; normality: boolean; lognormality: boolean }; input: { groups: Array<{ id: string; values: number[] }> } };
const answerLikeR = (sent: Sent[]) => async (route: Route) => {
  const request = route.request().postDataJSON() as Sent;
  sent.push(request);
  const reply = structuredClone(T_REPLY) as { options: { mu: number; normality: boolean }; results: Array<Record<string, unknown>> };
  const pattern = reply.results.slice(0, 2);
  reply.options.mu = request.options.mu;
  reply.options.normality = request.options.normality;
  // The Shapiro-Wilk results are in the reply only when the request asked for them.
  reply.results = request.input.groups.map((g, i) => {
    const { normality, lognormality, ...rest } = pattern[i % 2];
    return { ...rest, ...(request.options.normality ? { normality } : {}), ...(request.options.lognormality ? { lognormality } : {}), id: g.id, n: g.values.length };
  });
  await route.fulfill({ json: reply });
};

async function newOneSampleTest(page: Page) {
  await page.getByRole('button', { name: /New Analysis…/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  await dialog.getByRole('radio', { name: /^Tests of groups/ }).click();
  await dialog.getByRole('radio', { name: /One-sample test/ }).click();
  await dialog.getByRole('button', { name: 'Create analysis' }).click();
}
const settings = (page: Page) => page.getByRole('dialog', { name: 'One-sample test' });
const paragraph = (page: Page) => page.locator('.interpretation');

test('a one-sample test asks for its settings, runs in R at once, and runs again when they change (Undo shows the earlier results again)', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', answerLikeR(sent));
  await openApp(page);
  await newOneSampleTest(page);

  await expect(settings(page)).toBeVisible();
  expect(sent).toHaveLength(0);
  await settings(page).getByRole('button', { name: 'Run' }).click();
  // The tabs are on top: the numbers first, then the interpretation (results, methods, references) and the R script with what R printed.
  await expect(page.getByRole('table').first()).toContainText("Cohen's d");
  expect(sent).toHaveLength(1);
  // A one-sample test asks for the normality test by default, and shows the asterisks of the P values and of the test; the lognormality test is its own option, off to start with.
  expect(sent[0].options.normality).toBe(true);
  expect(sent[0].options.lognormality).toBe(false);
  await expect(page.getByRole('table').first()).toContainText('Normality, Shapiro-Wilk P value summary');
  await expect(page.getByRole('table').first()).not.toContainText('Lognormality');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(paragraph(page)).toContainText('was compared with the test value of 0 using a two-sided one-sample t test');
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('library(rstatix)');
  await page.getByRole('tab', { name: 'Interpretation' }).click();

  // Options… is at the top and in the Analyze menu.
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze' }).click();
  await page.getByRole('menuitem', { name: 'Options…' }).click();
  await settings(page).getByRole('textbox', { name: 'Test value' }).fill('1');
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(paragraph(page)).toContainText('was compared with the test value of 1 using a two-sided');
  expect(sent).toHaveLength(2);
  expect(sent[1].options.mu).toBe(1);

  await page.getByRole('tab', { name: 'Results' }).click();
  // The asterisks are only how the P values are shown: another convention does not ask R again. None takes the rows away.
  await page.getByRole('button', { name: 'Options…' }).click();
  await settings(page).getByRole('tab', { name: 'More' }).click();
  await settings(page).getByLabel('Asterisks').selectOption('none');
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).not.toContainText('P value summary');
  expect(sent).toHaveLength(2);
  // The lognormality test on: R is asked again, and the sheet has its rows beside those of the normality test.
  await page.getByRole('button', { name: 'Options…' }).click();
  await settings(page).getByRole('tab', { name: 'More' }).click();
  await settings(page).getByRole('checkbox', { name: /Lognormality test/ }).check();
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText('Lognormality, Shapiro-Wilk W');
  expect(sent).toHaveLength(3);
  expect(sent[2].options).toMatchObject({ normality: true, lognormality: true });
  // Both off: R is asked again, without them.
  await page.getByRole('button', { name: 'Options…' }).click();
  await settings(page).getByRole('tab', { name: 'More' }).click();
  await settings(page).getByRole('checkbox', { name: /Normality test/ }).uncheck();
  await settings(page).getByRole('checkbox', { name: /Lognormality test/ }).uncheck();
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).not.toContainText('Shapiro-Wilk');
  expect(sent).toHaveLength(4);
  expect(sent[3].options).toMatchObject({ normality: false, lognormality: false });
  await page.locator('.results-scroller').focus();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.getByRole('tab', { name: 'Interpretation' }).click();

  // Undo: the settings before, whose results R already sent, are shown without asking R again.
  await page.locator('.results-scroller').focus();
  await page.keyboard.press('Control+z');
  await expect(paragraph(page)).toContainText('was compared with the test value of 0 using a two-sided');
  expect(sent).toHaveLength(4);
});

test('cancelling the first options window leaves no empty analysis; an error of R is shown with Try again', async ({ page }) => {
  let up = false;
  await page.route('**/api/stats/v1/run', (route) => (up ? answerLikeR([])(route) : route.fulfill({ status: 503, json: { status: 'failed', errors: [{ code: 'busy', message: 'try later' }] } })));
  await openApp(page);
  await newOneSampleTest(page);
  await settings(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.nav-item', { hasText: 'One-sample test of' })).toHaveCount(0);
  await expect(page.getByRole('grid', { name: 'Data table' })).toBeVisible();

  await newOneSampleTest(page);
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('alert')).toContainText('R could not finish the test (HTTP 503). R said: try later');
  up = true;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('table').first()).toContainText("Cohen's d");
  // Cancelling the options of a test that has them keeps it.
  await page.getByRole('button', { name: 'Options…' }).click();
  await settings(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.nav-item', { hasText: 'One-sample test of' })).toHaveCount(1);
});
