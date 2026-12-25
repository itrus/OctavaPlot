import { nonlinearParameters } from '../../../model/inference/nonlinear/nonlinear';
import type { NonlinearModel, NonlinearTest, NonlinearXScale, ParameterConstraint } from '../../../model/types';

/** How a parameter is held: free, at a value, on one side of a value (the value included), or between two. */
type ConstraintMode = 'free' | 'fixed' | 'ge' | 'le' | 'between';
const MODES: ReadonlyArray<readonly [ConstraintMode, string]> = [['free', 'Free'], ['fixed', 'Fixed at'], ['ge', 'At least (≥)'], ['le', 'At most (≤)'], ['between', 'Between']];
const HAS_LOWER: ReadonlySet<ConstraintMode> = new Set(['ge', 'between']);
const HAS_UPPER: ReadonlySet<ConstraintMode> = new Set(['le', 'between']);
/** What is typed for one parameter in the Options window. */
export interface ConstraintRow { mode: ConstraintMode; fixed: string; lower: string; upper: string }
export type ConstraintRows = Record<string, ConstraintRow>;

const EMPTY: ConstraintRow = { mode: 'free', fixed: '', lower: '', upper: '' };

/** A typed number: undefined when empty, null when it is not a number. */
function typed(text: string): number | undefined | null {
  const t = text.trim();
  if (t === '') return undefined;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** The rows of the window from stored constraints. */
export function rowsOf(constraints: NonlinearTest['constraints']): ConstraintRows {
  const rows: ConstraintRows = {};
  for (const [key, c] of Object.entries(constraints ?? {})) {
    const mode: ConstraintMode = c.fixed !== undefined ? 'fixed' : c.lower !== undefined && c.upper !== undefined ? 'between' : c.lower !== undefined ? 'ge' : 'le';
    rows[key] = { mode, fixed: c.fixed === undefined ? '' : String(c.fixed), lower: c.lower === undefined ? '' : String(c.lower), upper: c.upper === undefined ? '' : String(c.upper) };
  }
  return rows;
}

/** The constraints typed (for the parameters in `keys` only), or null when a number cannot be read. */
export function constraintsOf(rows: ConstraintRows, keys: string[]): Record<string, ParameterConstraint> | undefined | null {
  const out: Record<string, ParameterConstraint> = {};
  for (const key of keys) {
    const r = rows[key] ?? EMPTY;
    if (r.mode === 'free') continue;
    if (r.mode === 'fixed') {
      const v = typed(r.fixed);
      if (v === null || v === undefined) return null;
      out[key] = { fixed: v };
    } else {
      const lo = HAS_LOWER.has(r.mode) ? typed(r.lower) : undefined;
      const up = HAS_UPPER.has(r.mode) ? typed(r.upper) : undefined;
      if (lo === null || up === null) return null;
      if (lo !== undefined || up !== undefined) out[key] = { ...(lo !== undefined ? { lower: lo } : {}), ...(up !== undefined ? { upper: up } : {}) };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** A box for a number in a cell of the table, with the message under it when it is not a number. */
function NumberCell({ name, text, onChange }: { name: string; text: string; onChange: (text: string) => void }) {
  const bad = typed(text) === null;
  return (
    <>
      <input type="text" inputMode="decimal" className="test-value" aria-label={name} value={text} onChange={(e) => onChange(e.target.value)} aria-invalid={bad} />
      {bad && <div className="field-error">This must be a number.</div>}
    </>
  );
}

/** The parameters of the curve in a table, a row each: how it is held, and the value or values of that (nls with the port algorithm). */
export function ParameterConstraints({ model, xScale, rows, onChange }: {
  model: NonlinearModel;
  xScale: NonlinearXScale;
  rows: ConstraintRows;
  onChange: (rows: ConstraintRows) => void;
}) {
  const set = (key: string, patch: Partial<ConstraintRow>) => onChange({ ...rows, [key]: { ...(rows[key] ?? EMPTY), ...patch } });
  return (
    <table className="constraint-table">
      <thead><tr><th>Parameter</th><th>Constraint</th><th>Value</th><th>and at most</th></tr></thead>
      <tbody>
        {nonlinearParameters(model, xScale).map(({ key, name }) => {
          const r = rows[key] ?? EMPTY;
          return (
            <tr key={key}>
              <th scope="row">{name}</th>
              <td>
                <select value={r.mode} aria-label={`Constraint on ${name}`} onChange={(e) => set(key, { mode: e.target.value as ConstraintMode })}>
                  {MODES.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
                </select>
              </td>
              <td>
                {r.mode === 'fixed' && <NumberCell name={`Fixed value of ${name}`} text={r.fixed} onChange={(fixed) => set(key, { fixed })} />}
                {HAS_LOWER.has(r.mode) && <NumberCell name={`Lower bound of ${name}`} text={r.lower} onChange={(lower) => set(key, { lower })} />}
                {r.mode === 'le' && <NumberCell name={`Upper bound of ${name}`} text={r.upper} onChange={(upper) => set(key, { upper })} />}
              </td>
              <td>{r.mode === 'between' && <NumberCell name={`Upper bound of ${name}`} text={r.upper} onChange={(upper) => set(key, { upper })} />}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
