import type { CorrelationMethod, Id, PAdjust, TestSides } from '../types';
import { ESTIMATION_SEED_DEFAULT } from './estimation/estimationReply';
import { PROCEDURE_INFO, SIDES_INFO, type OneSampleRequest } from './oneSample';
import { twoGroupHeading, type TwoGroupRequest } from './twoGroup';
import { multiGroupHeading, type MultiGroupRequest } from './multiGroup';
import { CORRELATION_INFO, correlationHeading, type CorrelationRequest } from './correlation';
import { countGroups, INTERVAL_INFO, type ContingencyRequest } from './contingency/contingency';
import type { MatchedRequest } from './matched';
import { ADJUST_INFO, R_ADJUST } from './pvalues/adjust';
import type { LogRankRequest } from './survival/logrank';
import type { RepeatedRequest } from './repeated/repeated';
import type { AssumptionsRequest } from './assumptions/assumptions';
import type { TwoWayRequest } from './twoway/twoway';
import type { RegressionRequest } from './regression';

/**
 * The names a script gives its groups: the names of the columns, with a number added to a name that an earlier column has
 * already, so that two columns both called Control stay two groups in R (it keeps data by name; the server keeps them by ID).
 * `note` is the comment for the script when a name was numbered, none otherwise.
 */
export function scriptNames(ids: readonly Id[], labels: Record<Id, string>): { names: Record<Id, string>; note: string[] } {
  const names: Record<Id, string> = {};
  const taken = new Set<string>();
  let renamed = false;
  for (const id of ids) {
    const base = labels[id] ?? id;
    let name = base;
    for (let k = 2; taken.has(name); k += 1) name = `${base} (${k})`;
    if (name !== base) renamed = true;
    taken.add(name);
    names[id] = name;
  }
  return { names, note: renamed ? ['# Columns with the same name are numbered (Control, Control (2)): R keeps the data by name.'] : [] };
}

/** A text as an R string literal. */
const rString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
/** A number as R reads it back exactly: JavaScript's shortest form is valid R. */
const rNumber = (v: number) => String(v);

/** The comment above the Shapiro-Wilk tests of a script: of the values, of their logarithms, or both, as asked for. */
export const shapiroHeader = (o: { normality: boolean; lognormality: boolean }, of: string): string =>
  `# Shapiro-Wilk test of ${[o.normality ? 'normality of the values' : '', o.lognormality ? 'lognormality (the logarithms; all values above 0)' : ''].filter(Boolean).join(' and ')} of ${of}, for information only: it did not choose the test (3 to 5000 values).`;

/**
 * The R script that does what the server does for this request, with rstatix and the data in it: it runs in an R with
 * rstatix installed and prints the same numbers. The column names are the names in the table (they are not sent to the
 * server).
 */
export function oneSampleRScript(request: OneSampleRequest, labels: Record<Id, string>, tableName: string): string {
  const { names, note } = scriptNames(request.input.groups.map((g) => g.id), labels);
  const { procedure, options } = request;
  const info = PROCEDURE_INFO[procedure];
  const alternative = rString(SIDES_INFO[options.sides].r);
  const groups = request.input.groups;
  const pct = Math.round(options.level * 1000) / 10;
  const t = procedure === 'one_sample_t';
  const lines = [
    `# OctavaPlot: ${t ? 'one-sample t test' : 'Wilcoxon signed-rank test'} of each column of ${rString(tableName)}, with rstatix.`,
    `# Test value ${options.mu}; ${SIDES_INFO[options.sides].label.toLowerCase()}; ${pct}% confidence; ${options.adjust !== 'none' ? `p-values adjusted by ${ADJUST_INFO[options.adjust].short}'s method` : 'p-values not adjusted'}.`,
    '# Empty and excluded cells are left out.',
    ...note,
    'library(rstatix)',
    '',
    'data <- data.frame(',
    `  column = c(${groups.map((g) => `rep(${rString(names[g.id])}, ${g.values.length})`).join(', ')}),`,
    `  value = c(${groups.flatMap((g) => g.values.map(rNumber)).join(', ')})`,
    ')',
    'data$column <- factor(data$column, levels = unique(data$column))',
    '',
    t
      ? `# The t test of each column (with at least 2 values), with Cohen's d = (mean - mu) / SD and its magnitude.`
      : '# The Wilcoxon test of each column, with the pseudo-median (Hodges-Lehmann) and its interval.',
    `tests <- data |> dplyr::filter(${t ? 'dplyr::n() >= 2' : `any(value != ${rNumber(options.mu)})`}, .by = column) |> dplyr::group_by(column) |>`,
    `  ${info.rstatix}(value ~ 1, mu = ${rNumber(options.mu)}, alternative = ${alternative}, conf.level = ${rNumber(options.level)}, detailed = TRUE${t ? ', effect.size = TRUE' : ''})`,
    ...(options.adjust !== 'none' ? [`tests <- adjust_pvalue(tests, method = "${R_ADJUST[options.adjust]}")  # ${ADJUST_INFO[options.adjust].short}'s adjustment over the columns tested`] : []),
    'print(as.data.frame(tests))',
    ...(t
      ? []
      : [
          '',
          '# The matched-pairs rank-biserial correlation (R+ - R-) / (R+ + R-), with the ranks R used: values equal to mu are',
          '# ranked with the others in the exact test (under 50 values, Pratt) and left out in the normal approximation.',
          'rank_biserial <- function(x, mu) {',
          '  d <- x - mu',
          '  if (length(x) >= 50) d <- d[d != 0]',
          '  r <- rank(abs(d))',
          '  (sum(r[d > 0]) - sum(r[d < 0])) / (sum(r[d > 0]) + sum(r[d < 0]))',
          '}',
          `print(sapply(split(data$value, data$column), rank_biserial, mu = ${rNumber(options.mu)}))`,
        ]),
    '',
    ...(options.normality || options.lognormality
      ? [
          shapiroHeader(options, 'each column'),
          'for (name in levels(data$column)) {',
          '  x <- data$value[data$column == name]',
          ...(options.normality ? ['  if (length(x) >= 3 && length(x) <= 5000) { cat("\n#", name, "\n"); print(shapiro.test(x)) }'] : []),
          ...(options.lognormality ? ['  if (all(x > 0) && length(x) >= 3 && length(x) <= 5000) { cat("\n#", name, ", logarithms\n"); print(shapiro.test(log(x))) }'] : []),
          '}',
        ]
      : []),
    '',
  ];
  return lines.join('\n');
}

/**
 * The R script that does what the server does for a test of two groups: the same rstatix calls on the data (the comparisons
 * of the columns, by the names in the table). It runs in an R with rstatix installed and prints the same numbers.
 */
