import { useRef, useState, type KeyboardEvent } from 'react';
import { useDismiss } from '../../components/hooks';
import { useFieldAria } from './controls';

/** A choice, or a group of choices that opens at the side of its row; a group is divided into sections, each with an optional heading (in bold). */
export type CascadeEntry =
  | { kind: 'item'; value: string; label: string }
  | { kind: 'group'; label: string; sections: Array<{ heading?: string; items: Array<{ value: string; label: string }> }> };

/** A list of choices that has groups. The group opens to the left of its row, which is where there is room when the control stands at the right edge (the inspector). */
export function CascadeSelect({ current, entries, onPick, ariaLabel }: { current: string; entries: CascadeEntry[]; onPick: (value: string) => void; ariaLabel?: string }) {
  const aria = useFieldAria(ariaLabel);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const subPop = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  const [sub, setSub] = useState<{ index: number; top: number; left?: number; right?: number } | null>(null);
  const close = () => { setAt(null); setSub(null); };
  useDismiss(at !== null, [button, pop, subPop], close);

  const open = () => {
    const r = button.current?.getBoundingClientRect();
    if (r) setAt({ top: r.bottom + 2, right: window.innerWidth - r.right });
    setSub(null);
  };
  const pick = (value: string) => { close(); button.current?.focus(); onPick(value); };
  const openSub = (index: number, row: HTMLElement, focusFirst = false) => {
    const p = pop.current?.getBoundingClientRect();
    if (!p) return;
    // To the left of the list; at the other side when the window has no room there.
    const room = p.left >= 180;
    setSub({ index, top: row.getBoundingClientRect().top - 5, ...(room ? { right: window.innerWidth - p.left } : { left: p.right }) });
    if (focusFirst) requestAnimationFrame(() => subPop.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]')?.focus());
  };
  const items = (root: HTMLElement | null) => [...(root?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]') ?? [])];
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const inSub = subPop.current?.contains(target) ?? false;
    const list = items(inSub ? subPop.current : pop.current);
    const i = list.indexOf(target as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus();
    } else if (e.key === 'ArrowLeft' && !inSub && target.dataset.group !== undefined) {
      e.preventDefault();
      openSub(Number(target.dataset.group), target, true);
    } else if (e.key === 'ArrowRight' && inSub) {
      e.preventDefault();
      const row = pop.current?.querySelector<HTMLElement>(`[data-group="${sub?.index}"]`);
      setSub(null);
      row?.focus();
    }
  };
  const group = sub ? entries[sub.index] : undefined;
  return (
    <>
      <button ref={button} type="button" className="cascade-button" aria-haspopup="menu" aria-expanded={at !== null} {...aria} onClick={() => (at ? close() : open())}>
        <span className="cascade-current">{current}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {at && (
        <div ref={pop} className="menu-pop cascade-pop" role="menu" aria-label={aria['aria-label']} aria-labelledby={aria['aria-labelledby']} style={{ top: at.top, right: at.right }} onKeyDown={onKey}>
          {entries.map((e, k) =>
            e.kind === 'item' ? (
              <button key={e.value} type="button" role="menuitem" className="menu-item" onMouseEnter={() => setSub(null)} onClick={() => pick(e.value)}>
                <span className="menu-label">{e.label}</span>
              </button>
            ) : (
              <button
                key={e.label} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={sub?.index === k} data-group={k}
                className={`menu-item${sub?.index === k ? ' open' : ''}`}
                onMouseEnter={(ev) => openSub(k, ev.currentTarget)} onClick={(ev) => openSub(k, ev.currentTarget, true)}
              >
                <span aria-hidden="true">◂</span>
                <span className="menu-label">{e.label}</span>
              </button>
            ),
          )}
        </div>
      )}
      {at && group?.kind === 'group' && sub && (
        <div ref={subPop} className="menu-pop menu-sub cascade-sub" role="menu" aria-label={group.label} style={{ top: sub.top, left: sub.left, right: sub.right }} onKeyDown={onKey}>
          {group.sections.map((s, k) => (
            <div key={k} className="cascade-section" role="group" aria-label={s.heading}>
              {s.heading !== undefined && <div className="cascade-heading">{s.heading}</div>}
              {s.items.map((it) => (
                <button key={it.value} type="button" role="menuitem" className="menu-item cascade-test" onClick={() => pick(it.value)}>
                  <span className="menu-label">{it.label}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
