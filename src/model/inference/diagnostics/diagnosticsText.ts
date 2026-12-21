import type { Sheet, SheetRow } from '../../project/resultSheet';
import { b, r, type Rich } from '../methods';
import type { RNum } from '../rReply';
import { ALPHA, exact, fineDigits, fmt, n, pCell, pct, pText, PRECISION_DEFAULT, type ResultNote } from '../report';
import { leverageOnly, type BoxCoxCheck, type FitDiagnostics } from './diagnosticsReply';

/**
 * The checks of a linear fit (diagnosticsReply.ts) as rows of a results sheet, a sheet of the points (the Residuals tab), sentences of the
 * Interpretation and notes: the same for the linear and the multiple regression.
 */

/** One test of the checks: its statistic in words and as numbers, and its P value. Empty when the result has no checks or the test was not made. */
export interface CheckLine {
  key: string;
  label: string;
  value: string;
  full: string;
  p?: RNum;
  /** Whether the test has a P value, and what kind when it is not the usual one ("two-sided", "Bonferroni"). */
  pKind?: string;
}

/** The label of the P value of a test. */
export const pLabelOf = (line: Pick<CheckLine, 'pKind'>): string => (line.pKind ? `P value (${line.pKind})` : 'P value');

const count = (v: number | undefined) => (v === undefined ? '' : String(v));

/** The powers of Y of the usual ladder in words. */
const POWER_NAMES: Readonly<Record<string, string>> = { '-2': '1/Y²', '-1': '1/Y', '-0.5': '1/√Y', '0': 'log Y', '0.5': '√Y', '1': 'Y as it is', '2': 'Y²' };
const powerName = (lambda: number): string => POWER_NAMES[String(lambda)] ?? `Y^${lambda}`;

/** An end of the Box-Cox interval: R sends no number for an end beyond the range it searched (λ from -5 to 5). */
const powerEnd = (v: RNum | undefined, side: 'lower' | 'upper', show: (x: number) => string): string =>
  v === undefined ? '' : Number.isFinite(v.value) ? show(v.value) : side === 'lower' ? 'below -5' : 'above 5';

/** The transformation the Box-Cox power suggests, in words. */
const suggestion = (bc: BoxCoxCheck): string =>
  bc.suggested === undefined ? 'none of the usual powers is in the interval' : bc.suggested === 1 ? 'none (Y as it is)' : `${powerName(bc.suggested)} (λ = ${bc.suggested})`;