export function twoGroupRScript(request: TwoGroupRequest, labels: Record<Id, string>, tableName: string): string {
  const { names, note } = scriptNames(request.input.comparisons.flatMap((c) => [c.a.id, c.b.id]), labels);
  const { procedure, options } = request;
  const t = procedure === 'two_sample_t';
  const paired = options.paired;
  const alternative = rString(SIDES_INFO[options.sides].r);
  const pct = Math.round(options.level * 1000) / 10;
  const name = (id: string) => names[id] ?? id;
  const vec = (values: number[]) => `c(${values.map(rNumber).join(', ')})`;
  const comps = request.input.comparisons;
  const bool = (v: boolean) => (v ? 'TRUE' : 'FALSE');
  const call = (fn: string, extra: string) => `${fn}(data, value ~ group, paired = ${bool(paired)}, ${extra})`;
  const variancesLines = options.variances === 'levene'
    ? ['  levene <- levene_test(data, value ~ group)  # centred on the medians; Student\'s test when p > 0.05, Welch\'s otherwise', '  equal <- levene$p > 0.05']
    : [`  levene <- levene_test(data, value ~ group)  # for information; ${options.variances === 'student' ? "Student's" : "Welch's"} test is used`, `  equal <- ${bool(options.variances === 'student')}`];
  const oneLines: string[] = t
    ? paired
      ? [
          `  test <- ${call('t_test', `alternative = ${alternative}, conf.level = ${rNumber(options.level)}, detailed = TRUE`)}`,
          `  effect <- ${call('cohens_d', `hedges.correction = ${bool(options.hedges)}`)}`,
          `  j <- ${options.hedges ? '1 - 3 / (4 * (length(cmp$a) - 1) - 1)' : '1'}`,
          '  ci <- d_interval(effect$effsize / j, "paired", length(cmp$a), length(cmp$b), ' + rNumber(options.level) + ') * j',
          '  cbind(as.data.frame(test), effsize = effect$effsize, effsize.conf.low = ci[1], effsize.conf.high = ci[2], magnitude = effect$magnitude)',
        ]
      : [
          ...variancesLines,
          `  test <- ${call('t_test', `var.equal = equal, alternative = ${alternative}, conf.level = ${rNumber(options.level)}, detailed = TRUE`)}`,
          `  effect <- ${call('cohens_d', `var.equal = equal, hedges.correction = ${bool(options.hedges)}`)}`,
          `  j <- ${options.hedges ? '1 - 3 / (4 * (length(cmp$a) + length(cmp$b) - 2) - 1)' : '1'}`,
          '  ci <- d_interval(effect$effsize / j, if (equal) "student" else "welch", length(cmp$a), length(cmp$b), ' + rNumber(options.level) + ') * j',
          '  cbind(as.data.frame(test), levene.F = levene$statistic, levene.p = levene$p, effsize = effect$effsize, effsize.conf.low = ci[1], effsize.conf.high = ci[2], magnitude = effect$magnitude)',
        ]
    : [
        `  test <- ${call('wilcox_test', `alternative = ${alternative}, conf.level = ${rNumber(options.level)}, detailed = TRUE`)}`,
        ...(paired
          ? ['  d <- cmp$a - cmp$b', '  r <- rank(abs(if (length(d) >= 50) d[d != 0] else d)); s <- sign(if (length(d) >= 50) d[d != 0] else d)', '  cbind(as.data.frame(test), rank.biserial = (sum(r[s > 0]) - sum(r[s < 0])) / (sum(r[s > 0]) + sum(r[s < 0])))']
          : ['  cbind(as.data.frame(test), rank.biserial = 2 * test$statistic / (length(cmp$a) * length(cmp$b)) - 1)']),
      ];
  const dInterval = t
    ? [
        '# The two-sided interval of d (of g = d * j): from the noncentral t distribution when d uses the pooled SD or the SD of the',
        '# differences of pairs; for Welch\'s d (root mean square of the two SDs) the normal approximation of Hedges and Olkin.',
        'd_interval <- function(d, kind, n1, n2, level) {',
        '  alpha <- 1 - level',
        '  if (kind == "welch") {',
        '    se <- sqrt((n1 + n2) / (n1 * n2) + d^2 / (2 * (n1 + n2)))',
        '    return(d + c(-1, 1) * qnorm(1 - alpha / 2) * se)',
        '  }',
        '  h <- if (kind == "paired") 1 / n1 else 1 / n1 + 1 / n2',
        '  df <- if (kind == "paired") n1 - 1 else n1 + n2 - 2',
        '  t <- d / sqrt(h)',
        '  at <- function(p) uniroot(function(ncp) pt(t, df, ncp = ncp) - p, interval = c(t - 40, t + 40), extendInt = "yes", tol = 1e-10)$root',
        '  c(at(1 - alpha / 2), at(alpha / 2)) * sqrt(h)',
        '}',
        '',
      ]
    : [];
  const lines = [
    `# OctavaPlot: ${twoGroupHeading({ procedure, paired, variances: options.variances })} of the first two columns of ${rString(tableName)}, with rstatix.`,
    `# ${paired ? 'Paired' : 'Independent'} groups; ${options.sides === 'two' ? 'two-sided' : `one-sided (${options.sides}): the first group against the second`}; ${pct}% confidence.`,
    `# ${paired ? 'A pair with an empty or excluded value is left out whole.' : 'Empty and excluded cells are left out.'}`,
    ...note,
    'library(rstatix)',
    '',
    ...dInterval,
    'comparisons <- list(',
    ...comps.map((c, i) => `  ${rString(`${name(c.a.id)} vs ${name(c.b.id)}`)} = list(a = ${vec(c.a.values)}, b = ${vec(c.b.values)})${i < comps.length - 1 ? ',' : ''}`),
    ')',
    '',
    'one <- function(cmp) {',
    '  data <- data.frame(value = c(cmp$a, cmp$b), group = factor(rep(c("a", "b"), c(length(cmp$a), length(cmp$b))), levels = c("a", "b")))',
    ...oneLines,
    '}',
    'tests <- do.call(rbind, Map(function(name, cmp) cbind(comparison = name, one(cmp)), names(comparisons), comparisons))',
    'print(tests)',
    '',
    ...(options.normality || (options.lognormality && !paired)
      ? [
          shapiroHeader({ normality: options.normality, lognormality: options.lognormality && !paired }, paired ? 'the differences of each comparison' : 'each group'),
          'for (name in names(comparisons)) {',
          '  cmp <- comparisons[[name]]',
          ...(paired
            ? !options.normality ? [] : ['  x <- cmp$a - cmp$b', '  if (length(x) >= 3 && length(x) <= 5000) { cat("\n#", name, ", differences\n"); print(shapiro.test(x)) }']
            : [
                '  for (w in c("a", "b")) {',
                '    x <- cmp[[w]]',
                ...(options.normality ? ['    if (length(x) >= 3 && length(x) <= 5000) { cat("\n#", name, ", group", w, "\n"); print(shapiro.test(x)) }'] : []),
                ...(options.lognormality ? ['    if (all(x > 0) && length(x) >= 3 && length(x) <= 5000) { cat("\n#", name, ", group", w, ", logarithms\n"); print(shapiro.test(log(x))) }'] : []),
                '  }',
              ]),
          '}',
        ]
      : []),
    '',
  ];
  return lines.join('\n');
}

/**
 * The R script that does what the server does for a test of three or more groups: the same rstatix calls on the data (the
 * columns of the table, by their names). It runs in an R with rstatix installed and prints the same numbers; rstatix rounds
 * the F and p of its ANOVA to 3 decimals, so the script also prints them from oneway.test (what the server reports).
 */
export function multiGroupRScript(request: MultiGroupRequest, labels: Record<Id, string>, tableName: string, familyLabels: Record<Id, string> = {}): string {
  const { input } = request;
  if (!('families' in input)) return multiGroupFamilyScript(request, input.groups, labels, tableName);
  // A grouped table: one script for each category, with the library loaded once.
  const parts = input.families.map((f, i) => {
    const body = multiGroupFamilyScript(request, f.groups, labels, tableName).split('\n');
    const header = body.findIndex((l) => l === 'library(rstatix)');
    return [`# ---- Category ${rString(familyLabels[f.id] ?? f.id)} ----`, ...(i === 0 ? body : [...body.slice(0, header), ...body.slice(header + 1)])].join('\n');
  });
  return parts.join('\n');
}

/** The script of one family of groups: the columns of a column table, or the series of one category of a grouped table. */
function multiGroupFamilyScript(request: MultiGroupRequest, groups: ReadonlyArray<{ id: Id; values: number[] }>, labels: Record<Id, string>, tableName: string): string {
  const { names, note } = scriptNames(groups.map((g) => g.id), labels);
  const { procedure, options } = request;
  const pct = Math.round(options.level * 1000) / 10;
  const anova = procedure === 'anova';
  const variances = options.variances ?? 'classic';
  const welch = anova && variances === 'welch';
  const postHoc = options.postHoc;
  const level = rNumber(options.level);
  const test: string[] = anova
    ? [
        welch ? '# Welch\'s one-way ANOVA (rstatix rounds F and p to 3 decimals: oneway.test has them in full).' : '# One-way ANOVA (rstatix rounds F and p to 3 decimals: oneway.test has them in full).',
        `print(${welch ? 'welch_anova_test' : 'anova_test'}(data, value ~ group))`,
        `print(oneway.test(value ~ group, data, var.equal = ${welch ? 'FALSE' : 'TRUE'}))`,
        `print(eta_squared(aov(value ~ group, data)))  # eta squared of the classic ANOVA`,
        "print(levene_test(data, value ~ group))  # Levene's test, centred on the medians; for information",
      ]
    : ['# Kruskal-Wallis test, and eta squared based on H: (H - k + 1) / (n - k).', 'print(kruskal_test(data, value ~ group))', 'print(kruskal_effsize(data, value ~ group))'];
  const post: Record<string, string> = {
    tukey: `tukey_hsd(data, value ~ group, conf.level = ${level})  # differences are second - first`,
    games_howell: `games_howell_test(data, value ~ group, conf.level = ${level})  # differences are second - first`,
    pairwise_t: 'pairwise_t_test(data, value ~ group, p.adjust.method = "holm", pool.sd = TRUE)',
    dunn: 'dunn_test(data, value ~ group, p.adjust.method = "holm", detailed = TRUE)  # estimate: difference of the mean ranks, second - first',
    conover: 'conover_test(data, value ~ group, p.adjust.method = "holm")  # t on the pooled ranks; the mean ranks: tapply(rank(data$value), data$group, mean)',
  };
  const lines = [
    `# OctavaPlot: ${multiGroupHeading({ procedure, variances })} of the columns of ${rString(tableName)}, with rstatix.`,
    `# ${groups.length} groups; ${pct}% confidence; ${postHoc === 'none' ? 'no post-test' : `post-test of every pair: ${post[postHoc].split('(')[0].trim()}`}.`,
    '# Empty and excluded cells are left out.',
    ...note,
    'library(rstatix)',
    '',
    'data <- data.frame(',
    `  group = c(${groups.map((g) => `rep(${rString(names[g.id])}, ${g.values.length})`).join(', ')}),`,
    `  value = c(${groups.flatMap((g) => g.values.map(rNumber)).join(', ')})`,
    ')',
    'data$group <- factor(data$group, levels = unique(data$group))',
    '',
    ...test,
    ...(postHoc === 'none' ? [] : ['', '# The post-test of every pair of groups.', `print(as.data.frame(${post[postHoc]}))`]),
    '',
    ...(options.normality || options.lognormality
      ? [
          shapiroHeader(options, 'each group'),
          'for (name in levels(data$group)) {',
          '  x <- data$value[data$group == name]',
          ...(options.normality ? ['  if (length(x) >= 3 && length(x) <= 5000) { cat("\n#", name, "\n"); print(shapiro.test(x)) }'] : []),
          ...(options.lognormality ? ['  if (all(x > 0) && length(x) >= 3 && length(x) <= 5000) { cat("\n#", name, ", logarithms\n"); print(shapiro.test(log(x))) }'] : []),
          '}',
        ]
      : []),
    '',
  ];
  return lines.join('\n');
}

