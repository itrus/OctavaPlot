import { useState } from 'react';
import { hasResultTexts, RESULT_PARTS, RESULT_PT_MAX, RESULT_PT_MIN } from '../../../model/project/layoutResults';
import { analysesOf } from '../../../model/project/analysis';
import { newId } from '../../../model/ids';
import type { Layout, Project, ResultPart } from '../../../model/types';
import { useCommands } from '../../../state/AppContext';
import { patchLayoutResult, setLayoutPanel, setLayoutResult } from '../../../state/commands';
import { Field, NumField, SelectInput, TextInput } from '../common/controls';

const partLabel = (part: ResultPart) => RESULT_PARTS.find((p) => p.part === part)?.label ?? part;

/**
 * The parts of analyses on a page: put one in a panel (the table, the Interpretation, the R input or the R output of an analysis calculated
 * by R, with a title), and for each one on the page change the part, the title and the largest size of its text, or take it off. The text
 * is shrunk to fit the panel and follows the analysis. `labels` are the panels' letters or numbers.
 */
export function LayoutResultsEditor({ layout, project, labels }: { layout: Layout; project: Project; labels: string[] }) {
  const { run } = useCommands();
  const analyses = analysesOf(project).filter((a) => hasResultTexts(a.kind));
  const [slot, setSlot] = useState(0);
  const [analysisId, setAnalysisId] = useState('');
  const [part, setPart] = useState<ResultPart>('interpretation');
  const [title, setTitle] = useState('');
  const chosen = analyses.find((a) => a.id === analysisId) ?? analyses[0];
  const panelName = (i: number) => (labels[i] ? `Panel ${labels[i]}` : `Panel ${i + 1}`);
  const held = (layout.results ?? []).flatMap((r) => {
    const at = layout.panels.indexOf(r.id);
    return at < 0 ? [] : [{ r, at }];
  });
  return (
    <>
      {analyses.length === 0 ? (
        <p className="muted small">No analysis calculated by R yet. Make one (Analyze → New analysis…), then put its table, Interpretation or R text on the page here.</p>
      ) : (
        <>
          <Field label="In panel">
            <SelectInput<string> dropdown value={String(slot)} options={layout.panels.map((_, i) => ({ value: String(i), label: panelName(i) }))} onChange={(v) => setSlot(Number(v))} />
          </Field>
          <Field label="Analysis">
            <SelectInput<string> dropdown value={chosen?.id ?? ''} options={analyses.map((a) => ({ value: a.id, label: a.name }))} onChange={setAnalysisId} />
          </Field>
          <Field label="Show">
            <SelectInput<ResultPart> dropdown value={part} options={RESULT_PARTS.map((p) => ({ value: p.part, label: p.label }))} onChange={setPart} />
          </Field>
          <Field label="Title" hint="Written above the text. Empty: the analysis's name.">
            <TextInput value={title} onChange={setTitle} placeholder={chosen?.name ?? 'Title'} ariaLabel="Title of the result" />
          </Field>
          <div className="button-row">
            <button
              disabled={!chosen || slot >= layout.panels.length}
              onClick={() => chosen && run('Result in panel', setLayoutResult(layout.id, slot, newId('result'), chosen.id, part, title.trim() === '' ? chosen.name : title.trim()))}
            >
              Put in {panelName(Math.min(slot, layout.panels.length - 1))}
            </button>
          </div>
          <p className="muted small">The panel&apos;s graph, if it has one, is replaced. The text is small and shrinks to fit the panel (down to 3 pt); make the panel larger for more.</p>
        </>
      )}
      {held.map(({ r, at }) => {
        const analysis = analyses.find((a) => a.id === r.analysisId);
        return (
          <div key={r.id} className="layout-result" role="group" aria-label={`${panelName(at)}: ${analysis?.name ?? 'missing analysis'}`}>
            <strong>{panelName(at)}</strong> <span className="muted">{analysis?.name ?? 'analysis missing'}</span>
            <Field label="Show">
              <SelectInput<ResultPart> dropdown value={r.part} options={RESULT_PARTS.map((p) => ({ value: p.part, label: p.label }))} onChange={(v) => run(`Show ${partLabel(v).toLowerCase()}`, patchLayoutResult(layout.id, r.id, { part: v }))} />
            </Field>
            <Field label="Title">
              <TextInput value={r.title} onChange={(v) => run('Title of result', patchLayoutResult(layout.id, r.id, { title: v }), `result:${r.id}:title`)} placeholder="No title" ariaLabel={`Title of the result in ${panelName(at)}`} />
            </Field>
            <NumField label="Largest text size" unit="pt" step={0.5} min={RESULT_PT_MIN} max={RESULT_PT_MAX} value={r.fontSizePt} onCommit={(v) => run('Size of result text', patchLayoutResult(layout.id, r.id, { fontSizePt: v }), `result:${r.id}:size`)} />
            <div className="button-row">
              <button className="small-btn" onClick={() => run('Remove result', setLayoutPanel(layout.id, at, null))}>
                Remove from {panelName(at)}
              </button>
            </div>
          </div>
        );
      })}
    </>
  );
}
