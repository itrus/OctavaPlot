import { useSyncExternalStore } from 'react';
import type { ResultTexts } from '../model/project/layoutResults';

/**
 * The texts of the analyses whose parts are on a page of a layout (their table, Interpretation, R input and R output), by the ID of the
 * analysis. They are calculated by R as the analysis views calculate them and kept only in memory, never in the project: the page
 * stores which analysis and which part, and the drawing of the page reads the texts from here. `null` is an analysis with no result yet.
 */
let current: Readonly<Record<string, ResultTexts | null>> = {};
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());

/** Records the texts of an analysis (null while it has none). The same value again changes nothing and tells nobody. */
export function setResultTexts(analysisId: string, texts: ResultTexts | null): void {
  if (current[analysisId] === texts) return;
  current = { ...current, [analysisId]: texts };
  emit();
}

/** Forgets the texts of an analysis (no page holds a part of it any more). */
export function forgetResultTexts(analysisId: string): void {
  if (!(analysisId in current)) return;
  const { [analysisId]: _gone, ...rest } = current;
  current = rest;
  emit();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The texts of the analyses, as they are now; the component draws again when one changes. */
export const useResultTexts = (): Readonly<Record<string, ResultTexts | null>> => useSyncExternalStore(subscribe, () => current);

