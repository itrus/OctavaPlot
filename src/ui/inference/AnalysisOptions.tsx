import { useState, type ReactNode } from 'react';
import { Modal } from '../dialogs/DialogShell';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';

/** A further tab of an Options window, between the first and More: a group of options that go together (the analyses added to the fit, say). */
export interface OptionTab {
  id: string;
  label: string;
  content: ReactNode;
}

/**
 * The Options window of an analysis: what the table is read as (`about`), the options that choose the test (`children`) on the first tab (named
 * `mainLabel`, "Test" when not given), then any `tabs` of options that go together, and last the tiny ones (`more`: the confidence level, the seed, the
 * number of resamples) above the display options (with the Shapiro-Wilk checkboxes when `shapiro`). Run calls `onRun`; it is disabled, and Enter does
 * nothing, while `ready` is false (a field typed wrong).
 */
export function AnalysisOptionsDialog({ title, about, ready = true, onRun, onClose, display, onDisplay, shapiro = false, wide, mainLabel = 'Test', tabs = [], more, children }: {
  title: string;
  about: ReactNode;
  ready?: boolean;
  onRun: () => void;
  onClose: () => void;
  display: DisplayChoice;
  onDisplay: (next: DisplayChoice) => void;
  shapiro?: boolean;
  /** A wider window, for many buttons side by side. */
  wide?: boolean;
  mainLabel?: string;
  tabs?: ReadonlyArray<OptionTab>;
  more?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Modal wide={wide} title={title} confirmLabel="Run" onConfirm={onRun} onClose={onClose} confirmDisabled={!ready}>
      <p className="muted">{about}</p>
      <OptionTabs
        tabs={[
          { id: 'main', label: mainLabel, content: children },
          ...tabs,
          { id: 'more', label: 'More', content: (
            <div className="test-options">
              {more}
              <DisplayOptions value={display} onChange={onDisplay} shapiro={shapiro} />
            </div>
          ) },
        ]}
      />
    </Modal>
  );
}

/** The body of the Options window of an analysis in tabs, so that the first one stays short. */
function OptionTabs({ tabs }: { tabs: ReadonlyArray<OptionTab> }) {
  const [tab, setTab] = useState(tabs[0].id);
  const shown = tabs.find((t) => t.id === tab) ?? tabs[0];
  return (
    <>
      <div className="format-tabs" role="tablist" aria-label="Options">
        {tabs.map(({ id, label }) => (
          <button key={id} type="button" role="tab" id={`option-tab-${id}`} aria-selected={shown.id === id} aria-controls="option-tab-panel" className={`format-tab${shown.id === id ? ' active' : ''}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div id="option-tab-panel" role="tabpanel" aria-labelledby={`option-tab-${shown.id}`}>
        {shown.content}
      </div>
    </>
  );
}

/** The [value, text] pairs of a drop-down from a table of choices, each a text or an object with its label, in the table's order. */
export function labelsOf<T extends string>(info: Record<T, string | { label: string }>): Array<[T, string]> {
  return (Object.keys(info) as T[]).map((k) => {
    const v = info[k];
    return [k, typeof v === 'string' ? v : v.label];
  });
}

/** A drop-down with its label, as an Options window has it; `name` is what a screen reader calls it (the label when not given). */
export function ChoiceSelect<T extends string>({ label, name = label, value, options, onChange, disabled }: {
  label: string;
  name?: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <label className="choice-label">
      <span>{label}</span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)} aria-label={name}>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
}

/** A number typed in a box, with its label, and the message when it is not valid (`error` null: it is). */
export function TypedField({ label, name, text, onChange, error, inputMode = 'decimal' }: {
  label: string;
  name: string;
  text: string;
  onChange: (text: string) => void;
  error: string | null;
  inputMode?: 'decimal' | 'numeric';
}) {
  return (
    <>
      <label className="choice-label">
        <span>{label}</span>
        <input type="text" inputMode={inputMode} className="test-value" aria-label={name} value={text} onChange={(e) => onChange(e.target.value)} aria-invalid={error !== null} />
      </label>
      {error !== null && <div className="field-error">{error}</div>}
    </>
  );
}

/** A checkbox with the text after it, as an Options window has it. */
export function CheckChoice({ checked, onChange, disabled, children }: { checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; children: ReactNode }) {
  return (
    <label className="choice-label">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> {children}
    </label>
  );
}
