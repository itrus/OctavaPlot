import { analysesOf } from '../../model/project/analysis';
import { useProject } from '../../state/AppContext';
import { ANALYSIS_VIEWS } from '../inference/analysisViews';

/** The view of an analysis: every analysis is calculated by R, and each kind has its own view on the shared RAnalysisView. */
export function AnalysisView({ analysisId }: { analysisId: string }) {
  const { project } = useProject();
  const kind = analysesOf(project).find((a) => a.id === analysisId)?.kind;
  const View = kind ? ANALYSIS_VIEWS[kind] : undefined;
  return View ? <View analysisId={analysisId} /> : <div className="empty">This analysis no longer exists.</div>;
}
