import type { Interpretation, Rich } from '../../model/inference/methods';
import { OptionsIcon } from '../components/icons';
import { useRoving } from '../inspector/common/roving';

const TABS = [
  { id: 'results', label: 'Results' },
  { id: 'plot', label: 'Estimation plot' },
  { id: 'risk', label: 'Number at risk' },
  { id: 'interpretation', label: 'Interpretation' },
  { id: 'input', label: 'R input' },
  { id: 'output', label: 'R output' },
] as const;
export type ResultTab = (typeof TABS)[number]['id'];

const COPY_TITLE: Record<ResultTab, string> = {
  results: 'Copy the selected cells, or all the results, as tab-separated text',
  plot: 'Copy the plot as SVG text',
  risk: 'Copy the number-at-risk table as tab-separated text',
  interpretation: 'Copy the results, the methods and the references as text',
  input: 'Copy the R script',
  output: 'Copy what R printed',
};

/**
 * The top of an analysis calculated by R: its tabs (the table of numbers, the interpretation, the R script, what R printed),
 * with Options… in front of them and Copy after them, which copies what the tab chosen shows. The panel of the tab chosen is
 * drawn by the view, under it.
 */
export function ResultTabBar({ tab, onTab, onOptions, onCopy, canCopy, onRecalculate, onGraph, hasPlot = false, hasRisk = false }: { hasPlot?: boolean; hasRisk?: boolean; tab: ResultTab; onTab: (tab: ResultTab) => void; onOptions?: () => void; onCopy: () => void; canCopy: boolean; onRecalculate?: () => void; onGraph?: () => void }) {
  // The Estimation plot tab comes right after Results, for the tests that have one.
  const tabs = TABS.filter((t) => (t.id !== 'plot' || hasPlot) && (t.id !== 'risk' || hasRisk));
  const roving = useRoving(tabs.map(() => true), tabs.findIndex((t) => t.id === tab), (i) => onTab(tabs[i].id));
  return (
    <div className="result-bar">
      {onOptions && (
        <button className="icon-text result-options" onClick={onOptions} title="The options of this analysis (it runs again with them)">
          <OptionsIcon /> Options…
        </button>
      )}
      {onRecalculate && (
        <button className="result-recalculate" onClick={onRecalculate} title="Ask R again with the same data and options and keep the new result in the file. A result is otherwise calculated once and kept as it is.">
          Recalculate
        </button>
      )}
      {onGraph && (
        <button className="result-graph" onClick={onGraph} title="Make a graph of the table with the points and the fitted line or curve, with its confidence band (the same as Analyze → Make graph from regression). To draw it on a graph you have already, choose it on that graph's Analysis page, under Fitted line or curve.">
          Draw on a graph
        </button>
      )}
      <button className="result-copy" onClick={onCopy} disabled={!canCopy} title={COPY_TITLE[tab]}>Copy</button>
      <div className="format-tabs" role="tablist" aria-label="Results calculated by R" {...roving.groupProps}>
        {tabs.map((t, i) => (
          <button key={t.id} id={`result-tab-${t.id}`} role="tab" aria-selected={tab === t.id} aria-controls="result-tab-panel" {...roving.itemProps(i)} className={`format-tab${tab === t.id ? ' active' : ''}`} onClick={() => onTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The R input or the R output tab: one text in a coding font that wraps (no sideways scrolling). */
export function RText({ text }: { text: string }) {
  return <pre className="test-code result-text">{text.trimEnd()}</pre>;
}

/** A Rich text: the names of the columns and the values of Options in bold. */
function RichText({ text }: { text: Rich }) {
  return (
    <>
      {text.map((s, i) => (typeof s === 'string' ? s : <strong key={i}>{s.bold}</strong>))}
    </>
  );
}

/**
 * The Interpretation tab: the results (a bold heading and a list of the columns, or a line when there is one), the methods,
 * and the references the methods cite (numbered, Vancouver style).
 */
export function InterpretationPanel({ value }: { value: Interpretation }) {
  return (
    <div className="result-text interpretation">
      <h3 className="interpretation-heading">Results</h3>
      {value.results.map((block, i) => (
        <div key={i} className="interpretation-block">
          <p className="interpretation-text interpretation-block-heading"><RichText text={block.heading} /></p>
          {block.items.length === 1 ? (
            <p className="interpretation-text"><RichText text={block.items[0]} /></p>
          ) : (
            <ul className="interpretation-list">
              {block.items.map((item, k) => <li key={k}><RichText text={item} /></li>)}
            </ul>
          )}
        </div>
      ))}
      <h3 className="interpretation-heading">Methods</h3>
      <p className="interpretation-text"><RichText text={value.methods} /></p>
      {value.references.length > 0 && (
        <>
          <h3 className="interpretation-heading">References</h3>
          <ol className="interpretation-refs">
            {value.references.map((ref) => <li key={ref}>{ref}</li>)}
          </ol>
        </>
      )}
    </div>
  );
}
