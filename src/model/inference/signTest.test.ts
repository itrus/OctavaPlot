import { describe, expect, it } from 'vitest';
import { createColumnTable } from '../defaults';
import { DEFAULT_ONE_SAMPLE_TEST, oneSampleRequest, PROCEDURE_INFO } from './oneSample';
import { notesOf, interpretation, oneSampleSheet } from './oneSampleText';
import { readOneSampleReply } from './oneSampleReply';
import { DEFAULT_TWO_GROUP_TEST, twoGroupHeading, TWO_GROUP_INFO } from './twoGroup';
import { readTwoGroupReply } from './twoGroupReply';
import { twoGroupInterpretation, twoGroupNotes, twoGroupSheet } from './twoGroupText';
import { interpretationText } from './methods';
import { oneSampleRScript } from './rScript';
import { SLEEP_1 } from './__tests__/rReplies';

/** The sign test, as R (rstatix::sign_test) answered for the values 1.2, 0.4, -0.3, 2.2, 1.9, 0.8, 0.5 against the test value 0.5 (one value equals it), and for seven pairs. */
const PROVENANCE = { protocol: 1, contract: 28, r: '4.6.0', packages: { stats: '4.6.0', rstatix: '1.1.0' } };
const SIGN = {
  status: 'ok', procedure: 'sign_test',
  options: { mu: 0.5, sides: 'two', level: 0.95, adjust: 'none', normality: false },
  results: [{
    id: 'g1', n: 7, describe: { mean: 0.9, sd: 0.9, median: 0.8 },
    zeros: 1, zerosHandling: 'left out of the sign test: they are neither above nor below the test value', signs: { above: 4, below: 2 },
    method: 'Sign test', statistic: { name: 'S', value: 4, df: [] }, p: { raw: 0.6875, calculation: 'exact binomial test of the signs' },
    estimate: { name: 'median', value: 0.8, interval: [-0.3, 2.2], level: 0.95, sides: 'two' }, warnings: [], output: 'out',
  }],
  adjustment: null, errors: [], provenance: PROVENANCE,
};
const PAIRED = {
  status: 'ok', procedure: 'paired_sign_test',
  options: { mu: 0, sides: 'two', level: 0.95, adjust: 'none', normality: false, paired: true, variances: 'welch', hedges: false },
  results: [{
    id: 'a:b', a: { id: 'a', n: 7, describe: { mean: 5.8, sd: 0.8, median: 5.8 } }, b: { id: 'b', n: 7, describe: { mean: 6.2, sd: 0.7, median: 6.4 } },
    signs: { above: 1, below: 6 },
    method: 'Sign test', statistic: { name: 'S', value: 1, df: [] }, p: { raw: 0.125, calculation: 'exact binomial test of the signs' },
    estimate: { name: 'median of the differences', value: -0.6, interval: [-1.1, 0.1], level: 0.95, sides: 'two' }, warnings: [], output: 'out',
  }],
  adjustment: null, errors: [], provenance: PROVENANCE,
};

describe('the sign test of one sample', () => {
  const read = readOneSampleReply(SIGN);
  if (!read.ok) throw new Error(read.error);
  const reply = read.reply;
  const labels = { g1: 'Marker' };

  it('is a procedure with a name, a description and the rstatix function that runs it', () => {
    expect(PROCEDURE_INFO.sign_test).toMatchObject({ label: 'Sign test (median)', rstatix: 'sign_test' });
    expect(reply.results[0].signs).toEqual({ above: 4, below: 2 });
    const input = { refusal: null, columns: [{ id: 'g1', label: 'Marker', values: SLEEP_1, missing: 0, excluded: 0 }] };
    const request = oneSampleRequest({ ...DEFAULT_ONE_SAMPLE_TEST, procedure: 'sign_test', mu: 0.5 }, 0.95, input, false, false);
    expect(request.procedure).toBe('sign_test');
    const script = oneSampleRScript(request, labels, 'T');
    expect(script).toContain('sign_test(value ~ 1, mu = 0.5');
  });

  it('has the counts above and below, the median with its interval and S, but no effect size', () => {
    const sheet = oneSampleSheet(reply, labels, {}, 'three', 4);
    const cell = (key: string) => sheet.rows.find((r) => r.key === key)?.cells[0];
    expect(sheet.corner).toBe('Sign test (median)');
    expect([cell('above'), cell('below'), cell('zeros')]).toEqual(['4', '2', '1']);
    expect(cell('stat')).toBe('4');
    expect(sheet.rows.find((r) => r.key === 'stat')?.label).toBe('S (values above the test value)');
    expect(cell('ci')).toBe('-0.3 to 2.2');
    expect(sheet.rows.find((r) => r.key === 'ci')?.label).toBe('95% CI of the median');
    expect(cell('p')).toBe('0.6875');
    expect(sheet.rows.some((r) => r.key === 'r' || r.key === 'd')).toBe(false);
    expect(notesOf(reply.results[0])).toEqual(['1 value equal to the test value: left out of the sign test: they are neither above nor below the test value.']);
  });

  it('is written as a median with the signs, and the methods say what the test is', () => {
    const words = interpretationText(interpretation(reply, labels, 4));
    expect(words).toMatch(/Marker \(n = 7; 1 value equal to 0\.5, left out of the sign test.*\): the median was not statistically significantly different from the test value of 0\.5 \(median = 0\.8, 95% CI \[-0\.3, 2\.2\]\), 4 of 6 values above it, S = 4, p = \.688\./);
    expect(words).toMatch(/using a two-sided sign test: an exact binomial test of how many values are above the test value/);
    expect(words).toMatch(/Sign test/);
  });
});

