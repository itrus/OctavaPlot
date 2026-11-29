import { useRoving } from '../inspector/common/roving';

/** The tests to choose from, as cards of a radio group: the name and what the test is about. */
export function ProcedurePicker<P extends string>({ info, value, onChange }: { info: Record<P, { label: string; about: string }>; value: P; onChange: (next: P) => void }) {
  const procedures = Object.keys(info) as P[];
  const roving = useRoving(procedures.map(() => true), procedures.indexOf(value), (i) => onChange(procedures[i]), 'both');
  return (
    <div className="choice-grid choice-list" role="radiogroup" aria-label="Test" {...roving.groupProps}>
      {procedures.map((p, i) => (
        <button key={p} className={`choice-card${value === p ? ' selected' : ''}`} role="radio" aria-checked={value === p} {...roving.itemProps(i)} onClick={() => onChange(p)}>
          <strong>{info[p].label}</strong>
          <span className="muted">{info[p].about}.</span>
        </button>
      ))}
    </div>
  );
}
