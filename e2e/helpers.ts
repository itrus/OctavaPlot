import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Opens the app with the example project. The browser's own file pickers are switched off so that saving and opening go through
 * a download and a file input, which a test can drive (the native dialogs cannot be reached).
 */
export async function openApp(page: Page, viewport?: { width: number; height: number }): Promise<void> {
  if (viewport) await page.setViewportSize(viewport);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true });
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined, configurable: true });
    // The About window would open over the app at start; keep the other stored settings.
    const key = 'octavaplot:settings:v2';
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) ?? '{}'), aboutAtStart: false }));
  });
  await page.goto('./');
  // Present, not visible: a window of 1100 px or less folds the navigator away right after the first render.
  await expect(page.locator('.nav-tree')).toBeAttached();
  // The first view is loaded in a separate chunk.
  await expect(page.getByRole('grid', { name: 'Data table' })).toBeVisible();
}

/** An item of the navigator by its name and badge (the badge is part of its text: "Data 1BAR"). */
export const navItem = (page: Page, name: string, badge: 'BAR' | 'COL' | 'XY' | 'GRP' | string): Locator => page.locator('.nav-item').filter({ hasText: new RegExp(`${name.replace(/[()]/g, '\\$&')}${badge}$`) });

/** Opens the example graph (named after its table, Data 1) and waits for its drawing. */
export async function openGraph(page: Page, name = 'Data 1'): Promise<void> {
  await navItem(page, name, 'BAR').click();
  await expect(page.locator('.chart-surface svg')).toBeVisible();
}

/** Opens a table by name. */
export async function openTable(page: Page, name = 'Data 1'): Promise<void> {
  await navItem(page, name, 'COL').click();
  await expect(page.getByRole('grid', { name: 'Data table' })).toBeVisible();
}

/** A cell of the data grid by row and column (both from 0; column -1 is the Row title). */
export const cell = (page: Page, row: number, col: number): Locator => page.locator(`#grid-cell-${row}-${col}`);

/** The drawing of the graph as markup, without the editor's own marks (selection outlines): it changes when anything drawn changes. */
export const drawing = (page: Page): Promise<string> =>
  page.locator('.chart-surface svg').evaluate((svg) => {
    const copy = svg.cloneNode(true) as SVGElement;
    copy.querySelectorAll('[data-editor-only]').forEach((e) => e.remove());
    return copy.innerHTML;
  });

/** The line read out to screen readers for the selection on the chart. */
export const announced = (page: Page): Locator => page.locator('.chart-wrap [role="status"]');

/** The status bar message. */
export const status = (page: Page): Locator => page.locator('.statusbar-message');

/** Opens a project from its file text through the file input (the same route as Open project). */
export const openProject = (page: Page, json: string, name = 'test.oplot'): Promise<void> =>
  page.locator('input[type="file"][accept*="oplot"]').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(json) });

/** Opens a page of the inspector's icon rail (the inspector starts on Graph). */
export const railPage = (page: Page, name: 'Graph' | 'Plot' | 'Axes' | 'Legend' | 'Analysis' | 'Notes'): Promise<void> =>
  page.getByRole('navigation', { name: 'Graph settings pages' }).getByRole('tab', { name }).click();

/** Chooses an item of a menu of the menu bar: `menuItem(page, 'File', 'Save project')`. */
export async function menuItem(page: Page, menu: string, item: string | RegExp): Promise<void> {
  await page.getByRole('menubar').getByRole('menuitem', { name: menu, exact: true }).click();
  await page.getByRole('menu', { name: menu }).getByRole('menuitem', { name: item }).click();
}

/** Opens a tab of the Options window of an analysis (Model, Added analyses, More ...): `optionsTab(page, 'More')`. */
export const optionsTab = (page: Page, name: string): Promise<void> =>
  page.getByRole('dialog').getByRole('tab', { name, exact: true }).click();
