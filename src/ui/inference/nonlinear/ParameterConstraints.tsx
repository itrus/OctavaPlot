import { nonlinearParameters } from '../../../model/inference/nonlinear/nonlinear';
import type { NonlinearModel, NonlinearTest, NonlinearXScale, ParameterConstraint } from '../../../model/types';
import { ChoiceSelect, TypedField } from '../AnalysisOptions';

type ConstraintMode = 'free' | 'fixed' | 'bounded';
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
    rows[key] = c.fixed !== undefined
      ? { mode: 'fixed', fixed: String(c.fixed), lower: '', upper: '' }
      : { mode: 'bounded', fixed: '', lower: c.lower === undefined ? '' : String(c.lower), upper: c.upper === undefined ? '' : String(c.upper) };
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
      const lo = typed(r.lower);
      const up = typed(r.upper);
      if (lo === null || up === null) return null;
      if (lo !== undefined || up !== undefined) out[key] = { ...(lo !== undefined ? { lower: lo } : {}), ...(up !== undefined ? { upper: up } : {}) };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Each parameter of the curve: free, fixed at a value, or kept between bounds (nls with the port algorithm). */
export function ParameterConstraints({ model, xScale, rows, onChange }: {
  model: NonlinearModel;
  xScale: NonlinearXScale;
  rows: ConstraintRows;
  onChange: (rows: ConstraintRows) => void;
}) {
  const set = (key: string, patch: Partial<ConstraintRow>) => onChange({ ...rows, [key]: { ...(rows[key] ?? EMPTY), ...patch } });
  const bad = (text: string) => (typed(text) === null ? 'This must be a number.' : null);
  return (
    <>
      {nonlinearParameters(model, xScale).map(({ key, name }) => {
        const r = rows[key] ?? EMPTY;
        return (
          <div key={key} className="constraint-row">
            <ChoiceSelect
              label={name} name={`Constraint on ${name}`} value={r.mode} onChange={(mode) => set(key, { mode })}
              options={[['free', 'Free'], ['fixed', 'Fixed at'], ['bounded', 'Between bounds']]}
            />
            {r.mode === 'fixed' && <TypedField label="Value" name={`Fixed value of ${name}`} text={r.fixed} onChange={(fixed) => set(key, { fixed })} error={r.fixed.trim() === '' ? null : bad(r.fixed)} />}
            {r.mode === 'bounded' && (
              <>
                <TypedField label="Lower (empty = none)" name={`Lower bound of ${name}`} text={r.lower} onChange={(lower) => set(key, { lower })} error={bad(r.lower)} />
                <TypedField label="Upper (empty = none)" name={`Upper bound of ${name}`} text={r.upper} onChange={(upper) => set(key, { upper })} error={bad(r.upper)} />
              </>
            )}
          </div>
        );
      })}
    </>
  );
}
