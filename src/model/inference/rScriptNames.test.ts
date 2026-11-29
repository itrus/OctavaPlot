import { describe, expect, it } from 'vitest';
import { correlationRequest } from './correlation';
import { descriptiveRequest, descriptiveRScript } from './descriptive';
import { multiGroupRequest } from './multiGroup';
import { DEFAULT_ONE_SAMPLE_TEST, oneSampleRequest } from './oneSample';
import { correlationRScript, multiGroupRScript, oneSampleRScript, scriptNames, twoGroupRScript } from './rScript';
import { DEFAULT_TWO_GROUP_TEST, twoGroupRequest } from './twoGroup';
import { DEFAULT_CORRELATION_TEST } from './correlation';
import { DEFAULT_MULTI_GROUP_TEST } from './multiGroup';

/** Two columns that are both called Control: the server keeps them apart by ID, and the script must not put them together by name. */
const LABELS = { a: 'Control', b: 'Control', c: 'Treated' };
const NOTE = '# Columns with the same name are numbered (Control, Control (2)): R keeps the data by name.';
const col = (id: string, values: number[]) => ({ id, label: LABELS[id as keyof typeof LABELS], values, missing: 0, excluded: 0 });

describe('scriptNames', () => {
  it('keeps the first name and numbers the next ones that are the same, never onto a name that is already taken', () => {
    expect(scriptNames(['a', 'b', 'c'], LABELS).names).toEqual({ a: 'Control', b: 'Control (2)', c: 'Treated' });
    expect(scriptNames(['a', 'b'], LABELS).note).toEqual([NOTE]);
    expect(scriptNames(['a', 'c'], LABELS).note).toEqual([]);
    expect(scriptNames(['x', 'y', 'z'], { x: 'A', y: 'A (2)', z: 'A' }).names).toEqual({ x: 'A', y: 'A (2)', z: 'A (3)' });
    expect(scriptNames(['q'], {}).names).toEqual({ q: 'q' });
  });
});

describe('the R scripts with two columns of the same name', () => {
  it('one-sample: the groups stay two', () => {
    const request = oneSampleRequest(DEFAULT_ONE_SAMPLE_TEST, 0.95, { refusal: null, columns: [col('a', [1, 2, 3]), col('b', [4, 5])] }, false, false);
    const script = oneSampleRScript(request, LABELS, 'T');
    expect(script).toContain('column = c(rep("Control", 3), rep("Control (2)", 2))');
    expect(script).toContain(NOTE);
  });

  it('three or more groups: the groups stay three', () => {
    const columns = [col('a', [1, 2, 3]), col('b', [4, 5, 6]), col('c', [7, 8, 9])];
    const request = multiGroupRequest(DEFAULT_MULTI_GROUP_TEST, 0.95, { refusal: null, empty: [], skipped: [], grouped: false, families: [{ id: 'groups', label: '', columns }], columns }, false, false)!;
    const script = multiGroupRScript(request, LABELS, 'T');
    expect(script).toContain('group = c(rep("Control", 3), rep("Control (2)", 3), rep("Treated", 3))');
    expect(script).toContain(NOTE);
  });

  it('two groups: the comparison names its two groups apart', () => {
    const cmp = { id: 'a~b', a: { id: 'a', label: 'Control', values: [1, 2, 3], missing: 0, excluded: 0 }, b: { id: 'b', label: 'Control', values: [4, 5, 6], missing: 0, excluded: 0 }, pairsLeftOut: 0 };
    const script = twoGroupRScript(twoGroupRequest(DEFAULT_TWO_GROUP_TEST, 0.95, [cmp], false, false)!, LABELS, 'T');
    expect(script).toContain('"Control vs Control (2)" = list(');
    expect(script).toContain(NOTE);
  });

  it('descriptive statistics: the two groups stay two', () => {
    const request = descriptiveRequest({ refusal: null, columns: [col('a', [1, 2, 3]), col('b', [4, 5, 6])] } as never, 0.95, false, false)!;
    const script = descriptiveRScript(request, LABELS);
    expect(script).toContain('"Control" = c(1, 2, 3)');
    expect(script).toContain('"Control (2)" = c(4, 5, 6)');
    expect(script).toContain(NOTE);
  });

  it('correlation: the series stay two, and so do the variables of a matrix', () => {
    const series = [{ id: 'a', label: 'Control', x: [1, 2, 3], y: [2, 4, 7], incomplete: 0 }, { id: 'b', label: 'Control', x: [1, 2, 3], y: [3, 1, 2], incomplete: 0 }];
    const xy = correlationRScript(correlationRequest(DEFAULT_CORRELATION_TEST, 0.95, { design: 'xy', xLabel: 'Dose', series, variables: [], empty: [], pooled: false, averaged: false, refusal: null })!, LABELS, 'T', 'Dose');
    expect(xy).toContain('"Control" = data.frame(');
    expect(xy).toContain('"Control (2)" = data.frame(');
    expect(xy).toContain(NOTE);
    const variables = [{ id: 'a', label: 'Control', values: [1, 2, 3, null], count: 3, varies: true }, { id: 'b', label: 'Control', values: [3, 1, 2, 5], count: 4, varies: true }];
    const matrix = correlationRScript(correlationRequest({ ...DEFAULT_CORRELATION_TEST, pairs: 'all' }, 0.95, { design: 'matrix', xLabel: '', series: [], variables, empty: [], pooled: false, averaged: false, refusal: null })!, LABELS, 'T', '');
    expect(matrix).toContain('"Control" = c(1, 2, 3, NA),');
    expect(matrix).toContain('"Control (2)" = c(3, 1, 2, 5),');
    expect(matrix).toContain(NOTE);
  });

  it('has no note when the names are different', () => {
    const request = oneSampleRequest(DEFAULT_ONE_SAMPLE_TEST, 0.95, { refusal: null, columns: [col('a', [1, 2, 3]), col('c', [4, 5])] }, false, false);
    expect(oneSampleRScript(request, LABELS, 'T')).not.toContain('are numbered');
  });
});