/** The tests in a fixed order, so that the rows of several series line up; `d` undefined gives the labels with empty values. */
export function checkLines(d: FitDiagnostics | undefined, precision = PRECISION_DEFAULT): CheckLine[] {
  const fine = fineDigits(precision);
  const ok = <T extends { unavailable?: string }>(t: T | undefined): T | undefined => (t && t.unavailable === undefined ? t : undefined);
  const sw = ok(d?.normality);
  const bp = ok(d?.variance);
  const dw = ok(d?.durbinWatson);
  const runs = ok(d?.runs);
  const lof = ok(d?.lackOfFit);
  const out = ok(d?.outlier);
  const nls = d?.fit === 'nls';
  const legacy = leverageOnly(d);
  const bc = ok(d?.boxCox);
  const interval = (show: (x: number) => string) => (bc?.lambda ? `${show(bc.lambda.value)} [${powerEnd(bc.interval?.[0], 'lower', show)}, ${powerEnd(bc.interval?.[1], 'upper', show)}]` : '');
  // The Box-Cox lines only for a result that has them (a linear fit since contract 39).
  const boxCox: CheckLine[] = d?.boxCox === undefined ? [] : [
    { key: 'bc', label: `Box-Cox power of Y, λ${bc?.level !== undefined ? ` (${pct(bc.level)} CI)` : ''}`, value: interval((x) => fmt(x, fine)), full: interval(String) },
    { key: 'bc1', label: 'Box-Cox: Y as it is (λ = 1), likelihood ratio χ²(1)', value: n(bc?.none?.statistic, precision), full: exact(bc?.none?.statistic), p: bc?.none?.p, pKind: '' },
    { key: 'bc0', label: 'Box-Cox: log Y (λ = 0), likelihood ratio χ²(1)', value: n(bc?.log?.statistic, precision), full: exact(bc?.log?.statistic), p: bc?.log?.p, pKind: '' },
    { key: 'bcs', label: 'Suggested transformation of Y', value: bc ? suggestion(bc) : '', full: bc ? suggestion(bc) : '' },
  ];
  return [
    { key: 'sw', label: 'Normality of the residuals (Shapiro-Wilk W)', value: n(sw?.W, fine), full: exact(sw?.W), p: sw?.p, pKind: '' },
    { key: 'bp', label: `Constant spread (Breusch-Pagan${nls ? ' on the fitted value' : ''}${bp?.df !== undefined ? `, df ${bp.df}` : ''})`, value: n(bp?.statistic, precision), full: exact(bp?.statistic), p: bp?.p, pKind: '' },
    { key: 'dw', label: `Independence (Durbin-Watson, in the order of ${d?.order === 'rows' ? 'the rows' : 'X'})`, value: n(dw?.statistic, fine), full: exact(dw?.statistic), p: dw?.p, pKind: 'two-sided' },
    { key: 'runs', label: 'Runs of the signs of the residuals (expected)', value: runs ? `${count(runs.runs)} (${n(runs.expected, fine)})` : '', full: runs ? `${count(runs.runs)} (${exact(runs.expected)})` : '', p: runs?.p, pKind: 'too few runs' },
    { key: 'lof', label: `Lack of fit (F${lof ? `, df ${count(lof.df1)}, ${count(lof.df2)}` : ''})`, value: n(lof?.statistic, precision), full: exact(lof?.statistic), p: lof?.p, pKind: '' },
    ...(legacy ? [] : [{ key: 'out', label: `Largest studentised residual (${nls ? 'tangent plane, ' : ''}t${out?.df !== undefined ? `, df ${out.df}` : ''})`, value: n(out?.studentized, precision), full: exact(out?.studentized), p: out?.bonferroni, pKind: 'Bonferroni' }]),
    ...boxCox,
    { key: 'infl', label: legacy ? 'Points of high leverage' : 'Influential points', value: d ? String(d.influential) : '', full: d ? String(d.influential) : '' },
  ];
}

/**
 * The rows of the checks for a sheet with a column for each series (the linear regression): a heading, then each test with its P value under it.
 * None when no result has checks (a result kept from before contract 36).
 */
export function checkSheetRows<T>(items: readonly T[], of: (g: T) => FitDiagnostics | undefined, precision = PRECISION_DEFAULT): SheetRow[] {
  if (!items.some((g) => of(g) !== undefined)) return [];
  const lines = items.map((g) => checkLines(of(g), precision));
  const labels = checkLines(items.map(of).find((d) => d !== undefined), precision);
  const rows: SheetRow[] = [{ key: 'chk', label: 'Checks of the fit', cells: items.map(() => ''), exact: items.map(() => '') }];
  labels.forEach((line) => {
    // By key: a series without checks lists every line, one with them only those of its kind of fit.
    const same = lines.map((l) => l.find((c) => c.key === line.key));
    rows.push({ key: `chk-${line.key}`, label: line.label, cells: same.map((c) => c?.value ?? ''), exact: same.map((c) => c?.full ?? ''), indent: true });
    if (line.pKind !== undefined) rows.push({ key: `chk-${line.key}-p`, label: pLabelOf(line), cells: same.map((c) => (c?.p ? pCell(c.p.value) : '')), exact: same.map((c) => exact(c?.p)), indent: true });
  });
  return rows;
}

/** One fit of the Residuals tab: its name, its checks, and the X and Y of each point when the fit has one X. */
export interface PointsOf {
  label: string;
  d: FitDiagnostics;
  x?: readonly number[];
  y?: readonly number[];
}

/** The table of one fit on its own Residuals tab (a tab for each data set): its name and its sheet. */
export interface PointsTable {
  label: string;
  sheet: Sheet;
}

/** A table of the points of each fit, each for a tab of its own; none when no fit has its checks. */
export function pointsSheets(fits: readonly PointsOf[], kind: 'xy' | 'rows', precision = PRECISION_DEFAULT, yLabel = 'Y'): PointsTable[] {
  return fits.map((f) => ({ label: f.label, sheet: pointsSheet([f], kind, precision, yLabel) }));
}

