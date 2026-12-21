import { Suspense, useCallback, useEffect } from 'react';
import { analysesOf } from '../../model/project/analysis';
import { hasResultTexts } from '../../model/project/layoutResults';
import type { Analysis } from '../../model/types';
import { useProject } from '../../state/AppContext';
import { forgetResultTexts, setResultTexts } from '../../state/resultTexts';
import { ANALYSIS_VIEWS } from './analysisViews';
import type { ContentOut } from './useContentOut';

function Probe({ analysis }: { analysis: Analysis }) {
  const id = analysis.id;
  const out = useCallback<ContentOut>((content) => setResultTexts(id, content), [id]);
  useEffect(() => () => forgetResultTexts(id), [id]);
  // The view of its kind, mounted only to give its four texts to `out` (it draws nothing). It loads on first use; each probe waits on its own.
  const View = ANALYSIS_VIEWS[analysis.kind];
  return (
    <Suspense fallback={null}>
      <View analysisId={id} onContent={out} />
    </Suspense>
  );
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
