import { useId, useState, type CSSProperties, type FocusEvent, type MouseEvent } from 'react';

/** The width of a note, and the room under a button that is enough for the longest one. */
const NOTE_WIDTH = 300;
const NOTE_ROOM = 200;

/**
 * A note that floats beside a button while the pointer or the focus is on it, for the description that would crowd the button.
 * It is placed on the window (a dialog's scroll area would cut it off): under the button, or over it when there is no room under.
 * `noteProps(key, text)` goes on each button; `note` is drawn once, anywhere inside the dialog.
 */
export function useFloatingNote() {
  const id = useId();
  const [shown, setShown] = useState<{ key: string; text: string; style: CSSProperties } | null>(null);
  const hide = () => setShown(null);
  const noteProps = (key: string, text: string) => {
    const show = (e: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) => {
      const r = e.currentTarget.getBoundingClientRect();
      const left = Math.max(8, Math.min(r.left + r.width / 2 - NOTE_WIDTH / 2, window.innerWidth - NOTE_WIDTH - 8));
      const under = window.innerHeight - r.bottom > NOTE_ROOM || r.top < window.innerHeight - r.bottom;
      setShown({ key, text, style: { left, width: NOTE_WIDTH, ...(under ? { top: r.bottom + 6 } : { bottom: window.innerHeight - r.top + 6 }) } });
    };
    return { 'aria-describedby': shown?.key === key ? id : undefined, onMouseEnter: show, onMouseLeave: hide, onFocus: show, onBlur: hide };
  };
  const note = shown && <div id={id} className="floating-note" role="tooltip" style={shown.style}>{shown.text}</div>;
  return { noteProps, note };
}
