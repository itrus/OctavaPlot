import { typedNumber } from '../../../util/typedNumber';

/**
 * The quantile regression of a straight line (contract 54): the line fitted at chosen quantiles (quantreg::rq) beside the least-squares fit. The quantiles are kept in the settings of
 * the linear regression (`quantiles`, as fractions above 0 and below 1) and typed in Options as percentiles (10 50 90); only for a straight line with Y as it is and no weights.
 */
const MAX_QUANTILES = 9;

/** The quantiles as they are kept: 1 to MAX_QUANTILES numbers above 0 and below 1, sorted and without repeats; undefined when there are none or anything else. */
export function normalQuantiles(values: unknown): number[] | undefined {
  if (!Array.isArray(values) || !values.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1)) return undefined;
  const sorted = [...new Set(values as number[])].sort((a, b) => a - b);
  return sorted.length >= 1 && sorted.length <= MAX_QUANTILES ? sorted : undefined;
}

/** Percentiles typed in Options (numbers above 0 and below 100, separated by spaces, commas or semicolons): the quantiles, or the reason the text cannot be used. */
export function parseQuantilesText(text: string): { values: number[]; error?: undefined } | { values?: undefined; error: string } {
  const tokens = text.split(/[\s;]+/).map((t) => t.replace(/,+$/, '')).filter((t) => t !== '');
  const out: number[] = [];
  for (const token of tokens) {
    const v = typedNumber(token);
    if (v === null) return { error: `"${token}" is not a number.` };
    if (!(v > 0 && v < 100)) return { error: `${token} is not a percentile: it must be above 0 and below 100.` };
    out.push(Number((v / 100).toPrecision(12)));
  }
  const kept = [...new Set(out)];
  if (kept.length > MAX_QUANTILES) return { error: `At most ${MAX_QUANTILES} percentiles.` };
  return { values: kept.sort((a, b) => a - b) };
}

/** The quantiles as percentiles again, one to a line. */
export const quantilesToText = (values: readonly number[] | undefined): string => (values ?? []).map((q) => String(Number((q * 100).toPrecision(12)))).join('\n');

/** A quantile in words: "10th percentile", "50th percentile (median)". */
export function percentileLabel(tau: number): string {
  const p = Number((tau * 100).toPrecision(12));
  const last = Math.abs(p) % 100;
  const suffix = last >= 11 && last <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[Math.floor(Math.abs(p)) % 10] ?? 'th';
  const whole = Number.isInteger(p);
  return `${p}${whole ? suffix : ''} percentile${p === 50 ? ' (median)' : ''}`;
}
