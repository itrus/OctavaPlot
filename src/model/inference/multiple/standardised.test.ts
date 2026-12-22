import { describe, expect, it } from 'vitest';
import { BETA58, BETA_LOG58, BETA_ORIGIN58 } from '../__tests__/contract58Replies';
import { interpretationText } from '../methods';
import { multipleRScript } from '../rScript';
import { multipleInterpretation, multipleSheet } from './multipleText';
import { readMultipleReply } from './multipleReply';

const read = (reply: unknown) => {
  const r = readMultipleReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { y: 'Growth', a: 'Dose', b: 'Weight' };

describe('the standardised coefficients and partial correlations read from R', () => {
  it('match lm run by hand (and lm of the scaled variables): beta 1.005055 and -0.006383, SE 0.049584, partial 0.991589 and -0.048597, semipartial 0.335552 and -0.002131', () => {
    const [a, b] = read(BETA58).results[0].coefficients.slice(1);
    expect(a.beta!.value).toBeCloseTo(1.005054704, 8);
    expect(b.beta!.value).toBeCloseTo(-0.0063828228, 8);
    expect(a.betaSe!.value).toBeCloseTo(0.049583716, 8);
    expect(a.betaInterval![0].value).toBeCloseTo(0.8878078, 6);
    expect(a.partial!.value).toBeCloseTo(0.991588755, 8);
    expect(b.partial!.value).toBeCloseTo(-0.0485972012, 8);
    expect(a.semipartial!.value).toBeCloseTo(0.335551585, 8);
    expect(b.semipartial!.value).toBeCloseTo(-0.0021309948, 8);
    expect(read(BETA58).results[0].coefficients[0].beta).toBeUndefined();
  });
  it('are those of the power of Y when one is fitted, and absent through the origin', () => {
    expect(read(BETA_LOG58).results[0].coefficients[1].beta!.value).toBeCloseTo(1.22900294653, 8);
    expect(read(BETA_ORIGIN58).results[0].coefficients.every((c) => c.beta === undefined)).toBe(true);
  });
});

describe('the sheet, the words and the script', () => {
  it('adds the three columns after the VIF only when there are standardised coefficients', () => {
    const sheet = multipleSheet(read(BETA58), labels, 'none', 4);
    expect(sheet.columns.map((c) => c.label).slice(-4)).toEqual(['VIF', 'Std. beta', 'Partial r', 'Semipartial r']);
    const row = sheet.rows.find((r) => r.key === 'c1')!;
    expect(row.cells.slice(-3)).toEqual(['1.005', '0.9916', '0.3356']);
    expect(sheet.rows.find((r) => r.key === 'c0')!.cells.slice(-3)).toEqual(['', '', '']);
    expect(multipleSheet(read(BETA_ORIGIN58), labels, 'none').columns.map((c) => c.id)).not.toContain('beta');
  });
  it('says which predictor has the largest effect in SDs, and explains the three measures', () => {
    const text = interpretationText(multipleInterpretation(read(BETA58), labels, 'Multiple regression', { averaged: false }));
    expect(text).toContain('Dose has the largest effect on Growth (standardised coefficient 1.005), then Weight (-0.006383)');
    expect(text).toContain('semipartial correlation');
    expect(interpretationText(multipleInterpretation(read(BETA_ORIGIN58), labels, 'Multiple regression', { averaged: false }))).not.toContain('standardised coefficient');
  });
  it('is written in base R, and not through the origin only', () => {
    const request = { protocol: 1 as const, procedure: 'multiple_lm' as const, options: { level: 0.95, dependent: 'y', predictors: ['a', 'b'] }, input: { design: 'variables' as const, variables: [{ id: 'y', values: [1, 2, 3, 4, 5] }, { id: 'a', values: [1, 2, 3, 5, 4] }, { id: 'b', values: [2, 1, 2, 1, 5] }] } };
    expect(multipleRScript(request, labels, 'T')).toContain('beta = coef(fit)[-1] * sapply(X, sd) / sd(d[[1]])');
    expect(multipleRScript({ ...request, options: { ...request.options, origin: true } }, labels, 'T')).not.toContain('semipartial');
  });
});
