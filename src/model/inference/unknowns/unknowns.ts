import { typedNumber } from '../../../util/typedNumber';

/**
 * The unknowns of a standard curve (contract 49): the measured Y values whose X is read off the fitted curve. They are kept in the settings of the linear and the nonlinear
 * regression (`unknowns`) and typed in Options, as numbers separated by spaces, semicolons or line breaks.
 */

export const MAX_UNKNOWNS = 1000;

/** The values as they are kept: finite numbers, 1 to MAX_UNKNOWNS of them; undefined when there are none or anything else. */
export function normalUnknowns(values: unknown): number[] | undefined {
  if (!Array.isArray(values) || values.length < 1 || values.length > MAX_UNKNOWNS || !values.every((v) => typeof v === 'number' && Number.isFinite(v))) return undefined;
  return [...values] as number[];
}

/** The numbers typed in Options: `values` (empty for an empty text), or the reason the text cannot be used. */
export function parseUnknownsText(text: string): { values: number[]; error?: undefined } | { values?: undefined; error: string } {
  const tokens = text.split(/[\s;]+/).map((t) => t.replace(/,+$/, '')).filter((t) => t !== '');
  const values: number[] = [];
  for (const token of tokens) {
    const v = typedNumber(token);
    if (v === null) return { error: `"${token}" is not a number.` };
    values.push(v);
  }
  if (values.length > MAX_UNKNOWNS) return { error: `At most ${MAX_UNKNOWNS} values.` };
  return { values };
}

/** The values as typed again, one to a line. */
export const unknownsToText = (values: readonly number[] | undefined): string => (values ?? []).map(String).join('\n');