describe('the sign test of pairs', () => {
  const read = readTwoGroupReply(PAIRED);
  if (!read.ok) throw new Error(read.error);
  const reply = read.reply;
  const labels = { a: 'Before', b: 'After' };

  it('is a procedure of paired values, with its heading', () => {
    expect(TWO_GROUP_INFO.paired_sign_test).toMatchObject({ label: 'Sign test (paired)', rstatix: 'sign_test' });
    expect(twoGroupHeading({ procedure: 'paired_sign_test', paired: true, variances: 'welch' })).toBe('Sign test of the differences of the pairs');
    expect(DEFAULT_TWO_GROUP_TEST.procedure).toBe('two_sample_t');
  });

  it('has the pairs above and below, the median of the differences and S, but no effect size', () => {
    const sheet = twoGroupSheet(reply, labels, {}, 'three', 4);
    const cell = (key: string) => sheet.rows.find((r) => r.key === key)?.cells[0];
    expect(sheet.corner).toBe('Sign test of two groups');
    expect([cell('above'), cell('below')]).toEqual(['1', '6']);
    expect(cell('est')).toBe('-0.6');
    expect(sheet.rows.find((r) => r.key === 'est')?.label).toBe('Median of the differences (first - second)');
    expect(cell('stat')).toBe('1');
    expect(cell('p')).toBe('0.1250');
    expect(sheet.rows.some((r) => r.key === 'r' || r.key === 'd')).toBe(false);
    expect(twoGroupNotes(reply.results[0])).toEqual([]);
  });

  it('says what it compared and how', () => {
    const words = interpretationText(twoGroupInterpretation(reply, labels, 'Sign test of the differences of the pairs', 4));
    expect(words).toMatch(/: the median of the differences did not differ statistically significantly from 0 \(median of the differences = -0\.6, 95% CI \[-1\.1, 0\.1\]\), S = 1, p = \.125\./);
    expect(words).toMatch(/a sign test of the differences of the pairs, two-sided: an exact binomial test of how many pairs have the first value above the second/);
    expect(words).toMatch(/The p-value is exact \(a binomial test of the number of pairs/);
  });

  it('does not say "was not less than 0" of a one-sided test that is not significant (that would claim there is no effect)', () => {
    const oneSided = (sides: 'less' | 'greater', p: number) => {
      const raw = structuredClone(PAIRED);
      raw.options.sides = sides;
      raw.results[0].p.raw = p;
      raw.results[0].estimate.sides = sides;
      const r = readTwoGroupReply(raw);
      if (!r.ok) throw new Error(r.error);
      return interpretationText(twoGroupInterpretation(r.reply, labels, 'Sign test of the differences of the pairs', 4));
    };
    expect(oneSided('greater', 0.99)).toContain('the median of the differences (first minus second) was not statistically significantly greater than 0');
    expect(oneSided('less', 0.0625)).toContain('was not statistically significantly less than 0');
    expect(oneSided('less', 0.0625)).not.toMatch(/was not less than 0/);
    expect(oneSided('less', 0.0156)).toContain('the median of the differences (first minus second) was less than 0');
  });
});

describe('a table is not needed to describe the sign test', () => {
  it('uses the same column table as the other one-sample tests', () => {
    expect(createColumnTable('C', false).kind).toBe('column');
  });
});
