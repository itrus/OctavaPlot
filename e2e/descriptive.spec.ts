import { expect, test } from '@playwright/test';
import { D_REPLY } from '../src/model/inference/__tests__/rReplies';
import { openApp, status } from './helpers';

/**
 * Descriptive statistics, calculated by R: made from the New Analysis dialog, they ask for their options, run when these are applied,
 * and again when the confidence level changes. The browser tests run without R: the route answers with a reply R gave, its first column's
 * statistics given to every column sent.
 */
test('descriptive statistics ask for their options, run in R when these are applied, and again when the confidence level changes', async ({ page }) => {
  const sent: Array<{ options: { level: number; normality: boolean; lognormality?: boolean }; input: { groups: Array<{ id: string }> } }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as (typeof sent)[number];
    sent.push(request);
    const reply = structuredClone(D_REPLY) as { options: { level: number; normality: boolean; lognormality?: boolean }; results: Array<{ id: string; stats: unknown; normality?: unknown; lognormality?: unknown }> };
    reply.options.level = request.options.level;
    reply.options.normality = request.options.normality;
    const first = reply.results[0];
    reply.results = request.input.groups.map((g) => ({ id: g.id, stats: first.stats, ...(request.options.normality ? { normality: first.normality } : {}), ...(request.options.lognormality ? { lognormality: first.lognormality } : {}) }));
    await route.fulfill({ json: reply });
  });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);
  // Analyze lists the analyses: one made of the table on screen at once.
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze' }).click();
  await page.getByRole('menuitem', { name: 'Descriptive statistics' }).click();
  await expect(page.locator('.nav-item', { hasText: 'Descriptive statistics of' })).toHaveCount(1);
  // A new analysis asks for its options first: nothing goes to R until they are applied.
  const first = page.getByRole('dialog', { name: 'Descriptive statistics' });
  await expect(first).toBeVisible();
  expect(sent).toHaveLength(0);
  await first.getByRole('button', { name: 'Run' }).click();

  const table = page.getByRole('table').first();
  // The geometric statistics are off by default.
  await expect(table).not.toContainText('Geometric');
  await expect(table).toContainText('Std. Error of Mean');
  await expect(table).toContainText('9.195%');
  await expect(table).toContainText('Lower 95% CI of mean');
  expect(sent).toHaveLength(1);
  // The normality tests are off by default in descriptive statistics.
  expect(sent[0].options.normality).toBe(false);
  await expect(table).not.toContainText('Shapiro-Wilk');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.locator('.interpretation')).toContainText('Analyses were performed through OctavaPlot using R version 4.6.0 [1].');
  await expect(page.getByRole('heading', { name: 'Results' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Methods' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'References' })).toBeVisible();
  await expect(page.locator('.interpretation-refs li')).toHaveCount(1);
  // Copy, in the bar, copies what the tab shows.
  // Windows may give the clipboard text with CR LF line ends.
  const clipboard = async () => (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  expect(await clipboard()).toMatch(/^Results\n.*\n\nMethods\n.*\n\nReferences\n1\. R Core Team\./s);
  await page.getByRole('tab', { name: 'R input' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('describe <- function(x)');
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  expect(await clipboard()).toContain('describe <- function(x)');
  await page.getByRole('tab', { name: 'R output' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('Number of values');
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  expect(await clipboard()).toContain('# Columns:');
  await page.getByRole('tab', { name: 'Results' }).click();
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  expect(await clipboard()).toMatch(/^Descriptive statistics\t/);
  await expect(status(page)).toHaveText('Results copied to the clipboard.');

  await page.getByRole('button', { name: 'Options…' }).click();
  const options = page.getByRole('dialog', { name: 'Descriptive statistics' });
  await expect(options.getByRole('checkbox', { name: /Geometric mean/ })).not.toBeChecked();
  await options.getByLabel('Confidence level').fill('99');
  await options.getByRole('checkbox', { name: /Geometric mean/ }).check();
  await options.getByRole('checkbox', { name: /Normality test/ }).check();
  await options.getByRole('checkbox', { name: /Lognormality test/ }).check();
  await options.getByRole('button', { name: 'Run' }).click();
  await expect(table).toContainText('Lower 99% CI of mean');
  await expect(table).toContainText('Geometric SD factor');
  expect(sent).toHaveLength(2);
  expect(sent[1].options.level).toBe(0.99);
  expect(sent[1].options.normality).toBe(true);
  expect(sent[1].options.lognormality).toBe(true);
  await expect(table).toContainText('Normality, Shapiro-Wilk P value summary');
  await expect(table).toContainText('Lognormality, Shapiro-Wilk W');

  // Ctrl+Delete deletes the item on screen (Edit → Delete result); Undo brings it back.
  await page.locator('.results-scroller').focus();
  await page.keyboard.press('Control+Delete');
  await expect(page.locator('.nav-item', { hasText: 'Descriptive statistics of' })).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.nav-item', { hasText: 'Descriptive statistics of' })).toHaveCount(1);
});

test('the asterisks default of Settings is what a new analysis starts with, until it chooses its own', async ({ page }) => {
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { options: { level: number; normality: boolean; lognormality?: boolean }; input: { groups: Array<{ id: string }> } };
    const reply = structuredClone(D_REPLY) as { options: Record<string, unknown>; results: Array<{ id: string; stats: unknown; normality?: unknown; lognormality?: unknown }> };
    reply.options = { level: request.options.level, normality: request.options.normality };
    const first = reply.results[0];
    reply.results = request.input.groups.map((g) => ({ id: g.id, stats: first.stats, ...(request.options.normality ? { normality: first.normality } : {}), ...(request.options.lognormality ? { lognormality: first.lognormality } : {}) }));
    await route.fulfill({ json: reply });
  });
  await openApp(page);
  await page.keyboard.press('Control+,');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  // Three levels of asterisks (at most three) is the starting value; it is in the General group, with no group of its own.
  await expect(settings.getByLabel('Asterisks')).toHaveValue('three');
  await expect(settings.getByRole('region', { name: 'Statistics' })).toHaveCount(0);
  await settings.getByLabel('Asterisks').selectOption('four');
  await page.keyboard.press('Escape');

  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze' }).click();
  await page.getByRole('menuitem', { name: 'Descriptive statistics' }).click();
  // A new analysis asks for its options first.
  await page.getByRole('dialog', { name: 'Descriptive statistics' }).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText('Std. Error of Mean');
  // Its Options show the default of the Settings; the normality tests are off in descriptive statistics.
  await page.getByRole('button', { name: 'Options…' }).click();
  const options = page.getByRole('dialog', { name: 'Descriptive statistics' });
  await expect(options.getByLabel('Asterisks')).toHaveValue('four');
  await expect(options.getByRole('checkbox', { name: /Normality test/ })).not.toBeChecked();
  await expect(options.getByRole('checkbox', { name: /Lognormality test/ })).not.toBeChecked();
  await options.getByRole('checkbox', { name: /Normality test/ }).check();
  await options.getByRole('button', { name: 'Run' }).click();
  // The Settings changed again: this analysis, which chose nothing for the asterisks, follows them.
  await expect(page.getByRole('table').first()).toContainText('Normality, Shapiro-Wilk P value summary');
  await page.keyboard.press('Control+,');
  await settings.getByLabel('Asterisks').selectOption('none');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('table').first()).not.toContainText('P value summary');
});

test('the significant digits default of Settings is what a new analysis starts with, until it chooses its own', async ({ page }) => {
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { options: { level: number; normality: boolean; lognormality?: boolean }; input: { groups: Array<{ id: string }> } };
    const reply = structuredClone(D_REPLY) as { options: Record<string, unknown>; results: Array<{ id: string; stats: unknown }> };
    reply.options = { level: request.options.level, normality: request.options.normality };
    const first = reply.results[0];
    reply.results = request.input.groups.map((g) => ({ id: g.id, stats: first.stats }));
    await route.fulfill({ json: reply });
  });
  await openApp(page);
  await page.keyboard.press('Control+,');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.getByLabel('Significant digits')).toHaveValue('4');
  await settings.getByLabel('Significant digits').selectOption('6');
  await page.keyboard.press('Escape');

  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze' }).click();
  await page.getByRole('menuitem', { name: 'Descriptive statistics' }).click();
  // A new analysis asks for its options first.
  await page.getByRole('dialog', { name: 'Descriptive statistics' }).getByRole('button', { name: 'Run' }).click();
  const table = page.getByRole('table').first();
  await expect(table).toContainText('Std. Deviation0.114018');
  // Its Options show the default of the Settings; its own choice is kept for this analysis only.
  await page.getByRole('button', { name: 'Options…' }).click();
  const options = page.getByRole('dialog', { name: 'Descriptive statistics' });
  await expect(options.getByLabel('Significant digits')).toHaveValue('6');
  await options.getByLabel('Significant digits').selectOption('3');
  await options.getByRole('button', { name: 'Run' }).click();
  await expect(table).toContainText('Std. Deviation0.114');
  await expect(table).not.toContainText('0.114018');
});