/** The points of fits in one sheet: a row for each point (a heading row for each fit when there are several), its residuals and the measures of its influence. `yLabel`: what was fitted (log Y, ...). */
function pointsSheet(fits: readonly PointsOf[], kind: 'xy' | 'rows', precision = PRECISION_DEFAULT, yLabel = 'Y'): Sheet {
  const coefficientNames = fits[0]?.d.points.dfbetas.map((c) => c.name) ?? [];
  // A nonlinear fit had no covariance ratio or DFBETAS before contract 41; one from before contract 40 has no influence measures but its leverage, and flags a point by its leverage only.
  const legacy = leverageOnly(fits[0]?.d);
  const lm = fits[0]?.d.fit !== 'nls' || fits[0]?.d.points.covRatio !== undefined;
  const influence = legacy ? [] : [{ id: 'cooks', label: "Cook's distance" }, { id: 'dffits', label: 'DFFITS' }, ...(lm ? [{ id: 'covRatio', label: 'Cov. ratio' }] : [])];
  const columns = [
    ...(kind === 'xy' ? [{ id: 'x', label: 'X' }] : []),
    { id: 'y', label: yLabel },
    { id: 'fitted', label: 'Fitted' },
    { id: 'residual', label: 'Residual' },
    { id: 'standardized', label: 'Standardised' },
    ...(legacy ? [] : [{ id: 'studentized', label: 'Studentised' }]),
    { id: 'leverage', label: 'Leverage' },
    ...influence,
    ...coefficientNames.map((name, j) => ({ id: `dfb${j}`, label: `DFBETAS ${name}` })),
    { id: 'flags', label: legacy ? 'High leverage' : 'Influential by' },
  ];
  const rows: SheetRow[] = [];
  const cell = (v: number | undefined) => (v === undefined ? '' : fmt(v, precision));
  const full = (v: number | undefined) => (v === undefined ? '' : Number.isFinite(v) ? String(v) : fmt(v));
  fits.forEach((f, k) => {
    const p = f.d.points;
    if (fits.length > 1) rows.push({ key: `h${k}`, label: f.label, cells: columns.map(() => ''), exact: columns.map(() => '') });
    p.position.forEach((pos, i) => {
      const y = kind === 'xy' ? f.y?.[pos] : p.fitted[i] + p.residual[i];
      const nums = legacy
        ? [...(kind === 'xy' ? [f.x?.[pos]] : []), y, p.fitted[i], p.residual[i], p.standardized[i], p.leverage[i]]
        : [...(kind === 'xy' ? [f.x?.[pos]] : []), y, p.fitted[i], p.residual[i], p.standardized[i], p.studentized?.[i], p.leverage[i], p.cooks?.[i], p.dffits?.[i], ...(lm ? [p.covRatio?.[i]] : []), ...p.dfbetas.map((c) => c.values[i])];
      const flagged = p.flags[i] ?? [];
      const flags = legacy ? (flagged.length > 0 ? 'yes' : '') : flagged.join(', ');
      rows.push({ key: `p${k}-${pos}`, label: kind === 'rows' ? `Row ${pos + 1}` : String(pos + 1), cells: [...nums.map(cell), flags], exact: [...nums.map(full), flags], indent: fits.length > 1 });
    });
  });
  return { corner: kind === 'rows' ? 'Row' : 'Point', columns, rows };
}

/** How a point is named in a sentence: by its X and Y in a linear regression, by its row in a multiple regression. */
export type PointName = (position: number) => string;

export function xyPointName(x: readonly number[] | undefined, y: readonly number[] | undefined, precision = PRECISION_DEFAULT): PointName {
  return (pos) => (x?.[pos] !== undefined && y?.[pos] !== undefined ? `the point at X = ${fmt(x[pos], precision)}, Y = ${fmt(y[pos], precision)}` : `point ${pos + 1}`);
}
export const rowPointName: PointName = (pos) => `row ${pos + 1}`;

const significant = (p: RNum | undefined) => p !== undefined && p.value <= ALPHA;

