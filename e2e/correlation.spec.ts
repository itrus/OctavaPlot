import { expect, test, type Page, type Route } from '@playwright/test';
import { COR_MATRIX_PEARSON_REPLY, COR_PEARSON_REPLY, COR_SPEARMAN_REPLY } from '../src/model/inference/__tests__/rReplies';
import { openApp, openTable } from './helpers';

/**
 * A correlation of the X column of an XY table with each Y series, in the browser: its settings are asked for when it is made,
 * it runs in R at once, and it runs again when its settings change. The browser tests run without R: the route answers with a
 * reply R gave, the series renamed to the first two sent.
 */
type Sent = {
  options: { method: string; sides: string; adjust: string; level: number };
  input: { design: string; series: Array<{ id: string; x: number[]; y: number[] }>; variables: Array<{ id: string; values: Array<number | null> }> };
};
const answerLikeR = (sent: Sent[]) => async (route: Route) => {
  const request = route.request().postDataJSON() as Sent;
  sent.push(request);
  if (request.input.design === 'matrix') {
    // The pairs of the first four variables of the reply of R (v1 to v4), renamed to the variables sent.
    let matrix = JSON.stringify(COR_MATRIX_PEARSON_REPLY);
    request.input.variables.slice(0, 4).forEach((v, i) => {
      matrix = matrix.replaceAll(`"v${i + 1}"`, JSON.stringify(v.id)).replaceAll(`"v${i + 1}~`, `"${v.id}~`).replaceAll(`~v${i + 1}"`, `~${v.id}"`);
    });
    const reply = JSON.parse(matrix) as { status: string; options: Record<string, unknown>; results: Array<{ a?: string; b?: string }> };
    const ids = request.input.variables.map((v) => v.id);
    reply.status = 'ok';
    reply.results = reply.results.filter((g) => g.a !== undefined && g.b !== undefined && ids.includes(g.a) && ids.includes(g.b));
    Object.assign(reply.options, { sides: request.options.sides, adjust: request.options.adjust, level: request.options.level });
    await route.fulfill({ json: reply });
    return;
  }
  let text = JSON.stringify(request.options.method === 'spearman' ? COR_SPEARMAN_REPLY : COR_PEARSON_REPLY);
  const reply = JSON.parse(text) as { status: string; options: Record<string, unknown>; results: Array<Record<string, unknown>> };
  const pattern = reply.results.slice(0, 2);
  // One result for each series sent, made of the two R gave.
  reply.status = 'ok';
  reply.results = request.input.series.map((s, i) => ({ ...pattern[i % 2], id: s.id, n: s.x.length }));
  Object.assign(reply.options, { sides: request.options.sides, adjust: request.options.adjust, level: request.options.level });
  await route.fulfill({ json: reply });
};

/** The example table of the project made an XY table (X and two Y series), then a correlation of it. */
async function newCorrelation(page: Page) {
  await openTable(page);
  await page.locator('.toolbar').getByRole('button', { name: 'Table type' }).click();
  const change = page.getByRole('dialog', { name: /^Change the type of / });
  await change.getByRole('radio', { name: /^XY table/ }).check();
  await change.getByRole('button', { name: 'Change', exact: true }).click();
  await page.getByRole('button', { name: /New Analysis…/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  await dialog.getByRole('radiogroup', { name: 'Analysis', exact: true }).getByRole('radio', { name: /^Correlation/ }).click();
  await dialog.getByRole('button', { name: 'Create analysis' }).click();
}
const settings = (page: Page) => page.getByRole('dialog', { name: 'Correlation' });
const report = (page: Page) => page.locator('.interpretation');

test('a correlation asks for its settings, runs in R at once with Pearson, and runs again when they change', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', answerLikeR(sent));
  await openApp(page);
  await newCorrelation(page);

  await expect(settings(page)).toBeVisible();
  // A correlation has no Shapiro-Wilk tests among its options.
  await expect(settings(page).getByRole('checkbox', { name: /Normality test/ })).toHaveCount(0);
  expect(sent).toHaveLength(0);
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText("Pearson's r");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ options: { method: 'pearson', sides: 'two', adjust: 'none', level: 0.95 }, input: { design: 'xy' } });
  expect(sent[0].input.series).toHaveLength(3);
  const first = sent[0].input.series[0];
  expect(first.x).toHaveLength(first.y.length);
  await expect(page.getByRole('table').first().getByRole('columnheader').nth(1)).toContainText('Group B');
  await expect(page.getByRole('table').first()).toContainText('r squared');

  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page).locator('.interpretation-block-heading strong')).toHaveText(['In plain words', 'Pearson correlation']);
  await expect(report(page)).toContainText("tested by Pearson's correlation, two-sided");
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('cor_test(d, vars = "x", vars2 = "y", method = "pearson"');

  // Options… chooses Spearman's rho and one side; the correlation runs again, and a note says the interval is approximate.
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze' }).click();
  await page.getByRole('menuitem', { name: 'Options…' }).click();
  await settings(page).getByRole('radio', { name: /Spearman/ }).click();
  await settings(page).getByRole('combobox', { name: 'Sides' }).selectOption('greater');
  await settings(page).getByRole('combobox', { name: /^Adjust the p-values/ }).selectOption('holm');
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await page.getByRole('tab', { name: 'Results' }).click();
  await expect(page.getByRole('table').first()).toContainText("Spearman's rho");
  await expect(page.getByText('The interval of rho is an approximation')).toBeVisible();
  expect(sent).toHaveLength(2);
  expect(sent[1].options).toMatchObject({ method: 'spearman', sides: 'greater', adjust: 'holm' });
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page)).toContainText("Spearman's rank correlation");

  // Undo shows the earlier settings (and the earlier results) again, without asking R again.
  await page.keyboard.press('Control+z');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page)).toContainText("Pearson's correlation");
  expect(sent).toHaveLength(2);
});

