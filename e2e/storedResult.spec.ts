import { expect, test, type Route } from '@playwright/test';
import { createEmptyProject } from '../src/model/defaults';
import { contingencyInput, contingencyRequest } from '../src/model/inference/contingency/contingency';
import { RR_WILSON_REPLY } from '../src/model/inference/__tests__/rReplies';
import type { ContingencyTest } from '../src/model/types';
import { addAnalysis, addDataTable, addLayout, setAnalysisResult, setContingencyTest, setLayoutResult } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';
import { openApp, openProject } from './helpers';

/**
 * The result of R kept in the file: a project that holds the result of an analysis shows it, and a page that holds a part of it draws it,
 * without asking R (the browser tests run with no R: a request that arrives is counted, and answered with a reply R gave).
 */
const TEST: ContingencyTest = { procedure: 'response_rate', interval: 'wilson', comparison: 'fisher' };

/** A project of the sample contingency table (38, 21 and 12 in the column Cases) with its analysis and the stored result, and a page with the table of the result in its second panel. */
function projectJson(): string {
  let p = createEmptyProject();
  p = addDataTable('ct', 'contingency', { sample: true })(p);
  p = addAnalysis('an', 'ct', 'contingency')(p);
  p = setContingencyTest('an', TEST, 0.95)(p);
  const table = p.dataTables.find((t) => t.id === 'ct')!;
  const group = contingencyInput(table, TEST).groups[0];
  const request = contingencyRequest(TEST, 0.95, contingencyInput(table, TEST));
  const fixture = RR_WILSON_REPLY as { results: Array<Record<string, unknown>> };
  const reply = { ...fixture, results: [{ ...fixture.results[0], id: group.id, n: group.n, events: group.events }] };
  p = setAnalysisResult('an', { key: JSON.stringify(request), reply })(p);
  p = addLayout('lay', { arrangement: { kind: 'grid', cols: 2, rows: 1 } })(p);
  p = setLayoutResult('lay', 1, 'r1', 'an', 'table', 'Kept result')(p);
  return stringifyProject({ ...p, name: 'stored result' });
}

const counted = (sent: unknown[]) => async (route: Route) => {
  sent.push(route.request().postDataJSON());
  await route.fulfill({ json: RR_WILSON_REPLY });
};

test('a project that holds the result of an analysis shows it, and draws it on a page, without asking R', async ({ page }) => {
  const sent: unknown[] = [];
  await page.route('**/api/stats/v1/run', counted(sent));
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: 'Contingency table analysis' }).click();
  await expect(page.getByRole('table').first()).toContainText('Response rate');
  await expect(page.getByRole('table').first()).toContainText('Wilson score');
  await page.getByRole('tab', { name: 'Interpretation' }).click();
  await expect(page.locator('.interpretation')).toContainText('38 of 71 had the outcome');
  await page.getByRole('tab', { name: 'R output' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('confidence interval');

  // The page holds the table of the result: it is drawn from the kept result.
  await page.locator('.nav-item').filter({ hasText: 'Layout' }).first().click();
  await expect.poll(() => page.locator('.layout-page > svg').evaluate((svg) => [...svg.querySelectorAll('text')].map((t) => t.textContent ?? '').includes('Kept result'))).toBe(true);
  expect(sent).toHaveLength(0);
});

test('Recalculate asks R again and keeps the new result; nothing else does', async ({ page }) => {
  const sent: unknown[] = [];
  await page.route('**/api/stats/v1/run', counted(sent));
  await openApp(page);
  await openProject(page, projectJson());
  await page.locator('.nav-item').filter({ hasText: 'Contingency table analysis' }).click();
  await expect(page.getByRole('table').first()).toContainText('Response rate');
  expect(sent).toHaveLength(0);
  await page.getByRole('button', { name: 'Recalculate' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ procedure: 'response_rate', options: { interval: 'wilson' } });
  // Back to the table and to the result: still one request.
  await page.locator('.nav-item').filter({ hasText: 'Contingency 1' }).first().click();
  await page.locator('.nav-item').filter({ hasText: 'Contingency table analysis' }).click();
  await expect(page.getByRole('table').first()).toContainText('Response rate');
  expect(sent).toHaveLength(1);
});
