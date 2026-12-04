import { withSoftware } from '../../model/inference/rReply';
import { useContentOut, type ContentOut } from './useContentOut';
import { useMemo, useState } from 'react';
import { analysesOf } from '../../model/project/analysis';
import { descriptiveInterpretation, descriptiveInput, descriptiveRequest, descriptiveRScript, descriptiveSheet, readDescriptiveReply } from '../../model/inference/descriptive';
import { useCommands, usePreferences, useProject } from '../../state/AppContext';
import { patchAnalysis } from '../../state/commands';
import { displayPatch, lognormalityOf, normalityOf, precisionOf, starsOf } from '../../model/inference/display';
import { Modal } from '../dialogs/DialogShell';
import { useStoredRun } from './useStoredRun';
import { RAnalysisView, type RContent } from './RAnalysisView';
import { DisplayOptions, type DisplayChoice } from './DisplayOptions';
import { LevelInput, useLevelField } from './LevelInput';

/** The options of descriptive statistics: the confidence level of the intervals, and the geometric statistics (off unless asked for). */
function DescriptiveOptionsDialog({ level, geometric, display, onApply, onClose }: { level: number; geometric: boolean; display: DisplayChoice; onApply: (level: number, geometric: boolean, display: DisplayChoice) => void; onClose: () => void }) {
  const levelField = useLevelField(level);
  const [geo, setGeo] = useState(geometric);
  const [shown, setShown] = useState(display);
  const chosen = levelField.level;
  return (
    <Modal title="Descriptive statistics" confirmLabel="Run" onConfirm={() => chosen !== null && onApply(chosen, geo, shown)} onClose={onClose} confirmDisabled={chosen === null}>
      <LevelInput label="Confidence level of the intervals (%)" text={levelField.text} onChange={levelField.setText} />
      <label className="choice-label">
        <input type="checkbox" checked={geo} onChange={(e) => setGeo(e.target.checked)} /> Geometric mean, geometric SD factor and the interval of the geometric mean
      </label>
      <DisplayOptions value={shown} onChange={setShown} />
    </Modal>
  );
}

/**
 * Descriptive statistics of each column, calculated by R in base R. They run whenever the table or the confidence level
 * changes; the results show dimmed until R answers. The tabs and the commands are the shared RAnalysisView; Options…
 * sets the level, the geometric statistics and the Shapiro-Wilk tests. Nothing is stored in the project.
 */
export function DescriptiveView({ analysisId, onContent }: { analysisId: string; onContent?: ContentOut }) {
  const { project } = useProject();
  const { run } = useCommands();
  const { settings } = usePreferences();
  const [optionsOpen, setOptionsOpen] = useState(false);
  const analysis = analysesOf(project).find((a) => a.id === analysisId);
  const table = analysis ? project.dataTables.find((t) => t.id === analysis.dataTableId) : undefined;
  const normality = analysis ? normalityOf(analysis) : false;
  const lognormality = analysis ? lognormalityOf(analysis) : false;
  const convention = analysis ? starsOf(analysis, settings) : 'three';
  const precision = analysis ? precisionOf(analysis, settings) : settings.statsPrecision;
  const geometric = analysis?.geometric === true;
  const input = useMemo(() => (table ? descriptiveInput(table) : null), [table]);
  const request = useMemo(() => (input && analysis ? descriptiveRequest(input, analysis.level, normality, lognormality) : null), [input, analysis?.level, normality, lognormality]);
  const r = useStoredRun(analysis, request);
  const read = useMemo(() => (r.shown === undefined ? null : readDescriptiveReply(r.shown)), [r.shown]);
  const labels = useMemo(() => Object.fromEntries((input?.columns ?? []).map((c) => [c.id, c.label])), [input]);
  const content = useMemo<RContent | null>(() => {
    if (!read?.ok || !request) return null;
    const rInput = descriptiveRScript(request, labels, geometric);
    return {
      sheet: descriptiveSheet(read.reply, labels, convention, geometric, precision),
      interpretation: descriptiveInterpretation(read.reply, labels, geometric, precision),
      rInput,
      rOutput: withSoftware(`# Columns: ${read.reply.results.map((g) => `${g.id} = ${labels[g.id] ?? g.id}`).join('; ')}\n${read.reply.output}`, read.reply.provenance, rInput),
      footnote: `Missing cells and excluded values are left out, not counted as zero. A statistic that cannot be calculated from the values (too few values${geometric ? ', or a geometric mean of values that are not all above 0' : ''}) is left empty.`,
    };
  }, [read, request, labels, convention, geometric, precision]);

  // Mounted only to give its results to a page (see ResultProbes): nothing is shown.
  useContentOut(onContent, content);
  if (onContent) return null;
  if (!analysis) return <div className="empty">This analysis no longer exists.</div>;
  if (!table || !input) return <div className="empty">The table of this analysis is gone.</div>;

  return (
    <RAnalysisView
      name={analysis.name}
      blocked={!request ? <div className="empty">The table has no columns to analyse.</div> : undefined}
      run={r}
      readError={read && !read.ok ? read.error : undefined}
      content={content}
      onOptions={() => setOptionsOpen(true)}
      dialog={
        optionsOpen && (
          <DescriptiveOptionsDialog
            level={analysis.level}
            geometric={geometric}
            display={{ normality, lognormality, stars: convention, precision }}
            onApply={(level, geo, display) => {
              run('Change options', patchAnalysis(analysis.id, { level, geometric: geo ? true : undefined, ...displayPatch(display, analysis.kind, settings) }));
              setOptionsOpen(false);
            }}
            onClose={() => setOptionsOpen(false)}
          />
        )
      }
    />
  );
}