test('a column table is correlated every column with every other: the matrices, the pairs, and the same table again as X against Y', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', answerLikeR(sent));
  await openApp(page);
  // The example project's table is a column table: a correlation of it is a matrix of its columns.
  await page.getByRole('button', { name: /New Analysis…/ }).click();
  const dialog = page.getByRole('dialog', { name: 'New analysis' });
  await dialog.getByRole('radiogroup', { name: 'Analysis', exact: true }).getByRole('radio', { name: /^Correlation/ }).click();
  await dialog.getByRole('button', { name: 'Create analysis' }).click();
  await expect(settings(page)).toBeVisible();
  await expect(settings(page).getByRole('combobox', { name: 'Correlate' })).toHaveCount(0);
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText("Pearson's r: Group B");
  expect(sent).toHaveLength(1);
  expect(sent[0].input.design).toBe('matrix');
  expect(sent[0].input.variables).toHaveLength(4);
  await expect(page.getByRole('table').first().getByRole('columnheader').nth(1)).toContainText('Group A');
  await expect(page.getByRole('table').first()).toContainText('Number of pairs: Group B');
  await expect(page.getByText('Each pair uses the rows where both values are present')).toBeVisible();
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(report(page).locator('.interpretation-block-heading strong')).toHaveText(['In plain words', 'Pearson correlation matrix']);
  await expect(report(page)).toContainText('pairs of the 4 variables tested');
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('combn(names(data), 2, simplify = FALSE)');
});

test('an XY table is correlated X against each Y, and every variable against every other when Options says so', async ({ page }) => {
  const sent: Sent[] = [];
  await page.route('**/api/stats/v1/run', answerLikeR(sent));
  await openApp(page);
  await newCorrelation(page);
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText("Pearson's r");
  expect(sent[0].input.design).toBe('xy');
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze' }).click();
  await page.getByRole('menuitem', { name: 'Options…' }).click();
  await settings(page).getByRole('combobox', { name: 'Correlate' }).selectOption('all');
  await settings(page).getByRole('combobox', { name: /^Adjust the p-values/ }).selectOption('holm');
  await settings(page).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText("Pearson's r: Group B");
  expect(sent).toHaveLength(2);
  expect(sent[1].input.design).toBe('matrix');
  expect(sent[1].options.adjust).toBe('holm');
  // X is a variable of the matrix, with the Y series.
  expect(sent[1].input.variables).toHaveLength(4);
  await expect(page.getByRole('table').first()).toContainText('P value, Holm-adjusted: Group B');
});

test('cancelling the first options window leaves no empty analysis', async ({ page }) => {
  await openApp(page);
  await newCorrelation(page);
  await expect(settings(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.nav-item', { hasText: 'Correlation of' })).toHaveCount(0);
});
