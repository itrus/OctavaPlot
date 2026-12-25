import { expect, test, type Page } from '@playwright/test';
import { BOUNDED, BOUNDS_FREE, DR42, FIXED_ENDS } from '../src/model/inference/__tests__/curveFitReplies';
import { openApp, openProject } from './helpers';
import { projectJson } from './nonlinearProject';

/**
 * Fixed and bounded parameters of a nonlinear regression (contract 42) in the browser: the Free / Fixed at / Between bounds choice of each parameter in the Options,
 * the request it sends, the rows of the sheet and the warning of a bound that was reached. The first two tests supply R's reply; the last runs only when OCTAVA_R_URL
 * names a server that runs the current scripts/plumber2.R (for example OCTAVA_R_URL=http://127.0.0.1:51001).
 */

/** Answers every request with the reply given, and keeps the requests. */
async function answer(page: Page, reply: (options: Record<string, unknown>) => unknown) {
  const sent: Array<{ options: Record<string, unknown> }> = [];
  await page.route('**/api/stats/v1/run', async (route) => {
    const request = route.request().postDataJSON() as { options: Record<string, unknown>; input: { series: Array<{ id: string }> } };
    sent.push(request);
    const json = JSON.parse(JSON.stringify(reply(request.options))) as { results: Array<{ id: string }> };
    json.results.forEach((g, i) => (g.id = request.input.series[i]?.id ?? g.id));
    await route.fulfill({ json });
  });
  return sent;
}

const DR = [DR42.x, DR42.y];

/** R's reply to the curve with no constraints: the bounds left out. */
function withoutBounds(source: unknown): unknown {
  const reply = JSON.parse(JSON.stringify(source)) as { options: Record<string, unknown>; results: Array<Record<string, unknown>> };
  delete reply.options.constraints;
  for (const g of reply.results) g.bounds = [];
  return reply;
}

test('fixing Bottom and Top in the Options: the request carries them, and the sheet says they are fixed', async ({ page }, info) => {
  const sent = await answer(page, (options) => (options.constraints ? FIXED_ENDS : withoutBounds(BOUNDS_FREE)));
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DR, { model: 'dr4', xScale: 'conc' }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  await expect(page.getByRole('table').first()).toContainText('EC50');
  expect(sent[0].options).not.toHaveProperty('constraints');

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('tab', { name: 'Parameters', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Constraint on Bottom' })).toHaveValue('free');
  await page.getByRole('combobox', { name: 'Constraint on Bottom' }).selectOption('fixed');
  await page.getByRole('textbox', { name: 'Fixed value of Bottom' }).fill('0');
  await page.getByRole('combobox', { name: 'Constraint on Top' }).selectOption('fixed');
  await page.getByRole('textbox', { name: 'Fixed value of Top' }).fill('100');
  await page.getByRole('button', { name: 'Run' }).click();

  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Bottom (fixed)');
  await expect(sheet).toContainText('Top (fixed)');
  expect(sent).toHaveLength(2);
  expect(sent[1].options.constraints).toEqual({ bottom: { fixed: 0 }, top: { fixed: 100 } });
  await page.locator('.results-scroller').screenshot({ path: info.outputPath('fixed-sheet.png') });

  // The choice is kept: the window opens with it, and freeing a parameter takes it out of the request.
  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('tab', { name: 'Parameters', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Constraint on Top' })).toHaveValue('fixed');
  await expect(page.getByRole('textbox', { name: 'Fixed value of Top' })).toHaveValue('100');
  await page.getByRole('combobox', { name: 'Constraint on Top' }).selectOption('free');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2].options.constraints).toEqual({ bottom: { fixed: 0 } });
  expect(errors).toEqual([]);
});

test('bounds that cannot be used stop Run, with the reason; a bound the fit reached is warned about', async ({ page }) => {
  const sent = await answer(page, () => BOUNDED);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DR, { model: 'dr4', xScale: 'conc', constraints: { top: { upper: 90 }, hill: { lower: 0.5, upper: 1.2 } } }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  const sheet = page.getByRole('table').first();
  await expect(sheet).toContainText('Top (bounds)');
  await expect(sheet).toContainText('reached the upper bound');
  await expect(page.getByText(/Top reached its upper bound \(90\)/).first()).toBeVisible();
  expect(sent[0].options.constraints).toEqual({ top: { upper: 90 }, hill: { lower: 0.5, upper: 1.2 } });

  await page.getByRole('button', { name: 'Options…' }).click();
  await page.getByRole('tab', { name: 'Parameters', exact: true }).click();
  await page.getByRole('textbox', { name: 'Lower bound of HillSlope' }).fill('2');
  await expect(page.getByText('The lower bound of HillSlope must be below its upper bound.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Constraint on Bottom' }).selectOption('fixed');
  await page.getByRole('textbox', { name: 'Fixed value of Bottom' }).fill('zero');
  await expect(page.getByText('A fixed value or a bound is not a number.')).toBeVisible();
  expect(errors).toEqual([]);
});

const R_URL = process.env.OCTAVA_R_URL;

test('with the real R: Bottom and Top fixed, and bounds that the fit reaches', async ({ page }) => {
  test.skip(!R_URL, 'OCTAVA_R_URL names no R server');
  test.setTimeout(90000);
  await page.route('**/api/stats/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/stats', '');
    await route.fulfill({ response: await route.fetch({ url: `${R_URL}${path}` }) });
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openApp(page);
  await openProject(page, projectJson(DR, { model: 'dr4', xScale: 'conc', constraints: { bottom: { fixed: 0 }, top: { fixed: 100 } } }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  const sheet = page.getByRole('table').first();
  // R: nls(y ~ 100 / (1 + (ec50 / x)^hill)): EC50 0.50436, HillSlope 1.1515, 14 residual df.
  await expect(sheet).toContainText('0.5044', { timeout: 30000 });
  await expect(sheet).toContainText('Bottom (fixed)');
  await expect(sheet).toContainText('1.152');

  await openProject(page, projectJson(DR, { model: 'dr4', xScale: 'conc', ecx: 80, constraints: { top: { upper: 90 }, hill: { lower: 0.5, upper: 1.2 } } }));
  await page.locator('.nav-item').filter({ hasText: /Nonlinear regression/i }).first().click();
  // R: nls(..., algorithm = "port", lower, upper): Bottom 1.802, EC50 0.4106, Top and HillSlope at their upper bounds.
  await expect(page.getByRole('table').first()).toContainText('reached the upper bound', { timeout: 30000 });
  await expect(page.getByRole('table').first()).toContainText('0.4106');
  expect(errors).toEqual([]);
});
