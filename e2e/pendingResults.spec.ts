import { expect, test } from '@playwright/test';
import { D_REPLY } from '../src/model/inference/__tests__/rReplies';
import { menuItem, openApp, status } from './helpers';

/**
 * While R calculates a changed request, the results on screen are those of the request before (dimmed). They are not copied or exported
 * beside the new data: the Copy button is off and Copy results says why, and both work again when R has answered.
 */
test('Copy waits for R when the request changed: the old results are not copied beside the new data', async ({ page }) => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let calls = 0;
  await page.route('**/api/stats/v1/run', async (route) => {
    calls += 1;
    const request = route.request().postDataJSON() as { options: { level: number; normality: boolean }; input: { groups: Array<{ id: string }> } };
    if (calls > 1) await gate;
    const reply = structuredClone(D_REPLY) as { options: { level: number; normality: boolean }; results: Array<{ id: string; stats: unknown }> };
    reply.options.level = request.options.level;
    reply.options.normality = request.options.normality;
    const first = reply.results[0];
    reply.results = request.input.groups.map((g) => ({ id: g.id, stats: first.stats }));
    await route.fulfill({ json: reply });
  });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Analyze' }).click();
  await page.getByRole('menuitem', { name: 'Descriptive statistics' }).click();
  // A new analysis asks for its options first.
  await page.getByRole('dialog', { name: 'Descriptive statistics' }).getByRole('button', { name: 'Run' }).click();
  await expect(page.getByRole('table').first()).toContainText('Std. Error of Mean');
  // Change the level in Options: R is asked again, and the answer is held, while the results of the request before stay on screen.
  await page.getByRole('button', { name: 'Options…' }).click();
  const options = page.getByRole('dialog', { name: 'Descriptive statistics' });
  await options.getByLabel('Confidence level').fill('99');
  await options.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByText('Running in R…')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy', exact: true })).toBeDisabled();
  // Edit → Copy results is refused with the reason.
  await menuItem(page, 'Edit', 'Copy results');
  await expect(status(page)).toContainText('still calculating');
  release();
  await expect(page.getByText('Running in R…')).toHaveCount(0);
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(status(page)).toContainText('Results copied to the clipboard');
});
