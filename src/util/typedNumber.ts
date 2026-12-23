/** A number as typed in an options window: a comma is read as a decimal point; null when the text is empty or not a finite number. */
export const typedNumber = (text: string): number | null => {
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
};

/** A number as typed that `suits` (for example above 0): null when it is empty, not a number, or does not suit. */
export const typedWhere = (text: string, suits: (v: number) => boolean): number | null => {
  const v = typedNumber(text);
  return v !== null && suits(v) ? v : null;
};

/** Like `typedWhere`, but empty text is allowed and gives undefined (the setting is left to R's default or to the automatic choice). */
export const typedOptional = (text: string, suits: (v: number) => boolean): number | undefined | null => (text.trim() === '' ? undefined : typedWhere(text, suits));

/** The numbers of a list typed in an options window, separated by spaces, semicolons or line breaks (a trailing comma is dropped): the numbers (none for an empty text), or the first word that is not one. */
export function typedNumberList(text: string): { values: number[]; error?: undefined } | { values?: undefined; error: string } {
  const values: number[] = [];
  for (const token of text.split(/[\s;]+/).map((t) => t.replace(/,+$/, '')).filter((t) => t !== '')) {
    const v = typedNumber(token);
    if (v === null) return { error: `"${token}" is not a number.` };
    values.push(v);
  }
  return { values };
}
