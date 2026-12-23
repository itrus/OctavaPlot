import { isObj } from '../../../util/isObj';
import type { SheetRow } from '../../project/resultSheet';
import { b, r, type Rich } from '../methods';
import { exact, fmt, n, pCell, pText, PRECISION_DEFAULT, sheetRows, span, spanExact, type ResultNote } from '../report';
import { need, readInterval, readNum, ShapeError, type RInterval, type RNum } from '../rReply';

/**
 * The variance power of weights estimated from the data (contract 68, options.weighting "power"): the variance of a point is taken as σ²·|fit|^(2θ) and the server
 * estimates θ with the fit. Read from the `variancePower` of a result of the linear or the nonlinear regression.
 */
export interface VariancePower {
  theta: RNum;
  /** The profile-likelihood interval of θ; an end the fit did not reach is NA. */
  interval: RInterval;
  /** The likelihood-ratio statistic of θ = 0 (the unweighted fit) on 1 df, and its P value. */
  statistic: RNum;
  p: RNum;
  rounds: number;
  converged: boolean;
  atBound: boolean;
}

export function readVariancePower(v: unknown, at: string): VariancePower | undefined {
  if (v === undefined || v === null) return undefined;
  if (!isObj(v)) throw new ShapeError(at);
  return {
    theta: readNum(v.theta, `${at}.theta`),
    interval: readInterval(v.interval, `${at}.interval`),
    statistic: readNum(v.statistic, `${at}.statistic`),
    p: readNum(v.p, `${at}.p`),
    rounds: need(typeof v.rounds === 'number' ? v.rounds : undefined, `${at}.rounds`),
    converged: v.converged === true,
    atBound: v.atBound === true,
  };
}

/** The rows of the sheet for the variance power: θ with its interval, and the test of θ = 0. None when no series has one. */
export function variancePowerSheetRows<T>(items: readonly T[], of: (g: T) => VariancePower | undefined, precision = PRECISION_DEFAULT): SheetRow[] {
  const all = items.map(of);
  if (!all.some((v) => v !== undefined)) return [];
  const { row } = sheetRows(items.map((_, i) => i));
  const each = (f: (v: VariancePower) => string) => (i: number) => {
    const v = all[i];
    return v ? f(v) : '';
  };
  return [
    row('vp', 'Estimated weights', each((v) => (v.converged ? '' : 'not converged'))),
    row('vpTheta', 'Variance power θ (variance ∝ |fit|^(2θ))', each((v) => n(v.theta, precision)), each((v) => exact(v.theta)), { indent: true }),
    row('vpCi', 'Interval of θ (profile)', each((v) => span(v.interval, precision)), each((v) => spanExact(v.interval)), { indent: true }),
    row('vpChi', 'χ² of θ = 0 (1 df)', each((v) => n(v.statistic, precision)), each((v) => exact(v.statistic)), { indent: true }),
    row('vpP', 'P value', each((v) => pCell(v.p.value)), each((v) => exact(v.p)), { indent: true }),
  ];
}

/** What a θ means, in words: 0 an even spread, near 0.5 a variance in proportion to the value, near 1 a spread in proportion to it. */
const meaning = (theta: number): string =>
  Math.abs(theta) < 0.25 ? 'about an even spread' : theta < 0 ? 'a spread that falls as the value rises' : theta < 0.75 ? 'a variance that rises about in proportion to the value' : theta < 1.25 ? 'a spread that rises about in proportion to the value' : 'a spread that rises faster than the value';

/** The sentence of the Interpretation for a series with estimated weights. */
export function variancePowerSentence(label: string, v: VariancePower, level: string, precision = PRECISION_DEFAULT): Rich {
  const F = (x: number) => fmt(x, precision);
  const t = v.theta.value;
  const significant = v.p.value <= 0.05;
  return r`${b(label)}: the variance was estimated as proportional to |fit|^(2θ) with ${b(`θ = ${F(t)}`)} (${level} CI [${F(v.interval[0].value)}, ${F(v.interval[1].value)}]), ${meaning(t)}; the weights improved the fit ${significant ? 'statistically significantly' : 'not statistically significantly'} over an unweighted fit (χ² = ${F(v.statistic.value)} on 1 df, ${pText(v.p.value)}).`;
}

/** The notes of a series with estimated weights: a θ that is not converged or is at its limit. */
export function variancePowerNotes(id: string, label: string, v: VariancePower | undefined): ResultNote[] {
  if (!v) return [];
  const out: ResultNote[] = [];
  if (!v.converged) out.push({ id, label, text: `The estimate of θ did not converge in ${v.rounds} rounds, so the weights are approximate.` });
  if (v.atBound) out.push({ id, label, text: 'θ reached the limit of −5 to 5: the variance does not follow a power of the fit, and the weights are not trustworthy.' });
  return out;
}
