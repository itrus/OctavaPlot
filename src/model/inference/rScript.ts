import type { CorrelationMethod, Id, TestSides } from '../types';
import { PROCEDURE_INFO, SIDES_INFO, type OneSampleRequest } from './oneSample';
import { twoGroupHeading, type TwoGroupRequest } from './twoGroup';
import { multiGroupHeading, type MultiGroupRequest } from './multiGroup';
import { CORRELATION_INFO, correlationHeading, type CorrelationRequest } from './correlation';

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
    `# Test value ${options.mu}; ${SIDES_INFO[options.sides].label.toLowerCase()}; ${pct}% confidence; ${options.adjust === 'holm' ? "p-values adjusted by Holm's method" : 'p-values not adjusted'}.`,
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
    ...(options.adjust === 'holm' ? ["tests <- adjust_pvalue(tests, method = \"holm\")  # Holm's adjustment over the columns tested"] : []),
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
export function multiGroupRScript(request: MultiGroupRequest, labels: Record<Id, string>, tableName: string): string {
  const { names, note } = scriptNames(request.input.groups.map((g) => g.id), labels);
  const { procedure, options } = request;
  const groups = request.input.groups;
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
    `# ${CORRELATION_INFO[method].coefficient}; ${options.sides === 'two' ? 'two-sided' : `one-sided (${options.sides})`}; ${pct}% confidence; ${options.adjust === 'holm' ? "p-values adjusted by Holm's method over the series" : 'p-values not adjusted'}.`,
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
    ...(options.adjust === 'holm' ? ["if (!is.null(tests)) tests <- adjust_pvalue(tests, method = \"holm\")  # Holm's adjustment over the series"] : []),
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
function correlationMatrixRScript(variables: Array<{ id: string; values: Array<number | null> }>, options: { method: string; sides: TestSides; level: number; adjust: string }, labels: Record<Id, string>, tableName: string): string {
  const { names, note } = scriptNames(variables.map((v) => v.id), labels);
  const method = options.method;
  const alternative = rString(SIDES_INFO[options.sides].r);
  const level = rNumber(options.level);
  const pct = Math.round(options.level * 1000) / 10;
  const cell = (v: number | null) => (v === null ? 'NA' : rNumber(v));
  const lines = [
    `# OctavaPlot: ${correlationHeading(method as CorrelationMethod)} matrix of the ${variables.length} variables of ${rString(tableName)}, with rstatix.`,
    `# ${CORRELATION_INFO[method as CorrelationMethod].coefficient}; ${options.sides === 'two' ? 'two-sided' : `one-sided (${options.sides})`}; ${pct}% confidence; ${options.adjust === 'holm' ? "p-values adjusted by Holm's method over the pairs" : 'p-values not adjusted'}.`,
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
    ...(options.adjust === 'holm' ? ["if (!is.null(tests)) tests <- adjust_pvalue(tests, method = \"holm\")  # Holm's adjustment over the pairs"] : []),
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
