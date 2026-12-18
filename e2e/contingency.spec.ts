import { expect, test, type Page, type Route } from '@playwright/test';
import { CQ_REPLY, MC_CHISQ_REPLY, PC_CHISQ_REPLY, RC_CHISQ_REPLY, RR_CLOPPER_PEARSON_REPLY, RR_WILSON_REPLY, TR_REPLY, TT_FISHER_REPLY } from '../src/model/inference/__tests__/rReplies';
import { cell, menuItem, openApp } from './helpers';

/**
 * The analysis of a contingency table (response rate of each group), in the browser: its settings are asked for when it is made,
 * it runs in R at once, and it runs again when its settings change. The browser tests run without R: the route answers with a
 * reply R gave (for 8/20, 0/10 and 15/15), its first result renamed and given the counts of the request. The intervals shown are
 * therefore those of 8/20, not of the sample table: this test is about the request, the options and the screens; the numbers
 * are checked against R in the unit tests.
 */
type Sent = {
  procedure: string;
  options: { interval: string; level: number };
  input: { design: string; groups: Array<{ id: string; events: number; n: number }> };
};
const answerLikeR = (sent: Sent[]) => async (route: Route) => {
  const request = route.request().postDataJSON() as Sent;
  sent.push(request);
  const fixture = (request.options.interval === 'wilson' ? RR_WILSON_REPLY : RR_CLOPPER_PEARSON_REPLY) as { results: Array<Record<string, unknown>>; options: Record<string, unknown> };
  const results = request.input.groups.map((g) => ({ ...fixture.results[0], id: g.id, n: g.n, events: g.events }));
  await route.fulfill({ json: { ...fixture, options: { ...fixture.options, level: request.options.level }, results } });
};

/** A new contingency table with the sample data (Cured 38, Improved 21, No change 12 in the column Cases), then an analysis of it. */
async function newContingencyAnalysis(page: Page) {
  await menuItem(page, 'Edit', /New data table/);
  const table = page.getByRole('dialog', { name: 'New data table' });
  await table.getByRole('tab', { name: /^Contingency/ }).click();
  await table.getByRole('button', { name: 'Create table' }).click();
  await page.getByRole('button', { name: /New Analysis…/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  await dialog.getByRole('radio', { name: /^Contingency table analysis/ }).click();
  await dialog.getByRole('button', { name: 'Create analysis' }).click();
}
const settings = (page: Page) => page.getByRole('dialog', { name: 'Contingency table analysis' });
const report = (page: Page) => page.locator('.interpretation');

test('a contingency analysis asks for its settings, runs in R at once, and runs again when the response or the interval change', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', answerLikeR(sent));
  await openApp(page);
  await newContingencyAnalysis(page);

  await expect(settings(page)).toBeVisible();
  // There are no Shapiro-Wilk tests among its options, and the first row is the response until another is chosen.
  await expect(settings(page).getByRole('checkbox', { name: /Normality test/ })).toHaveCount(0);
  await expect(settings(page).getByRole('combobox', { name: 'Response' })).toHaveValue(/.+/);
  expect(sent).toHaveLength(0);
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText('Response rate');
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ procedure: 'response_rate', options: { interval: 'clopper_pearson', level: 0.95 }, input: { design: 'counts' } });
  expect(sent[0].input.groups.map((g) => [g.events, g.n])).toEqual([[38, 71]]);
  await expect(page.getByRole('table').first().getByRole('columnheader').nth(1)).toContainText('Cases');

  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page)).toContainText('38 of 71 had the outcome');
  await expect(report(page)).toContainText('Clopper-Pearson');
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('binom.test(x, n, conf.level = 0.95)');

  // Options… chooses another response (Improved) and the Wilson interval: the request follows.
  await menuItem(page, 'Analyze', 'Options…');
  await settings(page).getByRole('combobox', { name: 'Response' }).selectOption({ label: 'Improved' });
  await settings(page).getByRole('combobox', { name: 'Interval' }).selectOption({ label: 'Wilson score (without continuity correction)' });
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ options: { interval: 'wilson' } });
  expect(sent[1].input.groups.map((g) => [g.events, g.n])).toEqual([[21, 71]]);
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('prop.test(x, n, conf.level = 0.95, correct = FALSE)');
});

