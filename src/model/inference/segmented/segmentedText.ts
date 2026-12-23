import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { exact, n, pCell, pct, span, spanExact, PRECISION_DEFAULT } from '../report';
import type { SegmentedResult } from './segmentedReply';

/** The segmented regression as a table (a column for each series) and as the two lines of a plot. */
type Labels = Record<Id, string>;
type Item = { id: Id; segmented?: SegmentedResult };

const fitted = (g: Item): g is Item & { segmented: SegmentedResult & Required<Pick<SegmentedResult, 'breakpoint' | 'coefficients'>> } =>
  g.segmented !== undefined && g.segmented.unavailable === undefined && g.segmented.breakpoint !== undefined && g.segmented.coefficients !== undefined;

export function segmentedTables(results: readonly Item[], labels: Labels, level: number, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const have = results.filter(fitted);
  if (have.length === 0) return [];
  const line = (key: string, label: string, f: (s: (typeof have)[number]['segmented']) => string, g?: (s: (typeof have)[number]['segmented']) => string) => ({ key, label, cells: have.map((h) => f(h.segmented)), exact: have.map((h) => (g ?? f)(h.segmented)) });
  const coef = (name: string) => (s: (typeof have)[number]['segmented']) => s.coefficients.find((c) => c.name === name);
  const slope = (key: string, label: string, name: string) => [
    line(key, label, (s) => n(coef(name)(s)?.estimate, precision), (s) => exact(coef(name)(s)?.estimate)),
    line(`${key}Ci`, `${label}: ${pct(level)} interval`, (s) => { const c = coef(name)(s); return c ? span(c.interval, precision) : ''; }, (s) => { const c = coef(name)(s); return c ? spanExact(c.interval) : ''; }),
  ];
  const jumped = have.some((h) => h.segmented.coefficients.some((c) => c.name === 'Jump'));
  const given = have.filter((h) => h.segmented.breakpoint.fixed).length;
  const sheet: Sheet = {
    corner: 'Segmented regression (two lines joined at a breakpoint)',
    columns: have.map((h) => ({ id: h.id, label: labels[h.id] ?? h.id })),
    rows: [
      line('psi', 'Breakpoint (X)', (s) => n(s.breakpoint.estimate, precision), (s) => exact(s.breakpoint.estimate)),
      line('psiSe', 'Breakpoint: standard error', (s) => (s.breakpoint.fixed ? 'given' : n(s.breakpoint.se, precision)), (s) => (s.breakpoint.fixed ? 'given' : exact(s.breakpoint.se))),
      line('psiCi', `Breakpoint: ${pct(level)} profile interval`, (s) => (s.breakpoint.fixed ? 'given' : `${span(s.breakpoint.interval, precision)}${s.breakpoint.lowerAtEdge || s.breakpoint.upperAtEdge ? ' (at the edge)' : ''}`), (s) => (s.breakpoint.fixed ? 'given' : spanExact(s.breakpoint.interval))),
      ...slope('before', 'Slope before', 'Slope before'),
      ...slope('after', 'Slope after', 'Slope after'),
      line('change', 'Change of slope', (s) => n(coef('Slope change')(s)?.estimate, precision), (s) => exact(coef('Slope change')(s)?.estimate)),
      line('changeP', 'Change of slope: P', (s) => { const p = coef('Slope change')(s)?.p; return p ? pCell(p.value) : ''; }, (s) => exact(coef('Slope change')(s)?.p)),
      ...(jumped
        ? [
            line('jump', 'Jump at the breakpoint', (s) => n(coef('Jump')(s)?.estimate, precision), (s) => exact(coef('Jump')(s)?.estimate)),
            line('jumpCi', `Jump: ${pct(level)} interval`, (s) => { const c = coef('Jump')(s); return c ? span(c.interval, precision) : ''; }, (s) => { const c = coef('Jump')(s); return c ? spanExact(c.interval) : ''; }),
            line('jumpP', 'Jump: P', (s) => { const p = coef('Jump')(s)?.p; return p ? pCell(p.value) : ''; }, (s) => exact(coef('Jump')(s)?.p)),
          ]
        : []),
      line('intercept', 'Intercept', (s) => n(coef('Intercept')(s)?.estimate, precision), (s) => exact(coef('Intercept')(s)?.estimate)),
      line('f', 'F against one straight line (df1, df2)', (s) => (s.comparison ? `${n(s.comparison.statistic, precision)} (${s.comparison.df1}, ${s.comparison.df2})` : ''), (s) => exact(s.comparison?.statistic)),
      line('p', 'P against one straight line (approximate)', (s) => (s.comparison ? pCell(s.comparison.p.value) : ''), (s) => exact(s.comparison?.p)),
      line('r2', 'R squared', (s) => n(s.rSquared, precision), (s) => exact(s.rSquared)),
      line('sigma', 'Residual SD', (s) => n(s.sigma, precision), (s) => exact(s.sigma)),
    ],
  };
  const edge = have.filter((h) => h.segmented.breakpoint.lowerAtEdge || h.segmented.breakpoint.upperAtEdge).length;
  const note = [
    `Y = B0 + B1 X + B2 max(0, X − breakpoint)${jumped ? ' + B3 [X > breakpoint]' : ''}: ${given === have.length ? 'the breakpoint is the one given, so the fit is a linear regression conditional on it' : 'the breakpoint is searched by profiling the residual sum of squares over every X between the second smallest and the second largest different X, then the parameters are fitted by nls'}. The slope after is B1 + B2.${jumped ? ' B3 is the jump: the step of the line at the breakpoint (the line after is higher by B3 than the line before carried on).' : ''}`,
    given === have.length ? 'A given breakpoint has no standard error or interval; the standard errors and t tests of the lines are conditional on it (n − 3 degrees of freedom, n − 4 with a jump). The F test against one straight line is then exact, on the degrees of freedom shown.' : `The interval of the breakpoint is the profile one: the values whose residual sum of squares is within the F limit (${pct(level)}, 1 and n − ${jumped ? '5' : '4'} df) of the least. It need not be symmetric. The standard error is the nls one and the t tests are on n − ${jumped ? '5' : '4'} degrees of freedom (a jump is tested conditionally on the breakpoint). The F test against one straight line is approximate: when the breakpoint is estimated the usual F distribution does not hold, so read a P near the limit with care.`,
    edge > 0 ? `${edge === 1 ? 'One interval reaches' : `${edge} intervals reach`} the edge of the range searched: the data do not pin the breakpoint on that side.` : '',
  ].filter((t) => t !== '').join(' ');
  return [{ label: 'Segmented regression', sheet, note }];
}

