import { useMemo } from 'react';
import { multiGroupInput, multiGroupRequest, multiGroupTestOf } from '../../../model/inference/multiGroup';
import { twoGroupComparisons, twoGroupInput, twoGroupRequest, twoGroupTestOf } from '../../../model/inference/twoGroup';
import { twoWayInput, twoWayRequest, twoWayTestOf } from '../../../model/inference/twoway/twoway';
import type { Analysis, DataTable } from '../../../model/types';

/**
 * The requests of the tests of groups, made in one place: the view of the analysis and a graph that shows its comparisons
 * must send the same one, or each would replace the other's stored result.
 */

interface Asked {
  configured: boolean;
  normality: boolean;
  lognormality: boolean;
  seed: number;
}

export function useTwoGroupRequest(analysis: Analysis | undefined, table: DataTable | undefined, { configured, normality, lognormality, seed }: Asked) {
  const test = analysis ? twoGroupTestOf(analysis) : null;
  const input = useMemo(() => (table ? twoGroupInput(table) : null), [table]);
  // The options are compared by value: twoGroupTestOf makes a new object at each render.
  const comparisons = useMemo(() => (input && !input.refusal && test ? twoGroupComparisons(input, test) : []), [input, test?.paired]);
  const request = useMemo(
    () => (configured && test && analysis ? twoGroupRequest(test, analysis.level, comparisons, normality, lognormality, table?.kind === 'column' && test.estimation !== false && test.procedure !== 'paired_sign_test' ? seed : null) : null),
    [configured, test?.procedure, test?.paired, test?.variances, test?.hedges, test?.sides, test?.adjust, analysis?.level, normality, lognormality, comparisons, table?.kind, test?.estimation, seed],
  );
  return { test, input, comparisons, request };
}

export function useMultiGroupRequest(analysis: Analysis | undefined, table: DataTable | undefined, { configured, normality, lognormality, seed }: Asked) {
  const test = analysis ? multiGroupTestOf(analysis) : null;
  const input = useMemo(() => (table ? multiGroupInput(table) : null), [table]);
  const request = useMemo(
    () => (configured && test && input && analysis ? multiGroupRequest(test, analysis.level, input, normality, lognormality, test.estimation !== false ? seed : null) : null),
    // The options are compared by value: multiGroupTestOf makes a new object at each render.
    [configured, test?.procedure, test?.variances, test?.postHoc, test?.estimation, seed, analysis?.level, normality, lognormality, input],
  );
  return { test, input, request };
}

export function useTwoWayRequest(analysis: Analysis | undefined, table: DataTable | undefined, configured: boolean) {
  const test = analysis ? twoWayTestOf(analysis) : null;
  const input = useMemo(() => (table ? twoWayInput(table, test?.repeated ?? false, test?.keepMissing === true) : null), [table, test?.repeated, test?.keepMissing]);
  const request = useMemo(
    // The options are compared by value: twoWayTestOf makes a new object at each render.
    () => (configured && test && input && analysis ? twoWayRequest(test, analysis.level, input) : null),
    [configured, test?.ssType, test?.postHoc, test?.repeated, test?.keepMissing, analysis?.level, input],
  );
  return { test, input, request };
}
