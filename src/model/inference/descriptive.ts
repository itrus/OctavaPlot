import { analysisColumns } from '../project/analysis';
import type { Sheet, SheetRow } from '../project/resultSheet';
import type { DataTable, Id, StarsConvention } from '../types';
import { STATS_PROTOCOL, ShapeError, readNormality, readNum, type NormalityResult, type RNum } from './rReply';
import { isObj } from '../../util/isObj';
import { b, buildInterpretation, r, type Interpretation, type Rich } from './methods';
import { scriptNames, shapiroHeader } from './rScript';
import { hasLognormality, normalityNote, normalityRows } from './normality';
import { blankRow, fineDigits, fmt, pct, PRECISION_DEFAULT } from './report';

/**
 * Descriptive statistics of each column, calculated by R in base R (procedure `descriptive` of POST /v1/run,
 * scripts/plumber2.R): the columns of a column, XY or grouped table as the Results section sees them (each sub-column on
 * its own), empty cells and excluded values left out; the names stay in the browser.
 */

/** The statistics in the order of the sheet: their key in the reply, and their label. */
const ROWS = (level: number, geometric: boolean): Array<{ key: string; label: string; blank?: boolean; percent?: boolean }> => {
  const L = pct(level);
  return [
    { key: 'n', label: 'Number of values' },
    { key: '', label: '', blank: true },
    { key: 'min', label: 'Minimum' },
    { key: 'q1', label: '25% Percentile' },
    { key: 'median', label: 'Median' },
    { key: 'q3', label: '75% Percentile' },
    { key: 'max', label: 'Maximum' },
    { key: 'range', label: 'Range' },
    { key: '', label: '', blank: true },
    { key: 'mean', label: 'Mean' },
    { key: 'sd', label: 'Std. Deviation' },
    { key: 'sem', label: 'Std. Error of Mean' },
    { key: 'ciLow', label: `Lower ${L} CI of mean` },
    { key: 'ciHigh', label: `Upper ${L} CI of mean` },
    { key: '', label: '', blank: true },
    { key: 'cv', label: 'Coefficient of variation', percent: true },
    ...(geometric
      ? [
          { key: '', label: '', blank: true },
          { key: 'geoMean', label: 'Geometric mean' },
          { key: 'geoSdFactor', label: 'Geometric SD factor' },
          { key: 'geoCiLow', label: `Lower ${L} CI of geo. mean` },
          { key: 'geoCiHigh', label: `Upper ${L} CI of geo. mean` },
        ]
      : []),
    { key: '', label: '', blank: true },
    { key: 'skewness', label: 'Skewness' },
    { key: 'kurtosis', label: 'Kurtosis' },
    { key: '', label: '', blank: true },
    { key: 'sum', label: 'Sum' },
  ];
};

export interface DescriptiveInput {
  columns: Array<{ id: Id; label: string; values: number[] }>;
}

export function descriptiveInput(table: DataTable): DescriptiveInput {
  return {
    columns: analysisColumns(table).map((c) => ({ id: c.id, label: c.label, values: c.values.filter((v): v is number => v !== null && Number.isFinite(v)) })),
  };
}

/** The request of protocol 1 (null when the table has no column). */
export function descriptiveRequest(input: DescriptiveInput, level: number, normality: boolean, lognormality: boolean) {
  if (input.columns.length === 0) return null;
  return { protocol: STATS_PROTOCOL, procedure: 'descriptive', options: { level, normality, lognormality }, input: { design: 'columns', groups: input.columns.map((c) => ({ id: c.id, values: c.values })) } };
}
export type DescriptiveRequest = NonNullable<ReturnType<typeof descriptiveRequest>>;

export interface DescriptiveReply {
  level: number;
  normality: boolean;
  /** `normality` and `lognormality`: the Shapiro-Wilk tests of the column, when they were asked for. */
  results: Array<{ id: string; stats: Record<string, RNum>; normality?: NormalityResult; lognormality?: NormalityResult }>;
  output: string;
  provenance: { r?: string; platform?: string; stats?: string; time?: string; packages: Record<string, string> };
}