/** Why a series has no segmented regression, and a warning that did not stop the fit. */
export function segmentedNotes(results: readonly Item[], labels: Labels): Array<{ id: Id; label: string; text: string }> {
  return results.flatMap((g) => {
    const label = labels[g.id] ?? g.id;
    if (g.segmented?.unavailable !== undefined) return [{ id: g.id, label, text: `No segmented regression: ${g.segmented.unavailable}.` }];
    const warns = (g.segmented?.warnings ?? []).map((text) => ({ id: g.id, label, text }));
    return g.segmented?.breakpoint?.seMethod === 'conditional' && g.segmented.breakpoint.fixed !== true ? [{ id: g.id, label, text: 'The standard error of the breakpoint is not available (it is not found when a jump is fitted, or when nls fails): the standard errors of the lines are those at the breakpoint found.' }, ...warns] : warns;
  });
}

/** What the plot of a series is drawn from (chart/export/segmentedPlot.ts): the points, the two lines and the breakpoint with its interval. */
export interface SegmentedPlotFit {
  label: string;
  level: number;
  x: number[];
  y: number[];
  curve: { x: number[]; fit: number[] };
  breakpoint: { estimate: number; lower: number; upper: number };
}

export function segmentedPlotFits(results: readonly Item[], labels: Labels, level: number): SegmentedPlotFit[] {
  return results.filter(fitted).flatMap((g) => {
    const c = g.segmented.curve, p = g.segmented.points, b = g.segmented.breakpoint;
    return c && p ? [{ label: labels[g.id] ?? g.id, level, x: p.x, y: p.y, curve: c, breakpoint: { estimate: b.estimate.value, lower: b.interval[0].value, upper: b.interval[1].value } }] : [];
  });
}
