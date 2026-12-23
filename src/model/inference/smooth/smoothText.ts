import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { ALPHA, exact, n, pCell, pct, PRECISION_DEFAULT } from '../report';
import type { SmoothResult } from './smoothReply';

/** The smooth trend as a table (a column for each series) and as the curve with its band of a plot. */
type Labels = Record<Id, string>;
type Item = { id: Id; smooth?: SmoothResult };

const fitted = (g: Item): g is Item & { smooth: SmoothResult } => g.smooth !== undefined && g.smooth.unavailable === undefined && g.smooth.edf !== undefined;

export function smoothTables(results: readonly Item[], labels: Labels, level: number, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const have = results.filter(fitted);
  if (have.length === 0) return [];
  const line = (key: string, label: string, f: (s: SmoothResult) => string, g?: (s: SmoothResult) => string) => ({ key, label, cells: have.map((h) => f(h.smooth)), exact: have.map((h) => (g ?? f)(h.smooth)) });
  const verdict = (s: SmoothResult) => (s.p === undefined ? '' : s.p.value < ALPHA ? 'Yes' : 'Not shown');
  const loess = have.every((h) => h.smooth.method === 'loess');
  const sheet: Sheet = {
    corner: loess ? 'Smooth trend (loess)' : 'Smooth trend (mgcv::gam, REML)',
    columns: have.map((h) => ({ id: h.id, label: labels[h.id] ?? h.id })),
    rows: loess
      ? [
        line('edf', 'Effective degrees of freedom (trace of the smoother)', (s) => n(s.edf, precision), (s) => exact(s.edf)),
        line('enp', 'Equivalent number of parameters', (s) => n(s.enp, precision), (s) => exact(s.enp)),
        line('r2', 'R squared', (s) => n(s.rSquared, precision), (s) => exact(s.rSquared)),
        line('sigma', 'Residual SD', (s) => n(s.sigma, precision), (s) => exact(s.sigma)),
        line('span', 'Span', (s) => String(s.span ?? '')),
      ]
      : [
        line('edf', 'Effective degrees of freedom', (s) => n(s.edf, precision), (s) => exact(s.edf)),
        line('f', 'F (Ref.df)', (s) => `${n(s.statistic, precision)} (${n(s.refDf, precision)})`, (s) => exact(s.statistic)),
        line('p', 'P (a trend at all)', (s) => (s.p ? pCell(s.p.value) : ''), (s) => exact(s.p)),
        line('trend', 'Trend shown at the 5% level', verdict),
        ...(have.some((h) => h.smooth.linearTest) ? [
          line('lf', 'F against a straight line (df1, df2)', (s) => (s.linearTest && s.linearTest.unavailable === undefined ? `${n(s.linearTest.statistic, precision)} (${n(s.linearTest.df1, precision)}, ${n(s.linearTest.df2, precision)})` : s.linearTest ? 'NA' : ''), (s) => (s.linearTest && s.linearTest.unavailable === undefined ? exact(s.linearTest.statistic) : '')),
          line('lp', 'P (bent, not a straight line)', (s) => (s.linearTest && s.linearTest.unavailable === undefined ? pCell(s.linearTest.p.value) : s.linearTest ? 'NA' : ''), (s) => (s.linearTest && s.linearTest.unavailable === undefined ? exact(s.linearTest.p) : '')),
          line('bent', 'Bend shown at the 5% level', (s) => (s.linearTest && s.linearTest.unavailable === undefined ? (s.linearTest.p.value < ALPHA ? 'Yes' : 'Not shown') : s.linearTest ? 'a straight line' : '')),
        ] : []),
        line('r2', 'Adjusted R squared', (s) => n(s.rSquaredAdjusted, precision), (s) => exact(s.rSquaredAdjusted)),
        line('dev', 'Deviance explained', (s) => n(s.devianceExplained, precision), (s) => exact(s.devianceExplained)),
        line('sigma', 'Residual SD', (s) => n(s.sigma, precision), (s) => exact(s.sigma)),
        line('k', 'Basis dimension (k)', (s) => String(s.k ?? '')),
      ],
  };
  const straight = have.filter((h) => (h.smooth.edf?.value ?? 2) < 1.5).length;
  const note = [
    loess
      ? `Local regression (stats::loess): at each X a quadratic is fitted to the nearest ${pct(have[0].smooth.span ?? 0.75)} of the points, weighted by distance (tricube). The span sets the smoothness (a larger one is smoother); it is not chosen from the data. The band (the fit ± t × the standard error of predict.loess, ${pct(level)}, t on its look-up degrees of freedom) is approximate and covers the mean curve, not new measurements. There is no test of a trend or of a bend for loess.`
      : 'A penalised regression spline of Y on X (mgcv::gam, y ~ s(x)), with the amount of smoothing chosen from the data by REML. The effective degrees of freedom say how bendy the trend is: about 1 is a straight line.',
    loess ? '' : `The F test is of the smooth against no trend (a flat line); it and the band (the fit ± t × the Bayesian standard error of mgcv, ${pct(level)}, t on the residual degrees of freedom of the model) are approximate, and the band covers the mean curve, not new measurements.`,
    !loess && have.some((h) => h.smooth.linearTest) ? 'The F test against a straight line is the approximate one of mgcv (anova.gam of gam(y ~ x) against the smooth, the scale taken from the smooth): a small P says the trend is bent, not just a line.' : '',
    straight > 0 ? `${straight === 1 ? 'One trend has' : `${straight} trends have`} an effective degrees of freedom below 1.5: a straight line describes ${straight === 1 ? 'it' : 'them'} about as well.` : '',
  ].filter((t) => t !== '').join(' ');
  return [{ label: 'Smooth trend', sheet, note }];
}

/** Why a series has no smooth trend, and a warning that did not stop the fit. */
export function smoothNotes(results: readonly Item[], labels: Labels): Array<{ id: Id; label: string; text: string }> {
  return results.flatMap((g) => {
    const label = labels[g.id] ?? g.id;
    if (g.smooth?.unavailable !== undefined) return [{ id: g.id, label, text: `No smooth trend: ${g.smooth.unavailable}.` }];
    const lt = g.smooth?.linearTest;
    const warns = [...(lt && lt.unavailable !== undefined ? [`No test against a straight line: ${lt.unavailable}.`] : []), ...(g.smooth?.warnings ?? [])].map((text) => ({ id: g.id, label, text }));
    return g.smooth && g.smooth.converged === false ? [{ id: g.id, label, text: 'The smooth trend did not converge.' }, ...warns] : warns;
  });
}

/** What the plot of a series is drawn from (chart/export/smoothPlot.ts): the points, the curve and its band. */
export interface SmoothPlotFit {
  label: string;
  level: number;
  x: number[];
  y: number[];
  curve: { x: number[]; fit: number[]; lower: number[]; upper: number[] };
}

export function smoothPlotFits(results: readonly Item[], labels: Labels, level: number): SmoothPlotFit[] {
  return results.filter(fitted).flatMap((g) => {
    const c = g.smooth.curve, p = g.smooth.points;
    return c && p ? [{ label: labels[g.id] ?? g.id, level, x: p.x, y: p.y, curve: { x: c.x, fit: c.fit, lower: c.confLower, upper: c.confUpper } }] : [];
  });
}