test('cancelling the first settings window takes the analysis back and sends nothing', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', answerLikeR(sent));
  await openApp(page);
  await newContingencyAnalysis(page);
  await settings(page).getByRole('button', { name: 'Cancel' }).click();
  expect(sent).toHaveLength(0);
});

test('two groups as a 2 x 2 table is refused with its reason when the table has one column, and sends nothing', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', answerLikeR(sent));
  await openApp(page);
  await newContingencyAnalysis(page);
  await settings(page).getByRole('radio', { name: /^Two groups/ }).click();
  await expect(settings(page).getByRole('combobox', { name: 'Test of the two proportions' })).toBeVisible();
  await expect(settings(page).getByRole('combobox', { name: 'Interval' })).toHaveCount(0);
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('.test-message')).toContainText('needs at least 2 columns');
  expect(sent).toHaveLength(0);
});

/** The answer of R for the other analyses of a contingency table: a reply R gave, given the groups, rows and counts of the request (the numbers shown are those of the reply). */
type SentAny = { procedure: string; options: Record<string, unknown>; input: { design: string; rows?: string[]; groups: Array<{ id: string; events?: number; n?: number; counts?: number[] }> } };
const answerOthers = (sent: SentAny[]) => async (route: Route) => {
  const request = route.request().postDataJSON() as SentAny;
  sent.push(request);
  const groups = request.input.groups;
  let reply: Record<string, unknown>;
  if (request.procedure === 'two_by_two') {
    const f = structuredClone(TT_FISHER_REPLY) as { results: Array<Record<string, unknown>> };
    f.results[0].a = { ...(f.results[0].a as object), id: groups[0].id, n: groups[0].n, events: groups[0].events };
    f.results[0].b = { ...(f.results[0].b as object), id: groups[1].id, n: groups[1].n, events: groups[1].events };
    reply = f as Record<string, unknown>;
  } else if (request.procedure === 'table_test') {
    const f = structuredClone(RC_CHISQ_REPLY) as { results: Array<Record<string, unknown>> };
    f.results[0].rows = request.input.rows;
    f.results[0].groups = groups.map((g) => ({ id: g.id, n: (g.counts ?? []).reduce((a, b) => a + b, 0) }));
    f.results[0].n = groups.reduce((a, g) => a + (g.counts ?? []).reduce((x, y) => x + y, 0), 0);
    reply = f as Record<string, unknown>;
  } else {
    const f = structuredClone(TR_REPLY) as { results: Array<Record<string, unknown>> };
    f.results[0].groups = groups.map((g, i) => ({ id: g.id, n: g.n, events: g.events, proportion: (g.events ?? 0) / (g.n ?? 1), score: i + 1 }));
    reply = f as Record<string, unknown>;
  }
  await route.fulfill({ json: reply });
};

