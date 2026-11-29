import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

/** The answer of scripts/plumber2.R on Windows (R 4.6.0) to GET /version. The browser tests run without R, so the routes are answered here. */
const VERSION = {
  r: { version: '4.6.0', date: '2026-04-24', platform: 'x86_64-w64-mingw32', bits: 64, lapack: '3.12.1', blas: '' },
  packages: { plumber2: '0.2.0' },
  machine: { os: 'Windows 11 x64 (build 26300)', cpu: '11th Gen Intel(R) Core(TM) i7-1185G7 @ 3.00GHz', cores: 4, threads: 8, memory: 16808509440 },
};

const openInfoTab = async (page: Page, name: 'R' | 'Benchmark') => {
  await page.getByRole('menubar').getByRole('menuitem', { name: 'Help' }).click();
  await page.getByRole('menuitem', { name: 'About OctavaPlot…' }).click();
  await page.getByRole('dialog', { name: 'Info' }).getByRole('tab', { name, exact: true }).click();
};
const openRTab = (page: Page) => openInfoTab(page, 'R');

/** The answer of scripts/plumber2.R to GET /benchmark (the times made up). */
const BENCHMARK = {
  runs: 3,
  steps: [
    { id: 'crossprod', label: 'Cross-product of a 500 × 500 matrix', mean: 53.5, se: 0.5, n: 3, gflops: 2.334 },
    { id: 'sort', label: 'Sort of 500,000 random numbers', mean: 34.1, se: 1.6, n: 3 },
    { id: 'bootstrap', label: 'Bootstrap of a mean: 2,000 resamples of 100 values', mean: 20.4, se: 1.2, n: 3 },
  ],
};

/** The rows of the benchmark, in order: the headings of the two parts and the first cell of the other rows. */
const rowLabels = (page: Page) => page.getByRole('tabpanel').locator('tbody tr > :first-child').allTextContents();

test('the Benchmark tab times this browser, then pings the R server and shows the times R measured, each part with its total', async ({ page }) => {
  await page.route('**/api/stats/health', (route) => route.fulfill({ json: { status: 'ok' } }));
  await page.route('**/api/stats/benchmark', (route) => route.fulfill({ json: BENCHMARK }));
  await openApp(page);
  await openInfoTab(page, 'Benchmark');
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByRole('row', { name: /Total, with ping/ })).toContainText(' ms', { timeout: 30_000 });
  expect(await rowLabels(page)).toEqual([
    'This browser',
    'JavaScript: drawing a scatter graph of 1,000 dots as SVG',
    'In the page: the same SVG, layout and paint',
    'Total',
    'R server',
    'Ping: health check, to R and back',
    'Cross-product of a 500 × 500 matrix · 2.33 GFLOP/s',
    'Sort of 500,000 random numbers',
    'Bootstrap of a mean: 2,000 resamples of 100 values',
    'Total, with ping',
  ]);
  await expect(panel.getByRole('row', { name: /Bootstrap/ })).toContainText('20 ± 1.2 ms');
  await expect(panel.getByRole('row', { name: /Ping/ })).toContainText(' ms');
  // The total is the ping plus the three workloads (53.5 + 34.1 + 20.4 = 108 ms), so it is above 108.
  const total = Number(((await panel.getByRole('row', { name: /Total, with ping/ }).textContent()) ?? '').match(/([0-9.]+) ±/)?.[1]);
  expect(total).toBeGreaterThanOrEqual(108);
  await expect(panel).not.toContainText('at most once');
});

test('without an answer from R, the R rows of the Benchmark tab show NA and the browser rows still run', async ({ page }) => {
  await page.route('**/api/stats/**', (route) => route.fulfill({ status: 503 }));
  await openApp(page);
  await openInfoTab(page, 'Benchmark');
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByRole('row', { name: /Benchmark in R/ })).toContainText('NA', { timeout: 30_000 });
  await expect(panel.getByRole('row', { name: /Ping/ })).toContainText('NA');
  await expect(panel.getByRole('row', { name: /^Total/ }).first()).toContainText(' ms');
});

test('the R tab shows what the R server runs, and NA once the server stops answering', async ({ page }) => {
  let up = true;
  await page.route('**/api/stats/health', (route) => (up ? route.fulfill({ json: { status: 'ok' } }) : route.fulfill({ status: 503 })));
  await page.route('**/api/stats/version', (route) => (up ? route.fulfill({ json: VERSION }) : route.fulfill({ status: 503 })));
  await openApp(page);
  await openRTab(page);
  const badge = page.getByRole('button', { name: /R server/ });
  await expect(badge).toContainText('answers');
  const table = page.getByRole('table', { name: 'What the R server runs' });
  await expect(table.getByRole('row')).toHaveText([
    'R4.6.0 (2026-04-24)', 'Platformx86_64-w64-mingw32, 64-bit', 'LAPACK3.12.1', 'plumber20.2.0',
    'OSWindows 11 x64 (build 26300)', 'CPU11th Gen Intel(R) Core(TM) i7-1185G7 @ 3.00GHz', 'Cores4 cores, 8 threads', 'Memory15.7 GB',
  ]);

  up = false;
  await badge.click();
  await expect(badge).toContainText('no answer');
  await expect(table.getByRole('row')).toHaveText(['RNA', 'PlatformNA', 'LAPACKNA', 'plumber2NA', 'OSNA', 'CPUNA', 'CoresNA', 'MemoryNA']);
});