/**
 * The checks of one fit in words, for the Interpretation: each test with its verdict at the 5% level, then the influential points. `shape` names
 * what was fitted ("a straight line", "the polynomial", "the model") for the lack-of-fit test.
 */
export function checksSentence(name: string, d: FitDiagnostics, shape: string, pointName: PointName, precision = PRECISION_DEFAULT): Rich {
  const F = (v: number) => fmt(v, precision);
  const parts: string[] = [];
  const sw = d.normality;
  if (sw.unavailable === undefined && sw.W && sw.p) parts.push(`${significant(sw.p) ? 'the residuals departed from a normal distribution' : 'there was no evidence that the residuals were not normal'} (Shapiro-Wilk W = ${F(sw.W.value)}, ${pText(sw.p.value)})`);
  const bp = d.variance;
  if (bp.unavailable === undefined && bp.statistic && bp.p) parts.push(`${significant(bp.p) ? 'the spread of the residuals changed with the fitted value' : 'there was no evidence that the spread of the residuals changed'} (Breusch-Pagan χ²(${bp.df ?? ''}) = ${F(bp.statistic.value)}, ${pText(bp.p.value)})`);
  const dw = d.durbinWatson;
  if (dw.unavailable === undefined && dw.statistic && dw.p) parts.push(`${significant(dw.p) ? 'successive residuals were correlated' : 'there was no evidence that successive residuals were correlated'} (Durbin-Watson = ${F(dw.statistic.value)}, ${pText(dw.p.value)}, in the order of ${d.order === 'rows' ? 'the rows' : 'X'})`);
  const runs = d.runs;
  if (runs.unavailable === undefined && runs.p && runs.expected) parts.push(`${significant(runs.p) ? 'the residuals ran in long stretches of one sign, so the fit misses the data systematically' : 'the signs of the residuals did not run in unusually long stretches'} (${runs.runs ?? ''} runs, ${F(runs.expected.value)} expected, ${pText(runs.p.value)})`);
  const lof = d.lackOfFit;
  if (lof.unavailable === undefined && lof.statistic && lof.p) parts.push(`${significant(lof.p) ? `the scatter around ${shape} was larger than among the replicates, so ${shape} does not describe the shape of the data` : `the replicates gave no evidence that ${shape} misses the shape of the data`} (lack of fit F(${lof.df1 ?? ''}, ${lof.df2 ?? ''}) = ${F(lof.statistic.value)}, ${pText(lof.p.value)})`);
  const out = d.outlier;
  if (out && out.unavailable === undefined && out.studentized && out.bonferroni && out.position !== undefined) parts.push(`the largest studentised residual, of ${pointName(out.position)} (t(${out.df ?? ''}) = ${F(out.studentized.value)}), ${significant(out.bonferroni) ? 'was an outlier' : 'was not an outlier'} after Bonferroni's correction for ${d.allPoints ? `${d.points.position.length} points` : 'the number of points'} (${pText(out.bonferroni.value)})`);
  const bc = d.boxCox;
  if (bc && bc.unavailable === undefined && bc.lambda && bc.none && bc.level !== undefined) {
    const ci = `${pct(bc.level)} CI ${powerEnd(bc.interval?.[0], 'lower', F)} to ${powerEnd(bc.interval?.[1], 'upper', F)}`;
    const one = `λ = 1: χ²(1) = ${F(bc.none.statistic.value)}, ${pText(bc.none.p.value)}`;
    const s = bc.suggested;
    if (s === 1) parts.push(`the Box-Cox method gave no reason to transform Y: the interval of the best power of Y held 1, Y as it is (λ = ${F(bc.lambda.value)}, ${ci}; ${one})`);
    else parts.push(`by the Box-Cox method the best power of Y was λ = ${F(bc.lambda.value)} (${ci}), and 1, Y as it is, lay outside the interval (${one}): ${s !== undefined ? `${powerName(s)} (λ = ${s}) lay within it, so the same model fitted to ${powerName(s)} may describe the data better` : 'none of the usual powers (-2, -1, -0.5, 0, 0.5, 1, 2) lay within it'}`);
  }
  const flagged = d.points.position.filter((_, i) => (d.points.flags[i] ?? []).length > 0);
  const shown = flagged.slice(0, 5).map(pointName);
  const more = flagged.length - shown.length;
  const list = `${shown.join('; ')}${more > 0 ? `; and ${more} more` : ''}`;
  const them = d.influential === 1 ? 'it' : 'them';
  if (leverageOnly(d)) parts.push(d.influential === 0 ? 'no point had a high leverage' : `${d.influential} ${d.influential === 1 ? 'point had' : 'points had'} a high leverage (${list}): the curve depends much on ${them}`);
  else parts.push(d.influential === 0 ? `no point was influential by the usual rules${d.fit === 'nls' ? ' (on the tangent plane)' : ''}` : `${d.influential} ${d.influential === 1 ? 'point was' : 'points were'} influential (${list}): check ${them} before relying on the fit`);
  return r`${b(name)}: ${parts.join('; ')}.`;
}

