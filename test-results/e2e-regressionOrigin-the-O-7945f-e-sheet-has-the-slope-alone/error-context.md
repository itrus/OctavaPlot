# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: e2e\regressionOrigin.spec.ts >> the Options of a linear regression force the line through the origin: the request says so, and the sheet has the slope alone
- Location: e2e\regressionOrigin.spec.ts:33:1

# Error details

```
Error: page.goto: Protocol error (Page.navigate): Cannot navigate to invalid URL
Call log:
  - navigating to "./", waiting until "load"

```

# Test source

```ts
  1  | import { expect, type Locator, type Page } from '@playwright/test';
  2  | 
  3  | /**
  4  |  * Opens the app with the example project. The browser's own file pickers are switched off so that saving and opening go through
  5  |  * a download and a file input, which a test can drive (the native dialogs cannot be reached).
  6  |  */
  7  | export async function openApp(page: Page, viewport?: { width: number; height: number }): Promise<void> {
  8  |   if (viewport) await page.setViewportSize(viewport);
  9  |   await page.addInitScript(() => {
  10 |     Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
  11 |     Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true });
  12 |     // The About window would open over the app at start; keep the other stored settings.
  13 |     const key = 'octavaplot:settings:v2';
  14 |     localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) ?? '{}'), aboutAtStart: false }));
  15 |   });
> 16 |   await page.goto('./');
     |              ^ Error: page.goto: Protocol error (Page.navigate): Cannot navigate to invalid URL
  17 |   // Present, not visible: a window of 1100 px or less folds the navigator away right after the first render.
  18 |   await expect(page.locator('.nav-tree')).toBeAttached();
  19 |   // The first view is loaded in a separate chunk.
  20 |   await expect(page.getByRole('grid', { name: 'Data table' })).toBeVisible();
  21 | }
  22 | 
  23 | /** An item of the navigator by its name and badge (the badge is part of its text: "Data 1BAR"). */
  24 | export const navItem = (page: Page, name: string, badge: 'BAR' | 'COL' | 'XY' | 'GRP' | string): Locator => page.locator('.nav-item').filter({ hasText: new RegExp(`${name.replace(/[()]/g, '\\$&')}${badge}$`) });
  25 | 
  26 | /** Opens the example graph (named after its table, Data 1) and waits for its drawing. */
  27 | export async function openGraph(page: Page, name = 'Data 1'): Promise<void> {
  28 |   await navItem(page, name, 'BAR').click();
  29 |   await expect(page.locator('.chart-surface svg')).toBeVisible();
  30 | }
  31 | 
  32 | /** Opens a table by name. */
  33 | export async function openTable(page: Page, name = 'Data 1'): Promise<void> {
  34 |   await navItem(page, name, 'COL').click();
  35 |   await expect(page.getByRole('grid', { name: 'Data table' })).toBeVisible();
  36 | }
  37 | 
  38 | /** A cell of the data grid by row and column (both from 0; column -1 is the Row title). */
  39 | export const cell = (page: Page, row: number, col: number): Locator => page.locator(`#grid-cell-${row}-${col}`);
  40 | 
  41 | /** The drawing of the graph as markup, without the editor's own marks (selection outlines): it changes when anything drawn changes. */
  42 | export const drawing = (page: Page): Promise<string> =>
  43 |   page.locator('.chart-surface svg').evaluate((svg) => {
  44 |     const copy = svg.cloneNode(true) as SVGElement;
  45 |     copy.querySelectorAll('[data-editor-only]').forEach((e) => e.remove());
  46 |     return copy.innerHTML;
  47 |   });
  48 | 
  49 | /** The line read out to screen readers for the selection on the chart. */
  50 | export const announced = (page: Page): Locator => page.locator('.chart-wrap [role="status"]');
  51 | 
  52 | /** The status bar message. */
  53 | export const status = (page: Page): Locator => page.locator('.statusbar-message');
  54 | 
  55 | /** Opens a project from its file text through the file input (the same route as Open project). */
  56 | export const openProject = (page: Page, json: string, name = 'test.oplot'): Promise<void> =>
  57 |   page.locator('input[type="file"][accept*="oplot"]').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(json) });
  58 | 
  59 | /** Opens a page of the inspector's icon rail (the inspector starts on Graph). */
  60 | export const railPage = (page: Page, name: 'Graph' | 'Plot' | 'Axes' | 'Legend' | 'Analysis' | 'Notes'): Promise<void> =>
  61 |   page.getByRole('navigation', { name: 'Graph settings pages' }).getByRole('tab', { name }).click();
  62 | 
  63 | /** Chooses an item of a menu of the menu bar: `menuItem(page, 'File', 'Save project')`. */
  64 | export async function menuItem(page: Page, menu: string, item: string | RegExp): Promise<void> {
  65 |   await page.getByRole('menubar').getByRole('menuitem', { name: menu, exact: true }).click();
  66 |   await page.getByRole('menu', { name: menu }).getByRole('menuitem', { name: item }).click();
  67 | }
  68 | 
```