/** The reply of R, or what this version cannot read of it. */
export function readDescriptiveReply(reply: unknown): { ok: true; reply: DescriptiveReply } | { ok: false; error: string } {
  try {
    if (!isObj(reply) || reply.procedure !== 'descriptive' || !Array.isArray(reply.results)) throw new ShapeError('the reply');
    const level = isObj(reply.options) && typeof reply.options.level === 'number' ? reply.options.level : 0.95;
    const results = reply.results.map((g, i) => {
      if (!isObj(g) || typeof g.id !== 'string' || !isObj(g.stats)) throw new ShapeError(`results[${i}]`);
      const stats: Record<string, RNum> = {};
      for (const [k, v] of Object.entries(g.stats)) stats[k] = readNum(v, `results[${i}].stats.${k}`);
      return {
        id: g.id,
        stats,
        ...(isObj(g.normality) ? { normality: readNormality(g.normality, `results[${i}].normality`) } : {}),
        ...(isObj(g.lognormality) ? { lognormality: readNormality(g.lognormality, `results[${i}].lognormality`) } : {}),
      };
    });
    const p = isObj(reply.provenance) ? reply.provenance : {};
    const packages = isObj(p.packages) ? p.packages : {};
    const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
    return {
      ok: true,
      reply: { level, normality: isObj(reply.options) && reply.options.normality === true, results, output: str(reply.output) ?? '', provenance: { r: str(p.r), platform: str(p.platform), stats: str(packages.stats), time: str(p.time), packages: Object.fromEntries(Object.entries(packages).filter((e): e is [string, string] => typeof e[1] === 'string')) } },
    };
  } catch (e) {
    if (e instanceof ShapeError) return { ok: false, error: `This version cannot read ${e.message} of the reply.` };
    throw e;
  }
}

/** The sheet: one row for each statistic, one column for each column of the table. A statistic R could not calculate is empty. */
export function descriptiveSheet(reply: DescriptiveReply, labels: Record<Id, string>, convention: StarsConvention = 'four', geometric = false, precision = PRECISION_DEFAULT): Sheet {
  // A skewness or kurtosis of symmetric values comes out as a rounding error such as -3.4e-15: the screen shows 0 (the copy keeps R's number).
  const shape = new Set(['skewness', 'kurtosis']);
  const cell = (v: RNum | undefined, percent?: boolean, key = '') =>
    v === undefined || !Number.isFinite(v.value) ? '' : shape.has(key) && Math.abs(v.value) < 1e-10 ? '0' : `${fmt(v.value, precision)}${percent ? '%' : ''}`;
  const exact = (v: RNum | undefined, percent?: boolean) => (v === undefined || !Number.isFinite(v.value) ? '' : `${v.value}${percent ? '%' : ''}`);
  let gap = 0;
  return {
    corner: 'Descriptive statistics',
    columns: reply.results.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })),
    rows: [...ROWS(reply.level, geometric).map((r): SheetRow => {
      if (r.blank) return blankRow(`gap${gap++}`, reply.results.length);
      return {
        key: r.key,
        label: r.label,
        cells: reply.results.map((g) => cell(g.stats[r.key] ?? (r.key === 'n' ? { value: 0 } : undefined), r.percent, r.key)),
        exact: reply.results.map((g) => exact(g.stats[r.key] ?? (r.key === 'n' ? { value: 0 } : undefined), r.percent)),
      };
    }),
    // The Shapiro-Wilk tests, of the values and of their logarithms (each asked for on its own).
    ...(reply.normality ? [blankRow('gapN', reply.results.length), ...normalityRows(reply.results, 'normality', convention, precision)] : []),
    ...(hasLognormality(reply.results) ? [blankRow('gapL', reply.results.length), ...normalityRows(reply.results, 'lognormality', convention, precision)] : []),
    ],
  };
}

/**
 * The interpretation of descriptive statistics. Results: the heading "Descriptive statistics" and an item for each column
 * in the style of a report (M, SD, n, with the names of the columns in bold), then the Shapiro-Wilk results when asked for.
 * Methods: how they were calculated, with the confidence level in bold, and the software with its citation. It reports;
 * it judges nothing.
 */
export function descriptiveInterpretation(reply: DescriptiveReply, labels: Record<Id, string>, geometric = false, precision = PRECISION_DEFAULT): Interpretation {
  const L = pct(reply.level);
  const v = (s: Record<string, RNum>, k: string) => s[k]?.value;
  const ok = (x: number | undefined): x is number => x !== undefined && Number.isFinite(x);
  const f = (x: number | undefined, digits = precision) => (ok(x) ? (Math.abs(x) < 1e-10 ? '0' : fmt(x, digits)) : '');
  const name = (g: { id: string }) => labels[g.id] ?? g.id;
  const items: Rich[] = [];
  for (const g of reply.results) {
    const s = g.stats;
    const n = v(s, 'n') ?? 0;
    if (n === 0) {
      items.push(r`${b(name(g))} has no values.`);
      continue;
    }
    if (n === 1) {
      items.push(r`${b(name(g))} has one value, ${f(v(s, 'mean'))}: there is no spread.`);
      continue;
    }
    const bits = [
      `M = ${f(v(s, 'mean'))}, SD = ${f(v(s, 'sd'))}, SEM = ${f(v(s, 'sem'))}, ${L} CI [${f(v(s, 'ciLow'))}, ${f(v(s, 'ciHigh'))}]`,
      `median = ${f(v(s, 'median'))}, IQR ${f(v(s, 'q1'))} to ${f(v(s, 'q3'))}, range ${f(v(s, 'min'))} to ${f(v(s, 'max'))}`,
      ...(ok(v(s, 'cv')) ? [`CV = ${f(v(s, 'cv'), fineDigits(precision))}%`] : []),
      ...(geometric
        ? [ok(v(s, 'geoMean')) ? `geometric mean = ${f(v(s, 'geoMean'))} (SD factor = ${f(v(s, 'geoSdFactor'))}, ${L} CI [${f(v(s, 'geoCiLow'))}, ${f(v(s, 'geoCiHigh'))}])` : 'no geometric mean (not all values are above 0)']
        : []),
      ...(ok(v(s, 'skewness')) ? [`skewness = ${f(v(s, 'skewness'), fineDigits(precision))}`] : []),
      ...(ok(v(s, 'kurtosis')) ? [`kurtosis = ${f(v(s, 'kurtosis'), fineDigits(precision))}`] : []),
    ];
    items.push(r`${b(name(g))} (n = ${n}): ${bits.join('; ')}.`);
  }
  const methods: Rich[] = [
    r`Descriptive statistics were calculated for ${reply.results.length === 1 ? 'the column' : 'each column'}; percentiles are of R's quantile type 6, and the confidence intervals (${b(L)}) use the t distribution${geometric ? ', the geometric ones on the logarithms of the values' : ''}.`,
  ];
  const pv = reply.provenance;
  return buildInterpretation({ heading: 'Descriptive statistics', items: items.map((item, i) => [...item, ...normalityNote(reply.results[i], precision)]), tested: reply.results, methods, software: { r: pv.r, time: pv.time, packages: {} }, usesRstatix: false });
}

