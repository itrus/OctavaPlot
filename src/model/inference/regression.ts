import type { Analysis, DataTable, Id, RegressionTest } from '../types';
import { normalGrowth } from './growth/growth';
import { correlationInput } from './correlation';
import { STATS_PROTOCOL } from './rReply';
import { normalWeighting } from './models/weighting';
import { segmentedSettings, smoothSettings } from './regressionSettings';
import { normalUnknowns } from './unknowns/unknowns';
import { normalRobust } from './robust/robust';
import { normalIrlsMax, normalRout } from './rout/rout';
import { normalQuantiles } from './quantile/quantile';

/**
 * The input of a linear regression, and the request sent to R (protocol 1, procedure "lm"): the Y of each series of an XY table on its
 * X (the first column), with the line, its coefficients and its analysis of variance table calculated by `lm` in R. The pairs are those
 * of a correlation: a row with X or Y empty or excluded is left out, and replicates are pooled (every replicate is a point of its own).
 * A table that holds means and spreads, and a date, time or duration X, are refused with a reason, never guessed.
 */

interface RegressionSeries {
  id: Id;
  label: string;
  x: number[];
  y: number[];
  /** Cells left out because the other value of the row was empty or excluded. */
  incomplete: number;
}

export interface RegressionInput {
  xLabel: string;
  /** The series with at least one pair, in the order of the table. */
  series: RegressionSeries[];
  /** The names of the series with no pair. */
  empty: string[];
  /** Replicates are pooled: every replicate is a point of its own. */
  pooled: boolean;
  /** Why this table cannot be fitted; null when it can. */
  refusal: string | null;
}

export function regressionInput(table: DataTable): RegressionInput {
  if (table.kind !== 'xy') return { xLabel: '', series: [], empty: [], pooled: false, refusal: 'A linear regression needs an XY table: the X column and the Y series.' };
  if (table.groups[0]?.time) return { xLabel: '', series: [], empty: [], pooled: false, refusal: 'A linear regression needs numbers: the X values here are dates or times.' };
  const c = correlationInput(table, 'xy');
  const refusal = c.refusal === null ? null : c.refusal.replace('correlate', 'fit a line to').replace('A correlation needs', 'A linear regression needs');
  return { xLabel: c.xLabel, series: c.series, empty: c.empty, pooled: c.pooled, refusal };
}

/** The line has an intercept unless it is forced through the origin. */
export const DEFAULT_REGRESSION_TEST: RegressionTest = { origin: false };

/** What a regression the user makes now starts with: the robust fit (contract 95). Settings with none (an older file) stay least squares. */
export const NEW_REGRESSION_TEST: RegressionTest = { origin: false, irls: true };

/** The highest degree of a polynomial: what the server takes. */
export const MAX_POLYNOMIAL_DEGREE = 10;

/** The degree of the polynomial of the settings: 1 (a straight line) unless a whole number from 2 to 10 is given (with or without the origin). */
export const polynomialDegree = (test: Partial<RegressionTest>): number =>
  test.degree !== undefined && Number.isInteger(test.degree) && test.degree >= 2 && test.degree <= MAX_POLYNOMIAL_DEGREE ? test.degree : 1;

/** The powers of Y that can be fitted in place of Y (0 = log Y), as the server takes them; 1 (Y as it is) is the default and is not listed. */
export const Y_POWERS: readonly number[] = [-2, -1, -0.5, 0, 0.5, 2];

/** A power of Y in words. */
export const powerName = (power: number): string => ({ '-2': '1/Y²', '-1': '1/Y', '-0.5': '1/√Y', '0': 'log Y', '0.5': '√Y', '2': 'Y²' } as Record<string, string>)[String(power)] ?? 'Y';

/** The power of Y of the settings: 1 (Y as it is) unless one of Y_POWERS is given and the fit is not through the origin. */
export const yPower = (test: Partial<RegressionTest>): number => (!test.origin && test.power !== undefined && Y_POWERS.includes(test.power) ? test.power : 1);

/**
 * The model to compare with (contract 41): its origin and degree (1 to 10), or undefined when there is none, when it is the model fitted, or when it goes through
 * the origin and Y is fitted as a power (the server fits no power of Y through the origin).
 */
export function comparedModel(test: Partial<RegressionTest>): { origin: boolean; degree: number } | undefined {
  const c = test.compareWith;
  if (!c) return undefined;
  if (test.weighting === 'power' && yPower(test) === 1) return undefined;
  const origin = c.origin === true;
  const degree = polynomialDegree(c);
  if (origin === (test.origin === true) && degree === polynomialDegree(test)) return undefined;
  if (origin && yPower(test) !== 1) return undefined;
  return { origin, degree };
}

/** A linear model in words, as R names it: "a straight line", "a polynomial of degree 2 through the origin". */
export const linearModelLabel = (origin: boolean, degree: number): string => `${degree > 1 ? `a polynomial of degree ${degree}` : 'a straight line'}${origin ? ' through the origin' : ''}`;

