import type { ReactNode } from 'react';
import { useFloatingNote } from '../components/floatingNote';
import { useRoving } from '../inspector/common/roving';

/** The tests to choose from, as buttons of a radio group with their names (and `extra` under a name); what a test is about floats beside its button. */
export function ProcedurePicker<P extends string>({ info, value, onChange, extra, fourAcross, label = 'Test' }: { info: Record<P, { label: string; about: string }>; value: P; onChange: (next: P) => void; extra?: (procedure: P) => ReactNode; fourAcross?: boolean; label?: string }) {
  const procedures = Object.keys(info) as P[];
  const roving = useRoving(procedures.map(() => true), procedures.indexOf(value), (i) => onChange(procedures[i]), 'both');
  const { noteProps, note } = useFloatingNote();
  return (
    <>
      <div className={`choice-grid procedure-grid${fourAcross ? ' four-across' : ''}`} role="radiogroup" aria-label={label} {...roving.groupProps}>
        {procedures.map((p, i) => (
          <button key={p} className={`choice-card procedure-tile${value === p ? ' selected' : ''}`} role="radio" aria-checked={value === p} {...roving.itemProps(i)} onClick={() => onChange(p)} {...noteProps(p, `${info[p].about}.`)}>
            <strong>{info[p].label}</strong>
            {extra?.(p)}
          </button>
        ))}
      </div>
      {note}
    </>
  );
}
