import { analysesOf } from '../../model/project/analysis';
import { BLAND_PLOT_KINDS, RESIDUAL_PLOT_KINDS, RESULT_PARTS, ROC_PLOT_KINDS } from '../../model/project/layoutResults';
import type { Layout, Project } from '../../model/types';
import type { CascadeEntry } from '../inspector/common/CascadeSelect';

/** What a choice of a panel stands for: the prefix of its value tells the kind (a graph has none). */
export const ANALYSIS_PREFIX = 'analysis:';
export const PLOT_PREFIX = 'plot:';
export const RESIDUALS_PREFIX = 'residuals:';
export const ROC_PREFIX = 'roc:';
export const BLAND_PREFIX = 'bland:';

/**
 * What a panel of a page can hold, for its list of choices: nothing, a graph, and under their own groups the analyses of the project, the estimation plots, the residual
 * plots, the ROC curves and the Bland-Altman plots, each group divided by data table (the table name as a heading, the analyses under it). `current` is what the panel holds now, in words.
 */
export function panelChoices(project: Project, layout: Layout, id: string | null): { current: string; entries: CascadeEntry[] } {
  const analyses = analysesOf(project);
  const byTable = (pick: (a: (typeof analyses)[number]) => boolean, prefix: string): CascadeEntry[] => {
    const sections = project.dataTables
      .map((t) => ({ heading: t.name, items: analyses.filter((a) => a.dataTableId === t.id && pick(a)).map((a) => ({ value: prefix + a.id, label: a.name })) }))
      .filter((s) => s.items.length > 0);
    return sections.length > 0 ? [{ kind: 'group' as const, label: '', sections }] : [];
  };
  const group = (label: string, e: CascadeEntry[]): CascadeEntry[] => (e[0]?.kind === 'group' ? [{ ...e[0], label }] : []);
  const entries: CascadeEntry[] = [
    { kind: 'item', value: '', label: '(empty)' },
    ...project.charts.map((c): CascadeEntry => ({ kind: 'item', value: c.id, label: c.name })),
    ...group('Estimation plots', byTable((x) => (x.kind === 'twogroup' || x.kind === 'multigroup' || x.kind === 'onesample') && project.dataTables.find((t) => t.id === x.dataTableId)?.kind === 'column', PLOT_PREFIX)),
    ...group('Analysis', byTable(() => true, ANALYSIS_PREFIX)),
    ...group('Residual plots', byTable((x) => RESIDUAL_PLOT_KINDS.includes(x.kind), RESIDUALS_PREFIX)),
    ...group('ROC curves', byTable((x) => ROC_PLOT_KINDS.includes(x.kind), ROC_PREFIX)),
    ...group('Bland-Altman plots', byTable((x) => BLAND_PLOT_KINDS.includes(x.kind), BLAND_PREFIX)),
  ];
  const held = (layout.results ?? []).find((r) => r.id === id);
  const analysis = held ? analyses.find((x) => x.id === held.analysisId) : undefined;
  const part = held && held.part !== 'table' ? ` (${RESULT_PARTS.find((p) => p.part === held.part)?.label ?? held.part})` : '';
  const current = id === null ? '(empty)' : held ? `${analysis ? project.dataTables.find((t) => t.id === analysis.dataTableId)?.name + ' · ' : ''}${analysis?.name ?? 'missing'}${part}` : project.charts.find((c) => c.id === id)?.name ?? '(empty)';
  return { current, entries };
}