/** The R script of these statistics, with the data and the column names in it: base R only. */
export function descriptiveRScript(request: DescriptiveRequest, labels: Record<Id, string>, geometric = false): string {
  const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const tail = 1 - (1 - request.options.level) / 2;
  const { names, note } = scriptNames(request.input.groups.map((g) => g.id), labels);
  return [
    '# OctavaPlot: descriptive statistics of each column, in base R. Empty and excluded cells are left out.',
    ...note,
    'groups <- list(',
    ...request.input.groups.map((g, i, all) => `  ${q(names[g.id])} = c(${g.values.map(String).join(', ')})${i < all.length - 1 ? ',' : ''}`),
    ')',
    '',
    'describe <- function(x) {',
    '  n <- length(x)',
    '  mu <- mean(x)',
    '  s <- sd(x)',
    '  se <- s / sqrt(n)',
    `  t_crit <- qt(${tail}, df = n - 1)`,
    '  quartiles <- quantile(x, c(0.25, 0.75), type = 6, names = FALSE)',
    ...(geometric ? ['  log_x <- log(x)', '  log_mean <- mean(log_x)', '  log_sd <- sd(log_x)', '  log_margin <- t_crit * log_sd / sqrt(n)'] : []),
    '  centered <- x - mu',
    '  m2 <- mean(centered^2)',
    '  g1 <- mean(centered^3) / m2^(3/2)',
    '  g2 <- mean(centered^4) / m2^2 - 3',
    '  c(',
    '    "Number of values" = n, "Minimum" = min(x), "25% Percentile" = quartiles[1], "Median" = median(x),',
    '    "75% Percentile" = quartiles[2], "Maximum" = max(x), "Range" = diff(range(x)), "Mean" = mu,',
    '    "Std. Deviation" = s, "Std. Error of Mean" = se, "Lower CI of mean" = mu - t_crit * se, "Upper CI of mean" = mu + t_crit * se,',
    ...(geometric
      ? [
          '    "Coefficient of variation" = 100 * s / mu, "Geometric mean" = exp(log_mean), "Geometric SD factor" = exp(log_sd),',
          '    "Lower CI of geo. mean" = exp(log_mean - log_margin), "Upper CI of geo. mean" = exp(log_mean + log_margin),',
        ]
      : ['    "Coefficient of variation" = 100 * s / mu,']),
    '    "Skewness" = sqrt(n * (n - 1)) / (n - 2) * g1, "Kurtosis" = (n - 1) * ((n + 1) * g2 + 6) / ((n - 2) * (n - 3)),',
    '    "Sum" = sum(x)',
    '  )',
    '}',
    '',
    'result <- do.call(cbind, lapply(groups, describe))',
    'print(formatC(result, digits = 8, format = "g"), quote = FALSE)',
    ...(request.options.normality || request.options.lognormality
      ? [
          '',
          shapiroHeader(request.options, 'each column'),
          'for (name in names(groups)) {',
          '  x <- groups[[name]]',
          ...(request.options.normality ? ['  if (length(x) >= 3 && length(x) <= 5000) { cat("\\n#", name, "\\n"); print(shapiro.test(x)) }'] : []),
          ...(request.options.lognormality ? ['  if (all(x > 0) && length(x) >= 3 && length(x) <= 5000) { cat("\\n#", name, ", logarithms\\n"); print(shapiro.test(log(x))) }'] : []),
          '}',
        ]
      : []),
    '',
  ].join('\n');
}