/** The settings as they are kept: the origin, a degree above 1, a power other than 1 (never with the origin), fixed weights (never with a power of Y) and a model to compare with only. */
export const normalRegressionTest = (test: RegressionTest): RegressionTest => {
  // Growth curves (contract 94) have no other option.
  const growth = normalGrowth(test.growth);
  if (growth) return { origin: false, growth };
  const degree = polynomialDegree(test);
  // The robust fit alone (contract 95): only the origin and the degree go with it.
  if (test.irls === true) return { origin: test.origin === true, irls: true, ...(normalIrlsMax(test.irlsMax) !== undefined ? { irlsMax: test.irlsMax } : {}), ...(degree > 1 ? { degree } : {}) };
  const power = yPower(test);
  const other = comparedModel(test);
  const weighting = power === 1 ? normalWeighting(test.weighting) : undefined;
  const unknowns = degree === 1 && power === 1 && !weighting ? normalUnknowns(test.unknowns) : undefined;
  const robust = degree === 1 && power === 1 && !weighting ? normalRobust(test.robust) : undefined;
  const rout = power === 1 && !weighting ? normalRout(test.rout) : undefined;
  const smooth = test.smooth === true && !weighting;
  const segmented = test.segmented === true && !weighting;
  const quantiles = degree === 1 && power === 1 && !weighting ? normalQuantiles(test.quantiles) : undefined;
  const compareLines = test.compareLines === true && test.origin !== true && degree === 1 && power === 1 && !weighting;
  return { origin: test.origin === true, ...(rout !== undefined ? { rout } : {}), ...(compareLines ? { compareLines: true as const } : {}), ...(unknowns ? { unknowns } : {}), ...(robust ? { robust } : {}), ...(quantiles ? { quantiles } : {}), ...(smooth ? { smooth: true as const, ...smoothSettings(test) } : {}), ...(segmented ? { segmented: true as const, ...segmentedSettings(test) } : {}), ...(degree > 1 ? { degree } : {}), ...(power !== 1 ? { power } : {}), ...(weighting ? { weighting } : {}), ...(other ? { compareWith: { origin: other.origin, ...(other.degree > 1 ? { degree: other.degree } : {}) } } : {}) };
};

/** Whether the settings write anything: the usual line with no comparison has no settings. */
export const regressionTestWritten = (test: RegressionTest): boolean => test.origin || test.degree !== undefined || test.power !== undefined || test.weighting !== undefined || test.compareWith !== undefined || test.unknowns !== undefined || test.robust !== undefined || test.irls !== undefined || test.rout !== undefined || test.quantiles !== undefined || test.growth !== undefined || test.smooth !== undefined || test.segmented !== undefined || test.compareLines !== undefined;

export const regressionTestOf = (analysis: Pick<Analysis, 'regression'>): RegressionTest => ({ ...DEFAULT_REGRESSION_TEST, ...analysis.regression });

/**
 * The request of protocol 1 (null when the table is refused). `origin` is sent only when it is true and `degree` only above 1, so that the request of a
 * line with an intercept stays what it was (and so does the result kept with an older analysis).
 */
export function regressionRequest(level: number, input: RegressionInput, test: RegressionTest = DEFAULT_REGRESSION_TEST) {
  if (input.refusal) return null;
  if (test.irls) {
    const degree = polynomialDegree(test);
    test = { origin: test.origin === true, irls: true, ...(normalIrlsMax(test.irlsMax) !== undefined ? { irlsMax: test.irlsMax } : {}), ...(degree > 1 ? { degree } : {}) };
  }
  return {
    protocol: STATS_PROTOCOL,
    procedure: 'lm' as const,
    options: { level, ...(test.origin ? { origin: true as const } : {}), ...(polynomialDegree(test) > 1 ? { degree: polynomialDegree(test) } : {}), ...(yPower(test) !== 1 ? { power: yPower(test) } : {}), ...(yPower(test) === 1 && normalWeighting(test.weighting) ? { weighting: normalWeighting(test.weighting) } : {}), ...(comparedModel(test) ? { compareWith: comparedModel(test) } : {}), ...(test.irls ? { irls: true as const } : {}), ...(test.irlsMax !== undefined ? { irlsMax: test.irlsMax } : {}), ...(normalRegressionTest(test).rout !== undefined ? { rout: normalRegressionTest(test).rout } : {}), ...(normalRegressionTest(test).unknowns ? { unknowns: normalRegressionTest(test).unknowns } : {}), ...(normalRegressionTest(test).robust ? { robust: normalRegressionTest(test).robust } : {}), ...(normalRegressionTest(test).quantiles ? { quantiles: normalRegressionTest(test).quantiles } : {}), ...(normalRegressionTest(test).smooth ? { smooth: true as const, ...smoothSettings(normalRegressionTest(test)) } : {}), ...(normalRegressionTest(test).segmented ? { segmented: true as const, ...segmentedSettings(normalRegressionTest(test)) } : {}), ...(normalRegressionTest(test).compareLines ? { compareLines: true as const } : {}) },
    input: { design: 'xy' as const, series: input.series.map((s) => ({ id: s.id, x: s.x, y: s.y })) },
  };
}
export type RegressionRequest = NonNullable<ReturnType<typeof regressionRequest>>;

/** The request of the analysis of a table, as text: what a stored result is keyed by and what the graph checks it against; null when there is none. */
export function regressionKey(table: DataTable, level: number, test: RegressionTest = DEFAULT_REGRESSION_TEST): string | null {
  const request = regressionRequest(level, regressionInput(table), test);
  return request === null ? null : JSON.stringify(request);
}
