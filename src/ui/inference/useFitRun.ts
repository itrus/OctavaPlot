import { useMemo } from 'react';
import { nonlinearInput, nonlinearRequest, nonlinearTestOf } from '../../model/inference/nonlinear/nonlinear';
import { analysesOf } from '../../model/project/analysis';
import { useProject } from '../../state/AppContext';
import { useRegressionRun } from './useRegressionRun';
import { useStoredRun } from './useStoredRun';

/**
 * The regression a graph draws, linear or nonlinear, asked of R when its result is missing or out of date (and kept with the analysis).
 * A nonlinear regression that has no settings yet (its window has not been used) is not run: the graph waits for it.
 */
export function useFitRun(analysisId: string | null | undefined, onTableId: string) {
  const { project } = useProject();
  useRegressionRun(analysisId, onTableId);
  const found = analysisId ? analysesOf(project).find((a) => a.id === analysisId && a.kind === 'nonlinear' && a.dataTableId === onTableId) : undefined;
  const table = found ? project.dataTables.find((t) => t.id === found.dataTableId) : undefined;
  const request = useMemo(
    () => (found && table && found.nonlinear !== undefined ? nonlinearRequest(nonlinearTestOf(found), found.level, nonlinearInput(table)) : null),
    // Compared by value: nonlinearTestOf makes a new object at each render.
    [table, found?.nonlinear?.model, found?.nonlinear?.xScale, found?.nonlinear?.ecx, found?.level, found === undefined],
  );
  useStoredRun(found, request);
}
