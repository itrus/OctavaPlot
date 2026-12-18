import { useEffect } from 'react';
import type { RContent } from './RAnalysisView';

/** Where a view hands the four texts of its analysis (what its tabs show) when it is mounted only to give them to a page of a layout. */
export type ContentOut = (content: RContent | null) => void;

/**
 * Gives `content` to `out` whenever it changes; nothing when there is no `out` (the view is on screen, not a probe). While R is calculating
 * (`pending`) the content is still that of the request before, so a page gets none until the new result is there: numbers of the old data
 * must not be put on a page beside the new data.
 */
export function useContentOut(out: ContentOut | undefined, content: RContent | null, pending = false): void {
  const given = pending ? null : content;
  useEffect(() => {
    out?.(given);
  }, [out, given]);
}
