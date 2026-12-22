import { parseUnknownsText } from '../../../model/inference/unknowns/unknowns';

/**
 * The unknowns of a standard curve, typed in Options: measured Y values, one to a line or separated by spaces; empty for none. `blocked` says why they cannot be read off this
 * model (and the text is kept but unused).
 */
export function UnknownsField({ text, onChange, blocked, label = 'Unknowns: measured Y values to read off the curve (optional)', name = 'Unknowns', help, error }: { text: string; onChange: (text: string) => void; blocked?: string; label?: string; name?: string; help?: string; error?: string }) {
  const problem = error ?? parseUnknownsText(text).error;
  return (
    <>
      <label className="choice-label">
        <span>{label}</span>
        <textarea className="test-value" aria-label={name} rows={3} value={text} onChange={(e) => onChange(e.target.value)} disabled={blocked !== undefined} aria-invalid={problem !== undefined} />
      </label>
      {problem !== undefined && blocked === undefined && <div className="field-error">{problem}</div>}
      <p className="muted small">
        {blocked ?? help ?? 'The X each Y gives on the fitted curve (the standards), with an interval. A Y outside the range of the curve over the standards is marked below or above, not extrapolated.'}
      </p>
    </>
  );
}
