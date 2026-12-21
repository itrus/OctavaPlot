import { useMemo } from 'react';
import { normalRegressionTest, regressionInput, regressionRequest, regressionTestOf } from '../../model/inference/regression';
import { analysesOf } from '../../model/project/analysis';
import { useProject } from '../../state/AppContext';
import { useStoredRun } from './useStoredRun';

/**
 * The linear regression of an analysis, asked of R whenever its table, its level or its model change (and kept with the analysis, see useStoredRun).
 * The view of the analysis and a graph that draws its line both use it, so the line is there when the graph is open and the data have
 * changed. An `analysisId` that is not a regression of the table `onTableId` (when given) asks for nothing.
 */
export function useRegressionRun(analysisId: string | null | undefined, onTableId?: string, hold = false) {
  const { project } = useProject();
  const found = analysisId ? analysesOf(project).find((a) => a.id === analysisId && a.kind === 'regression') : undefined;
  const analysis = found && (onTableId === undefined || found.dataTableId === onTableId) ? found : undefined;
  const table = analysis ? project.dataTables.find((t) => t.id === analysis.dataTableId) : undefined;
  const input = useMemo(() => (table ? regressionInput(table) : null), [table]);
  // The settings by value, so that the request is made again only when one of them changes.
  const test = JSON.stringify(normalRegressionTest(analysis ? regressionTestOf(analysis) : { origin: false }));
  const request = useMemo(() => (input && analysis ? regressionRequest(analysis.level, input, JSON.parse(test)) : null), [input, analysis?.level, test]);
  // Held (a new analysis whose options are not chosen yet): nothing is asked of R.
  const run = useStoredRun(analysis, hold ? null : request);
  return { analysis, table, input, request, run };
}