/**
 * The R script that does what the server does for a correlation: the same rstatix call for the table, and stats::cor.test for
 * the numbers (rstatix rounds the coefficient to 2 decimals); for Spearman's rho the approximate interval (Fisher z with the
 * Bonett-Wright standard error). The series are named as in the table, with their pairs.
 */
export function correlationRScript(request: CorrelationRequest, labels: Record<Id, string>, tableName: string, xLabel: string): string {
  const { options } = request;
  if (request.input.design === 'matrix') return correlationMatrixRScript(request.input.variables, options, labels, tableName);
  const series = request.input.series;
  const { names, note } = scriptNames(series.map((s) => s.id), labels);
  const method = options.method;
  const alternative = rString(SIDES_INFO[options.sides].r);
  const level = rNumber(options.level);
  const pct = Math.round(options.level * 1000) / 10;
  const vec = (values: number[]) => `c(${values.map(rNumber).join(', ')})`;
  const lines = [
    `# OctavaPlot: ${correlationHeading(method)} of ${rString(xLabel)} with each series of ${rString(tableName)}, with rstatix.`,
    `# ${CORRELATION_INFO[method].coefficient}; ${options.sides === 'two' ? 'two-sided' : `one-sided (${options.sides})`}; ${pct}% confidence; ${options.adjust !== 'none' ? `p-values adjusted by ${ADJUST_INFO[options.adjust].short}'s method over the series` : 'p-values not adjusted'}.`,
    '# A row with the X or the Y value empty or excluded is left out; replicates are pooled (each is a point of its own).',
    ...note,
    'library(rstatix)',
    '',
    'series <- list(',
    ...series.map((s, i) => `  ${rString(names[s.id])} = data.frame(x = ${vec(s.x)}, y = ${vec(s.y)})${i < series.length - 1 ? ',' : ''}`),
    ')',
    '',
    '# A series the server cannot test is skipped here too: fewer than 3 pairs, or no variation in x or y.',
    'usable <- function(x, y) { ok <- complete.cases(x, y); sum(ok) >= 3 && sd(x[ok]) > 0 && sd(y[ok]) > 0 }',
    '',
    '# The table of rstatix (it rounds the coefficient to 2 decimals) ...',
    `tests <- do.call(rbind, Map(function(name, d) if (usable(d$x, d$y)) cbind(series = name, cor_test(d, vars = "x", vars2 = "y", method = "${method}", alternative = ${alternative}, conf.level = ${level})), names(series), series))`,
    ...(options.adjust !== 'none' ? [`if (!is.null(tests)) tests <- adjust_pvalue(tests, method = "${R_ADJUST[options.adjust]}")  # ${ADJUST_INFO[options.adjust].short}'s adjustment over the series`] : []),
    'print(tests)',
    '',
    '# ... and the numbers in full, from stats::cor.test.',
    `for (name in names(series)) { cat("\\n#", name, "\\n"); d <- series[[name]]; if (!usable(d$x, d$y)) { cat("no test: fewer than 3 pairs, or no variation in x or y\\n"); next }; tryCatch(print(cor.test(d$x, d$y, method = "${method}", alternative = ${alternative}, conf.level = ${level})), error = function(e) cat("no test:", conditionMessage(e), "\\n")) }`,
    ...(method === 'spearman'
      ? [
          '',
          '# The interval of rho: Fisher z with the Bonett-Wright standard error (an approximation; 4 pairs or more).',
          'bonett_wright <- function(d, level, alternative) {',
          '  n <- nrow(d); if (n < 4) return(NULL); rho <- cor(d$x, d$y, method = "spearman"); z <- atanh(rho); se <- sqrt((1 + rho^2 / 2) / (n - 3))',
          '  q <- if (alternative == "two.sided") qnorm(1 - (1 - level) / 2) else qnorm(level)',
          '  c(if (alternative == "less") -1 else tanh(z - q * se), if (alternative == "greater") 1 else tanh(z + q * se))',
          '}',
          `print(lapply(series, function(d) if (usable(d$x, d$y)) bonett_wright(d, ${level}, ${alternative})))`,
        ]
      : []),
    '',
  ];
  return lines.join('\n');
}

/**
 * The R script of a correlation of every variable with every other: the same rstatix call for each pair (on the rows where both
 * values are present), and stats::cor.test for the numbers (rstatix rounds the coefficient to 2 decimals). The variables are named
 * as in the table, with an NA for an empty cell.
 */
function correlationMatrixRScript(variables: Array<{ id: string; values: Array<number | null> }>, options: { method: string; sides: TestSides; level: number; adjust: PAdjust }, labels: Record<Id, string>, tableName: string): string {
  const { names, note } = scriptNames(variables.map((v) => v.id), labels);
  const method = options.method;
  const alternative = rString(SIDES_INFO[options.sides].r);
  const level = rNumber(options.level);
  const pct = Math.round(options.level * 1000) / 10;
  const cell = (v: number | null) => (v === null ? 'NA' : rNumber(v));
  const lines = [
    `# OctavaPlot: ${correlationHeading(method as CorrelationMethod)} matrix of the ${variables.length} variables of ${rString(tableName)}, with rstatix.`,
    `# ${CORRELATION_INFO[method as CorrelationMethod].coefficient}; ${options.sides === 'two' ? 'two-sided' : `one-sided (${options.sides})`}; ${pct}% confidence; ${options.adjust !== 'none' ? `p-values adjusted by ${ADJUST_INFO[options.adjust].short}'s method over the pairs` : 'p-values not adjusted'}.`,
    '# Each pair uses the rows where both values are present (NA: an empty or excluded cell).',
    ...note,
    'library(rstatix)',
    '',
    'data <- data.frame(',
    ...variables.map((v) => `  ${rString(names[v.id])} = c(${v.values.map(cell).join(', ')}),`),
    '  check.names = FALSE',
    ')',
    'pairs <- combn(names(data), 2, simplify = FALSE)',
    '',
    '# A pair the server cannot test is skipped here too: fewer than 3 rows with both values, or no variation in one of them.',
    'usable <- function(x, y) { ok <- complete.cases(x, y); sum(ok) >= 3 && sd(x[ok]) > 0 && sd(y[ok]) > 0 }',
    '',
    '# The table of rstatix (it rounds the coefficient to 2 decimals) ...',
    `tests <- do.call(rbind, lapply(pairs, function(p) if (usable(data[[p[1]]], data[[p[2]]])) cor_test(data, vars = p[1], vars2 = p[2], method = "${method}", alternative = ${alternative}, conf.level = ${level})))`,
    ...(options.adjust !== 'none' ? [`if (!is.null(tests)) tests <- adjust_pvalue(tests, method = "${R_ADJUST[options.adjust]}")  # ${ADJUST_INFO[options.adjust].short}'s adjustment over the pairs`] : []),
    'print(tests)',
    `tryCatch(print(cor_mat(data, method = "${method}")), error = function(e) cat("no matrix:", conditionMessage(e), "\\n"))  # the matrix of the coefficients (NA for a variable with no variation)`,
    '',
    '# ... and the numbers in full, from stats::cor.test.',
    `for (p in pairs) { cat("\\n#", p[1], "and", p[2], "\\n"); if (!usable(data[[p[1]]], data[[p[2]]])) { cat("no test: fewer than 3 rows with both values, or no variation\\n"); next }; ok <- complete.cases(data[p]); tryCatch(print(cor.test(data[[p[1]]][ok], data[[p[2]]][ok], method = "${method}", alternative = ${alternative}, conf.level = ${level})), error = function(e) cat("no test:", conditionMessage(e), "\\n")) }`,
    ...(method === 'spearman'
      ? [
          '',
          '# The interval of rho: Fisher z with the Bonett-Wright standard error (an approximation; 4 pairs or more).',
          'bonett_wright <- function(x, y, level, alternative) {',
          '  ok <- complete.cases(x, y); n <- sum(ok); if (n < 4) return(NULL); rho <- cor(x[ok], y[ok], method = "spearman"); z <- atanh(rho); se <- sqrt((1 + rho^2 / 2) / (n - 3))',
          '  q <- if (alternative == "two.sided") qnorm(1 - (1 - level) / 2) else qnorm(level)',
          '  c(if (alternative == "less") -1 else tanh(z - q * se), if (alternative == "greater") 1 else tanh(z + q * se))',
          '}',
          `print(lapply(pairs, function(p) if (usable(data[[p[1]]], data[[p[2]]])) bonett_wright(data[[p[1]]], data[[p[2]]], ${level}, ${alternative})))`,
        ]
      : []),
    '',
  ];
  return lines.join('\n');
}

