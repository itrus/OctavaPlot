/**
 * The analyses the user has just made (New analysis, the Analyze menu, Fit a line of a table) whose options have not been chosen yet.
 * Most kinds tell this from the analysis itself (it has no settings until its Options window is applied: ui/inference/useAnalysisBase.tsx);
 * the linear regression and descriptive statistics cannot, since their defaults are complete and a plain straight line stores no setting.
 * Their views read this list to open the Options window first and to ask R for nothing until it is applied or cancelled. Not saved:
 * an analysis opened from a file, or made by a graph that draws a fit, runs at once.
 */
const fresh = new Set<string>();

export const markFreshAnalysis = (id: string): void => {
  fresh.add(id);
};
export const isFreshAnalysis = (id: string): boolean => fresh.has(id);
/** Its options were applied, or the analysis was taken back: it is no longer new. */
export const settleFreshAnalysis = (id: string): void => {
  fresh.delete(id);
};
/** Forget all; for the tests. */
export const clearFreshAnalyses = (): void => fresh.clear();