test('the comparison of two groups, the test of the whole table and the trend run in the browser on a table of two columns', async ({ page }) => {
  const sent: SentAny[] = [];
  await page.route('**/api/stats/v1/run', answerOthers(sent));
  await openApp(page);
  await menuItem(page, 'Edit', /New data table/);
  const created = page.getByRole('dialog', { name: 'New data table' });
  await created.getByRole('tab', { name: /^Contingency/ }).click();
  await created.getByRole('button', { name: 'Create table' }).click();
  // A second group: the counts of the three outcomes (the first column has 38, 21 and 12).
  await page.getByRole('button', { name: 'Add group' }).click();
  for (const [row, value] of [[0, '20'], [1, '30'], [2, '10']] as const) {
    await cell(page, row, 1).click();
    await page.keyboard.type(value);
    await page.keyboard.press('Enter');
  }
  await page.getByRole('button', { name: /New Analysis…/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  await dialog.getByRole('radio', { name: /^Contingency table analysis/ }).click();
  await dialog.getByRole('button', { name: 'Create analysis' }).click();

  // The two groups as a 2 x 2 table: the first two columns, the response (Cured) against the others.
  await settings(page).getByRole('radio', { name: /^Two groups/ }).click();
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText('Odds ratio');
  expect(sent[0]).toMatchObject({ procedure: 'two_by_two', options: { test: 'fisher' } });
  expect(sent[0].input.groups.map((g) => [g.events, g.n])).toEqual([[38, 71], [20, 60]]);

  // The whole table: every row against every column, no response to choose.
  await menuItem(page, 'Analyze', 'Options…');
  await settings(page).getByRole('radio', { name: /^Whole table/ }).click();
  await expect(settings(page).getByRole('combobox', { name: 'Response' })).toHaveCount(0);
  await settings(page).getByRole('combobox', { name: 'Test of the table' }).selectOption({ label: 'Chi-squared test (with Yates\' continuity correction)' });
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText("Cramér's V");
  const whole = sent[sent.length - 1];
  expect(whole).toMatchObject({ procedure: 'table_test', options: { test: 'chisq' }, input: { design: 'table' } });
  expect(whole.input.rows).toHaveLength(3);
  expect(whole.input.groups.map((g) => g.counts)).toEqual([[38, 21, 12], [20, 30, 10]]);
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('print(chisq.test(tab))');

  // The trend of the response over the two groups in the order of the columns.
  await menuItem(page, 'Analyze', 'Options…');
  await settings(page).getByRole('radio', { name: /^Trend of the response/ }).click();
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await page.getByRole('tab', { name: 'Results' }).click();
  await expect(page.getByRole('table').first()).toContainText('Change of the response rate per step');
  expect(sent[sent.length - 1]).toMatchObject({ procedure: 'proportion_trend', options: { level: 0.95 }, input: { design: 'counts' } });
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page)).toContainText('chi-squared test for trend in proportions');
});

/** The answer of R for matched binary outcomes: a reply R gave, given the conditions of the request (the numbers shown are those of the reply). */
type SentMatched = { procedure: string; options: Record<string, unknown>; input: { design: string; conditions: Array<{ id: string; values: number[] }> } };
const answerMatched = (sent: SentMatched[]) => async (route: Route) => {
  const request = route.request().postDataJSON() as SentMatched;
  sent.push(request);
  const conditions = request.input.conditions;
  if (request.procedure === 'mcnemar') {
    const f = structuredClone(MC_CHISQ_REPLY) as { results: Array<Record<string, unknown>> };
    f.results[0].a = { ...(f.results[0].a as object), id: conditions[0].id };
    f.results[0].b = { ...(f.results[0].b as object), id: conditions[1].id };
    await route.fulfill({ json: f });
    return;
  }
  const f = structuredClone(CQ_REPLY) as { results: Array<Record<string, unknown>> };
  f.results[0].groups = conditions.map((c) => ({ id: c.id, n: c.values.length, events: c.values.filter((v) => v === 1).length, proportion: c.values.filter((v) => v === 1).length / c.values.length }));
  await route.fulfill({ json: f });
};

