import type { NonlinearModel, NonlinearTest } from '../../types';
import { NONLINEAR_INFO, nonlinearParameters, type NonlinearInput } from '../nonlinear/nonlinear';
import { STATS_PROTOCOL } from '../rReply';

/**
 * The nonlinear mixed-effects model of an XY table (contract 93, plan item 7.10), a choice of the Options of the nonlinear regression: every Y series is
 * one subject (an experiment, an animal, a plate) with the same curve, whose parameters have shared average values and, for those chosen as random,
 * a deviation of each subject (nlme::nlme). The request is the pairs of the nonlinear regression and the parameters that vary between subjects.
 */

/** The parameter that most often varies between subjects of each curve (the position of a dose-response curve, the rate of a decay), the first choice of the Options window. */
const LOCATION: Record<NonlinearModel, string> = {
  dr4: 'ec50', dr3: 'ec50', hyperbola: 'kd', expDecay: 'k', expGrowth: 'k', logistic: 'xmid', gompertz: 'xi', gaussian: 'mu', substrate: 'km', weibull: 'lrc', twoPhase: 'kslow', twoSite: 'kd1',
};

/** The key of that parameter on the scale of X in use (the LogEC50 when X is the logarithm of the concentration). */
export function defaultRandom(model: NonlinearModel, xScale: NonlinearTest['xScale']): string {
  const key = LOCATION[model];
  return key === 'ec50' && NONLINEAR_INFO[model].doseResponse && xScale === 'log10' ? 'logec50' : key;
}

/** The parameters chosen as random, as they are kept: the parameters of the curve (on this scale of X), once each, in the order of the curve; the first choice when none is left. */
export function normalRandom(random: readonly string[] | undefined, model: NonlinearModel, xScale: NonlinearTest['xScale']): string[] {
  const keys = nonlinearParameters(model, NONLINEAR_INFO[model].doseResponse ? xScale : 'conc').map((p) => p.key);
  const kept = keys.filter((k) => random?.includes(k));
  return kept.length > 0 ? kept : [defaultRandom(model, NONLINEAR_INFO[model].doseResponse ? xScale : 'conc')];
}

/** The request of protocol 1 (null when the table is refused). */
export function nlMixedRequest(test: NonlinearTest, level: number, input: NonlinearInput) {
  if (input.refusal || !test.mixed) return null;
  const dose = NONLINEAR_INFO[test.model].doseResponse;
  const xScale = dose ? test.xScale : ('conc' as const);
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'nonlinear_mixed' as const,
    options: { level, model: test.model, xScale, random: normalRandom(test.mixed.random, test.model, xScale) },
    input: { design: 'xy' as const, series: input.series.map((s) => ({ id: s.id, x: s.x, y: s.y })) },
  };
}
export type NlMixedRequest = NonNullable<ReturnType<typeof nlMixedRequest>>;