/**
 * The R script that does what the server does for a response rate analysis: base R only (no package), with the counts in it.
 * The groups are named as in the table; x is the count of the response row and n the whole of the column.
 */
export function contingencyRScript(request: ContingencyRequest, labels: Record<Id, string>, tableName: string, response: string): string {
  const groups = countGroups(request);
  const { names, note } = scriptNames(groups.map((g) => g.id), labels);
  const { level } = request.options;
  const interval = request.options.interval ?? 'clopper_pearson';
  const pct = Math.round(level * 1000) / 10;
  const lvl = rNumber(level);
  const call: Record<typeof interval, string> = {
    clopper_pearson: `binom.test(x, n, conf.level = ${lvl})`,
    wilson: `prop.test(x, n, conf.level = ${lvl}, correct = FALSE)`,
    agresti_coull: `agresti_coull(x, n, ${lvl})`,
  };
  const lines = [
    `# OctavaPlot: response rate of each column of ${rString(tableName)}: ${INTERVAL_INFO[interval].label} interval, base R.`,
    `# The response is the outcome ${rString(response)}; x is its count and n the whole of the column; ${pct}% confidence.`,
    '# An empty cell counts as 0.',
    ...note,
    '',
    'counts <- data.frame(',
    `  group = c(${groups.map((g) => rString(names[g.id])).join(', ')}),`,
    `  x = c(${groups.map((g) => g.events).join(', ')}),`,
    `  n = c(${groups.map((g) => g.n).join(', ')})`,
    ')',
    '',
    ...(interval === 'agresti_coull'
      ? [
          '# Agresti-Coull: the Wald interval of the adjusted proportion (x + z^2 / 2) / (n + z^2), cut to 0 and 1.',
          'agresti_coull <- function(x, n, conf.level = 0.95) {',
          '  z <- qnorm((1 + conf.level) / 2)',
          '  n_adj <- n + z^2',
          '  p_adj <- (x + z^2 / 2) / n_adj',
          '  margin <- z * sqrt(p_adj * (1 - p_adj) / n_adj)',
          '  data.frame(estimate = x / n, conf.low = max(0, p_adj - margin), conf.high = min(1, p_adj + margin))',
          '}',
          '',
        ]
      : []),
    'for (i in seq_len(nrow(counts))) {',
    '  x <- counts$x[i]; n <- counts$n[i]',
    '  cat("\\n#", counts$group[i], "\\n")',
    `  print(${call[interval]})`,
    '}',
    ...(interval === 'wilson' ? ['# prop.test also tests p = 0.5 (and may warn about its chi-squared approximation); only its interval is used.'] : []),
    '',
  ];
  return lines.join('\n');
}

/**
 * The R script that does what the server does for a 2 × 2 comparison: base R only. The two groups are the first two columns; the
 * table has the groups as rows and "with the outcome" and "without it" as columns.
 */
export function comparisonRScript(request: ContingencyRequest, labels: Record<Id, string>, tableName: string, response: string): string {
  const [a, b] = countGroups(request);
  const { names, note } = scriptNames([a.id, b.id], labels);
  const level = rNumber(request.options.level);
  const pct = Math.round(request.options.level * 1000) / 10;
  const chisq = request.options.test === 'chisq';
  const lines = [
    `# OctavaPlot: ${rString(names[a.id])} against ${rString(names[b.id])} in ${rString(tableName)} as a 2 x 2 table, base R.`,
    `# The outcome is ${rString(response)} (with it) against all the others (without it); ${pct}% confidence; the risk difference and the odds ratio are of the first group against the second.`,
    '# An empty cell counts as 0.',
    ...note,
    '',
    `tab <- matrix(c(${a.events}, ${a.n - a.events}, ${b.events}, ${b.n - b.events}), nrow = 2, byrow = TRUE,`,
    `              dimnames = list(group = c(${rString(names[a.id])}, ${rString(names[b.id])}), outcome = c("with", "without")))`,
    'print(tab)',
    '',
    '# The risk difference (first minus second): the interval of prop.test without the continuity correction (its test is not used).',
    `print(prop.test(c(${a.events}, ${b.events}), c(${a.n}, ${b.n}), conf.level = ${level}, correct = FALSE))`,
    '',
    '# The odds ratio (first over second): the conditional maximum-likelihood estimate and the exact interval; the p-value is the exact test of Fisher.',
    `print(fisher.test(tab, conf.level = ${level}))`,
    ...(chisq ? ['', '# The chi-squared test of the two proportions, with the continuity correction of Yates (the default of R for a 2 x 2 table).', 'print(chisq.test(tab))'] : []),
    '',
  ];
  return lines.join('\n');
}

/**
 * The R script that does what the server does for a test of the whole table: base R only, the counts in it (rows are the outcomes,
 * columns the groups, named as in the table; a row or column with no subject is not in it). It prints the expected counts and
 * Cramer's V as well as the test.
 */
export function tableRScript(request: ContingencyRequest, labels: Record<Id, string>, rowLabels: Record<Id, string>, tableName: string): string {
  if (request.input.design !== 'table') return '';
  const { rows, groups } = request.input;
  const cols = scriptNames(groups.map((g) => g.id), labels);
  const outcomes = scriptNames(rows, rowLabels);
  const fisher = request.options.test === 'fisher';
  const lines = [
    `# OctavaPlot: test of the whole table ${rString(tableName)} (${rows.length} outcomes by ${groups.length} groups), base R.`,
    '# An empty cell counts as 0; a row or a column with no subject is left out.',
    ...cols.note,
    ...outcomes.note.map((n) => n.replace('Columns', 'Rows')),
    '',
    `tab <- matrix(c(${groups.flatMap((g) => g.counts).join(', ')}), nrow = ${rows.length},`,
    `              dimnames = list(outcome = c(${rows.map((id) => rString(outcomes.names[id])).join(', ')}), group = c(${groups.map((g) => rString(cols.names[g.id])).join(', ')})))`,
    'print(tab)',
    '',
    '# The expected counts under independence: the chi-squared approximation needs them mostly 5 or more.',
    'print(chisq.test(tab, correct = FALSE)$expected)',
    '# Cramer\'s V, from the chi-squared without continuity correction.',
    'print(sqrt(chisq.test(tab, correct = FALSE)$statistic / (sum(tab) * (min(dim(tab)) - 1))))',
    '# The standardised (adjusted) residuals of the cells: about standard normal under independence; beyond +-1.96 a cell has clearly more or fewer subjects than expected.',
    'print(round(chisq.test(tab, correct = FALSE)$stdres, 3))',
    '',
    ...(fisher
      ? ['# Fisher\'s exact test (Freeman-Halton for more than 2 x 2); a larger table may need a larger workspace.', 'print(fisher.test(tab, workspace = 2e7))']
      : ['# The chi-squared test (R applies Yates\' continuity correction only to a 2 x 2 table).', 'print(chisq.test(tab))']),
    '',
    ...(groups.length >= 3
      ? [
          '# Every pair of groups: the two columns (outcomes with no subject in either left out), the same test, with a Holm adjustment.',
          'pairs <- combn(colnames(tab), 2)',
          'raw <- apply(pairs, 2, function(p) {',
          '  sub <- tab[, p, drop = FALSE]; sub <- sub[rowSums(sub) > 0, , drop = FALSE]',
          '  if (nrow(sub) < 2) return(NA_real_)   # nothing to compare',
          fisher ? '  fisher.test(sub, workspace = 2e7)$p.value' : '  chisq.test(sub)$p.value',
          '})',
          'print(data.frame(first = pairs[1, ], second = pairs[2, ], p = raw, p.holm = p.adjust(raw, "holm")), row.names = FALSE)',
          '',
        ]
      : []),
  ];
  return lines.join('\n');
}

/**
 * The R script that does what the server does for the trend of the response over the groups: base R only, the groups in the order
 * of the columns with scores 1, 2, 3 and so on.
 */
