import { type ChartStart, CHART_PX_MAX, CHART_PX_MIN, DEFAULT_CHART_HEIGHT_PX, DEFAULT_CHART_WIDTH_PX } from '../model/defaults';
import type { DecimalSeparator, StarsConvention } from '../model/types';
import { isPrecision, PRECISION_DEFAULT } from '../model/inference/report';
import { isStarsConvention } from '../model/inference/display';
import { ESTIMATION_SEED_DEFAULT, isSeed } from '../model/inference/estimation/estimationReply';

export type ExportFormat = 'png' | 'svg' | 'pdf';

/** Resolutions offered for a PNG (a graph, a layout page, a batch); 96 dpi is the size of a graph on screen. */
export const EXPORT_DPI_CHOICES = [300, 600, 1200] as const;
export type ExportDpi = (typeof EXPORT_DPI_CHOICES)[number];

/** Application preferences. Kept apart from the project: they follow the browser, not the file. */
export interface Settings {
  autosave: boolean;
  /** Open the About window when the app starts ("Don't show at start" clears it). */
  aboutAtStart: boolean;
  /** Add the date and time (yymmdd_HHMM) to the names of exported files. */
  timestampExports: boolean;
  /** New projects, and the New Data Table dialog, start with sample data (off: blank tables). */
  newProjectSample: boolean;
  exportFormat: ExportFormat;
  /** Resolution of the PNG of a layout page, in dots per inch. Set in Settings (300 by default) and in the export dialog of a layout. */
  exportDpi: ExportDpi;
  /** How numbers typed, pasted or imported into tables are read (see DecimalSeparator). */
  decimalSeparator: DecimalSeparator;
  /** Size of newly created charts, in CSS pixels. */
  defaultChartWidthPx: number;
  defaultChartHeightPx: number;
  /** The page background of newly created charts: white, or none (transparent in an SVG or PNG). */
  newGraphBackground: 'white' | 'transparent';
  /** The asterisks of the P values of an analysis calculated by R, as a new analysis starts with them. Each analysis can choose its own in its Options. */
  statsStars: StarsConvention;
  /** The significant digits of the numbers of an analysis calculated by R, as a new analysis starts with them. Each analysis can choose its own in its Options. */
  statsPrecision: number;
  /** The random seed of the bootstrap of the estimation plot (a whole number from 1 to 2147483647). The same data and seed always give the same interval. */
  estimationSeed: number;
}

export const DEFAULT_SETTINGS: Settings = {
  autosave: true,
  aboutAtStart: true,
  timestampExports: true,
  newProjectSample: true,
  exportFormat: 'png',
  exportDpi: 300,
  decimalSeparator: 'auto',
  defaultChartWidthPx: DEFAULT_CHART_WIDTH_PX,
  defaultChartHeightPx: DEFAULT_CHART_HEIGHT_PX,
  newGraphBackground: 'white',
  statsStars: 'three',
  statsPrecision: PRECISION_DEFAULT,
  estimationSeed: ESTIMATION_SEED_DEFAULT,
};

/** What a new graph starts with, from the settings: its size and its page background. */
export const newChartStart = (s: Settings): ChartStart => ({ widthPx: s.defaultChartWidthPx, heightPx: s.defaultChartHeightPx, pageColor: s.newGraphBackground === 'transparent' ? null : '#ffffff' });

/**
 * Only the settings the user changed are stored (v2). A setting never touched follows the defaults in the code, so a
 * new default reaches everyone who did not choose otherwise. The v1 key held every setting, defaults included, so
 * its values for the default chart size cannot be told from choices and are not carried over.
 */
export const SETTINGS_KEY = 'octavaplot:settings:v2';
const LEGACY_SETTINGS_KEY = 'octavaplot:settings:v1';

const px = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(CHART_PX_MAX, Math.max(CHART_PX_MIN, Math.round(v))) : fallback;

/** Merge stored or partial values over the defaults, dropping anything out of range. */
export function sanitizeSettings(raw: unknown): Settings {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_SETTINGS;
  return {
    autosave: typeof r.autosave === 'boolean' ? r.autosave : d.autosave,
    aboutAtStart: typeof r.aboutAtStart === 'boolean' ? r.aboutAtStart : d.aboutAtStart,
    timestampExports: typeof r.timestampExports === 'boolean' ? r.timestampExports : d.timestampExports,
    // Stored before the setting was turned round (newProjectEmpty): the opposite.
    newProjectSample: typeof r.newProjectSample === 'boolean' ? r.newProjectSample : typeof r.newProjectEmpty === 'boolean' ? !r.newProjectEmpty : d.newProjectSample,
    exportFormat: r.exportFormat === 'svg' || r.exportFormat === 'png' || r.exportFormat === 'pdf' ? r.exportFormat : d.exportFormat,
    exportDpi: EXPORT_DPI_CHOICES.find((v) => v === r.exportDpi) ?? d.exportDpi,
    decimalSeparator: r.decimalSeparator === 'point' || r.decimalSeparator === 'comma' ? r.decimalSeparator : d.decimalSeparator,
    defaultChartWidthPx: px(r.defaultChartWidthPx, d.defaultChartWidthPx),
    defaultChartHeightPx: px(r.defaultChartHeightPx, d.defaultChartHeightPx),
    statsStars: isStarsConvention(r.statsStars) ? r.statsStars : d.statsStars,
    statsPrecision: isPrecision(r.statsPrecision) ? r.statsPrecision : d.statsPrecision,
    estimationSeed: isSeed(r.estimationSeed) ? r.estimationSeed : d.estimationSeed,
    newGraphBackground: r.newGraphBackground === 'transparent' || r.newGraphBackground === 'white' ? r.newGraphBackground : d.newGraphBackground,
  };
}

/** The settings that differ from the defaults. */
export function changedSettings(settings: Settings): Partial<Settings> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>) {
    if (settings[key] !== DEFAULT_SETTINGS[key]) out[key] = settings[key];
  }
  return out as Partial<Settings>;
}

export function loadSettings(): Settings {
  try {
    const stored = localStorage.getItem(SETTINGS_KEY);
    if (stored) return sanitizeSettings(JSON.parse(stored));
    const old = localStorage.getItem(LEGACY_SETTINGS_KEY);
    if (!old) return DEFAULT_SETTINGS;
    // Carry over the v1 preferences, but not its default chart size (see above).
    const { defaultChartWidthPx: _w, defaultChartHeightPx: _h, ...kept } = JSON.parse(old) as Record<string, unknown>;
    return sanitizeSettings(kept);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(changedSettings(settings)));
  } catch {
    // Storage unavailable: the settings last for this session only.
  }
}
