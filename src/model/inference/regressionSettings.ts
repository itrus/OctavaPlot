import type { RegressionTest } from '../types';

/**
 * The settings of the smooth trend of a linear regression (contract 70): the method (a penalised regression spline of mgcv, or loess), the basis dimension k of the
 * spline and the span of loess. Only what differs from the default is kept, so that a project written before contract 70 reads the same.
 */
export const SMOOTH_K_DEFAULT = 10;
const SMOOTH_K_MIN = 4;
const SMOOTH_K_MAX = 50;
export const SMOOTH_SPAN_DEFAULT = 0.75;
const SMOOTH_SPAN_MIN = 0.1;

export const normalSmoothK = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= SMOOTH_K_MIN && v <= SMOOTH_K_MAX ? v : undefined);
export const normalSmoothSpan = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= SMOOTH_SPAN_MIN && v <= 1 ? v : undefined);

/** The smooth settings that are not the default, for a smooth trend that is asked for. */
export function smoothSettings(test: Pick<RegressionTest, 'smooth' | 'smoothMethod' | 'smoothK' | 'smoothSpan'>): Pick<RegressionTest, 'smoothMethod' | 'smoothK' | 'smoothSpan'> {
  if (test.smooth !== true) return {};
  if (test.smoothMethod === 'loess') {
    const span = normalSmoothSpan(test.smoothSpan);
    return { smoothMethod: 'loess', ...(span !== undefined && span !== SMOOTH_SPAN_DEFAULT ? { smoothSpan: span } : {}) };
  }
  const k = normalSmoothK(test.smoothK);
  return k !== undefined && k !== SMOOTH_K_DEFAULT ? { smoothK: k } : {};
}

/** What was typed for k or the span: the value, or why it cannot be used. */
export function parseSmoothText(text: string, kind: 'k' | 'span'): { value?: number; error?: string } {
  const t = text.trim();
  if (t === '') return { error: kind === 'k' ? 'Type a whole number from 4 to 50.' : 'Type a span from 0.1 to 1.' };
  const v = Number(t);
  if (kind === 'k') return normalSmoothK(v) !== undefined ? { value: v } : { error: `k must be a whole number from ${SMOOTH_K_MIN} to ${SMOOTH_K_MAX}.` };
  return normalSmoothSpan(v) !== undefined ? { value: v } : { error: 'The span must be from 0.1 to 1.' };
}

/**
 * The settings of the segmented regression beyond the default search (contract 71): a breakpoint given at an X instead of searched, and a jump (a step) at the breakpoint.
 * Only what is set is kept, so that a project written before contract 71 reads the same.
 */
export const normalSegmentedAt = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function segmentedSettings(test: Pick<RegressionTest, 'segmented' | 'segmentedAt' | 'segmentedJump'>): Pick<RegressionTest, 'segmentedAt' | 'segmentedJump'> {
  if (test.segmented !== true) return {};
  const at = normalSegmentedAt(test.segmentedAt);
  return { ...(at !== undefined ? { segmentedAt: at } : {}), ...(test.segmentedJump === true ? { segmentedJump: true as const } : {}) };
}

/** What was typed for the breakpoint: empty means searched; otherwise the number, or why it cannot be used. */
export function parseSegmentedAt(text: string): { value?: number; error?: string } {
  const t = text.trim();
  if (t === '') return {};
  const v = Number(t);
  return Number.isFinite(v) ? { value: v } : { error: 'Type a number for the breakpoint, or leave it empty to search for it.' };
}
