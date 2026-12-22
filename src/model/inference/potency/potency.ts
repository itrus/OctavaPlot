import type { Id } from '../../types';

/**
 * The relative potency of dose-response curves (contract 50): one series is the reference, every other series is fitted together with it, sharing Bottom, Top and the Hill slope.
 * The reference is kept in the settings of the nonlinear regression (`potency`), chosen in Options; it is only meaningful for the dose-response curves, without weights or constraints.
 */
export interface PotencySetting {
  /** The ID of the series that is the reference. */
  reference: Id;
}

/** The setting as it is kept: a reference that is the ID of a series, or undefined. */
export const normalPotency = (p: unknown): PotencySetting | undefined =>
  typeof p === 'object' && p !== null && typeof (p as { reference?: unknown }).reference === 'string' && (p as { reference: string }).reference !== '' ? { reference: (p as { reference: string }).reference } : undefined;

/** The reference to send for a table: only when it is still one of the series and there is another series to compare with. */
export const potencyFor = (p: PotencySetting | undefined, seriesIds: readonly Id[]): PotencySetting | undefined =>
  p !== undefined && seriesIds.includes(p.reference) && seriesIds.length >= 2 ? p : undefined;