/**
 * The methods of the checks, one sentence each: those of a linear fit (in the order of X or of the rows), or of a nonlinear one. `boxCoxLevel`: the level of the
 * Box-Cox interval, when a result has it.
 */
export function checksMethods(order: 'x' | 'rows', fit: FitDiagnostics['fit'] = 'lm', boxCoxLevel?: number, nlsInfluence = false, nlsFull = false): Rich[] {
  if (fit === 'nls') {
    return [
      r`The ${b('residuals')} of each curve were standardised by the leverage of the tangent plane (the hat matrix of the gradient of the curve at the estimates, as nls computes it). They were checked for normality by the ${b('Shapiro-Wilk test')}, for a spread that changes with the fitted value by the studentised ${b('Breusch-Pagan test')} of Koenker (the squared residuals regressed on the fitted value), and, in the order of X, for correlation of successive residuals by the ${b('Durbin-Watson test')} (two-sided; the P value from lmtest on the tangent plane, an approximation) and for long stretches of one sign by the ${b('runs test')} (the exact probability of so few runs), the sign of a curve that misses the data systematically. When some points share their X, the ${b('lack-of-fit F test')} compared the scatter around the curve with the scatter among those replicates.`,
      nlsFull
        ? r`The ${b('influence')} of each point was measured on the tangent plane, by the formulas of R's influence.measures with the gradient J of the curve at the estimates in place of the model matrix (approximations): the ${b('studentised residual')} t = r √((n − k − 1)/(n − k − r²)) (r the standardised residual), ${b("Cook's distance")} r²h/(k(1 − h)), ${b('DFFITS')} t √(h/(1 − h)) (h the leverage), the ${b('covariance ratio')} (s₍ᵢ₎/s)^(2k)/(1 − h) and the ${b('DFBETAS')} of each parameter, (J′J)⁻¹J′ᵢ eᵢ/(1 − hᵢ) scaled by s₍ᵢ₎ √diag((J′J)⁻¹), with s₍ᵢ₎ the scatter without the point. A point was called ${b('influential')} by the rules of influence.measures: |DFBETAS| above 1, |DFFITS| above 3√(k/(n − k)), a covariance ratio further than 3k/(n − k) from 1, Cook's distance above the median of F(k, n − k), or leverage above 3k/n (k parameters fitted, n points). The largest studentised residual was tested as an outlier with ${b("Bonferroni's correction")} for the number of points. The tests of a nonlinear fit are approximate; they flag patterns to look at, do not by themselves make a fit wrong, and have little power with few points.`
        : nlsInfluence
        ? r`The ${b('influence')} of each point was measured on the tangent plane, by the formulas of a linear fit with the leverage of the tangent plane (approximations): the ${b('studentised residual')} t = r √((n − k − 1)/(n − k − r²)) (r the standardised residual), ${b("Cook's distance")} r²h/(k(1 − h)) and ${b('DFFITS')} t √(h/(1 − h)) (h the leverage). A point was called ${b('influential')} by the rules of R's influence.measures for these three: |DFFITS| above 3√(k/(n − k)), Cook's distance above the median of F(k, n − k), or leverage above 3k/n (k parameters fitted, n points). The largest studentised residual was tested as an outlier with ${b("Bonferroni's correction")} for the number of points. The tests of a nonlinear fit are approximate; they flag patterns to look at, do not by themselves make a fit wrong, and have little power with few points.`
        : r`A point had a ${b('high leverage')} when its leverage was above 3k/n (k parameters fitted, n points). The tests of a nonlinear fit are approximate; they flag patterns to look at, do not by themselves make a fit wrong, and have little power with few points.`,
    ];
  }
  const along = order === 'rows' ? 'in the order of the rows of the table' : 'in the order of X';
  return [
    r`The ${b('residuals')} were checked for normality by the ${b('Shapiro-Wilk test')}, for a spread that changes with the fitted value by the studentised ${b('Breusch-Pagan test')} of Koenker (the squared residuals regressed on the predictors), and, ${along}, for correlation of successive residuals by the ${b('Durbin-Watson test')} (two-sided, lmtest) and for long stretches of one sign by the ${b('runs test')} (the exact probability of so few runs). When some points share their predictors, the ${b('lack-of-fit F test')} compared the scatter around the fit with the scatter among those replicates. The largest ${b('studentised residual')} was tested as an outlier with ${b("Bonferroni's correction")} for the number of points.`,
    r`A point was called ${b('influential')} by the rules of R's influence.measures: |DFBETAS| above 1, |DFFITS| above 3√(k/(n − k)), a covariance ratio further than 3k/(n − k) from 1, Cook's distance above the median of F(k, n − k) or leverage above 3k/n (k coefficients, n points). These checks flag points and patterns to look at; they do not by themselves make a fit wrong, and the tests have little power with few points.`,
    ...(boxCoxLevel === undefined ? [] : [boxCoxMethods(boxCoxLevel)]),
  ];
}

