import type { PAdjust } from '../../types';

/**
 * The adjustments of the p-values for testing several columns, categories or pairs at once (R's p.adjust): what each is called, what it controls and
 * how the request names it. Holm's is the default of the post-tests; the others are chosen in the Options window of the tests that adjust.
 */
export const ADJUST_INFO: Record<PAdjust, { label: string; short: string; controls: string }> = {
  none: { label: 'None', short: '', controls: '' },
  holm: { label: "Holm's method", short: 'Holm', controls: 'family-wise error rate' },
  bonferroni: { label: "Bonferroni's method", short: 'Bonferroni', controls: 'family-wise error rate' },
  hochberg: { label: "Hochberg's method", short: 'Hochberg', controls: 'family-wise error rate' },
  hommel: { label: "Hommel's method", short: 'Hommel', controls: 'family-wise error rate' },
  bh: { label: 'Benjamini-Hochberg (false discovery rate)', short: 'Benjamini-Hochberg', controls: 'false discovery rate' },
};

/** The method as `stats::p.adjust` and `rstatix::adjust_pvalue` spell it. */
export const R_ADJUST: Record<PAdjust, string> = { none: 'none', holm: 'holm', bonferroni: 'bonferroni', hochberg: 'hochberg', hommel: 'hommel', bh: 'BH' };

/** The adjustments offered in the Options windows, besides none. */
export const ADJUST_CHOICES: readonly PAdjust[] = ['holm', 'bonferroni', 'hochberg', 'hommel', 'bh'];
