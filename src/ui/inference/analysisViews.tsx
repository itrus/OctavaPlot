import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import type { AnalysisKind } from '../../model/types';
import type { ContentOut } from './useContentOut';

/** What every view of an analysis takes: its analysis, and (for a probe, which draws nothing) where to put its four texts. */
type AnalysisViewProps = { analysisId: string; onContent?: ContentOut };

type AnalysisViewComponent = LazyExoticComponent<ComponentType<AnalysisViewProps>>;

/** A view loaded the first time it is drawn, as its own chunk: the code of an analysis is not in the bundle the app starts with. */
const view = (load: () => Promise<ComponentType<AnalysisViewProps>>): AnalysisViewComponent => lazy(() => load().then((c) => ({ default: c })));

/**
 * The view of each kind of analysis: the one list, which the page of an analysis (views/AnalysisView.tsx) and the probes behind a layout page
 * (ResultProbes.tsx) both read. A new kind of analysis does not compile until it has a view here. Each view loads on first use, so whoever
 * draws one puts it inside a Suspense boundary.
 */
export const ANALYSIS_VIEWS: Record<AnalysisKind, AnalysisViewComponent> = {
  descriptive: view(() => import('./DescriptiveView').then((m) => m.DescriptiveView)),
  regression: view(() => import('./RegressionView').then((m) => m.RegressionView)),
  onesample: view(() => import('./OneSampleView').then((m) => m.OneSampleView)),
  twogroup: view(() => import('./TwoGroupView').then((m) => m.TwoGroupView)),
  multigroup: view(() => import('./MultiGroupView').then((m) => m.MultiGroupView)),
  correlation: view(() => import('./CorrelationView').then((m) => m.CorrelationView)),
  contingency: view(() => import('./ContingencyView').then((m) => m.ContingencyView)),
  matched: view(() => import('./MatchedView').then((m) => m.MatchedView)),
  logrank: view(() => import('./LogRankView').then((m) => m.LogRankView)),
  repeated: view(() => import('./RepeatedView').then((m) => m.RepeatedView)),
  assumptions: view(() => import('./AssumptionsView').then((m) => m.AssumptionsView)),
  twoway: view(() => import('./TwoWayView').then((m) => m.TwoWayView)),
  nonlinear: view(() => import('./NonlinearView').then((m) => m.NonlinearView)),
  logistic: view(() => import('./LogisticView').then((m) => m.LogisticView)),
  multiple: view(() => import('./MultipleView').then((m) => m.MultipleView)),
  bland: view(() => import('./bland/BlandView').then((m) => m.BlandView)),
  roc: view(() => import('./roc/RocView').then((m) => m.RocView)),
  auc: view(() => import('./AucView').then((m) => m.AucView)),
  outliers: view(() => import('./OutliersView').then((m) => m.OutliersView)),
};
