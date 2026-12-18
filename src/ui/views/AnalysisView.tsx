import { analysesOf } from '../../model/project/analysis';
import { useProject } from '../../state/AppContext';
import { OneSampleView } from '../inference/OneSampleView';
import { DescriptiveView } from '../inference/DescriptiveView';
import { TwoGroupView } from '../inference/TwoGroupView';
import { MultiGroupView } from '../inference/MultiGroupView';
import { CorrelationView } from '../inference/CorrelationView';
import { ContingencyView } from '../inference/ContingencyView';
import { MatchedView } from '../inference/MatchedView';
import { LogRankView } from '../inference/LogRankView';
import { NonlinearView } from '../inference/NonlinearView';
import { LogisticView } from '../inference/LogisticView';
import { MultipleView } from '../inference/MultipleView';
import { AucView } from '../inference/AucView';
import { OutliersView } from '../inference/OutliersView';
import { RepeatedView } from '../inference/RepeatedView';
import { AssumptionsView } from '../inference/AssumptionsView';
import { TwoWayView } from '../inference/TwoWayView';
import { RegressionView } from '../inference/RegressionView';

/** The view of an analysis: every analysis is calculated by R, and each kind has its own view on the shared RAnalysisView. */
export function AnalysisView({ analysisId }: { analysisId: string }) {
  const { project } = useProject();
  const kind = analysesOf(project).find((a) => a.id === analysisId)?.kind;
  return kind === 'onesample' ? <OneSampleView analysisId={analysisId} /> : kind === 'twogroup' ? <TwoGroupView analysisId={analysisId} /> : kind === 'multigroup' ? <MultiGroupView analysisId={analysisId} /> : kind === 'correlation' ? <CorrelationView analysisId={analysisId} /> : kind === 'contingency' ? <ContingencyView analysisId={analysisId} /> : kind === 'matched' ? <MatchedView analysisId={analysisId} /> : kind === 'logrank' ? <LogRankView analysisId={analysisId} /> : kind === 'repeated' ? <RepeatedView analysisId={analysisId} /> : kind === 'assumptions' ? <AssumptionsView analysisId={analysisId} /> : kind === 'twoway' ? <TwoWayView analysisId={analysisId} /> : kind === 'nonlinear' ? <NonlinearView analysisId={analysisId} /> : kind === 'logistic' ? <LogisticView analysisId={analysisId} /> : kind === 'multiple' ? <MultipleView analysisId={analysisId} /> : kind === 'auc' ? <AucView analysisId={analysisId} /> : kind === 'outliers' ? <OutliersView analysisId={analysisId} /> : kind === 'regression' ? <RegressionView analysisId={analysisId} /> : kind === 'descriptive' ? <DescriptiveView analysisId={analysisId} /> : <div className="empty">This analysis no longer exists.</div>;
}
