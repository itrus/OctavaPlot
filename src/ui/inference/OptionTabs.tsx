import { useState, type ReactNode } from 'react';

/**
 * The body of the Options window of an analysis in two tabs: the options that choose the test (`children`) and the less important ones
 * (`more`: what is shown, the digits, the seed of a bootstrap and so on), so that the first tab stays short.
 */
export function OptionTabs({ more, children }: { more: ReactNode; children: ReactNode }) {
  const [tab, setTab] = useState<'main' | 'more'>('main');
  const tabs = [['main', 'Test'], ['more', 'More']] as const;
  return (
    <>
      <div className="format-tabs" role="tablist" aria-label="Options">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" id={`option-tab-${id}`} aria-selected={tab === id} aria-controls="option-tab-panel" className={`format-tab${tab === id ? ' active' : ''}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      <div id="option-tab-panel" role="tabpanel" aria-labelledby={`option-tab-${tab}`}>
        {tab === 'main' ? children : more}
      </div>
    </>
  );
}
