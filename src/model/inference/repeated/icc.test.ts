import { describe, expect, it } from 'vitest';
import { COMPLETE_83, FULL83, MISS83 } from '../__tests__/repeatedReplies';
import { interpretationText } from '../methods';
import { repeatedInput, repeatedRequest } from './repeated';
import { readRepeatedReply } from './repeatedReply';
import { repeatedInterpretation, repeatedSheet } from './repeatedText';
import { repeatedRScript } from '../rScript';
import { createColumnTable } from '../../defaults';
import type { DataTable } from '../../types';

const read = (reply: unknown) => {
  const r = readRepeatedReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { c1: 'Before', c2: 'Week 1', c3: 'Week 2' };

/** The ANOVA way, written out here: ICC(3,1) = (MSR - MSE) / (MSR + (k - 1) MSE) and ICC(3,k) = (MSR - MSE) / MSR from the mean squares of subjects and of error. */
function anovaIcc(cols: number[][]) {
  const n = cols[0].length, k = cols.length;
  const all = cols.flat(), grand = all.reduce((a, b) => a + b, 0) / all.length;
  const subj = Array.from({ length: n }, (_, i) => cols.reduce((a, c) => a + c[i], 0) / k);
  const cond = cols.map((c) => c.reduce((a, b) => a + b, 0) / n);
  const ssr = k * subj.reduce((a, m) => a + (m - grand) ** 2, 0), ssc = n * cond.reduce((a, m) => a + (m - grand) ** 2, 0);
  const sst = all.reduce((a, y) => a + (y - grand) ** 2, 0), sse = sst - ssr - ssc;
  const msr = ssr / (n - 1), mse = sse / ((n - 1) * (k - 1));
  return { icc: (msr - mse) / (msr + (k - 1) * mse), iccMean: (msr - mse) / msr };
}

describe('the intraclass correlation of the mixed model', () => {
  it('equals the ANOVA ICC(3,1) and ICC(3,k) for complete data, as R run by hand (0.9522075558, 0.9835448989)', () => {
    const m = read(FULL83).results[0].model!;
    const mine = anovaIcc(COMPLETE_83.map((c) => c.values as number[]));
    expect(m.icc!.value).toBeCloseTo(mine.icc, 9);
    expect(m.iccMean!.value).toBeCloseTo(mine.iccMean, 9);
    expect(m.icc!.value).toBeCloseTo(0.9522075558, 9);
    expect(m.iccMean!.value).toBeCloseTo(0.9835448989, 9);
    expect(m.iccK).toBe(3);
  });
  it('is the share of the variance between subjects from the two SDs, and the Spearman-Brown step, for data with values missing', () => {
    const m = read(MISS83).results[0].model!;
    const s2 = m.sdSubjects.value ** 2, e2 = m.sdResidual.value ** 2;
    expect(m.icc!.value).toBeCloseTo(s2 / (s2 + e2), 12);
    expect(m.iccMean!.value).toBeCloseTo((3 * m.icc!.value) / (1 + 2 * m.icc!.value), 12);
    expect(m.icc!.value).toBeCloseTo(0.9618817963, 9);
  });
  it('is a row of the sheet and a sentence of the interpretation', () => {
    const reply = read(MISS83);
    const sheet = repeatedSheet(reply, labels, 'four', 4);
    expect(sheet.rows.find((r) => r.key === 'icc')?.cells[3]).toBe('0.9619');
    expect(sheet.rows.find((r) => r.key === 'iccm')?.label).toBe('ICC of the mean of 3 measurements');
    expect(sheet.rows.find((r) => r.key === 'iccm')?.cells[3]).toBe('0.987');
    const text = interpretationText(repeatedInterpretation(reply, labels, 'Mixed-effects model', 4));
    expect(text).toContain('Intraclass correlation = 0.9619: 96.19% of the variance lies between subjects, so one measurement is highly repeatable');
    expect(text).toContain('the mean of 3 measurements has a reliability of 0.987');
    expect(text).toContain('The ICC has a 95% profile-likelihood CI of 0.8639 to 0.991;');
    expect(text).toContain('The SD between subjects is 1.458 (95% CI 0.92 to 2.766) and within subjects 0.2903 (0.201 to 0.4722), by profile likelihood');
    expect(sheet.rows.find((r) => r.key === 'sdsci')?.cells[3]).toBe('0.92 to 2.766');
  });
  it('has profile-likelihood intervals of the SDs and the ICC equal to the restricted likelihood profile written out for complete data (R by hand, closed form of the REML criterion)', () => {
    const m = read(FULL83).results[0].model!;
    const v = (x: { value: number }[] | undefined) => x!.map((y) => y.value);
    expect(v(m.sdSubjectsInterval)[0]).toBeCloseTo(0.8921477, 5);
    expect(v(m.sdSubjectsInterval)[1]).toBeCloseTo(2.675706, 5);
    expect(v(m.sdResidualInterval)[0]).toBeCloseTo(0.2273926, 5);
    expect(v(m.sdResidualInterval)[1]).toBeCloseTo(0.4824204, 5);
    expect(v(m.iccInterval)[0]).toBeCloseTo(0.847644126, 7);
    expect(v(m.iccInterval)[1]).toBeCloseTo(0.9882119818, 7);
    expect(v(m.iccMeanInterval)[0]).toBeCloseTo(0.9434732542, 7);
    expect(v(m.iccMeanInterval)[1]).toBeCloseTo(0.9960395366, 7);
    // The ends are on either side of the estimates.
    expect(v(m.iccInterval)[0]).toBeLessThan(m.icc!.value);
    expect(v(m.iccInterval)[1]).toBeGreaterThan(m.icc!.value);
  });
  it('is left out when the reply has none (a reply from before contract 83)', () => {
    const old = JSON.parse(JSON.stringify(MISS83)) as { results: Array<{ model: Record<string, unknown> }> };
    for (const k of ['icc', 'iccMean', 'iccK', 'sdSubjectsInterval', 'sdResidualInterval', 'iccInterval', 'iccMeanInterval']) delete old.results[0].model[k];
    const reply = read(old);
    expect(repeatedSheet(reply, labels, 'four', 4).rows.some((r) => r.key === 'icc')).toBe(false);
    expect(interpretationText(repeatedInterpretation(reply, labels, 'Mixed-effects model', 4))).not.toContain('Intraclass');
  });
  it('is in the R script, from the variance components', () => {
    const t: DataTable = createColumnTable('Visits', false);
    const table = { ...t, rowCount: 5, rows: Array.from({ length: 5 }, (_, i) => ({ id: `r${i}`, title: '' })), groups: COMPLETE_83.slice(0, 2).map((c, gi) => ({ ...t.groups[0], id: c.id, name: c.id, observations: c.values.slice(0, 5).map((v, ri) => ({ id: `o${gi}-${ri}`, value: v })) })) } as DataTable;
    const input = repeatedInput(table, 'rm_mixed');
    const script = repeatedRScript(repeatedRequest({ procedure: 'rm_mixed', postHoc: 'pairwise' }, 0.95, input)!, { c1: 'A', c2: 'B' }, 'T');
    expect(script).toContain('icc <- v_s / (v_s + v_e)');
    expect(script).toContain('k * icc / (1 + (k - 1) * icc)');
    expect(script).toContain('reml_profile_interval <- function');
    expect(script).toContain('for (kind in c("subjects", "residual", "icc"))');
  });
});
