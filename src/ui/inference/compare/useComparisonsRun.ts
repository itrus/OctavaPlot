import { lognormalityOf, normalityOf } from '../../../model/inference/display';
import { hasPairs } from '../../../model/graph/comparisons';
import { analysesOf } from '../../../model/project/analysis';
import type { Chart } from '../../../model/types';
import { usePreferences, useProject } from '../../../state/AppContext';
import { seedFor } from '../SeedField';
import { useStoredRun } from '../useStoredRun';
import { useMultiGroupRequest, useTwoGroupRequest, useTwoWayRequest } from './useGroupRequests';

/** Asks R for the test behind the brackets of a graph when its result is missing or out of date, and says where it stands. */
export function useComparisonsRun(chart: Chart): { waiting: boolean; failed: string | null } {
  const { project } = useProject();
  const { settings } = usePreferences();
  const found = chart.comparisons ? analysesOf(project).find((a) => a.id === chart.comparisons?.analysisId && a.dataTableId === chart.dataTableId && hasPairs(a)) : undefined;
  const table = found ? project.dataTables.find((t) => t.id === found.dataTableId) : undefined;
  const asked = { configured: true, normality: found ? normalityOf(found) : false, lognormality: found ? lognormalityOf(found) : false, seed: found ? seedFor(found.id, settings.estimationSeed) : settings.estimationSeed };
  const two = useTwoGroupRequest(found?.kind === 'twogroup' ? found : undefined, found?.kind === 'twogroup' ? table : undefined, asked);
  const multi = useMultiGroupRequest(found?.kind === 'multigroup' ? found : undefined, found?.kind === 'multigroup' ? table : undefined, asked);
  const way = useTwoWayRequest(found?.kind === 'twoway' ? found : undefined, found?.kind === 'twoway' ? table : undefined, true);
  const request = found?.kind === 'twogroup' ? (two.input?.refusal ? null : two.request) : found?.kind === 'twoway' ? way.request : multi.request;
  const run = useStoredRun(found, request);
  return { waiting: request !== null && run.status === 'running', failed: run.status === 'error' ? run.message : null };
}
