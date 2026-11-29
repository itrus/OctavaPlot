import { useEffect } from 'react';
import type { RContent } from './RAnalysisView';

/** Where a view hands the four texts of its analysis (what its tabs show) when it is mounted only to give them to a page of a layout. */
export type ContentOut = (content: RContent | null) => void;

/** Gives `content` to `out` whenever it changes; nothing when there is no `out` (the view is on screen, not a probe). */
export function useContentOut(out: ContentOut | undefined, content: RContent | null): void {
  useEffect(() => {
    out?.(content);
  }, [out, content]);
}
