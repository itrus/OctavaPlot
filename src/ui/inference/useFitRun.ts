import { useMemo } from 'react';
import { nonlinearInput, nonlinearRequest, nonlinearTestOf } from '../../model/inference/nonlinear/nonlinear';
import { analysesOf } from '../../model/project/analysis';
import { useProject } from '../../state/AppContext';
import { useRegressionRun } from './useRegressionRun';
import { useStoredRun } from './useStoredRun';

/** Where the regression a graph draws stands: nothing chosen, being calculated or ready, failed (with the way to ask again), or not to be calculated for this table. */
export type FitRunState = { state: 'none' } | { state: 'waiting' } | { state: 'ready' } | { state: 'failed'; message: string; retry: () => void } | { state: 'cannot' };

/**
 * The regression a graph draws, linear or nonlinear, asked of R when its result is missing or out of date (and kept with the analysis).
 * A nonlinear regression that has no settings yet (its window has not been used) is not run: the graph waits for it. The state it
 * returns lets an export tell waiting from a line that will not come (R failed, or the table has no request to make: summary data).
 */
export function useFitRun(analysisId: string | null | undefined, onTableId: string): FitRunState {
  const { project } = useProject();
  const linear = useRegressionRun(analysisId, onTableId);
  const found = analysisId ? analysesOf(project).find((a) => a.id === analysisId && a.kind === 'nonlinear' && a.dataTableId === onTableId) : undefined;
  const table = found ? project.dataTables.find((t) => t.id === found.dataTableId) : undefined;
  const request = useMemo(
    () => (found && table && found.nonlinear !== undefined ? nonlinearRequest(nonlinearTestOf(found), found.level, nonlinearInput(table)) : null),
    // Compared by value: nonlinearTestOf makes a new object at each render.
    [table, found?.nonlinear?.model, found?.nonlinear?.xScale, found?.nonlinear?.ecx, found?.nonlinear?.compareWith, JSON.stringify(found?.nonlinear?.constraints), found?.nonlinear?.profile, found?.nonlinear?.weighting, JSON.stringify(found?.nonlinear?.unknowns), found?.nonlinear?.potency?.reference, found?.nonlinear?.area?.from, found?.nonlinear?.area?.to, JSON.stringify(found?.nonlinear?.predict), found?.level, found === undefined],
  );
  const nonlinear = useStoredRun(found, request);
  if (found) {
    // No settings yet is a wait (the window of the curve is for that); a table that gives no request is a line that will not come.
    if (found.nonlinear === undefined) return { state: 'waiting' };
    return stateOf(request === null, nonlinear);
  }
  if (linear.analysis) return stateOf(linear.request === null, linear.run);
  return { state: 'none' };
}

function stateOf(noRequest: boolean, run: { status: 'idle' | 'running' | 'done' | 'error'; message?: string; retry: () => void }): FitRunState {
  if (noRequest) return { state: 'cannot' };
  if (run.status === 'error') return { state: 'failed', message: run.message ?? 'R did not answer', retry: run.retry };
  return { state: run.status === 'done' ? 'ready' : 'waiting' };
}
