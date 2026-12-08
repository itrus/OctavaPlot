import { describe, expect, it } from 'vitest';
import { afterEach, vi } from 'vitest';
import { createChart } from '../model/defaults';
import { changedSettings, DEFAULT_SETTINGS, loadSettings, newChartStart, saveSettings, SETTINGS_KEY, sanitizeSettings } from './settings';

describe('sanitizeSettings', () => {
  it('defaults to PNG export with autosave on', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.exportFormat).toBe('png');
    expect(DEFAULT_SETTINGS.autosave).toBe(true);
    expect(DEFAULT_SETTINGS.timestampExports).toBe(true);
    expect(DEFAULT_SETTINGS.newProjectSample).toBe(true);
    expect(DEFAULT_SETTINGS.defaultChartWidthPx).toBe(1024);
    expect(DEFAULT_SETTINGS.defaultChartHeightPx).toBe(768);
    expect('exportScale' in DEFAULT_SETTINGS).toBe(false);
  });

  it('keeps valid values', () => {
    const s = sanitizeSettings({ autosave: false, newProjectSample: false, timestampExports: false, exportFormat: 'svg', defaultChartWidthPx: 800, defaultChartHeightPx: 500 });
    expect(s).toEqual({ autosave: false, aboutAtStart: true, newProjectSample: false, timestampExports: false, exportFormat: 'svg', exportDpi: 300, decimalSeparator: 'auto', statsPrecision: 4, defaultChartWidthPx: 800, defaultChartHeightPx: 500, newGraphBackground: 'white', statsStars: 'three', estimationSeed: 2012 });
  });

  it('has the default significant digits of the numbers: 4; a value that is not a whole number from 2 to 10 takes it', () => {
    expect(DEFAULT_SETTINGS.statsPrecision).toBe(4);
    expect(sanitizeSettings({ statsPrecision: 7 }).statsPrecision).toBe(7);
    for (const bad of [1, 11, 4.5, '6', null]) expect(sanitizeSettings({ statsPrecision: bad }).statsPrecision).toBe(4);
    expect(changedSettings({ ...DEFAULT_SETTINGS, statsPrecision: 6 })).toEqual({ statsPrecision: 6 });
  });

  it('has the default of the asterisks: three levels; a value that cannot be read takes it', () => {
    expect(DEFAULT_SETTINGS.statsStars).toBe('three');
    expect(sanitizeSettings({ statsStars: 'four' }).statsStars).toBe('four');
    expect(sanitizeSettings({ statsStars: 'none' }).statsStars).toBe('none');
    expect(sanitizeSettings({ statsStars: 'five' }).statsStars).toBe('three');
    expect(changedSettings({ ...DEFAULT_SETTINGS, statsStars: 'none' })).toEqual({ statsStars: 'none' });
  });

it('reads the page background of new graphs, and turns it into the start of a new graph', () => {    expect(sanitizeSettings({ newGraphBackground: 'transparent' }).newGraphBackground).toBe('transparent');    expect(sanitizeSettings({ newGraphBackground: 'blue' }).newGraphBackground).toBe('white');    expect(newChartStart(DEFAULT_SETTINGS).pageColor).toBe('#ffffff');    expect(newChartStart({ ...DEFAULT_SETTINGS, newGraphBackground: 'transparent' }).pageColor).toBeNull();    expect(createChart('t', newChartStart({ ...DEFAULT_SETTINGS, newGraphBackground: 'transparent' })).pageColor).toBeNull();    expect(createChart('t').pageColor).toBe('#ffffff');  });
  it('opens About at start unless it was switched off', () => {
    expect(DEFAULT_SETTINGS.aboutAtStart).toBe(true);
    expect(sanitizeSettings({ aboutAtStart: false }).aboutAtStart).toBe(false);
    expect(sanitizeSettings({ aboutAtStart: 'no' }).aboutAtStart).toBe(true);
    expect(changedSettings({ ...DEFAULT_SETTINGS, aboutAtStart: false })).toEqual({ aboutAtStart: false });
  });

  it('reads the setting as it was stored before it was turned round', () => {
    expect(sanitizeSettings({ newProjectEmpty: true }).newProjectSample).toBe(false);
    expect(sanitizeSettings({ newProjectEmpty: false }).newProjectSample).toBe(true);
    expect(sanitizeSettings({ newProjectEmpty: true, newProjectSample: true }).newProjectSample).toBe(true);
  });

  it('replaces invalid values with defaults and clamps sizes', () => {
    const s = sanitizeSettings({ autosave: 'yes', exportFormat: 'gif', defaultChartWidthPx: 5, defaultChartHeightPx: 'big' });
    expect(s.autosave).toBe(true);
    expect(s.exportFormat).toBe('png');
    expect(sanitizeSettings({ exportFormat: 'pdf' }).exportFormat).toBe('pdf');
    expect(sanitizeSettings({ exportDpi: 600 }).exportDpi).toBe(600);
    expect(sanitizeSettings({ exportDpi: 1200 }).exportDpi).toBe(1200);
    // 150 dpi is no longer offered: a stored 150 falls back to the default.
    expect(sanitizeSettings({ exportDpi: 150 }).exportDpi).toBe(300);
    expect(sanitizeSettings({ exportDpi: 123 }).exportDpi).toBe(300);
    expect(sanitizeSettings({ exportDpi: '600' }).exportDpi).toBe(300);
    // The graph PNG resolution of earlier builds is gone: the one resolution of Settings serves graphs, pages and batches.
    expect('pngDpi' in sanitizeSettings({ pngDpi: 300 })).toBe(false);
    expect(s.defaultChartWidthPx).toBe(100);
    expect(s.defaultChartHeightPx).toBe(DEFAULT_SETTINGS.defaultChartHeightPx);
  });
});

describe('stored settings', () => {
  const fakeStorage = (initial: Record<string, string> = {}) => {
    const data = new Map(Object.entries(initial));
    vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) });
    return data;
  };
  afterEach(() => vi.unstubAllGlobals());

  it('keeps only what differs from the defaults', () => {
    expect(changedSettings(DEFAULT_SETTINGS)).toEqual({});
    expect(changedSettings({ ...DEFAULT_SETTINGS, autosave: false })).toEqual({ autosave: false });
  });

  it('saves only the changes, so a new default reaches everyone who did not choose', () => {
    const data = fakeStorage();
    saveSettings({ ...DEFAULT_SETTINGS, exportFormat: 'svg' });
    expect(JSON.parse(data.get(SETTINGS_KEY)!)).toEqual({ exportFormat: 'svg' });
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, exportFormat: 'svg' });
  });

  it('does not carry the old default chart size over from the earlier storage key', () => {
    fakeStorage({ 'octavaplot:settings:v1': JSON.stringify({ autosave: false, exportFormat: 'svg', defaultChartWidthPx: 1280, defaultChartHeightPx: 960 }) });
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, autosave: false, exportFormat: 'svg' });
  });

  it('has the seed of the estimation plot: 2012; a value that is not a whole number from 1 to 2147483647 takes it', () => {
    expect(DEFAULT_SETTINGS.estimationSeed).toBe(2012);
    expect(sanitizeSettings({ estimationSeed: 77 }).estimationSeed).toBe(77);
    for (const bad of [0, -1, 1.5, 2147483648, '5', null]) expect(sanitizeSettings({ estimationSeed: bad }).estimationSeed).toBe(2012);
    expect(changedSettings({ ...DEFAULT_SETTINGS, estimationSeed: 5 })).toEqual({ estimationSeed: 5 });
  });
});

