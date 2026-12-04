import { RESULT_PT_MAX, RESULT_PT_MIN } from '../../../model/project/layoutResults';
import { analysesOf } from '../../../model/project/analysis';
import type { Layout, Project } from '../../../model/types';
import { useCommands } from '../../../state/AppContext';
import { patchLayoutResult } from '../../../state/commands';
import { Field, NumField, Section, TextInput } from '../common/controls';

/**
 * The settings of the analysis tables on a page (they are put in a panel from the same list as the graphs): for each, its title and the
 * largest size of its text, which is shrunk to fit the panel and follows the analysis. Nothing is shown when the page holds none.
 * `labels` are the panels' letters or numbers.
 */
export function LayoutResultsEditor({ layout, project, labels }: { layout: Layout; project: Project; labels: string[] }) {
  const { run } = useCommands();
  const analyses = analysesOf(project);
  const panelName = (i: number) => (labels[i] ? `Panel ${labels[i]}` : `Panel ${i + 1}`);
  const held = (layout.results ?? []).flatMap((r) => {
    const at = layout.panels.indexOf(r.id);
    return at < 0 ? [] : [{ r, at }];
  });
  if (held.length === 0) return null;
  return (
    <Section title="Analysis tables">
      {held.map(({ r, at }) => {
        const analysis = analyses.find((a) => a.id === r.analysisId);
        return (
          <div key={r.id} className="layout-result" role="group" aria-label={`${panelName(at)}: ${analysis?.name ?? 'missing analysis'}`}>
            <strong>{panelName(at)}</strong> <span className="muted">{analysis?.name ?? 'analysis missing'}</span>
            <Field label="Title" hint="Written above the table.">
              <TextInput value={r.title} onChange={(v) => run('Title of result', patchLayoutResult(layout.id, r.id, { title: v }), `result:${r.id}:title`)} placeholder="No title" ariaLabel={`Title of the table in ${panelName(at)}`} />
            </Field>
            <NumField label="Largest text size" unit="pt" step={0.5} min={RESULT_PT_MIN} max={RESULT_PT_MAX} value={r.fontSizePt} onCommit={(v) => run('Size of result text', patchLayoutResult(layout.id, r.id, { fontSizePt: v }), `result:${r.id}:size`)} />
          </div>
        );
      })}
      <p className="muted small">The text shrinks to fit the panel (down to 3 pt); make the panel larger for more.</p>
    </Section>
  );
}
