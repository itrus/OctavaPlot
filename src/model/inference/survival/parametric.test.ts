import { describe, expect, it } from 'vitest';
import { PAR90_EXPONENTIAL, PAR90_GROUPS, PAR90_LOGNORMAL, PAR90_WEIBULL, PAR90_ZERO } from '../__tests__/parametricReplies';
import { interpretationText } from '../methods';
import { logRankRScript } from '../rScript';
import { logRankRequest, type LogRankInput } from './logrank';
import { readLogRankReply } from './logrankReply';
import { logRankInterpretation, logRankNotes, logRankSheet } from './logrankText';
import { parametricFit } from './parametric';

/**
 * Parametric survival models (contract 90). The references are an independent R run written by hand: the exponential model in closed form (mean time T/d of each group,
 * time ratio of the means, SE of the log ratio sqrt(1/d1 + 1/d0), log-likelihood sum(d log(d/T) - d)) and the Weibull model by optim() on its log-likelihood.
 */

const read = (raw: unknown) => {
  const r = readLogRankReply(raw);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { A: 'A', B: 'B', C: 'C' };
const input: LogRankInput = { groups: PAR90_GROUPS.map((g) => ({ ...g, label: g.id })), notes: [], refusal: null };
const fit = (raw: unknown) => {
  const f = parametricFit(read(raw).results[0].parametric);
  if (!f) throw new Error('no fit');
  return f;
};

describe('the request', () => {
  it('asks for the distribution only when one is chosen', () => {
    expect(logRankRequest({ weights: 'logrank', parametric: 'weibull' }, 0.95, input)?.options).toMatchObject({ parametric: 'weibull' });
    expect('parametric' in (logRankRequest({ weights: 'logrank' }, 0.95, input)?.options ?? {})).toBe(false);
  });
});

describe('the exponential model', () => {
  const f = fit(PAR90_EXPONENTIAL);
  it('has the closed form: time ratios 1.580645 and 0.702509, medians 27.62687, 43.66827, 19.40812, hazard ratios the reciprocals', () => {
    expect(f.groups.map((g) => g.median.value.value)).toEqual([expect.closeTo(27.62687, 4), expect.closeTo(43.66827, 4), expect.closeTo(19.40812, 4)]);
    expect(f.groups[1].timeRatio!.value.value).toBeCloseTo(1.580645, 5);
    expect(f.groups[2].timeRatio!.value.value).toBeCloseTo(0.702509, 5);
    expect(f.groups[1].hazardRatio!.value.value).toBeCloseTo(1 / 1.580645, 5);
    // The interval is exp(log ratio +- 1.959964 SE) with SE sqrt(1/d1 + 1/d0) = 0.5563486.
    expect(f.groups[1].timeRatio!.interval[0].value).toBeCloseTo(Math.exp(Math.log(1.580645) - 1.959964 * 0.5563486), 4);
    expect(f.groups[1].timeRatio!.z.value).toBeCloseTo(Math.log(1.580645) / 0.5563486, 5);
    expect(f.scale).toBeUndefined();
  });
  it('has the log-likelihood -98.31356, AIC 202.6271 and the likelihood-ratio chi-squared 2.307366 on 2 df', () => {
    expect(f.logLik.value).toBeCloseTo(-98.31356, 4);
    expect(f.aic.value).toBeCloseTo(202.6271, 3);
    expect(f.parameters).toBe(3);
    expect(f.lrTest.chiSquare.value).toBeCloseTo(2.307366, 5);
    expect(f.lrTest.df).toBe(2);
  });
});

describe('the Weibull model', () => {
  const f = fit(PAR90_WEIBULL);
  it('matches the likelihood maximised by hand: scale 0.6106436, shape 1.637617, log-likelihood -95.33144, AIC 198.6629', () => {
    expect(f.scale!.value.value).toBeCloseTo(0.6106436, 4);
    expect(f.shape!.value.value).toBeCloseTo(1 / 0.6106436, 4);
    expect(f.shape!.interval[0].value).toBeCloseTo(1 / f.scale!.interval[1].value, 10);
    expect(f.logLik.value).toBeCloseTo(-95.33144, 4);
    expect(f.aic.value).toBeCloseTo(198.6629, 3);
    expect(f.lrTest.chiSquare.value).toBeCloseTo(3.915993, 4);
  });
  it('has the medians 30.48227, 44.1514, 22.79609, the hazard ratios 0.5451451 and 1.609332 and the time ratios exp(0.3704794), exp(-0.290556)', () => {
    expect(f.groups.map((g) => g.median.value.value)).toEqual([expect.closeTo(30.48227, 3), expect.closeTo(44.1514, 3), expect.closeTo(22.79609, 3)]);
    expect(f.groups[1].hazardRatio!.value.value).toBeCloseTo(0.5451451, 4);
    expect(f.groups[2].hazardRatio!.value.value).toBeCloseTo(1.609332, 4);
    expect(f.groups[1].timeRatio!.value.value).toBeCloseTo(Math.exp(0.3704794), 4);
    expect(f.groups[2].timeRatio!.value.value).toBeCloseTo(Math.exp(-0.290556), 4);
    expect(f.groups[0].timeRatio).toBeUndefined();
  });
  it('has the four distributions with their AIC, the lowest at 0 above the others', () => {
    expect(f.distributions.map((d) => d.name)).toEqual(['weibull', 'lognormal', 'loglogistic', 'exponential']);
    expect(Math.min(...f.distributions.map((d) => d.deltaAic.value))).toBe(0);
    expect(f.distributions[3].aic.value).toBeCloseTo(202.6271, 3);
  });
});

describe('the log-normal model', () => {
  it('has no hazard ratio (its hazards are not proportional) and a scale', () => {
    const f = fit(PAR90_LOGNORMAL);
    expect(f.groups.every((g) => g.hazardRatio === undefined)).toBe(true);
    expect(f.scale!.value.value).toBeGreaterThan(0);
    expect(f.shape).toBeUndefined();
  });
});

describe('the sheet, the Interpretation, the notes and the script', () => {
  const reply = read(PAR90_WEIBULL);
  it('has the model rows under the groups and the AIC of each distribution', () => {
    const sheet = logRankSheet(reply, labels, 'four', 4);
    const cell = (key: string, i: number) => sheet.rows.find((r) => r.key === key)?.cells[i];
    expect(cell('pmed', 0)).toBe('30.48');
    expect(cell('ptr', 0)).toBe('1 (reference)');
    expect(cell('ptr', 1)).toBe('1.448');
    expect(cell('phr', 2)).toBe('1.609');
    expect(cell('paic', 3)).toBe('198.7');
    expect(sheet.rows.find((r) => r.key === 'paic-exponential')?.label).toBe('AIC, exponential');
    expect(reply.options.parametric).toBe('weibull');
  });
  it('says the time ratios, the shape and the best distribution, and what the model is', () => {
    const text = interpretationText(logRankInterpretation(reply, labels, 'Log-rank test', 4));
    expect(text).toContain('Weibull model, B against A: time ratio 1.448');
    expect(text).toContain('The Weibull shape is 1.638');
    expect(text).toContain('the hazard rises with time');
    expect(text).toContain('By AIC the distribution that fits best is the Weibull (198.7)');
    expect(text).toContain('accelerated failure time');
  });
  it('keeps the rest of the reply when survreg refuses (a time of 0), with a note', () => {
    const z = read(PAR90_ZERO);
    expect(z.results[0].parametric).toEqual({ distribution: 'weibull', unavailable: 'Invalid survival times for this distribution' });
    expect(z.results[0].cox).toBeDefined();
    expect(logRankNotes(z.results[0], { notes: [] }).some((n) => n.text.includes('No parametric model: Invalid survival times'))).toBe(true);
    expect(logRankSheet(z, labels).rows.some((r) => r.key === 'pmed')).toBe(false);
  });
  it('is in the R script: survreg, the time ratios, the median and the four AIC', () => {
    const script = logRankRScript(logRankRequest({ weights: 'logrank', parametric: 'weibull' }, 0.95, input)!, labels, 'Survival');
    expect(script).toContain('m <- survreg(Surv(time, event) ~ group, data = d2, dist = "weibull")');
    expect(script).toContain('exp(-coef(m)[-1] / m$scale)');
    expect(script).toContain('type = "quantile", p = 0.5');
    expect(script).toContain('for (dd in c("weibull", "lognormal", "loglogistic", "exponential"))');
    expect(logRankRScript(logRankRequest({ weights: 'logrank', parametric: 'lognormal' }, 0.95, input)!, labels, 'S')).not.toContain('Hazard ratio (the proportional-hazards form)');
    expect(logRankRScript(logRankRequest({ weights: 'logrank' }, 0.95, input)!, labels, 'S')).not.toContain('survreg');
  });
});
