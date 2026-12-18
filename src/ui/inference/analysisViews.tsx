import type { ComponentType } from 'react';
import type { AnalysisKind } from '../../model/types';
import { AssumptionsView } from './AssumptionsView';
import { AucView } from './AucView';
import { ContingencyView } from './ContingencyView';
import { CorrelationView } from './CorrelationView';
import { DescriptiveView } from './DescriptiveView';
import { LogisticView } from './LogisticView';
import { LogRankView } from './LogRankView';
import { MatchedView } from './MatchedView';
import { MultipleView } from './MultipleView';
import { MultiGroupView } from './MultiGroupView';
import { NonlinearView } from './NonlinearView';
import { OneSampleView } from './OneSampleView';
import { OutliersView } from './OutliersView';
import { RegressionView } from './RegressionView';
import { RepeatedView } from './RepeatedView';
import { TwoGroupView } from './TwoGroupView';
import { TwoWayView } from './TwoWayView';
import type { ContentOut } from './useContentOut';

/** What every view of an analysis takes: its analysis, and (for a probe, which draws nothing) where to put its four texts. */
export type AnalysisViewProps = { analysisId: string; onContent?: ContentOut };

/**
 * The view of each kind of analysis: the one list, which the page of an analysis (views/AnalysisView.tsx) and the probes behind a layout page
 * (ResultProbes.tsx) both read. A new kind of analysis does not compile until it has a view here.
 */
export const ANALYSIS_VIEWS: Record<AnalysisKind, ComponentType<AnalysisViewProps>> = {
  descriptive: DescriptiveView,
  regression: RegressionView,
  onesample: OneSampleView,
  twogroup: TwoGroupView,
  multigroup: MultiGroupView,
  correlation: CorrelationView,
  contingency: ContingencyView,
  matched: MatchedView,
  logrank: LogRankView,
  repeated: RepeatedView,
  assumptions: AssumptionsView,
  twoway: TwoWayView,
  nonlinear: NonlinearView,
  logistic: LogisticView,
  multiple: MultipleView,
  auc: AucView,
  outliers: OutliersView,
};