export function trendRScript(request: ContingencyRequest, labels: Record<Id, string>, tableName: string, response: string): string {
  const groups = countGroups(request);
  const { names, note } = scriptNames(groups.map((g) => g.id), labels);
  const lines = [
    `# OctavaPlot: trend of the response over the columns of ${rString(tableName)} (in the order of the table), base R.`,
    `# The response is the outcome ${rString(response)}; x is its count and n the whole of the column; the scores are 1, 2, 3 ... for the groups in this order.`,
    '# An empty cell counts as 0.',
    ...note,
    '',
    'counts <- data.frame(',
    `  group = c(${groups.map((g) => rString(names[g.id])).join(', ')}),`,
    `  x = c(${groups.map((g) => g.events).join(', ')}),`,
    `  n = c(${groups.map((g) => g.n).join(', ')})`,
    ')',
    'print(counts)',
    '',
    'print(prop.trend.test(counts$x, counts$n, score = seq_len(nrow(counts))))',
    '',
    '# The slope of the proportion per step (weighted least squares), for the direction of the trend.',
    'print(coef(lm(counts$x / counts$n ~ seq_len(nrow(counts)), weights = counts$n)))',
    '',
  ];
  return lines.join('\n');
}

/**
 * The R script that does what the server does for matched binary outcomes: McNemar's test in base R (the 2 × 2 table of the pairs,
 * mcnemar.test or the binomial test, and the odds ratio of the discordant pairs from binom.test), Cochran's Q test with rstatix. The
 * data are one 0 or 1 for each subject under each condition, named as in the table.
 */
export function matchedRScript(request: MatchedRequest, labels: Record<Id, string>, tableName: string): string {
  const conditions = request.input.design === 'matched' ? request.input.conditions : [];
  const { names, note } = scriptNames(conditions.map((c) => c.id), labels);
  const level = rNumber(request.options.level);
  const vec = (values: number[]) => `c(${values.join(', ')})`;
  const frame = [
    'data <- data.frame(',
    ...conditions.map((c, i) => `  ${rString(names[c.id])} = ${vec(c.values)}${i < conditions.length - 1 ? ',' : ''}`),
    ', check.names = FALSE)',
  ].join('\n').replace('\n, check.names', ', check.names');
  if (request.procedure === 'mcnemar' && request.input.design === 'pairs') {
    const { both, firstOnly, secondOnly, neither } = request.input;
    return [
      `# OctavaPlot: McNemar's test of the counts of pairs of ${rString(tableName)} (a 2 x 2 table), base R.`,
      '# The rows are the result under the first condition, the columns under the second; 1 = the outcome, 0 = none.',
      `tab <- matrix(c(${both}, ${firstOnly}, ${secondOnly}, ${neither}), nrow = 2, byrow = TRUE, dimnames = list(first = c("1", "0"), second = c("1", "0")))`,
      'print(tab)',
      'discordant <- tab[1, 2] + tab[2, 1]',
      '',
      ...(request.options.test === 'exact'
        ? ['# The exact test: the discordant pairs with the outcome under the first condition only, against 0.5.', 'print(binom.test(tab[1, 2], discordant, 0.5))']
        : ['# The chi-squared test, with the continuity correction R applies by default.', 'print(mcnemar.test(tab))']),
      '',
      '# The odds ratio of the discordant pairs (first only over second only) with its exact interval: the interval of the share',
      '# of the first among the discordant pairs, turned into odds.',
      `ci <- binom.test(tab[1, 2], discordant, 0.5, conf.level = ${level})$conf.int`,
      'print(c(estimate = tab[1, 2] / tab[2, 1], ci / (1 - ci)))',
      '',
    ].join('\n');
  }
  if (request.procedure === 'mcnemar') {
    const [a, b] = conditions;
    const exactTest = request.options.test === 'exact';
    return [
      `# OctavaPlot: McNemar's test of ${rString(names[a.id])} and ${rString(names[b.id])} in ${rString(tableName)}, base R.`,
      '# One value for each subject under each condition: 1 = the outcome, 0 = none. Subjects with a value missing under either were left out.',
      ...note,
      '',
      frame,
      `tab <- table(first = factor(data[[1]], levels = c(1, 0)), second = factor(data[[2]], levels = c(1, 0)))`,
      'print(tab)',
      'discordant <- tab[1, 2] + tab[2, 1]',
      '',
      ...(exactTest
        ? ['# The exact test: the discordant pairs with the outcome under the first condition only, against 0.5.', 'print(binom.test(tab[1, 2], discordant, 0.5))']
        : ['# The chi-squared test, with the continuity correction R applies by default.', 'print(mcnemar.test(tab))']),
      '',
      '# The odds ratio of the discordant pairs (first only over second only) with its exact interval: the interval of the share',
      '# of the first among the discordant pairs, turned into odds.',
      `ci <- binom.test(tab[1, 2], discordant, 0.5, conf.level = ${level})${'$'}conf.int`,
      'print(c(estimate = tab[1, 2] / tab[2, 1], ci / (1 - ci)))',
      '',
    ].join('\n');
  }
  return [
    `# OctavaPlot: Cochran's Q test of the ${conditions.length} columns of ${rString(tableName)}, with rstatix.`,
    '# One value for each subject under each condition: 1 = the outcome, 0 = none. Subjects with a value missing under any were left out.',
    ...note,
    'library(rstatix)',
    '',
    frame,
    'long <- data.frame(id = factor(rep(seq_len(nrow(data)), ncol(data))), group = factor(rep(names(data), each = nrow(data)), levels = names(data)), value = unlist(data, use.names = FALSE))',
    'print(cochran_qtest(long, value ~ group | id))',
    '',
    '# The same statistic worked out by hand: Q = (k - 1) (k sum(column totals^2) - T^2) / (k T - sum(row totals^2)).',
    'm <- as.matrix(data); k <- ncol(m); total <- sum(m)',
    'Q <- (k - 1) * (k * sum(colSums(m)^2) - total^2) / (k * total - sum(rowSums(m)^2))',
    'print(c(Q = Q, df = k - 1, p = pchisq(Q, k - 1, lower.tail = FALSE)))',
    ...(conditions.length >= 3
      ? [
          '',
          "# Every pair of conditions: McNemar's test (chi-squared with continuity correction), with a Holm adjustment.",
          'pairs <- combn(names(data), 2)',
          'raw <- apply(pairs, 2, function(p) {',
          '  x <- factor(data[[p[1]]], levels = c(1, 0)); y <- factor(data[[p[2]]], levels = c(1, 0))',
          '  if (all(x == y)) return(NA_real_)   # no discordant pairs',
          '  mcnemar.test(table(x, y))$p.value',
          '})',
          'print(data.frame(first = pairs[1, ], second = pairs[2, ], p = raw, p.holm = p.adjust(raw, "holm")), row.names = FALSE)',
        ]
      : []),
    '',
  ].join('\n');
}

/** The R script of a linear regression: lm of each series, its summary and analysis of variance table, and the line with its bands. */
export function regressionRScript(request: RegressionRequest, labels: Record<Id, string>, tableName: string, xLabel: string): string {
  const series = request.input.series;
  const { names, note } = scriptNames(series.map((s) => s.id), labels);
  const level = rNumber(request.options.level);
  const pct = Math.round(request.options.level * 1000) / 10;
  const vec = (values: number[]) => `c(${values.map(rNumber).join(', ')})`;
  return [
    `# OctavaPlot: linear regression of each series of ${rString(tableName)} on ${rString(xLabel)}, base R (lm).`,
    `# Y = Intercept + Slope * X, by least squares; ${pct}% confidence intervals and bands. A row with the X or the Y value empty or excluded is left out; replicates are pooled (each is a point of its own).`,
    ...note,
    '',
    'series <- list(',
    ...series.map((s, i) => `  ${rString(names[s.id])} = data.frame(x = ${vec(s.x)}, y = ${vec(s.y)})${i < series.length - 1 ? ',' : ''}`),
    ')',
    '',
    '# A series the server cannot fit is skipped here too: fewer than 3 points, or every x the same.',
    'usable <- function(d) nrow(d) >= 3 && length(unique(d$x)) > 1',
    '',
    'for (name in names(series)) {',
    '  d <- series[[name]]',
    '  cat("\\n#", name, "\\n")',
    '  if (!usable(d)) { cat("no line: fewer than 3 points, or every x the same\\n"); next }',
    '  fit <- lm(y ~ x, data = d)',
    '  print(summary(fit))                         # the coefficients with their t tests, R squared, the residual standard error',
    `  print(confint(fit, level = ${level}))         # the confidence intervals of the coefficients`,
    '  print(anova(fit))                           # the analysis of variance table (F tests the slope)',
    '  grid <- data.frame(x = seq(min(d$x), max(d$x), length.out = 101))',
    `  band <- predict(fit, grid, interval = "confidence", level = ${level})    # where the line itself lies`,
    `  new <- predict(fit, grid, interval = "prediction", level = ${level})     # where new values lie`,
    '  print(head(cbind(grid, band, new), 3))',
    '}',
    '',
  ].join('\n');
}

