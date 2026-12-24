import { expect, test } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import type { Project } from '../src/model/types';
import { addChart, addDataTable, addGroup } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { cell, navItem, openApp, openGraph, openProject, openTable } from './helpers';

/** Brackets of comparisons on a column graph, with a real R: runs only when OCTAVA_R_URL names a server. */
const R_URL = process.env.OCTAVA_R_URL;

/** A grouped table of 2 or 3 series of replicates with a graph of bars side by side. */
function grouped(series: 2 | 3): string {
  let p: Project = addDataTable('gr', 'grouped', { sample: true, layout: { kind: 'replicates', n: 4 } })(createEmptyProject());
  if (series === 3) {
    p = addGroup('gr')(p);
    // The new series takes the values of the first, raised.
    p = { ...p, dataTables: p.dataTables.map((t) => ({ ...t, groups: t.groups.map((g, i) => (i >= 8 ? { ...g, observations: t.groups[i - 8].observations.map((o, k) => ({ id: `new-${i}-${k}`, value: o.value === null ? null : o.value * 1.4 })) } : g)) })) };
  }
  p = addChart('c', 'gr', undefined, 'groupedBar')(p);
  return stringifyProject({ ...p, name: 'grouped', charts: p.charts.map((c) => (c.id === 'c' ? { ...c, name: 'Plates' } : c)) });
}

test('with the real R: brackets with P values are added to a graph and follow the data', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openGraph(page);
  await page.getByRole('button', { name: 'Add statistics' }).click();
  await page.getByRole('combobox', { name: 'Pairs' }).selectOption('all');
  await page.getByRole('button', { name: 'Apply' }).click();
  const labels = page.locator('.chart-surface svg text').filter({ hasText: /^P [=<]/ });
  await expect(labels.first()).toBeVisible({ timeout: 30000 });
  const before = await labels.allTextContents();
  await page.screenshot({ path: 'test-results/comparisons.png' });

  await page.getByRole('button', { name: 'Add statistics' }).click();
  await page.getByRole('combobox', { name: 'Label' }).selectOption('asterisks');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.chart-surface svg text').filter({ hasText: /^(\*+|ns)$/ })).toHaveCount(before.length);
  await page.getByRole('button', { name: 'Add statistics' }).click();
  await page.getByRole('combobox', { name: 'Label' }).selectOption('p');
  await page.getByRole('button', { name: 'Apply' }).click();

  // The data change: R is asked again while the graph is open.
  await openTable(page);
  await cell(page, 0, 0).click();
  await page.keyboard.type('500');
  await page.keyboard.press('Enter');
  await openGraph(page);
  await expect(async () => {
    const after = await labels.allTextContents();
    expect(after.length).toBe(before.length);
    expect(after).not.toEqual(before);
  }).toPass({ timeout: 30000 });
  expect(errors).toEqual([]);
});

test('with the real R: a grouped graph gets brackets between the series of each category', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, grouped(2));
  await navItem(page, 'Plates', 'BAR').first().click();
  const labels = page.locator('.chart-surface svg text').filter({ hasText: /^P [=<]/ });
  const add = async (source: RegExp | string) => {
    await page.getByRole('button', { name: 'Add statistics' }).click();
    const select = page.getByRole('combobox', { name: 'P values from' });
    const value = await select.locator('option').filter({ hasText: source }).first().getAttribute('value');
    await select.selectOption(value!);
    await page.getByRole('combobox', { name: 'Pairs' }).selectOption('all');
    await page.getByRole('button', { name: 'Apply' }).click();
  };
  // Two-way ANOVA: two series in each of two categories.
  await add('New: two-way ANOVA');
  await expect(labels).toHaveCount(2, { timeout: 30000 });
  await page.screenshot({ path: 'test-results/comparisons-grouped.png' });
  // A test in each category instead.
  await add("New: Welch's t test");
  await expect(labels).toHaveCount(2, { timeout: 30000 });

  // Three series: ANOVA in each category, three pairs in each; and the two-way comparisons.
  await openProject(page, grouped(3));
  await navItem(page, 'Plates', 'BAR').first().click();
  await add('New: one-way ANOVA');
  await expect(labels).toHaveCount(6, { timeout: 30000 });
  await add('New: two-way ANOVA');
  await expect(labels).toHaveCount(6, { timeout: 30000 });
  await page.screenshot({ path: 'test-results/comparisons-grouped3.png' });
  expect(errors).toEqual([]);
});