test('matched binary outcomes: a table of numbers is refused with its cell, and a table of 0 and 1 runs McNemar then Cochran Q', async ({ page }) => {
  const sent: SentMatched[] = [];
  await page.route('**/api/stats/v1/run', answerMatched(sent));
  await openApp(page);
  // The example column table holds measurements, not 0 and 1.
  await page.getByRole('button', { name: /New Analysis…/ }).click();
  let dialog = page.getByRole('dialog', { name: 'New analysis' });
  await dialog.getByRole('radio', { name: /^Counts and proportions/ }).click();
  await dialog.getByRole('radio', { name: /^Matched binary outcomes/ }).click();
  await dialog.getByRole('button', { name: 'Create analysis' }).click();
  const matched = page.getByRole('dialog', { name: 'Matched binary outcomes' });
  await expect(matched.getByRole('checkbox', { name: /Normality test/ })).toHaveCount(0);
  await matched.getByRole('button', { name: 'Run' }).click();
  await expect(page.locator('.test-message')).toContainText('must be 0 (no outcome) or 1 (the outcome)');
  expect(sent).toHaveLength(0);

  // A new empty column table with three columns of 0 and 1 for four subjects.
  await menuItem(page, 'Edit', /New data table/);
  const created = page.getByRole('dialog', { name: 'New data table' });
  await created.getByRole('tab', { name: /^Column/ }).click();
  await created.getByRole('radio', { name: /Enter or import data/ }).check();
  await created.getByRole('button', { name: 'Create table' }).click();
  const values = [[1, 0, 1], [1, 1, 0], [0, 0, 1], [1, 0, 0]];
  await page.getByRole('button', { name: 'Add group' }).click();
  for (const [row, line] of values.entries()) {
    for (const [col, value] of line.slice(0, 2).entries()) {
      await cell(page, row, col).click();
      await page.keyboard.type(String(value));
      await page.keyboard.press('Enter');
    }
  }
  await page.getByRole('button', { name: /New Analysis…/ }).click();
  dialog = page.getByRole('dialog', { name: 'New analysis' });
  await dialog.getByRole('radio', { name: /^Counts and proportions/ }).click();
  await dialog.getByRole('radio', { name: /^Matched binary outcomes/ }).click();
  await dialog.getByRole('button', { name: /Create analysis/ }).click();
  await matched.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText('Discordant pairs');
  expect(sent[0]).toMatchObject({ procedure: 'mcnemar', options: { test: 'chisq', level: 0.95 }, input: { design: 'matched' } });
  expect(sent[0].input.conditions.map((c) => c.values)).toEqual([[1, 1, 0, 1], [0, 1, 0, 0]]);
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('print(mcnemar.test(tab))');

  await menuItem(page, 'Analyze', 'Options…');
  await matched.getByRole('radio', { name: /^Cochran/ }).click();
  await matched.getByRole('button', { name: 'Run' }).click();
  await page.getByRole('tab', { name: 'Results' }).click();
  await expect(page.getByRole('table').first()).toContainText('Comparison');
  expect(sent[sent.length - 1]).toMatchObject({ procedure: 'cochran_q', options: { level: 0.95 } });
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('cochran_qtest');
});

test('McNemar from a 2 x 2 table of pair counts typed in a contingency table', async ({ page }) => {
  const sent: SentMatched[] = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { procedure: string; options: Record<string, unknown>; input: Record<string, unknown> };
    sent.push(request as unknown as SentMatched);
    await route.fulfill({ json: PC_CHISQ_REPLY });
  });
  await openApp(page);
  await menuItem(page, 'Edit', /New data table/);
  const created = page.getByRole('dialog', { name: 'New data table' });
  await created.getByRole('tab', { name: /^Contingency/ }).click();
  await created.getByRole('button', { name: 'Create table' }).click();
  await page.getByRole('button', { name: 'Add group' }).click();
  // Pairs: both 20, first only 12 (row 1, column 2), second only 4 (row 2, column 1), neither 4.
  for (const [row, col, value] of [[0, 0, '20'], [0, 1, '12'], [1, 0, '4'], [1, 1, '4']] as const) {
    await cell(page, row, col).click();
    await page.keyboard.type(value);
    await page.keyboard.press('Enter');
  }
  await page.getByRole('button', { name: /New Analysis…/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  await dialog.getByRole('radio', { name: /^Counts and proportions/ }).click();
  await dialog.getByRole('radio', { name: /^Matched binary outcomes/ }).click();
  // The example column table is also offered: the contingency table just made is the other one.
  await dialog.getByRole('combobox', { name: 'Data table' }).selectOption({ label: 'Contingency 1 (Contingency table)' });
  await dialog.getByRole('button', { name: 'Create analysis' }).click();
  const matched = page.getByRole('dialog', { name: 'Matched binary outcomes' });
  await expect(matched).toContainText('2 × 2 table of pair counts');
  // Only McNemar's test is offered for counts: there are no subjects for Cochran's Q test.
  await expect(matched.getByRole('radio', { name: /^Cochran/ })).toHaveCount(0);
  await matched.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText('Discordant pairs');
  expect(sent[0]).toMatchObject({ procedure: 'mcnemar', options: { test: 'chisq', level: 0.95 }, input: { design: 'pairs', both: 20, firstOnly: 12, secondOnly: 4, neither: 4 } });
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('tab <- matrix(c(20, 12, 4, 4)');
});