/**
 * The R script of the estimation of a test of groups (the first group is the control): base R only, the same resampling and the same seed as the server, so it prints the same numbers.
 * `ranked` (a rank test): the values are ranked first, as the server does, and the means are of ranks: "pooled" the midranks of the groups together, "signed" (one sample) sign(x - mu) * rank(|x - mu|).
 */
export function estimationRScript(groups: ReadonlyArray<{ id: Id; values: readonly number[] }>, level: number, labels: Record<Id, string>, tableName: string, mu?: number, paired = false, seed = ESTIMATION_SEED_DEFAULT, ranked?: 'pooled' | 'signed'): string {
  const { names, note } = scriptNames(groups.map((g) => g.id), labels);
  const levelText = rNumber(level);
  if (paired) return [
    `# OctavaPlot: estimation plot of ${rString(tableName)}: the mean of the differences of the pairs (second column minus first), base R.`,
    '# The BCa (bias-corrected and accelerated) bootstrap interval: 5000 resamples of the pairs, a fixed seed.',
    ...note,
    '',
    `first <- c(${groups[0]?.values.join(', ')})`,
    `second <- c(${groups[1]?.values.join(', ')})`,
    ...(ranked ? ['ranks <- rank(c(first, second))                           # the values of both columns ranked together', 'first <- ranks[seq_along(first)]; second <- ranks[length(first) + seq_along(second)]'] : []),
    'x <- second - first',
    `level <- ${levelText}`,
    'B <- 5000',
    'n <- length(x)',
    'estimate <- mean(x)',
    `set.seed(${seed})`,
    'boot <- colMeans(matrix(sample(x, n * B, replace = TRUE), nrow = n))',
    'z0 <- qnorm(mean(boot < estimate))                         # the bias correction',
    'jack <- (sum(x) - x) / (n - 1)                             # the mean without each pair (jackknife)',
    'dev <- mean(jack) - jack',
    'accel <- if (sum(dev^2) > 0) sum(dev^3) / (6 * sum(dev^2)^1.5) else 0   # the acceleration',
    'adjusted <- function(p) { z <- qnorm(p); pnorm(z0 + (z0 + z) / (1 - accel * (z0 + z))) }',
    'alpha <- (1 - level) / 2',
    'ci <- quantile(boot, c(adjusted(alpha), adjusted(1 - alpha)), names = FALSE)',
    'print(data.frame(difference = estimate, lower = ci[1], upper = ci[2], z0 = z0, acceleration = accel), digits = 7, row.names = FALSE)',
    '',
  ].join('\n');
  if (mu !== undefined) return [
    `# OctavaPlot: estimation plot of ${rString(tableName)}: the mean of each column minus the test value, base R.`,
    '# The BCa (bias-corrected and accelerated) bootstrap interval: 5000 resamples of each column, a fixed seed.',
    ...note,
    '',
    'groups <- list(',
    ...groups.map((g, i) => `  ${rString(names[g.id])} = c(${g.values.join(', ')})${i < groups.length - 1 ? ',' : ''}`),
    ')',
    `mu <- ${rNumber(mu)}`,
    ...(ranked ? ['groups <- lapply(groups, function(x) sign(x - mu) * rank(abs(x - mu)))   # the signed ranks', 'mu <- 0'] : []),
    `level <- ${levelText}`,
    'B <- 5000',
    '',
    'bca <- function(x) {',
    '  n <- length(x)',
    '  estimate <- mean(x) - mu',
    `  set.seed(${seed})`,
    '  boot <- colMeans(matrix(sample(x, n * B, replace = TRUE), nrow = n)) - mu',
    '  z0 <- qnorm(mean(boot < estimate))                         # the bias correction',
    '  jack <- (sum(x) - x) / (n - 1) - mu                         # the mean without each value (jackknife)',
    '  dev <- mean(jack) - jack',
    '  accel <- if (sum(dev^2) > 0) sum(dev^3) / (6 * sum(dev^2)^1.5) else 0   # the acceleration',
    '  adjusted <- function(p) { z <- qnorm(p); pnorm(z0 + (z0 + z) / (1 - accel * (z0 + z))) }',
    '  alpha <- (1 - level) / 2',
    '  ci <- quantile(boot, c(adjusted(alpha), adjusted(1 - alpha)), names = FALSE)',
    '  data.frame(difference = estimate, lower = ci[1], upper = ci[2], z0 = z0, acceleration = accel)',
    '}',
    '',
    'for (name in names(groups)) {',
    '  cat("\n#", name, "minus the test value", "\n")',
    '  if (length(groups[[name]]) < 2) { cat("no comparison: a column needs at least 2 values\n"); next }',
    '  print(bca(groups[[name]]), digits = 7, row.names = FALSE)',
    '}',
    '',
  ].join('\n');
  return [
    `# OctavaPlot: estimation plot of ${rString(tableName)}: the mean difference of each column against the first (the control), base R.`,
    '# The BCa (bias-corrected and accelerated) bootstrap interval: 5000 resamples of each group on its own, a fixed seed.',
    ...note,
    '',
    'groups <- list(',
    ...groups.map((g, i) => `  ${rString(names[g.id])} = c(${g.values.join(', ')})${i < groups.length - 1 ? ',' : ''}`),
    ')',
    ...(ranked ? ['ranks <- rank(unlist(groups, use.names = FALSE))          # the values of the groups together, as ranks', 'groups <- setNames(split(ranks, factor(rep(seq_along(groups), lengths(groups)), levels = seq_along(groups))), names(groups))'] : []),
    'control <- groups[[1]]',
    `level <- ${levelText}`,
    'B <- 5000',
    '',
    'bca <- function(control, treated) {',
    '  n1 <- length(control); n2 <- length(treated)',
    '  estimate <- mean(treated) - mean(control)',
    `  set.seed(${seed})`,
    '  boot <- colMeans(matrix(sample(treated, n2 * B, replace = TRUE), nrow = n2)) - colMeans(matrix(sample(control, n1 * B, replace = TRUE), nrow = n1))',
    '  z0 <- qnorm(mean(boot < estimate))                         # the bias correction',
    '  loo <- function(x) (sum(x) - x) / (length(x) - 1)           # the mean without each value (jackknife)',
    '  jack <- c(mean(treated) - loo(control), loo(treated) - mean(control))',
    '  dev <- mean(jack) - jack',
    '  accel <- if (sum(dev^2) > 0) sum(dev^3) / (6 * sum(dev^2)^1.5) else 0   # the acceleration',
    '  adjusted <- function(p) { z <- qnorm(p); pnorm(z0 + (z0 + z) / (1 - accel * (z0 + z))) }',
    '  alpha <- (1 - level) / 2',
    '  ci <- quantile(boot, c(adjusted(alpha), adjusted(1 - alpha)), names = FALSE)',
    '  data.frame(difference = estimate, lower = ci[1], upper = ci[2], z0 = z0, acceleration = accel)',
    '}',
    '',
    'for (name in names(groups)[-1]) {',
    '  cat("\n#", name, "against", names(groups)[1], "\n")',
    '  if (length(control) < 2 || length(groups[[name]]) < 2) { cat("no comparison: a group needs at least 2 values\n"); next }',
    '  print(bca(control, groups[[name]]), digits = 7, row.names = FALSE)',
    '}',
    '',
  ].join('\n');
}

/** The R script of the log-rank test of a survival table: the survival package, the same calls as the server. */
export function logRankRScript(request: LogRankRequest, labels: Record<Id, string>, tableName: string): string {
  const groups = request.input.groups;
  const { names, note } = scriptNames(groups.map((g) => g.id), labels);
  const level = rNumber(request.options.level);
  const rho = request.options.weights === 'peto' ? 1 : 0;
  const vec = (values: number[]) => `c(${values.join(', ')})`;
  return [
    `# OctavaPlot: ${rho === 0 ? 'log-rank test' : 'Peto-Peto test (Fleming-Harrington, rho = 1)'} of the groups of ${rString(tableName)}, with the survival package.`,
    '# One subject for each time: event = 1, censored = 0.',
    ...note,
    'library(survival)',
    '',
    'groups <- list(',
    ...groups.map((g, i) => `  ${rString(names[g.id])} = data.frame(time = ${vec(g.times)}, event = ${vec(g.events)})${i < groups.length - 1 ? ',' : ''}`),
    ')',
    'd <- do.call(rbind, lapply(names(groups), function(n) cbind(groups[[n]], group = n)))',
    'd$group <- factor(d$group, levels = names(groups))',
    '',
    '# The test: the events observed in each group against the events expected if the groups had the same hazard.',
    `print(survdiff(Surv(time, event) ~ group, data = d, rho = ${rho}))`,
    '',
    '# The median survival of each group, from the Kaplan-Meier curve (log-log interval).',
    `fit <- survfit(Surv(time, event) ~ group, data = d, conf.int = ${level}, conf.type = "log-log")`,
    'print(summary(fit)$table)',
    ...(groups.length === 2
      ? ['', '# The hazard ratio of the second group over the first: a Cox model with the group as the only covariate (Wald interval).', `print(summary(coxph(Surv(time, event) ~ group, data = d), conf.int = ${level}))`]
      : [
          '',
          '# Every pair of groups, with a Holm adjustment.',
          'pairs <- combn(names(groups), 2)',
          'raw <- apply(pairs, 2, function(p) {',
          '  sub <- d[d$group %in% p, ]; sub$group <- factor(as.character(sub$group), levels = p)',
          `  pchisq(survdiff(Surv(time, event) ~ group, data = sub, rho = ${rho})${'$'}chisq, 1, lower.tail = FALSE)`,
          '})',
          'print(data.frame(first = pairs[1, ], second = pairs[2, ], p = raw, p.holm = p.adjust(raw, "holm")), row.names = FALSE)',
        ]),
    '',
  ].join('\n');
}

