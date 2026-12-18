import { useCallback, useEffect } from 'react';
import { analysesOf } from '../../model/project/analysis';
import { hasResultTexts } from '../../model/project/layoutResults';
import type { Analysis } from '../../model/types';
import { useProject } from '../../state/AppContext';
import { forgetResultTexts, setResultTexts } from '../../state/resultTexts';
import { ContingencyView } from './ContingencyView';
import { CorrelationView } from './CorrelationView';
import { DescriptiveView } from './DescriptiveView';
import { MatchedView } from './MatchedView';
import { LogRankView } from './LogRankView';
import { NonlinearView } from './NonlinearView';
import { LogisticView } from './LogisticView';
import { MultipleView } from './MultipleView';
import { AucView } from './AucView';
import { OutliersView } from './OutliersView';
import { RepeatedView } from './RepeatedView';
import { AssumptionsView } from './AssumptionsView';
import { TwoWayView } from './TwoWayView';
import { MultiGroupView } from './MultiGroupView';
import { OneSampleView } from './OneSampleView';
import { RegressionView } from './RegressionView';
import { TwoGroupView } from './TwoGroupView';
import type { ContentOut } from './useContentOut';

/** The view of an analysis of this kind, mounted only to give its four texts to `out` (it draws nothing). */
function probeOf(analysis: Analysis, out: ContentOut) {
  const props = { analysisId: analysis.id, onContent: out };
  switch (analysis.kind) {
    case 'descriptive':
      return <DescriptiveView {...props} />;
    case 'regression':
      return <RegressionView {...props} />;
    case 'onesample':
      return <OneSampleView {...props} />;
    case 'twogroup':
      return <TwoGroupView {...props} />;
    case 'multigroup':
      return <MultiGroupView {...props} />;
    case 'correlation':
      return <CorrelationView {...props} />;
    case 'contingency':
      return <ContingencyView {...props} />;
    case 'matched':
      return <MatchedView {...props} />;
    case 'logrank':
      return <LogRankView {...props} />;
    case 'nonlinear':
      return <NonlinearView {...props} />;
    case 'logistic':
      return <LogisticView {...props} />;
    case 'multiple':
      return <MultipleView {...props} />;
    case 'auc':
      return <AucView {...props} />;
    case 'outliers':
      return <OutliersView {...props} />;
    case 'repeated':
      return <RepeatedView {...props} />;
    case 'assumptions':
      return <AssumptionsView {...props} />;
    case 'twoway':
      return <TwoWayView {...props} />;
    default:
      return null;
  }
}

function Probe({ analysis }: { analysis: Analysis }) {
  const id = analysis.id;
  const out = useCallback<ContentOut>((content) => setResultTexts(id, content), [id]);
  useEffect(() => () => forgetResultTexts(id), [id]);
  return probeOf(analysis, out);
}

/**
 * Keeps the texts of the analyses that have a part on a page of a layout up to date, wherever the user is: for each such analysis its
 * view is mounted without drawing anything, so it runs in R as it does on its own page and the texts follow its table and settings. The
 * pages are drawn (on screen and in an export) from these texts (state/resultTexts.ts). Nothing is mounted for a project with no such part.
 */
export function ResultProbes() {
  const { project } = useProject();
  const wanted = new Set((project.layouts ?? []).flatMap((l) => (l.results ?? []).map((r) => r.analysisId)));
  const analyses = analysesOf(project).filter((a) => wanted.has(a.id) && hasResultTexts(a.kind));
  return <>{analyses.map((a) => <Probe key={a.id} analysis={a} />)}</>;
}