/** The methods of the Box-Cox power of Y. */
const boxCoxMethods = (level: number): Rich =>
  r`The ${b('Box-Cox method')} looked for the power λ of Y (Y^λ, log Y at λ = 0) that the same model fits best: the profile log-likelihood −n/2 log(RSS(λ)/n) + (λ − 1) Σ log Y, with RSS(λ) the residual sum of squares of (Y^λ − 1)/λ on the same predictors, was maximised over λ from −5 to 5 (the likelihood of MASS::boxcox, maximised rather than read from a grid). The ${pct(level)} interval holds the λ whose log-likelihood is within half the ${pct(level)} point of χ²(1) of the maximum, and λ = 1 (Y as it is) and λ = 0 (log Y) were tested by likelihood ratio on 1 degree of freedom. The power suggested is 1 when the interval holds it, otherwise the one of −2, −1, −0.5, 0, 0.5 and 2 in the interval nearest the estimate. It needs every Y above 0, and is not made for a line through the origin. The fit reported is of Y as it is; a transformation changes what the coefficients mean.`;

/** Notes of the checks of one fit: the tests not made and why, and the points left out of the Residuals tab. A result kept from before the checks says how to get them. */
export function checksNotes(id: string, label: string, d: FitDiagnostics | undefined, fitted: boolean): ResultNote[] {
  if (!fitted) return [];
  if (!d) return [{ id, label, text: 'This result was calculated before the checks of the fit existed: Recalculate adds them (residuals, influence and the tests of the residuals).' }];
  const missing: string[] = [];
  const add = (what: string, t: { unavailable?: string }) => {
    if (t.unavailable !== undefined) missing.push(`${what} (${t.unavailable})`);
  };
  add('the Shapiro-Wilk test of the residuals', d.normality);
  add('the Breusch-Pagan test', d.variance);
  add('the Durbin-Watson test', d.durbinWatson);
  add('the runs test', d.runs);
  add('the lack-of-fit test', d.lackOfFit);
  if (d.outlier) add('the outlier test', d.outlier);
  if (d.boxCox) add('the Box-Cox power of Y', d.boxCox);
  const out: ResultNote[] = [];
  if (missing.length > 0) out.push({ id, label, text: `Checks not made: ${missing.join('; ')}.` });
  if (!d.allPoints) out.push({ id, label, text: `The Residuals tab lists the ${d.points.position.length} ${leverageOnly(d) ? 'points of high leverage' : 'influential points'} only: the fit has more than 1000 points.` });
  return out;
}