/** The R script of a repeated-measures analysis: base R only, the same sums of squares and tests as the server. */
export function repeatedRScript(request: RepeatedRequest, labels: Record<Id, string>, tableName: string): string {
  const conditions = request.input.conditions;
  const { names, note } = scriptNames(conditions.map((c) => c.id), labels);
  const friedman = request.procedure === 'friedman';
  const pairwise = request.options.postHoc === 'pairwise' && conditions.length >= 3;
  const lines = [
    `# OctavaPlot: ${friedman ? 'Friedman test' : 'repeated-measures ANOVA'} of the ${conditions.length} columns of ${rString(tableName)}, base R.`,
    '# One value for each subject under each condition; subjects with a value missing under any were left out.',
    ...note,
    '',
    'Y <- cbind(',
    ...conditions.map((c, i) => `  ${rString(names[c.id])} = c(${c.values.join(', ')})${i < conditions.length - 1 ? ',' : ''}`),
    ')',
    'n <- nrow(Y); k <- ncol(Y)',
    '',
  ];
  if (friedman) {
    lines.push(
      '# The Friedman rank sum test, and Kendall\'s W = chi-squared / (n (k - 1)).',
      'fr <- friedman.test(Y)',
      'print(fr)',
      'print(c(W = unname(fr$statistic) / (n * (k - 1))))',
      'print(colMeans(t(apply(Y, 1, rank))))   # the mean rank of each condition',
    );
  } else {
    lines.push(
      '# The sums of squares of the conditions, the subjects and the error.',
      'gm <- mean(Y)',
      'ss_c <- n * sum((colMeans(Y) - gm)^2); ss_s <- k * sum((rowMeans(Y) - gm)^2); ss_e <- sum((Y - gm)^2) - ss_c - ss_s',
      'df1 <- k - 1; df2 <- (n - 1) * (k - 1)',
      'f <- (ss_c / df1) / (ss_e / df2)',
      'print(c(F = f, df1 = df1, df2 = df2, p = pf(f, df1, df2, lower.tail = FALSE)))',
      'print(c(generalized_eta2 = ss_c / (ss_c + ss_s + ss_e), partial_eta2 = ss_c / (ss_c + ss_e)))',
      ...(conditions.length >= 3
        ? [
            '',
            "# Sphericity: Mauchly's test, and the Greenhouse-Geisser and Huynh-Feldt epsilons with the corrected p-values.",
            'print(mauchly.test(lm(Y ~ 1), X = ~1))',
            'P <- diag(k) - 1 / k; Sc <- P %*% cov(Y) %*% P',
            'gg <- min(1, sum(diag(Sc))^2 / ((k - 1) * sum(Sc^2)))',
            'hf <- min(1, (n * (k - 1) * gg - 2) / ((k - 1) * (n - 1 - (k - 1) * gg)))',
            'print(c(GG_epsilon = gg, p_GG = pf(f, gg * df1, gg * df2, lower.tail = FALSE), HF_epsilon = hf, p_HF = pf(f, hf * df1, hf * df2, lower.tail = FALSE)))',
          ]
        : []),
    );
  }
  if (pairwise) {
    lines.push(
      '',
      `# Every pair of conditions: ${friedman ? 'paired Wilcoxon signed-rank tests' : 'paired t tests'}, with a Holm adjustment.`,
      'pairs <- combn(colnames(Y), 2)',
      'raw <- apply(pairs, 2, function(p) ' + (friedman ? 'wilcox.test(Y[, p[2]], Y[, p[1]], paired = TRUE)$p.value)' : 't.test(Y[, p[2]], Y[, p[1]], paired = TRUE)$p.value)'),
      'print(data.frame(first = pairs[1, ], second = pairs[2, ], p = raw, p.holm = p.adjust(raw, "holm")), row.names = FALSE)',
    );
  }
  lines.push('');
  return lines.join('\n');
}

/** The R script of the assumption checks: base R only, the same tests as the server. */
export function assumptionsRScript(request: AssumptionsRequest, labels: Record<Id, string>, tableName: string): string {
  const groups = request.input.groups;
  const { names, note } = scriptNames(groups.map((g) => g.id), labels);
  const center = request.options.center;
  const usable = groups.filter((g) => g.values.length >= 2);
  return [
    `# OctavaPlot: assumption checks of the columns of ${rString(tableName)}, base R.`,
    '# Empty and excluded cells were left out.',
    ...note,
    '',
    'groups <- list(',
    ...groups.map((g, i) => `  ${rString(names[g.id])} = c(${g.values.join(', ')})${i < groups.length - 1 ? ',' : ''}`),
    ')',
    '',
    '# Each column: the Shapiro-Wilk test (3 to 5000 values), and the outliers by Tukey\'s fences (1.5 and 3 times the interquartile range; quartiles of type 7).',
    'for (name in names(groups)) {',
    '  x <- groups[[name]]',
    '  cat("\\n#", name, "\\n")',
    '  if (length(x) >= 3 && length(x) <= 5000) print(shapiro.test(x))',
    '  q <- quantile(x, c(0.25, 0.75), type = 7); iqr <- q[2] - q[1]',
    '  cat("outliers:", x[x < q[1] - 1.5 * iqr | x > q[2] + 1.5 * iqr], "\\n")',
    '  cat("extreme outliers:", x[x < q[1] - 3 * iqr | x > q[2] + 3 * iqr], "\\n")',
    '}',
    ...(usable.length >= 2
      ? [
          '',
          '# The equality of variances of the columns with two values or more.',
          'usable <- groups[lengths(groups) >= 2]',
          `# Levene's test: the analysis of variance of the absolute deviations from the ${center}${center === 'median' ? ' (Brown-Forsythe)' : ''}.`,
          `z <- lapply(usable, function(x) abs(x - ${center}(x)))`,
          'print(anova(lm(unlist(z) ~ factor(rep(seq_along(z), lengths(z))))))',
          'print(bartlett.test(usable))',
          'print(fligner.test(usable))',
          ...(usable.length === 2
            ? ['', '# Two columns: the F test of the ratio of the variances, and the Kolmogorov-Smirnov test of whether they have one distribution.', `print(var.test(usable[[1]], usable[[2]], conf.level = ${rNumber(request.options.level)}))`, 'print(ks.test(usable[[1]], usable[[2]]))']
            : []),
        ]
      : []),
    '',
  ].join('\n');
}

