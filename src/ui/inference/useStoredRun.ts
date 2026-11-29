import { useEffect } from 'react';
import type { Analysis } from '../../model/types';
import { setAnalysisResult } from '../../state/commands';
import { useCommands } from '../../state/AppContext';
import { useRRun } from './useRRun';

/**
 * Runs the request of an analysis in R, as useRRun does, but starting from the result kept in the project: a request equal to the one
 * the stored result answers is not sent, the stored reply is shown. When R answers (a new request, or Recalculate), the request and the
 * reply are filed with the analysis, so that the file keeps them (no undo step of their own).
 */
export function useStoredRun(analysis: Analysis | undefined, request: unknown) {
  const { attach } = useCommands();
  const r = useRRun(request, analysis?.result);
  const key = request === null ? null : JSON.stringify(request);
  const reply = r.status === 'done' ? r.reply : undefined;
  const id = analysis?.id;
  useEffect(() => {
    if (id !== undefined && key !== null && reply !== undefined) attach(setAnalysisResult(id, { key, reply }));
  }, [id, key, reply, attach]);
  return r;
}
