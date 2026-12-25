import { useEffect, useRef, useState, type WheelEvent } from 'react';
import type { Interpretation, Rich } from '../../model/inference/methods';
import { OptionsIcon } from '../components/icons';
import { useRoving } from '../inspector/common/roving';

const TABS = [
  { id: 'results', label: 'Results' },
  // More tables of an analysis, each a tab named by the analysis (the cleaned data and the outliers of the outlier search).
  { id: 'table', label: 'Table' },
  { id: 'plot', label: 'Estimation plot' },
  { id: 'risk', label: 'Number at risk' },
  { id: 'residuals', label: 'Residuals' },
  { id: 'residualPlots', label: 'Residual plots' },
  { id: 'rocPlots', label: 'ROC curve' },
  { id: 'blandPlots', label: 'Bland-Altman plot' },
  { id: 'comparisonPlots', label: 'Comparison plot' },
  { id: 'quantilePlots', label: 'Quantile plot' },
  { id: 'smoothPlots', label: 'Smooth trend plot' },
  { id: 'segmentedPlots', label: 'Segmented plot' },
  { id: 'calibrationPlots', label: 'Calibration plot' },
  { id: 'dosePlots', label: 'Dose-response curve' },
  { id: 'interpretation', label: 'Interpretation' },
  { id: 'input', label: 'R input' },
  { id: 'output', label: 'R output' },
] as const;
export type ResultTab = (typeof TABS)[number]['id'];

/** The tabs that come once for each data set (each fit of a regression): their part is the index of the data set. */
const PER_DATA_SET: ReadonlySet<ResultTab> = new Set<ResultTab>(['table', 'residuals', 'residualPlots', 'rocPlots', 'blandPlots', 'comparisonPlots', 'quantilePlots', 'smoothPlots', 'segmentedPlots', 'calibrationPlots', 'dosePlots']);

/** The id of a tab's button, which its panel is labelled by. */
export const resultTabId = (tab: ResultTab, part = 0): string => (PER_DATA_SET.has(tab) ? `result-tab-${tab}-${part}` : `result-tab-${tab}`);

const COPY_TITLE: Record<ResultTab, string> = {
  results: 'Copy the selected cells, or all the results, as tab-separated text',
  table: 'Copy the selected cells, or the whole table, as tab-separated text',
  plot: 'Copy the plot as SVG text',
  risk: 'Copy the number-at-risk table as tab-separated text',
  residuals: 'Copy the residuals and the influence of each point as tab-separated text',
  residualPlots: 'Copy the plots of the residuals as SVG text',
  rocPlots: 'Copy the ROC curve as SVG text',
  blandPlots: 'Copy the Bland-Altman plot as SVG text',
  comparisonPlots: 'Copy the comparison plot as SVG text',
  quantilePlots: 'Copy the quantile plot as SVG text',
  smoothPlots: 'Copy the smooth trend plot as SVG text',
  segmentedPlots: 'Copy the segmented regression plot as SVG text',
  calibrationPlots: 'Copy the calibration plot as SVG text',
  dosePlots: 'Copy the dose-response curve as SVG text',
  interpretation: 'Copy the results, the methods and the references as text',
  input: 'Copy the R script',
  output: 'Copy what R printed',
};

/**
 * The top of an analysis calculated by R: its tabs (the table of numbers, the interpretation, the R script, what R printed),
 * with Options… in front of them and Copy after them, which copies what the tab chosen shows. The panel of the tab chosen is
 * drawn by the view, under it. The Residuals and Residual plots tabs come once for each data set (`residuals`, `residualPlots`: their names), as
 * "Residuals: A", "Residuals: B" when there are several; the tabs scroll sideways when they do not fit (the wheel scrolls them too).
 */
export function ResultTabBar({ tab, part = 0, onTab, onOptions, onCopy, canCopy, onRecalculate, onGraph, hasPlot = false, hasRisk = false, tables = [], residuals = [], residualPlots = [], rocPlots = [], blandPlots = [], comparisonPlots = [], quantilePlots = [], smoothPlots = [], segmentedPlots = [], calibrationPlots = [], dosePlots = [] }: { hasPlot?: boolean; hasRisk?: boolean; tables?: readonly string[]; residuals?: readonly string[]; residualPlots?: readonly string[]; rocPlots?: readonly string[]; blandPlots?: readonly string[]; comparisonPlots?: readonly string[]; quantilePlots?: readonly string[]; smoothPlots?: readonly string[]; segmentedPlots?: readonly string[]; calibrationPlots?: readonly string[]; dosePlots?: readonly string[]; tab: ResultTab; part?: number; onTab: (tab: ResultTab, part: number) => void; onOptions?: () => void; onCopy: () => void; canCopy: boolean; onRecalculate?: () => void; onGraph?: () => void }) {
  // The Estimation plot tab comes right after Results, for the tests that have one.
  const perDataSet: Partial<Record<ResultTab, readonly string[]>> = { table: tables, residuals, residualPlots, rocPlots, blandPlots, comparisonPlots, quantilePlots, smoothPlots, segmentedPlots, calibrationPlots, dosePlots };
  const tabs = TABS.filter((t) => (t.id !== 'plot' || hasPlot) && (t.id !== 'risk' || hasRisk)).flatMap((t) => {
    const names = perDataSet[t.id];
    if (names === undefined) return [{ id: t.id, part: 0, label: t.label as string }];
    // The extra tables are named by the analysis; the tabs of the residuals by the kind and, when there are several, the data set.
    return names.map((name, i) => ({ id: t.id, part: i, label: t.id === 'table' ? name : names.length > 1 ? `${t.label}: ${name}` : t.label }));
  });
  const current = tabs.findIndex((t) => t.id === tab && t.part === (PER_DATA_SET.has(tab) ? part : 0));
  const roving = useRoving(tabs.map(() => true), current, (i) => onTab(tabs[i].id, tabs[i].part));
  // The tab chosen is scrolled into view when the tabs do not all fit.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [current]);
  // A scrollbar that lies over the content (Windows 11) would cover the lower half of the tabs: the strip leaves room for it under them.
  const [overflows, setOverflows] = useState(false);
  const labels = tabs.map((t) => t.label).join('\n');
  useEffect(() => {
    const el = strip.current;
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const measure = () => setOverflows(el.scrollWidth > el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [labels]);
  // The wheel scrolls the tabs sideways when they overflow (a mouse has no sideways wheel).
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
  };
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
      <div ref={strip} className={`format-tabs${overflows ? ' overflows' : ''}`} role="tablist" aria-label="Results calculated by R" onWheel={onWheel} {...roving.groupProps}>
        {tabs.map((t, i) => (
          <button key={resultTabId(t.id, t.part)} id={resultTabId(t.id, t.part)} role="tab" aria-selected={i === current} aria-controls="result-tab-panel" {...roving.itemProps(i)} className={`format-tab${i === current ? ' active' : ''}`} onClick={() => onTab(t.id, t.part)}>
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