/** The R script of a two-way ANOVA: base R only, the same model and sums of squares as the server. */
export function twoWayRScript(request: TwoWayRequest, labels: Record<Id, string>, tableName: string): string {
  if (request.input.design === 'mixed') return twoWayMixedRScript(request as TwoWayRequest & { input: { design: 'mixed' } }, labels, tableName);
  const cells = request.input.cells;
  const { names, note } = scriptNames(cells.map((c) => c.id), labels);
  const type3 = request.options.ssType === 'III';
  const post = request.options.postHoc;
  const level = rNumber(request.options.level);
  return [
    `# OctavaPlot: two-way ANOVA of ${rString(tableName)} (the categories and the series are the factors, the replicates the values), base R.`,
    `# Type ${request.options.ssType} sums of squares${type3 ? ' (sum-to-zero contrasts, drop1)' : ' (differences of residual sums of squares)'}.`,
    ...note,
    '',
    'cells <- list(',
    ...cells.map((c, i) => `  ${rString(names[c.id])} = list(row = ${rString(c.row)}, column = ${rString(c.column)}, values = c(${c.values.join(', ')}))${i < cells.length - 1 ? ',' : ''}`),
    ')',
    'd <- do.call(rbind, lapply(cells, function(c) data.frame(y = c$values, row = c$row, col = c$column)))',
    'd$row <- factor(d$row, levels = unique(d$row)); d$col <- factor(d$col, levels = unique(d$col))',
    'old <- options(contrasts = c("contr.sum", "contr.poly"))',
    'fit <- lm(y ~ row * col, data = d)',
    ...(type3
      ? ['print(drop1(fit, scope = ~ ., test = "F"))   # type III: each term dropped with the others kept']
      : [
          'rss <- function(f) sum(resid(lm(f, data = d))^2)',
          'ss <- c(row = rss(y ~ col) - rss(y ~ row + col), column = rss(y ~ row) - rss(y ~ row + col), interaction = rss(y ~ row + col) - rss(y ~ row * col))',
          'df_res <- df.residual(fit); mse <- sum(resid(fit)^2) / df_res',
          'dfs <- c(nlevels(d$row) - 1, nlevels(d$col) - 1, (nlevels(d$row) - 1) * (nlevels(d$col) - 1))',
          'print(data.frame(term = names(ss), ss = ss, df = dfs, F = ss / dfs / mse, p = pf(ss / dfs / mse, dfs, df_res, lower.tail = FALSE)), row.names = FALSE)   # type II',
        ]),
    'cat("residual sum of squares:", sum(resid(fit)^2), "on", df.residual(fit), "df\\n")',
    '',
    "# Assumptions: Levene's test of the cells (about the median) and the Shapiro-Wilk test of the residuals.",
    'z <- abs(d$y - ave(d$y, d$row, d$col, FUN = median))',
    'print(anova(lm(z ~ interaction(d$row, d$col))))',
    'print(shapiro.test(resid(fit)))',
    ...(post === 'tukey'
      ? ['', '# The main effects compared by Tukey\'s test.', `print(TukeyHSD(aov(y ~ row * col, data = d), which = c("row", "col"), conf.level = ${level}))`]
      : post === 'series' || post === 'categories'
        ? [
            '',
            `# ${post === 'series' ? 'The series compared within each category' : 'The categories compared within each series'}: t tests with the pooled error of the model, Holm-adjusted.`,
            'mse <- sum(resid(fit)^2) / df.residual(fit)',
            `by_level <- ${post === 'series' ? 'levels(d$row)' : 'levels(d$col)'}`,
            'out <- do.call(rbind, lapply(by_level, function(o) {',
            `  sub <- d[${post === 'series' ? 'd$row == o' : 'd$col == o'}, ]`,
            `  g <- factor(${post === 'series' ? 'sub$col' : 'sub$row'})`,
            '  pr <- combn(levels(g), 2)',
            '  do.call(rbind, lapply(seq_len(ncol(pr)), function(k) {',
            '    x <- sub$y[g == pr[1, k]]; y <- sub$y[g == pr[2, k]]',
            '    diff <- mean(y) - mean(x); se <- sqrt(mse * (1 / length(x) + 1 / length(y)))',
            '    data.frame(at = o, first = pr[1, k], second = pr[2, k], difference = diff, p = 2 * pt(-abs(diff / se), df.residual(fit)))',
            '  }))',
            '}))',
            'out$p.holm <- p.adjust(out$p, "holm")',
            'print(out, row.names = FALSE)',
          ]
        : []),
    '',
  ].join('\n');
}

/** The R script of a two-way ANOVA with repeated measures on the categories (a mixed design): base R only, the same matrices and tests as the server. */
function twoWayMixedRScript(request: TwoWayRequest & { input: { design: 'mixed' } }, labels: Record<Id, string>, tableName: string): string {
  const { rows, columns, subjects } = request.input;
  const { names, note } = scriptNames([...rows, ...columns], labels);
  const post = request.options.postHoc;
  const level = rNumber(request.options.level);
  return [
    `# OctavaPlot: two-way ANOVA of ${rString(tableName)} with repeated measures on the categories (a mixed design), base R.`,
    '# The series are the groups of subjects (between subjects), the categories the conditions each subject is measured in (within subjects); type III.',
    ...note,
    '',
    `rows <- c(${rows.map((r) => rString(names[r])).join(', ')})`,
    'Y <- rbind(',
    ...subjects.map((sj, i) => `  c(${sj.values.join(', ')})${i < subjects.length - 1 ? ',' : ''}`),
    ')',
    `grp <- factor(c(${subjects.map((sj) => rString(names[sj.column])).join(', ')}), levels = c(${columns.map((c) => rString(names[c])).join(', ')}))`,
    'N <- nrow(Y); k <- ncol(Y); g <- nlevels(grp); dfE <- N - g',
    'options(contrasts = c("contr.sum", "contr.poly"))',
    '',
    '# Contrasts of the categories orthogonal to their mean, and the score of each subject (its row sum / sqrt(k)).',
    'C <- qr.Q(qr(cbind(1, diag(k)[, -1, drop = FALSE])))[, -1, drop = FALSE]',
    'Z <- Y %*% C; s <- rowSums(Y) / sqrt(k)',
    'X <- model.matrix(~ grp); XtXi <- solve(crossprod(X))',
    'fitZ <- lm(Z ~ grp); B <- as.matrix(coef(fitZ)); E <- crossprod(as.matrix(resid(fitZ)))',
    'hyp <- function(L) { LB <- L %*% B; t(LB) %*% solve(L %*% XtXi %*% t(L)) %*% LB }',
    'ss_row <- sum(diag(hyp(matrix(c(1, rep(0, g - 1)), nrow = 1))))   # the categories: the intercept of the contrasts',
    'ss_int <- sum(diag(hyp(cbind(0, diag(g - 1)))))                   # the interaction: the group coefficients',
    'ss_res <- sum(diag(E))',
    'an <- anova(lm(s ~ grp)); ss_col <- an["grp", "Sum Sq"]; ss_sub <- an["Residuals", "Sum Sq"]   # the groups, on the subject scores',
    'df_row <- k - 1; df_col <- g - 1; df_int <- (g - 1) * (k - 1); df_res <- dfE * (k - 1)',
    'f_row <- (ss_row / df_row) / (ss_res / df_res); f_int <- (ss_int / df_int) / (ss_res / df_res); f_col <- (ss_col / df_col) / (ss_sub / dfE)',
    'print(data.frame(term = c("groups", "categories", "groups x categories", "subjects", "residuals"), ss = c(ss_col, ss_row, ss_int, ss_sub, ss_res), df = c(df_col, df_row, df_int, dfE, df_res),',
    '                 F = c(f_col, f_row, f_int, NA, NA), p = c(pf(f_col, df_col, dfE, lower.tail = FALSE), pf(f_row, df_row, df_res, lower.tail = FALSE), pf(f_int, df_int, df_res, lower.tail = FALSE), NA, NA)), row.names = FALSE)',
    ...(rows.length >= 3
      ? [
          '',
          "# Sphericity: Mauchly's test, and the Greenhouse-Geisser and Huynh-Feldt epsilons with the corrected p-values of the categories and the interaction.",
          'print(mauchly.test(lm(Y ~ grp), X = ~1))',
          'gg <- min(1, sum(diag(E))^2 / ((k - 1) * sum(E * E)))',
          'hf <- min(1, ((dfE + 1) * (k - 1) * gg - 2) / ((k - 1) * (dfE - (k - 1) * gg)))',
          'print(c(GG_epsilon = gg, p_GG_categories = pf(f_row, gg * df_row, gg * df_res, lower.tail = FALSE), p_GG_interaction = pf(f_int, gg * df_int, gg * df_res, lower.tail = FALSE),',
          '        HF_epsilon = hf, p_HF_categories = pf(f_row, hf * df_row, hf * df_res, lower.tail = FALSE), p_HF_interaction = pf(f_int, hf * df_int, hf * df_res, lower.tail = FALSE)))',
        ]
      : []),
    ...(post === 'series'
      ? [
          '',
          `# The groups compared at each category: Welch t tests (second minus first), Holm-adjusted over all the comparisons.`,
          'pr <- combn(levels(grp), 2)',
          'out <- do.call(rbind, lapply(seq_len(k), function(j) do.call(rbind, lapply(seq_len(ncol(pr)), function(m) {',
          '  x <- Y[grp == pr[1, m], j]; y <- Y[grp == pr[2, m], j]',
          `  tt <- t.test(y, x, conf.level = ${level})`,
          '  data.frame(at = rows[j], first = pr[1, m], second = pr[2, m], difference = mean(y) - mean(x), p = tt$p.value)',
          '}))))',
          'out$p.holm <- p.adjust(out$p, "holm"); print(out, row.names = FALSE)',
        ]
      : post === 'categories'
        ? [
            '',
            '# The categories compared within each group: paired t tests (second minus first), Holm-adjusted over all the comparisons.',
            'pr <- combn(seq_len(k), 2)',
            'out <- do.call(rbind, lapply(levels(grp), function(h) do.call(rbind, lapply(seq_len(ncol(pr)), function(m) {',
            '  x <- Y[grp == h, pr[1, m]]; y <- Y[grp == h, pr[2, m]]',
            `  tt <- t.test(y, x, paired = TRUE, conf.level = ${level})`,
            '  data.frame(group = h, first = rows[pr[1, m]], second = rows[pr[2, m]], difference = mean(y) - mean(x), p = tt$p.value)',
            '}))))',
            'out$p.holm <- p.adjust(out$p, "holm"); print(out, row.names = FALSE)',
          ]
        : []),
    '',
  ].join('\n');
}
