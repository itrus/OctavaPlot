/**
 * The own quantities of a nonlinear fit (contract 81, plan item 2.1): formulas in the parameters of the curve (a ratio, a difference, an X read off the curve) kept in the settings of the nonlinear
 * regression (`quantities`) and typed in Options, one per line as `name = formula`. R gives each a standard error and an interval by the delta method.
 */
export interface QuantitySetting {
  name: string;
  formula: string;
}

const QUANTITIES_MAX = 5;
const NAME_MAX = 60;
const FORMULA_MAX = 200;
/** What a formula may be made of: names, numbers, the signs of arithmetic, brackets and commas (R checks the functions and the names against the curve). */
const FORMULA_CHARS = /^[A-Za-z0-9_.+\-*/^() ]+$/;

const one = (q: unknown): QuantitySetting | undefined => {
  if (typeof q !== 'object' || q === null) return undefined;
  const { name, formula } = q as { name?: unknown; formula?: unknown };
  if (typeof name !== 'string' || typeof formula !== 'string') return undefined;
  const n = name.trim(), f = formula.trim();
  return n !== '' && n.length <= NAME_MAX && f !== '' && f.length <= FORMULA_MAX && FORMULA_CHARS.test(f) ? { name: n, formula: f } : undefined;
};

/** The setting as it is kept: 1 to 5 quantities with a name and a formula, or undefined (all or nothing, so that a file with one bad entry does not run something else). */
export function normalQuantities(v: unknown): QuantitySetting[] | undefined {
  if (!Array.isArray(v) || v.length < 1 || v.length > QUANTITIES_MAX) return undefined;
  const list = v.map(one);
  return list.every((q): q is QuantitySetting => q !== undefined) ? list : undefined;
}

/** The quantities typed in Options: one `name = formula` per line, empty lines left out. */
export function parseQuantitiesText(text: string): { values?: QuantitySetting[]; error?: string } {
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l !== '');
  if (lines.length === 0) return {};
  if (lines.length > QUANTITIES_MAX) return { error: `At most ${QUANTITIES_MAX} quantities.` };
  const list: QuantitySetting[] = [];
  for (const [i, line] of lines.entries()) {
    const at = line.indexOf('=');
    const q = at < 1 ? undefined : one({ name: line.slice(0, at), formula: line.slice(at + 1) });
    if (!q) return { error: `Line ${i + 1}: write name = formula (a formula of the parameters, numbers, + - * / ^, brackets, exp, log, log10, log2, sqrt, abs).` };
    list.push(q);
  }
  return { values: list };
}

export const quantitiesToText = (q: readonly QuantitySetting[] | undefined): string => (q ?? []).map((x) => `${x.name} = ${x.formula}`).join('\n');
