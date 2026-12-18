import { useMemo } from 'react';
import { regressionInput, regressionRequest, regressionTestOf } from '../../model/inference/regression';
import { analysesOf } from '../../model/project/analysis';
import { useProject } from '../../state/AppContext';
import { useStoredRun } from './useStoredRun';

/**
 * The linear regression of an analysis, asked of R whenever its table or its level change (and kept with the analysis, see useStoredRun).
 * The view of the analysis and a graph that draws its line both use it, so the line is there when the graph is open and the data have
 * changed. An `analysisId` that is not a regression of the table `onTableId` (when given) asks for nothing.
 */
export function useRegressionRun(analysisId: string | null | undefined, onTableId?: string) {
  const { project } = useProject();
  const found = analysisId ? analysesOf(project).find((a) => a.id === analysisId && a.kind === 'regression') : undefined;
  const analysis = found && (onTableId === undefined || found.dataTableId === onTableId) ? found : undefined;
  const table = analysis ? project.dataTables.find((t) => t.id === analysis.dataTableId) : undefined;
  const input = useMemo(() => (table ? regressionInput(table) : null), [table]);
  const origin = analysis ? regressionTestOf(analysis).origin : false;
  const request = useMemo(() => (input && analysis ? regressionRequest(analysis.level, input, { origin }) : null), [input, analysis?.level, origin]);
  const run = useStoredRun(analysis, request);
  return { analysis, table, input, request, run };
}
