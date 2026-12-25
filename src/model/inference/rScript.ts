import { NLS_FALLBACKS, irlsFunction, irlsCurveLoop, irlsLineLoop } from './rout/irlsScript';
import type { CorrelationMethod, FitWeighting, Id, NonlinearModel, PAdjust, ParameterConstraint, TestSides } from '../types';
import { ESTIMATION_SEED_DEFAULT } from './estimation/estimationReply';
import { REML_PROFILE_LINES } from './repeated/remlProfileScript';
import { parametricScript } from './survival/parametric';
import { levelPercent } from './report';
import { PROCEDURE_INFO, SIDES_INFO, type OneSampleRequest } from './oneSample';
import { twoGroupHeading, type TwoGroupRequest } from './twoGroup';
import { multiGroupHeading, type MultiGroupRequest } from './multiGroup';
import { CORRELATION_INFO, correlationHeading, type CorrelationRequest } from './correlation';
import { countGroups, INTERVAL_INFO, type ContingencyRequest } from './contingency/contingency';
import type { MatchedRequest } from './matched';
import { ADJUST_INFO, R_ADJUST } from './pvalues/adjust';
import type { LogRankRequest } from './survival/logrank';
import { NONLINEAR_INFO, type NonlinearRequest } from './nonlinear/nonlinear';
import type { RepeatedRequest } from './repeated/repeated';
import type { AssumptionsRequest } from './assumptions/assumptions';
import type { TwoWayRequest } from './twoway/twoway';
import type { RegressionRequest } from './regression';
import { WEIGHTINGS } from './models/weighting';
import type { LogisticRequest } from './logistic/logistic';
import type { DoseRequest } from './logistic/dose';
import type { MultipleRequest } from './multiple/multiple';
import type { AucRequest } from './auc/auc';
import type { RocRequest } from './roc/roc';
import type { BlandRequest } from './bland/bland';
import type { OutliersRequest } from './outliers/outliers';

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
export const rString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
/** A number as R reads it back exactly: JavaScript's shortest form is valid R. */
const rNumber = (v: number) => String(v);

/** The comment above the Shapiro-Wilk tests of a script: of the values, of their logarithms, or both, as asked for. */
/**
 * The lines of a script that test the values in `x` of the column or group `name` by Shapiro-Wilk, and their logarithms, as asked;
 * `more` is what the heading line adds after the name (R arguments of cat, such as `, ", group", w`).
 */
export const shapiroLines = (o: { normality: boolean; lognormality: boolean }, indent = '  ', more = ''): string[] => [
  ...(o.normality ? [`${indent}if (length(x) >= 3 && length(x) <= 5000) { cat("\\n#", name${more}, "\\n"); print(shapiro.test(x)) }`] : []),
  ...(o.lognormality ? [`${indent}if (all(x > 0) && length(x) >= 3 && length(x) <= 5000) { cat("\\n#", name${more}, ", logarithms\\n"); print(shapiro.test(log(x))) }`] : []),
];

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
  const pct = levelPercent(options.level);
  const t = procedure === 'one_sample_t';
  const sign = procedure === 'sign_test';
  const lines = [
    `# OctavaPlot: ${t ? 'one-sample t test' : sign ? 'sign test' : 'Wilcoxon signed-rank test'} of each column of ${rString(tableName)}, with rstatix.`,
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
      : sign
        ? '# The sign test of each column (an exact binomial test of how many values are above and below the test value, those equal to it left out), with the median and its interval.'
        : '# The Wilcoxon test of each column, with the pseudo-median (Hodges-Lehmann) and its interval.',
    `tests <- data |> dplyr::filter(${t ? 'dplyr::n() >= 2' : `any(value != ${rNumber(options.mu)})`}, .by = column) |> dplyr::group_by(column) |>`,
    `  ${info.rstatix}(value ~ 1, mu = ${rNumber(options.mu)}, alternative = ${alternative}, conf.level = ${rNumber(options.level)}, detailed = TRUE${t ? ', effect.size = TRUE' : ''})`,
    ...(options.adjust !== 'none' ? [`tests <- adjust_pvalue(tests, method = "${R_ADJUST[options.adjust]}")  # ${ADJUST_INFO[options.adjust].short}'s adjustment over the columns tested`] : []),
    'print(as.data.frame(tests))',
    ...(t || sign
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
          ...shapiroLines(options),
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
  const pct = levelPercent(options.level);
  const name = (id: string) => names[id] ?? id;
  const vec = (values: number[]) => `c(${values.map(rNumber).join(', ')})`;
  const comps = request.input.comparisons;
  const bool = (v: boolean) => (v ? 'TRUE' : 'FALSE');
  const call = (fn: string, extra: string) => `${fn}(data, value ~ group, paired = ${bool(paired)}, ${extra})`;
  const variancesLines = options.variances === 'levene'
    ? ['  levene <- levene_test(data, value ~ group)  # centred on the medians; Student\'s test when p > 0.05, Welch\'s otherwise', '  equal <- levene$p > 0.05']
    : [`  levene <- levene_test(data, value ~ group)  # for information; ${options.variances === 'student' || options.variances === 'pooled' ? "Student's" : "Welch's"} test is used`, `  equal <- ${bool(options.variances === 'student' || options.variances === 'pooled')}`];
  const pooledLines = t && !paired && options.variances === 'pooled' && comps.length >= 2
    ? [
        '# One SD pooled over all the comparisons (the categories taken to share one scatter): each t, df, p and interval use it.',
        'ss <- sum(sapply(comparisons, function(cmp) sum((cmp$a - mean(cmp$a))^2) + sum((cmp$b - mean(cmp$b))^2)))',
        'df <- sum(sapply(comparisons, function(cmp) length(cmp$a) + length(cmp$b) - 2))',
        'sd.pooled <- sqrt(ss / df)',
        'est <- sapply(comparisons, function(cmp) mean(cmp$a) - mean(cmp$b))',
        'se <- sapply(comparisons, function(cmp) sd.pooled * sqrt(1 / length(cmp$a) + 1 / length(cmp$b)))',
        'tt <- est / se',
        options.sides === 'two'
          ? `pooled <- data.frame(comparison = names(comparisons), estimate = est, se = se, t = tt, df = df, p = 2 * pt(-abs(tt), df), conf.low = est - qt(${rNumber(1 - (1 - options.level) / 2)}, df) * se, conf.high = est + qt(${rNumber(1 - (1 - options.level) / 2)}, df) * se)`
          : options.sides === 'less'
            ? `pooled <- data.frame(comparison = names(comparisons), estimate = est, se = se, t = tt, df = df, p = pt(tt, df), conf.low = -Inf, conf.high = est + qt(${rNumber(options.level)}, df) * se)`
            : `pooled <- data.frame(comparison = names(comparisons), estimate = est, se = se, t = tt, df = df, p = pt(tt, df, lower.tail = FALSE), conf.low = est - qt(${rNumber(options.level)}, df) * se, conf.high = Inf)`,
        'sd.pooled',
        'print(pooled, row.names = FALSE)',
        '',
      ]
    : [];
  const adjust = 'adjust' in options ? options.adjust : undefined;
  const adjustLines = adjust && comps.length >= 2
    ? [`# The p-values adjusted over the comparisons (${adjust === 'bh' ? 'Benjamini-Hochberg, the false discovery rate' : `${adjust}, the family-wise error rate`}).`, `${pooledLines.length > 0 ? 'pooled' : 'tests'}$p.adj <- p.adjust(${pooledLines.length > 0 ? 'pooled' : 'tests'}$p, ${rString(adjust === 'bh' ? 'BH' : adjust)})`, `print(${pooledLines.length > 0 ? 'pooled' : 'tests'}[, c("comparison", "p", "p.adj")], row.names = FALSE)`, '']
    : [];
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
    : procedure === 'paired_sign_test'
      ? [
          // The server's call: the two groups of the stacked data are the pairs, in order (sign_test has no paired argument).
          `  test <- sign_test(data, value ~ group, alternative = ${alternative}, conf.level = ${rNumber(options.level)}, detailed = TRUE)`,
          '  as.data.frame(test)',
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
    ...pooledLines,
    ...adjustLines,
    ...(options.normality || (options.lognormality && !paired)
      ? [
          shapiroHeader({ normality: options.normality, lognormality: options.lognormality && !paired }, paired ? 'the differences of each comparison' : 'each group'),
          'for (name in names(comparisons)) {',
          '  cmp <- comparisons[[name]]',
          ...(paired
            ? !options.normality ? [] : ['  x <- cmp$a - cmp$b', '  if (length(x) >= 3 && length(x) <= 5000) { cat("\\n#", name, ", differences\\n"); print(shapiro.test(x)) }']
            : [
                '  for (w in c("a", "b")) {',
                '    x <- cmp[[w]]',
                ...shapiroLines(options, '    ', ', ", group", w'),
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
  const pct = levelPercent(options.level);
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
          ...shapiroLines(options),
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
  const pct = levelPercent(options.level);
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
  const pct = levelPercent(options.level);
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
  const pct = levelPercent(level);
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
  const pct = levelPercent(request.options.level);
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

/**
 * The checks of a linear fit as the server makes them (contract 36), as an R function `checks(fit, along, same, Z)`: each point's residuals and
 * influence (influence.measures), Shapiro-Wilk, Breusch-Pagan (Koenker), Durbin-Watson (lmtest), the runs test, the lack-of-fit F test and the
 * Bonferroni test of the largest studentised residual. `along` orders the residuals (NULL: the rows), `same` marks points with the same predictors,
 * `Z` holds the predictors. The server leaves out a test that cannot be made (and every test of a fit with no scatter); this script does not.
 */
/** The R lines of the runs test of the signs of the residuals `e` in the order `order`, and of the lack of fit against the pure error of the points with the same `same`. */
const runsAndLackOfFit = (order: string, same: string, df: string): string[] => [
  `  s <- sign(e[${order}]); s <- s[s != 0]`,
  '  a <- sum(s > 0); b <- sum(s < 0); runs <- 1 + sum(diff(s) != 0)',
  '  pr <- function(r) { h <- r %/% 2; if (r %% 2 == 0) 2 * exp(lchoose(a - 1, h - 1) + lchoose(b - 1, h - 1) - lchoose(a + b, a))',
  '    else exp(lchoose(a - 1, h - 1) + lchoose(b - 1, h) - lchoose(a + b, a)) + exp(lchoose(a - 1, h) + lchoose(b - 1, h - 1) - lchoose(a + b, a)) }',
  '  cat("Runs test:", runs, "runs,", 1 + 2 * a * b / (a + b), "expected, p (too few runs) =", min(1, sum(sapply(2:runs, pr))), "\\n")',
  `  g <- factor(${same}); pe <- sum(w * (y - ave(w * y, g) / ave(w, g))^2); dfpe <- n - nlevels(g); dflof <- ${df} - dfpe`,
  '  if (dfpe > 0 && dflof > 0) { f <- ((sum(e^2) - pe) / dflof) / (pe / dfpe)   # lack of fit against the pure error of the replicates',
  '    cat("Lack of fit: F =", f, "on", dflof, "and", dfpe, "df, p =", pf(f, dflof, dfpe, lower.tail = FALSE), "\\n") }',
];

/**
 * Fixed weights (contract 45) in a script: the R expression of the raw weight of the points of the data frame `d` (or at the X `x` and the fitted value `y` of a grid),
 * and the lines that make the weights of a series, scaled to a mean of 1, as the server does.
 */
const weightExpr = (w: FitWeighting, x = 'd$x', y = 'd$y'): string => ({ '1/y': `1 / ${y}`, '1/y2': `1 / ${y}^2`, '1/x': `1 / ${x}`, '1/x2': `1 / ${x}^2`, power: `abs(${y})^(-2 * theta)` })[w];
/** The comment above a script of a weighted fit: what the weights are. */
const weightComment = (w: FitWeighting, where: string): string => (w === 'power'
  ? `# Weights estimated from the data (contract 68): the variance is taken as proportional to |fitted|^(2 theta), theta estimated with the fit by nlme (${where === 'curve' ? 'gnls' : 'gls'}, maximum likelihood, varPower on the fitted values); the weights |fitted|^(-2 theta) are scaled to a mean of 1; the sums of squares, R squared and the checks are weighted.`
  : `# Weighted least squares (contract 45): each point weighted by ${weightInfo(w).text} of its observed value, ${where === 'curve' ? 'scaled to a mean of 1 in each series (nls weights); the sums of squares, R squared and the checks are weighted' : 'the weights scaled to a mean of 1; the checks use the weighted residuals sqrt(w) (y - fit)'}.`);
const weightInfo = (w: FitWeighting) => WEIGHTINGS.find((e) => e.value === w)!;
const weightLines = (w: FitWeighting, skip: string, model = 'y ~ x'): string[] => (w === 'power' ? [
  `  g0 <- nlme::gls(${model}, data = d, weights = nlme::varPower(form = ~ fitted(.)), method = "ML")   # theta estimated with the fit: variance proportional to |fitted|^(2 theta)`,
  '  theta <- as.numeric(coef(g0$modelStruct$varStruct)); cat("variance power theta =", theta, "\\n")',
  '  wraw <- abs(fitted(g0))^(-2 * theta)            # the weights |fitted|^(-2 theta)',
  `  if (any(!is.finite(wraw) | wraw <= 0)) { cat("${skip}: a fitted value is 0, so the weights are not defined\\n"); next }`,
  '  d$w <- wraw / mean(wraw)                       # scaled to a mean of 1',
] : [
  `  wraw <- ${weightExpr(w)}                       # fixed weights ${weightInfo(w).text}: each point by its observed ${weightInfo(w).basis.toUpperCase()}`,
  `  if (any(!is.finite(wraw) | wraw <= 0)) { cat("${skip}: the weights ${weightInfo(w).text} need every ${weightInfo(w).basis.toUpperCase()} above 0\\n"); next }`,
  '  d$w <- wraw / mean(wraw)                       # scaled to a mean of 1 (the estimates do not depend on the scale; sigma and the sums of squares do)',
]);
/** The prediction band of a weighted lm: the variance of a new value is sigma^2 / w(x), w that of the X of the grid (of the curve there for 1/Y). */
const weightedBandLines = (w: FitWeighting, level: string): string[] => [
  `  wg <- (${weightExpr(w, 'grid$x', 'band[, "fit"]')}) / mean(wraw)   # the weight at each X of the grid`,
  `  half <- qt(1 - (1 - ${level}) / 2, df.residual(fit)) * sqrt(predict(fit, grid, se.fit = TRUE)$se.fit^2 + sigma(fit)^2 / wg)`,
  '  new <- cbind(fit = band[, "fit"], lwr = band[, "fit"] - half, upr = band[, "fit"] + half)     # where new values lie',
];
/** The comparison functions of a weighted fit: the sums of squares are the weighted ones, and the other model is fitted with the same weights. */
const weightedCompare = (lines: string[]): string[] => lines.map((l) => l.replace('SS = sum(resid(m)^2)', 'SS = sum(if (inherits(m, "nls")) m$m$resid()^2 else weighted.residuals(m)^2)'));

/**
 * The checks of a nonlinear fit in R: the residuals standardised by the leverage of the tangent plane, the influence measures of the tangent plane (contract 40; the covariance ratio and DFBETAS since 41),
 * and the tests of the residuals in the order of x.
 */
const NLS_CHECKS_FUNCTION = [
  'library(lmtest)   # the Durbin-Watson test',
  'checks <- function(fit, x, w = NULL) {   # w: the weights of a weighted fit, whose residuals are sqrt(w) (y - fit)',
  '  e <- as.numeric(fit$m$resid()); fv <- fitted(fit); y <- fv + resid(fit); n <- length(e); k <- length(coef(fit)); if (is.null(w)) w <- rep(1, n)',
  '  J <- fit$m$gradient()                                                  # the gradient of the curve at the estimates (the tangent plane)',
  '  h <- diag(J %*% solve(crossprod(J), t(J)))                             # the leverage of each point',
  '  rs <- e / (summary(fit)$sigma * sqrt(1 - h))                           # standardised residuals',
  '  df <- n - k; ts <- rs * sqrt((df - 1) / (df - rs^2))                    # studentised residuals (the formulas of a linear fit on the tangent plane)',
  '  cooks <- rs^2 * h / (k * (1 - h)); dffits <- ts * sqrt(h / (1 - h))',
  '  si <- summary(fit)$sigma * sqrt((df - rs^2) / (df - 1))                # the scatter without each point',
  '  covr <- (si / summary(fit)$sigma)^(2 * k) / (1 - h)                    # the covariance ratio',
  '  V <- solve(crossprod(J)); dfb <- (J %*% V) * (e / (1 - h)) / outer(si, sqrt(diag(V)))   # the DFBETAS of each parameter',
  '  colnames(dfb) <- paste0("dfb.", names(coef(fit)))',
  '  flag <- cbind(DFBETAS = apply(abs(dfb) > 1, 1, any), DFFITS = abs(dffits) > 3 * sqrt(k / df), "covariance ratio" = abs(1 - covr) > 3 * k / df,',
  '                "Cook\'s distance" = cooks > qf(0.5, k, df), leverage = h > 3 * k / n)   # the rules of influence.measures',
  '  print(data.frame(x = x, fitted = fv, residual = e, standardised = rs, studentised = ts, leverage = h, cooks = cooks, dffits = dffits, covratio = covr, dfb,',
  '                   influential_by = apply(flag, 1, function(f) paste(colnames(flag)[f], collapse = ", "))))',
  '  i <- which.max(abs(ts)); p <- 2 * pt(-abs(ts[i]), df - 1)',
  '  cat("Largest studentised residual:", ts[i], "at point", i, "p =", p, "Bonferroni p =", min(1, n * p), "\\n")',
  '  print(shapiro.test(e))                                                 # normality of the residuals',
  '  aux <- lm(e^2 ~ fv); bp <- n * summary(aux)$r.squared                  # Breusch-Pagan (Koenker) on the fitted value',
  '  cat("Breusch-Pagan (Koenker, on the fitted value): BP =", bp, "df = 1, p =", pchisq(bp, 1, lower.tail = FALSE), "\\n")',
  '  o <- order(x)',
  '  cat("Durbin-Watson (in the order of x): DW =", sum(diff(e[o])^2) / sum(e^2), "\\n")',
  '  print(dwtest(lm(e ~ 0 + J), order.by = x, alternative = "two.sided"))  # its P value on the tangent plane (an approximation)',
  ...runsAndLackOfFit('o', 'x', 'df.residual(fit)'),
  '  # The plots of the residuals: the standardised residuals along X, and their normal Q-Q plot with the line y = x.',
  '  plot(x, rs, xlab = "X", ylab = "Standardised residual"); abline(h = c(-2, 0, 2), lty = c(3, 2, 3))',
  '  qqnorm(rs, ylab = "Standardised residual"); abline(0, 1, lty = 2)',
  '}',
];

const CHECKS_FUNCTION = [
  'library(lmtest)   # the Durbin-Watson test',
  'checks <- function(fit, along, same, Z, w = NULL) {   # w: the weights of a weighted fit, whose residuals are sqrt(w) (y - fit)',
  '  raw <- resid(fit); y <- fitted(fit) + raw; n <- length(raw); if (is.null(w)) w <- rep(1, n); e <- sqrt(w) * raw',
  '  im <- influence.measures(fit)',
  '  print(data.frame(fitted = fitted(fit), residual = e, standardised = rstandard(fit), studentised = rstudent(fit), im$infmat,',
  '                   influential = apply(im$is.inf, 1, any), check.names = FALSE))   # each point; influential by the rules of influence.measures',
  '  print(shapiro.test(e))                                                 # normality of the residuals',
  '  aux <- lm(e^2 ~ Z); bp <- n * summary(aux)$r.squared                   # Breusch-Pagan (Koenker): n R squared of the squared residuals',
  '  cat("Breusch-Pagan (Koenker): BP =", bp, "df =", aux$rank - 1, "p =", pchisq(bp, aux$rank - 1, lower.tail = FALSE), "\\n")',
  '  fitw <- if (all(w == 1)) fit else { yw <- sqrt(w) * y; Xw <- sqrt(w) * model.matrix(fit); lm(yw ~ 0 + Xw) }   # dwtest does not take weights: the same test on the weighted data',
  '  print(dwtest(fitw, order.by = along, alternative = "two.sided"))      # correlation of successive residuals',
  ...runsAndLackOfFit('if (is.null(along)) seq_len(n) else order(along)', 'same', 'fit$df.residual'),
  '  t <- rstudent(fit); i <- which.max(abs(t)); p <- 2 * pt(-abs(t[i]), fit$df.residual - 1)',
  '  cat("Largest studentised residual:", t[i], "at", names(t)[i], "p =", p, "Bonferroni p =", min(1, n * p), "\\n")',
  '  # The plots of the residuals: the standardised residuals along X (or the fitted value), and their normal Q-Q plot with the line y = x.',
  '  plot(if (is.null(along)) fitted(fit) else along, rstandard(fit), xlab = if (is.null(along)) "Fitted value" else "X", ylab = "Standardised residual")',
  '  abline(h = c(-2, 0, 2), lty = c(3, 2, 3))',
  '  qqnorm(rstandard(fit), ylab = "Standardised residual"); abline(0, 1, lty = 2)',
  '}',
];

/**
 * The Box-Cox power of Y as the server finds it (contract 39), as an R function `boxcox_power(fit, level)`: the profile log-likelihood of the powers of Y on the same
 * predictors, maximised, its likelihood-ratio interval, and the likelihood-ratio tests of λ = 1 and λ = 0. Not for a line through the origin.
 */
const BOXCOX_FUNCTION = [
  'boxcox_power <- function(fit, level) {   # the power of Y the same model fits best (Box-Cox); MASS::boxcox(fit) plots the same likelihood on a grid',
  '  y <- model.response(model.frame(fit))',
  '  if (any(y <= 0)) { cat("Box-Cox: not calculated (a power of Y needs every Y above 0)\\n"); return(invisible()) }',
  '  n <- length(y); ly <- log(y)',
  '  ll <- function(la) -n / 2 * log(sum(qr.resid(fit$qr, if (la == 0) ly else expm1(la * ly) / la)^2) / n) + (la - 1) * sum(ly)   # the profile log-likelihood',
  '  grid <- seq(-5, 5, by = 0.05); g <- which.max(sapply(grid, ll))   # the server says "not found" when the best is at -5 or 5',
  '  best <- optimize(ll, grid[c(max(1, g - 1), min(length(grid), g + 1))], maximum = TRUE, tol = 1e-10); top <- best$objective',
  '  cut <- top - qchisq(level, 1) / 2',
  '  ends <- sapply(c(-5, 5), function(edge) if (ll(edge) >= cut) NA else uniroot(function(la) ll(la) - cut, sort(c(edge, best$maximum)), tol = 1e-10)$root)',
  '  lr <- function(la) { s <- max(0, 2 * (top - ll(la))); c(chisq = s, p = pchisq(s, 1, lower.tail = FALSE)) }',
  '  cat("Box-Cox: lambda =", best$maximum, " interval:", ends, "\\n")',
  '  print(rbind("lambda = 1 (Y as it is)" = lr(1), "lambda = 0 (log Y)" = lr(0)))',
  '}',
];

/**
 * Two models of the same data compared, as the server compares them (contract 41): AIC, AICc and BIC (K = the coefficients + 1, as logLik counts the scatter), the
 * Akaike weights from AICc (from AIC when a model has too few points for it), the evidence ratio, and the extra sum-of-squares F test when one model is a special
 * case of the other (`simpler`: 1 or 2).
 */
const COMPARE_FUNCTION = [
  'compare_models <- function(m1, m2, simpler = NULL) {',
  '  ic <- function(m) { n <- nobs(m); K <- length(coef(m)) + 1; a <- AIC(m); c(K = K, SS = sum(resid(m)^2), AIC = a, AICc = if (n - K - 1 > 0) a + 2 * K * (K + 1) / (n - K - 1) else NA, BIC = BIC(m)) }',
  '  t <- rbind(ic(m1), ic(m2)); crit <- if (anyNA(t[, "AICc"])) "AIC" else "AICc"',
  '  rel <- exp(-(t[, crit] - min(t[, crit])) / 2); w <- rel / sum(rel)   # the Akaike weights',
  '  print(cbind(t, weight = w)); cat("Weights from", crit, "- evidence ratio:", max(w) / min(w), "\\n")',
  '  if (!is.null(simpler)) print(anova(list(m1, m2)[[simpler]], list(m1, m2)[[3 - simpler]]))   # the extra sum-of-squares F test (decides at 5%)',
  '}',
];

/** The linear model of the comparison fitted as the server fits it (x centred and scaled, or only scaled through the origin, for a polynomial). */
const FIT_MODEL_FUNCTION = [
  'fit_model <- function(d, origin, degree) {   # the model compared with, on the same points (and the same power of Y)',
  '  d$z <- if (origin) d$x / sqrt(mean(d$x^2)) else (d$x - mean(d$x)) / sd(d$x)',
  '  if (degree == 1) { if (origin) lm(y ~ 0 + x, data = d) else lm(y ~ x, data = d) }',
  '  else if (origin) lm(y ~ 0 + poly(z, degree, raw = TRUE), data = d) else lm(y ~ poly(z, degree, raw = TRUE), data = d)',
  '}',
];

/** The lines of a linear regression that compare its fit `fit` with the model of `compareWith`: the functions, and the call in the loop over the series. */
function linearComparison(options: { origin?: boolean; degree?: number; compareWith?: { origin: boolean; degree: number } }, weighted = false): { functions: string[]; call: string[] } {
  const c = options.compareWith;
  if (!c) return { functions: [], call: [] };
  const origin = options.origin === true;
  const degree = options.degree ?? 1;
  const within = (ao: boolean, ad: number, bo: boolean, bd: number) => ad <= bd && (ao || !bo);
  const simpler = within(origin, degree, c.origin, c.degree) ? 1 : within(c.origin, c.degree, origin, degree) ? 2 : null;
  return {
    functions: weighted ? [...weightedCompare(COMPARE_FUNCTION), ...FIT_MODEL_FUNCTION.map((l) => l.replace(/data = d\)/g, 'data = d, weights = w)'))] : [...COMPARE_FUNCTION, ...FIT_MODEL_FUNCTION],
    call: [
      `  other <- fit_model(d, ${c.origin ? "TRUE" : "FALSE"}, ${c.degree})   # ${c.degree > 1 ? `a polynomial of degree ${c.degree}` : "a straight line"}${c.origin ? " through the origin" : ""}`,
      `  compare_models(fit, other${simpler ? `, simpler = ${simpler}` : ""})   # ${simpler ? "the F test, and" : "neither is a special case of the other:"} AICc`,
    ],
  };
}

/** Y fitted as a power of Y (contract 40): the transformation, and the curve and its bands taken back to the scale of Y as the server does. */
function powerFunctions(power: number): string[] {
  return [
    `power <- ${rNumber(power)}   # Y is fitted as ${power === 0 ? 'log(Y)' : `Y^${rNumber(power)}`}; every Y must be above 0`,
    'to_power <- function(y) if (power == 0) log(y) else y^power',
    'from_power <- function(v) { out <- rep(NaN, length(v)); ok <- is.finite(v) & (power == 0 | v > 0); out[ok] <- if (power == 0) exp(v[ok]) else v[ok]^(1 / power); out }   # NaN where the power has no inverse',
    'back <- function(b) { o <- as.data.frame(lapply(as.data.frame(b), from_power)); if (power < 0) o[c("lwr", "upr")] <- o[c("upr", "lwr")]; o }   # a negative power reverses the order of the ends',
  ];
}

/** The R script of a linear regression: lm of each series, its summary and analysis of variance table, and the line with its bands. */
export function regressionRScript(request: RegressionRequest, labels: Record<Id, string>, tableName: string, xLabel: string): string {
  const series = request.input.series;
  const { names, note } = scriptNames(series.map((s) => s.id), labels);
  const level = rNumber(request.options.level);
  const pct = levelPercent(request.options.level);
  const vec = (values: number[]) => `c(${values.map(rNumber).join(', ')})`;
  const origin = 'origin' in request.options && request.options.origin === true;
  const degree = 'degree' in request.options ? request.options.degree : undefined;
  const power = 'power' in request.options && request.options.power !== undefined && !origin ? request.options.power : 1;
  const weighting = 'weighting' in request.options && power === 1 ? request.options.weighting : undefined;
  if ('irls' in request.options && request.options.irls) {
    return [
      `# OctavaPlot: robust fit (IRLS) of a ${degree !== undefined && degree > 1 ? `polynomial of degree ${degree}` : 'line'}${origin ? ' through the origin' : ''} to each series of ${rString(tableName)} on ${rString(xLabel)}, base R.`,
      '# Estimates and weights only: no standard errors, intervals or P values. A row with the X or the Y value empty or excluded is left out; replicates are pooled.',
      ...note,
      '',
      ...irlsFunction(request.options.irlsMax),
      '',
      'series <- list(',
      ...series.map((s, i) => `  ${rString(names[s.id])} = data.frame(x = ${vec(s.x)}, y = ${vec(s.y)})${i < series.length - 1 ? ',' : ''}`),
      ')',
      '',
      ...irlsLineLoop(origin, degree ?? 1),
    ].join('\n');
  }
  const compared = linearComparison({ origin, degree, compareWith: 'compareWith' in request.options ? request.options.compareWith : undefined }, weighting !== undefined);
  const rout = 'rout' in request.options && !weighting && power === 1 ? request.options.rout : undefined;
  const smoothAsked = 'smooth' in request.options && request.options.smooth === true && !weighting;
  const smoothOptions: SmoothOptions = smoothAsked ? { ...('smoothMethod' in request.options ? { smoothMethod: request.options.smoothMethod } : {}), ...('smoothK' in request.options ? { smoothK: request.options.smoothK } : {}), ...('smoothSpan' in request.options ? { smoothSpan: request.options.smoothSpan } : {}) } : {};
  const segmentedAsked = 'segmented' in request.options && request.options.segmented === true && !weighting;
  const segmentedOptions: SegmentedOptions = segmentedAsked ? { ...('segmentedAt' in request.options ? { at: request.options.segmentedAt } : {}), ...('segmentedJump' in request.options ? { jump: request.options.segmentedJump === true } : {}) } : {};
  if (degree !== undefined && degree > 1) {
    const script = polynomialRScript(degree, series.map((s) => ({ name: names[s.id], x: s.x, y: s.y })), note, level, pct, tableName, xLabel, origin, power, compared, weighting, smoothAsked, segmentedAsked, smoothOptions, segmentedOptions);
    return rout === undefined ? script : withRoutLine(script, rout, origin, degree);
  }
  const fitted = power !== 1;
  const unknowns = 'unknowns' in request.options && !weighting && !fitted ? request.options.unknowns : undefined;
  const robust = 'robust' in request.options && !weighting && !fitted ? request.options.robust : undefined;
  const quantiles = 'quantiles' in request.options && !weighting && !fitted ? request.options.quantiles : undefined;
  const smooth = smoothAsked;
  const segmented = segmentedAsked;
  const compareLines = 'compareLines' in request.options && request.options.compareLines === true && !origin && !fitted && !weighting && series.length >= 2;
  const script = [
    `# OctavaPlot: linear regression of each series of ${rString(tableName)} on ${rString(xLabel)}, base R (lm${origin ? ', through the origin' : ''}) and lmtest (the Durbin-Watson test of the checks).`,
    `# ${origin ? 'Y = Slope * X (the intercept is 0)' : fitted ? `${power === 0 ? 'log(Y)' : `Y^${rNumber(power)}`} = Intercept + Slope * X` : 'Y = Intercept + Slope * X'}, by least squares; ${pct}% confidence intervals and bands. A row with the X or the Y value empty or excluded is left out; replicates are pooled (each is a point of its own).`,
    ...(weighting ? [weightComment(weighting, 'line')] : []),
    ...note,
    '',
    ...CHECKS_FUNCTION,
    ...(origin || fitted || weighting ? [] : BOXCOX_FUNCTION),
    ...(fitted ? powerFunctions(power) : []),
    ...compared.functions,
    '',
    'series <- list(',
    ...series.map((s, i) => `  ${rString(names[s.id])} = data.frame(x = ${vec(s.x)}, y = ${vec(s.y)})${i < series.length - 1 ? ',' : ''}`),
    ')',
    '',
    origin
      ? '# A series the server cannot fit is skipped here too: fewer than 2 points, or every x equal to 0.'
      : '# A series the server cannot fit is skipped here too: fewer than 3 points, or every x the same.',
    origin ? 'usable <- function(d) nrow(d) >= 2 && any(d$x != 0)' : 'usable <- function(d) nrow(d) >= 3 && length(unique(d$x)) > 1',
    '',
    'for (name in names(series)) {',
    '  d <- series[[name]]',
    '  cat("\\n#", name, "\\n")',
    origin ? '  if (!usable(d)) { cat("no line: fewer than 2 points, or every x equal to 0\\n"); next }' : '  if (!usable(d)) { cat("no line: fewer than 3 points, or every x the same\\n"); next }',
    ...(fitted ? ['  if (any(d$y <= 0)) { cat("no line: a power of Y needs every Y above 0\\n"); next }', '  d$y <- to_power(d$y)                        # the line is fitted to the power of Y'] : []),
    ...(weighting ? weightLines(weighting, 'no line', origin ? 'y ~ 0 + x' : 'y ~ x') : []),
    origin ? `  fit <- lm(y ~ 0 + x, data = d${weighting ? ', weights = w' : ''})` : `  fit <- lm(y ~ x, data = d${weighting ? ', weights = w' : ''})`,
    '  print(summary(fit))                         # the coefficients with their t tests, R squared, the residual standard error',
    `  print(confint(fit, level = ${level}))         # the confidence intervals of the coefficients`,
    '  print(anova(fit))                           # the analysis of variance table (F tests the slope)',
    weighting ? '  checks(fit, d$x, d$x, d$x, d$w)         # the checks of the fit (weighted residuals): influence, tests of the residuals' : '  checks(fit, d$x, d$x, d$x)             # the checks of the fit: residuals, influence, tests of the residuals',
    ...(origin || fitted || weighting ? [] : [`  boxcox_power(fit, ${level})`]),
    ...compared.call,
    ...(robust ? robustLineLines(robust, level, origin) : []),
    ...(quantiles ? quantileLineLines(quantiles, level, origin) : []),
    ...(smooth ? smoothTrendLines(level, fitted, smoothOptions) : []),
    ...(segmented ? segmentedLines(level, fitted, segmentedOptions) : []),
    origin ? '  grid <- data.frame(x = seq(min(d$x, 0), max(d$x, 0), length.out = 101))   # the line is drawn from the origin' : '  grid <- data.frame(x = seq(min(d$x), max(d$x), length.out = 101))',
    ...(fitted
      ? [
          `  band <- back(predict(fit, grid, interval = "confidence", level = ${level}))    # where the curve itself lies, on the scale of Y`,
          `  new <- back(predict(fit, grid, interval = "prediction", level = ${level}))     # where new values lie, on the scale of Y`,
        ]
      : [
          `  band <- predict(fit, grid, interval = "confidence", level = ${level})    # where the line itself lies`,
          ...(weighting ? weightedBandLines(weighting, level) : [`  new <- predict(fit, grid, interval = "prediction", level = ${level})     # where new values lie`]),
        ]),
    '  print(head(cbind(grid, band, new), 3))',
    ...(unknowns ? unknownsLineLines(unknowns, level, origin) : []),
    '}',
    '',
    ...(compareLines ? [
      '# Comparison of the lines of the series (contract 80): analysis of covariance on the series that have a line, stacked; the F tests are anova() of nested least-squares fits.',
      'use <- Filter(usable, series)',
      'if (length(use) >= 2) {',
      '  all <- do.call(rbind, lapply(names(use), function(nm) data.frame(x = use[[nm]]$x, y = use[[nm]]$y, g = factor(nm, levels = names(use)))))',
      '  separate <- lm(y ~ x * g, all); parallel <- lm(y ~ x + g, all); one <- lm(y ~ x, all)',
      '  cat("\\nEqual slopes (parallel against separate lines):\\n"); print(anova(parallel, separate))',
      '  cat("\\nEqual heights given a common slope (one line against parallel lines):\\n"); print(anova(one, parallel))',
      '  cat("\\nCoincident lines (one line against separate lines):\\n"); print(anova(one, separate))',
      `  cat("\\nCommon slope and vertical distances from the first series (parallel lines):\\n"); print(cbind(summary(parallel)$coefficients, confint(parallel, level = ${level})))`,
      '}',
      '',
    ] : []),
  ].join('\n');
  return rout === undefined ? script : withRoutLine(script, rout, origin, 1);
}

/** ROUT in base R (contract 95): `fitter(w)` gives the fitted values of the weighted fit (NULL: unweighted), K parameters; the positions of the outliers. */
function routLines(q: number): string[] {
  return [
    `# ROUT (Motulsky and Brown 2006), Q = ${rNumber(q)}%: a robust fit by iteratively reweighted least squares with Lorentzian weights, then the points farthest from it`,
    '# tested with the false discovery rate Q; the outliers are left out and everything below is of the points kept.',
    'rout <- function(y, K, fitter) {',
    '  n <- length(y); if (n < K + 2) return(integer())',
    '  floor_s <- 1e-8 * max(abs(y - median(y)))',
    '  rsdr <- function(f) max(floor_s, quantile(abs(y - f), 0.6827, names = FALSE) * n / (n - K))',
    '  f <- fitter(NULL)',
    '  for (it in 1:200) { s <- rsdr(f); nf <- fitter(1 / (1 + ((y - f) / s)^2)); done <- max(abs(nf - f)) <= 1e-6 * s; f <- nf; if (done) break }',
    '  r <- abs(y - f); o <- order(r); p <- 2 * pt(-r / rsdr(f), n - K); out <- integer()',
    `  for (i in max(1, (7 * n) %/% 10):n) if (p[o[i]] < ${rNumber(q / 100)} * (n - (i - 1)) / n) { out <- o[i:n]; break }`,
    '  if (n - length(out) < K + 1) integer() else sort(out)',
    '}',
  ];
}

/** The script of a line or polynomial with the outliers taken out of the series before the first fit. */
function withRoutLine(script: string, q: number, origin: boolean, degree: number): string {
  const columns = origin ? `seq_len(${degree})` : `0:${degree}`;
  const lines = [
    ...routLines(q),
    'drop_outliers <- function(d) {',
    `  z <- if (${origin ? 'TRUE' : 'FALSE'}) d$x / max(abs(d$x)) else (d$x - mean(d$x)) / sd(d$x)`,
    `  if (!all(is.finite(z))) return(d)`,
    `  X <- outer(z, ${columns}, "^")`,
    '  out <- rout(d$y, ncol(X), function(w) as.numeric(if (is.null(w)) lm.fit(X, d$y)$fitted.values else lm.wfit(X, d$y, w)$fitted.values))',
    '  cat("ROUT removed:", if (length(out)) paste0("(", d$x[out], ", ", d$y[out], ")") else "nothing", "\\n")',
    '  if (length(out)) d[-out, ] else d',
    '}',
    'series <- lapply(series, drop_outliers)',
    '',
  ];
  const at = script.indexOf('\nfor (name in names(series)) {');
  return at < 0 ? script : `${script.slice(0, at)}\n${lines.join('\n')}${script.slice(at)}`;
}

/** The robust refit of a straight line (contract 53): MASS::rlm (recommended package), its coefficients with t intervals on n - p df, and the final weight of each point. */
function robustLineLines(psi: 'huber' | 'bisquare', level: string, origin: boolean): string[] {
  return [
    `  # Robust fit (contract 53): M-estimation, psi ${psi} (MASS::rlm, MAD scale, at most 100 iterations)`,
    `  rb <- MASS::rlm(${origin ? 'y ~ 0 + x' : 'y ~ x'}, data = d, psi = MASS::psi.${psi}, maxit = 100)`,
    '  rbs <- summary(rb); print(rbs)',
    `  rtq <- qt(1 - (1 - ${level}) / 2, rbs$df[2])   # MASS gives no P value: the interval is by the t distribution on n - p df`,
    '  print(cbind(rbs$coefficients, lower = rbs$coefficients[, 1] - rtq * rbs$coefficients[, 2], upper = rbs$coefficients[, 1] + rtq * rbs$coefficients[, 2]))',
    '  print(cbind(d, fitted = fitted(rb), residual = resid(rb), weight = rb$w))   # the final weight of each point: 1 counts fully, 0 not at all',
  ];
}

/** The smooth trend (contract 55): mgcv::gam(y ~ s(x, k), method = "REML") with its band on a grid, fit +- t SE (t on the residual df). Y is the raw Y, not a power of it. */
interface SmoothOptions { smoothMethod?: 'loess'; smoothK?: number; smoothSpan?: number }
function smoothTrendLines(level: string, fitted: boolean, o: SmoothOptions = {}): string[] {
  if (o.smoothMethod === 'loess') {
    return [
      `  # Smooth trend (contract 70): loess, a local quadratic fit with the span ${rNumber(o.smoothSpan ?? 0.75)} (stats, base R); the band is the fit +- t SE of predict, t on its look-up degrees of freedom`,
      ...(fitted ? ['  sd_ <- data.frame(x = d$x, y = series[[name]]$y)   # the smooth is fitted to Y itself, not to the power of Y'] : []),
      `  sm <- loess(y ~ x, data = ${fitted ? 'sd_' : 'd'}, span = ${rNumber(o.smoothSpan ?? 0.75)}, degree = 2, family = "gaussian")`,
      '  print(summary(sm))   # the equivalent number of parameters, the residual standard error, the trace of the smoother matrix',
      '  gx <- seq(min(d$x), max(d$x), length.out = 201); sp <- predict(sm, data.frame(x = gx), se = TRUE)',
      `  stq <- qt(1 - (1 - ${level}) / 2, sp$df)`,
      '  print(head(data.frame(x = gx, fit = sp$fit, lower = sp$fit - stq * sp$se.fit, upper = sp$fit + stq * sp$se.fit), 3))   # the curve and its confidence band',
    ];
  }
  return [
    `  # Smooth trend (contract 55): a penalised regression spline, the smoothing chosen by REML (mgcv, a recommended package); k = ${o.smoothK ?? 10} or the number of different x`,
    ...(fitted ? ['  sd_ <- data.frame(x = d$x, y = series[[name]]$y)   # the smooth is fitted to Y itself, not to the power of Y'] : []),
    `  k <- min(${o.smoothK ?? 10}, length(unique(d$x)))`,
    `  sm <- mgcv::gam(y ~ s(x, k = k), data = ${fitted ? 'sd_' : 'd'}, method = "REML")`,
    '  print(summary(sm))   # edf of the smooth (about 1 is a straight line), the F test of a trend, adjusted R squared, deviance explained',
    `  print(anova(mgcv::gam(y ~ x, data = ${fitted ? 'sd_' : 'd'}, method = "REML"), sm, test = "F"))   # the approximate F test of the smooth against a straight line (contract 70)`,
    '  gx <- seq(min(d$x), max(d$x), length.out = 201); sp <- predict(sm, data.frame(x = gx), se.fit = TRUE)',
    `  stq <- qt(1 - (1 - ${level}) / 2, sm$df.residual)`,
    '  print(head(data.frame(x = gx, fit = sp$fit, lower = sp$fit - stq * sp$se.fit, upper = sp$fit + stq * sp$se.fit), 3))   # the curve and its confidence band',
  ];
}

/**
 * The segmented regression (contract 56): the breakpoint found by profiling the residual sum of squares over the X between the second smallest and the second largest different X (401 equally
 * spaced values and every X, refined by optimize), then nls on the four parameters for the standard errors, and the profile interval. Y is the raw Y, not a power of it.
 */
/** A breakpoint given at an X, and a jump at it (contract 71). */
interface SegmentedOptions { at?: number; jump?: boolean }

/** Contract 71: a given breakpoint and/or a jump, fitted by lm at the breakpoint (the search with a jump profiles the residual sum of squares over X below the second largest different X). */
function segmentedVariantLines(level: string, fitted: boolean, o: SegmentedOptions): string[] {
  const jump = o.jump === true, free = o.at === undefined, p = jump ? 4 : 3;
  return [
    `  # Segmented regression (contract 71): ${free ? 'the breakpoint searched' : 'the breakpoint given'}, ${jump ? 'with a jump' : 'no jump'}; lm at the breakpoint, so the standard errors are conditional on it`,
    ...(fitted ? ['  sg <- data.frame(x = d$x, y = series[[name]]$y)   # fitted to Y itself, not to the power of Y'] : ['  sg <- data.frame(x = d$x, y = d$y)']),
    `  des <- function(psi) cbind(1, sg$x, pmax(0, sg$x - psi)${jump ? ', as.numeric(sg$x > psi)' : ''})`,
    '  sse_at <- function(psi) sum(lm.fit(des(psi), sg$y)$residuals^2)',
    ...(free
      ? [
          '  u <- sort(unique(sg$x)); m <- length(u)',
          `  grid <- sort(unique(c(seq(u[2], u[m - 1], length.out = 401), u[u >= u[2] & u <= u[m - 1]])))${jump ? '; grid <- grid[grid < u[m - 1]]' : ''}`,
          '  sse <- vapply(grid, sse_at, numeric(1)); psi <- grid[which.min(sse)]',
        ]
      : [`  psi <- ${rNumber(o.at as number)}`]),
    `  sm <- lm(sg$y ~ 0 + des(psi)); smin <- deviance(sm); dfs <- nrow(sg) - ${p}${free ? ' - 1' : ''}`,
    '  print(summary(sm))   # intercept, slope before, slope change (the slope after is the sum of these two)' + (jump ? ', and the jump' : ''),
    ...(free
      ? [
          `  cut <- smin * (1 + qf(${level}, 1, dfs) / dfs)`,
          '  cat("Breakpoint profile interval (the grid values within the limit; the app interpolates the ends):", range(grid[sse <= cut]), "\\n")',
        ]
      : []),
    `  ssl <- deviance(lm(y ~ x, data = sg)); df1 <- ${p + (free ? 1 : 0) - 2}; fstat <- ((ssl - smin) / df1) / (smin / dfs)`,
    `  cat("One straight line against the segmented fit: F =", fstat, "on", df1, "and", dfs, "df, P =", pf(fstat, df1, dfs, lower.tail = FALSE)${free ? ', "(approximate)"' : ''}, "\\n")`,
  ];
}

function segmentedLines(level: string, fitted: boolean, o: SegmentedOptions = {}): string[] {
  if (o.at !== undefined || o.jump === true) return segmentedVariantLines(level, fitted, o);
  return [
    '  # Segmented regression (contract 56): y = b0 + b1 x + b2 max(0, x - psi), the breakpoint psi by a profile of the residual sum of squares, then nls',
    ...(fitted ? ['  sg <- data.frame(x = d$x, y = series[[name]]$y)   # fitted to Y itself, not to the power of Y'] : ['  sg <- data.frame(x = d$x, y = d$y)']),
    '  sse_at <- function(psi) sum(lm.fit(cbind(1, sg$x, pmax(0, sg$x - psi)), sg$y)$residuals^2)',
    '  u <- sort(unique(sg$x)); m <- length(u)   # at least 6 points and 4 different x are needed',
    '  grid <- sort(unique(c(seq(u[2], u[m - 1], length.out = 401), u[u >= u[2] & u <= u[m - 1]])))',
    '  sse <- vapply(grid, sse_at, numeric(1)); i <- which.min(sse)',
    '  op <- optimize(sse_at, c(grid[max(1, i - 1)], grid[min(length(grid), i + 1)]))',
    '  psi <- if (op$objective <= sse[i]) op$minimum else grid[i]',
    '  est <- lm.fit(cbind(1, sg$x, pmax(0, sg$x - psi)), sg$y)$coefficients',
    '  nl <- nls(y ~ b0 + b1 * x + b2 * pmax(0, x - psi), data = sg, start = list(b0 = est[1], b1 = est[2], b2 = est[3], psi = psi))',
    '  print(summary(nl))   # the four parameters with standard errors (the breakpoint too) and t tests on n - 4 df; the slope after is b1 + b2',
    '  dfs <- nrow(sg) - 4; smin <- deviance(nl)',
    `  cut <- smin * (1 + qf(${level}, 1, dfs) / dfs)`,
    '  cat("Breakpoint profile interval (the grid values within the limit; the app interpolates the ends):", range(grid[sse <= cut]), "\\n")',
    '  ssl <- deviance(lm(y ~ x, data = sg)); fstat <- ((ssl - smin) / 2) / (smin / dfs)',
    '  cat("One straight line against two: F =", fstat, "on 2 and", dfs, "df, P =", pf(fstat, 2, dfs, lower.tail = FALSE), "(approximate)\\n")',
  ];
}

/** The quantile regression of a straight line (contract 54): quantreg::rq at each quantile, with the rank-inversion intervals (an intercept is needed) and the Hendricks-Koenker standard errors. */
function quantileLineLines(taus: readonly number[], level: string, origin: boolean): string[] {
  return [
    `  # Quantile regression (contract 54): the line at each quantile, quantreg::rq (the rank intervals need an intercept; the standard errors are the kernel estimate, se = "nid")`,
    `  for (tau in c(${taus.map(rNumber).join(', ')})) {`,
    `    qr <- quantreg::rq(${origin ? 'y ~ 0 + x' : 'y ~ x'}, tau = tau, data = d)`,
    '    cat("\\nQuantile", tau, "\\n"); print(coef(qr))',
    '    print(summary(qr, se = "nid"))',
    ...(origin ? [] : [`    print(summary(qr, se = "rank", alpha = 1 - ${level})$coefficients)   # the interval by the inversion of the rank test (an end of -1.8e308 or 1.8e308 is unbounded)`]),
    '  }',
  ];
}

/** The unknowns of a standard line in base R (contract 49): the X each measured Y gives, and the X whose prediction interval holds it (a quadratic in X); a Y outside the range of the line over the standards has none. */
function unknownsLineLines(unknowns: readonly number[], level: string, origin: boolean): string[] {
  return [
    `  unknowns <- c(${unknowns.map(rNumber).join(', ')})   # measured Y values whose X is read off the line`,
    `  b <- coef(fit)[["x"]]; a <- ${origin ? '0' : 'coef(fit)[["(Intercept)"]]'}; cu <- summary(fit)$cov.unscaled`,
    `  c00 <- ${origin ? '0' : 'cu[1, 1]'}; c01 <- ${origin ? '0' : 'cu[1, 2]'}; c11 <- ${origin ? 'cu[1, 1]' : 'cu[2, 2]'}`,
    `  k <- qt(1 - (1 - ${level}) / 2, fit$df.residual)^2 * summary(fit)$sigma^2`,
    '  yr <- sort(a + b * range(d$x))',
    '  for (y0 in unknowns) {',
    '    if (y0 < yr[1] || y0 > yr[2]) { cat("y =", y0, ": outside the range of the standards\\n"); next }',
    '    A <- b^2 - k * c11; B <- -2 * b * (y0 - a) - 2 * k * c01; C <- (y0 - a)^2 - k * (1 + c00)   # (y0 - a - b x)^2 <= k (1 + v(x)), a quadratic in x',
    '    cat("y =", y0, ": x =", (y0 - a) / b, " interval:", if (A > 0) sort((-B + c(-1, 1) * sqrt(B^2 - 4 * A * C)) / (2 * A)) else "none (the line is too flat)", "\\n")',
    '  }',
  ];
}

/**
 * The R script of a polynomial regression: X centred and scaled before the powers are taken, as the server fits it, and the coefficients and their covariance
 * converted to those of the powers of X, so that it prints the numbers of the app.
 */
function polynomialRScript(degree: number, series: ReadonlyArray<{ name: string; x: number[]; y: number[] }>, note: string[], level: string, pct: number, tableName: string, xLabel: string, origin = false, power = 1, compared: { functions: string[]; call: string[] } = { functions: [], call: [] }, weighting?: FitWeighting, smooth = false, segmented = false, smoothOptions: SmoothOptions = {}, segmentedOptions: SegmentedOptions = {}): string {
  const vec = (values: number[]) => `c(${values.map(rNumber).join(', ')})`;
  const fitted = power !== 1;
  const yName = !fitted ? 'Y' : power === 0 ? 'log(Y)' : `Y^${rNumber(power)}`;
  const k = degree + (origin ? 0 : 1);
  const minX = degree + (origin ? 0 : 1);
  return [
    `# OctavaPlot: polynomial regression of degree ${degree}${origin ? ' through the origin' : ''} of each series of ${rString(tableName)} on ${rString(xLabel)}, base R (lm) and lmtest (the Durbin-Watson test of the checks).`,
    `# ${yName} = ${origin ? 'B1 X' : 'B0 + B1 X'}${Array.from({ length: degree - 1 }, (_, i) => ` + B${i + 2} X^${i + 2}`).join('')}, by least squares; ${pct}% confidence intervals and bands. A row with the X or the Y value empty or excluded is left out; replicates are pooled.`,
    origin
      ? '# X is scaled by its root mean square before the powers are taken (the curve still goes through the origin); the coefficients are then converted to those of the powers of X.'
      : '# X is centred on its mean and scaled by its SD before the powers are taken (the powers of an X far from 0 are nearly collinear); the coefficients are then converted to those of the powers of X.',
    ...(weighting ? [weightComment(weighting, 'line')] : []),
    ...note,
    '',
    ...CHECKS_FUNCTION,
    ...(origin || fitted || weighting ? [] : BOXCOX_FUNCTION),
    ...(fitted ? powerFunctions(power) : []),
    ...compared.functions,
    '',
    'series <- list(',
    ...series.map((s, i) => `  ${rString(s.name)} = data.frame(x = ${vec(s.x)}, y = ${vec(s.y)})${i < series.length - 1 ? ',' : ''}`),
    ')',
    `degree <- ${degree}`,
    `level <- ${level}`,
    '',
    `# A series the server cannot fit is skipped here too: fewer than ${k + 1} points, or fewer than ${minX} different x values${origin ? ' other than 0' : ''}.`,
    origin ? 'usable <- function(d) nrow(d) >= degree + 1 && length(unique(d$x[d$x != 0])) >= degree' : 'usable <- function(d) nrow(d) >= degree + 2 && length(unique(d$x)) > degree',
    '',
    'for (name in names(series)) {',
    '  d <- series[[name]]',
    '  cat("\\n#", name, "\\n")',
    `  if (!usable(d)) { cat("no curve: fewer than ${k + 1} points, or fewer than ${minX} different x values${origin ? ' other than 0' : ''}\\n"); next }`,
    ...(fitted ? ['  if (any(d$y <= 0)) { cat("no curve: a power of Y needs every Y above 0\\n"); next }', '  d$y <- to_power(d$y)                        # the curve is fitted to the power of Y'] : []),
    origin ? '  c0 <- 0; s0 <- sqrt(mean(d$x^2)); d$z <- d$x / s0' : '  c0 <- mean(d$x); s0 <- sd(d$x); d$z <- (d$x - c0) / s0',
    ...(weighting ? weightLines(weighting, 'no curve', origin ? `y ~ 0 + poly(z, ${degree}, raw = TRUE)` : `y ~ poly(z, ${degree}, raw = TRUE)`) : []),
    origin ? `  fit <- lm(y ~ 0 + poly(z, degree, raw = TRUE), data = d${weighting ? ', weights = w' : ''})` : `  fit <- lm(y ~ poly(z, degree, raw = TRUE), data = d${weighting ? ', weights = w' : ''})`,
    '  # From the coefficients of z to those of x: z^k = sum over j of choose(k, j) (-c0)^(k - j) x^j / s0^k.',
    '  tm <- matrix(0, degree + 1, degree + 1)',
    '  for (k in 0:degree) for (j in 0:k) tm[j + 1, k + 1] <- choose(k, j) * (-c0)^(k - j) / s0^k',
    ...(origin ? ['  tm <- tm[-1, -1, drop = FALSE]               # no intercept: the powers 1 to degree only'] : []),
    '  beta <- drop(tm %*% coef(fit)); se <- sqrt(diag(tm %*% vcov(fit) %*% t(tm))); df <- df.residual(fit); tq <- qt(1 - (1 - level) / 2, df)',
    '  co <- cbind(estimate = beta, se = se, t = beta / se, p = 2 * pt(-abs(beta / se), df), lower = beta - tq * se, upper = beta + tq * se)',
    origin ? '  rownames(co) <- c("x", paste0("x^", 2:degree))' : '  rownames(co) <- c("Intercept", "x", paste0("x^", 2:degree))',
    '  print(co)                                   # the coefficients of the powers of x',
    '  s <- summary(fit)                           # its coefficients are those of z; R squared, sigma and F are those of the polynomial',
    '  cat("R squared:", s$r.squared, " adjusted:", s$adj.r.squared, " sigma:", s$sigma, "\\n")',
    '  print(anova(fit))                           # the analysis of variance table (F tests all the powers together)',
    `  checks(fit, d$x, d$x, model.matrix(fit)${origin ? '' : '[, -1]'}${weighting ? ', d$w' : ''})   # the checks of the fit (the DFBETAS printed are of the coefficients of z; the app gives those of the powers of x)`,
    ...(origin || fitted || weighting ? [] : ['  boxcox_power(fit, level)']),
    ...compared.call,
    origin
      ? '  grid <- data.frame(x = seq(min(d$x, 0), max(d$x, 0), length.out = 101)); grid$z <- grid$x / s0   # the curve is drawn from the origin'
      : '  grid <- data.frame(x = seq(min(d$x), max(d$x), length.out = 101)); grid$z <- (grid$x - c0) / s0',
    fitted ? '  band <- back(predict(fit, grid, interval = "confidence", level = level))    # where the curve itself lies, on the scale of Y' : '  band <- predict(fit, grid, interval = "confidence", level = level)    # where the curve itself lies',
    ...(fitted ? ['  new <- back(predict(fit, grid, interval = "prediction", level = level))     # where new values lie, on the scale of Y'] : weighting ? weightedBandLines(weighting, 'level') : ['  new <- predict(fit, grid, interval = "prediction", level = level)     # where new values lie']),
    '  print(head(cbind(grid["x"], band, new), 3))',
    ...(smooth ? smoothTrendLines(level, power !== 1, smoothOptions) : []),
    ...(segmented ? segmentedLines(level, power !== 1, segmentedOptions) : []),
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
    `# OctavaPlot: estimation plot of ${rString(tableName)}: the mean of the differences of the pairs (the second vector below minus the first, the control), base R.`,
    '# The BCa (bias-corrected and accelerated) bootstrap interval: 5000 resamples of the pairs, a fixed seed.',
    ...note,
    '',
    `first <- c(${groups[0]?.values.join(', ')})`,
    `second <- c(${groups[1]?.values.join(', ')})`,
    ...(ranked ? ['ranks <- rank(c(first, second))                           # the values of both columns ranked together', 'first <- ranks[seq_along(first)]; second <- ranks[length(first) + seq_along(second)]'] : []),
    'x <- second - first',
    `level <- ${levelText}`,
    'B <- 5000',
    '# The means of B resamples, a batch at a time (the same draws as one large sample() call, without a matrix of every value of every resample).',
    'boot_means <- function(x, B, batch_values = 1e6) {',
    '  n <- length(x); per <- max(1L, as.integer(batch_values %/% n)); out <- numeric(B); done <- 0L',
    '  while (done < B) { b <- min(per, B - done); out[done + seq_len(b)] <- colMeans(matrix(sample(x, n * b, replace = TRUE), nrow = n)); done <- done + b }',
    '  out',
    '}',
    'n <- length(x)',
    'estimate <- mean(x)',
    `set.seed(${seed})`,
    'boot <- boot_means(x, B)',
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
    '# The means of B resamples, a batch at a time (the same draws as one large sample() call, without a matrix of every value of every resample).',
    'boot_means <- function(x, B, batch_values = 1e6) {',
    '  n <- length(x); per <- max(1L, as.integer(batch_values %/% n)); out <- numeric(B); done <- 0L',
    '  while (done < B) { b <- min(per, B - done); out[done + seq_len(b)] <- colMeans(matrix(sample(x, n * b, replace = TRUE), nrow = n)); done <- done + b }',
    '  out',
    '}',
    '',
    'bca <- function(x) {',
    '  n <- length(x)',
    '  estimate <- mean(x) - mu',
    `  set.seed(${seed})`,
    '  boot <- boot_means(x, B) - mu',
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
    '  cat("\\n#", name, "minus the test value", "\\n")',
    '  if (length(groups[[name]]) < 2) { cat("no comparison: a column needs at least 2 values\\n"); next }',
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
    '# The means of B resamples, a batch at a time (the same draws as one large sample() call, without a matrix of every value of every resample).',
    'boot_means <- function(x, B, batch_values = 1e6) {',
    '  n <- length(x); per <- max(1L, as.integer(batch_values %/% n)); out <- numeric(B); done <- 0L',
    '  while (done < B) { b <- min(per, B - done); out[done + seq_len(b)] <- colMeans(matrix(sample(x, n * b, replace = TRUE), nrow = n)); done <- done + b }',
    '  out',
    '}',
    '',
    'bca <- function(control, treated) {',
    '  n1 <- length(control); n2 <- length(treated)',
    '  estimate <- mean(treated) - mean(control)',
    `  set.seed(${seed})`,
    '  boot <- boot_means(treated, B) - boot_means(control, B)',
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
    '  cat("\\n#", name, "against", names(groups)[1], "\\n")',
    '  if (length(control) < 2 || length(groups[[name]]) < 2) { cat("no comparison: a group needs at least 2 values\\n"); next }',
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
  const weights = request.options.weights;
  const rho = weights === 'peto' ? 1 : 0;
  const reference = 'reference' in request.options && request.options.reference !== undefined ? names[request.options.reference] : undefined;
  const vec = (values: number[]) => `c(${values.join(', ')})`;
  const tau = request.options.tau;
  const title = { logrank: 'log-rank test', peto: 'Peto-Peto test (Fleming-Harrison, rho = 1)', gehan: 'Gehan-Breslow-Wilcoxon test', trend: 'log-rank test for trend' }[weights];
  // The chi-squared of a test with the event times weighted by the number at risk (the weight of the log-rank test is 1): survdiff has no such weights.
  const gehan = [
    'weighted_chisq <- function(time, event, group, k, weight) {',
    '  Z <- numeric(k); V <- matrix(0, k, k)',
    '  for (x in sort(unique(time[event == 1]))) {',
    '    n <- tabulate(group[time >= x], k); dd <- tabulate(group[time == x & event == 1], k)',
    '    N <- sum(n); D <- sum(dd); w <- weight(N)',
    '    Z <- Z + w * (dd - n * D / N)',
    '    if (N > 1) V <- V + w^2 * D * (N - D) / (N - 1) * (diag(n / N, k) - outer(n / N, n / N))',
    '  }',
    '  m <- k - 1',
    '  drop(Z[1:m] %*% solve(V[1:m, 1:m, drop = FALSE], Z[1:m]))',
    '}',
  ];
  const test =
    weights === 'gehan'
      ? [...gehan, 'chisq <- weighted_chisq(d$time, d$event, as.integer(d$group), nlevels(d$group), function(N) N)', 'print(c(chisq = chisq, df = nlevels(d$group) - 1, p = pchisq(chisq, nlevels(d$group) - 1, lower.tail = FALSE)))']
      : weights === 'trend'
        ? [
            'sd <- survdiff(Surv(time, event) ~ group, data = d)',
            'print(sd)',
            'x <- seq_len(nlevels(d$group))  # the place of each group, in the order of the table',
            'chisq <- sum(x * (sd$obs - sd$exp))^2 / drop(x %*% sd$var %*% x)',
            'print(c(chisq = chisq, df = 1, p = pchisq(chisq, 1, lower.tail = FALSE)))',
          ]
        : [`print(survdiff(Surv(time, event) ~ group, data = d, rho = ${rho}))`];
  return [
    `# OctavaPlot: ${title} of the groups of ${rString(tableName)}, with the survival package.`,
    '# One subject for each time: event = 1, censored = 0.',
    ...note,
    'library(survival)',
    '',
    'groups <- list(',
    ...groups.map((g, i) => `  ${rString(names[g.id])} = data.frame(time = ${vec(g.times)}, event = ${vec(g.events)})${i < groups.length - 1 ? ',' : ''}`),
    ')',
    'd <- do.call(rbind, lapply(names(groups), function(n) cbind(groups[[n]], group = n)))',
    'd$group <- factor(d$group, levels = names(groups))',
    `# The reference group of the hazard ratios and the restricted mean survival time differences: ${reference === undefined ? 'the first group' : 'the one chosen'}.`,
    reference === undefined ? 'd2 <- d' : `d2 <- d; d2${'$'}group <- relevel(d${'$'}group, ref = ${rString(reference)})`,
    '',
    '# The test: the events observed in each group against the events expected if the groups had the same hazard.',
    ...test,
    '',
    '# The median survival of each group, from the Kaplan-Meier curve (log-log interval).',
    `fit <- survfit(Surv(time, event) ~ group, data = d, conf.int = ${level}, conf.type = "log-log")`,
    'print(summary(fit)$table)',
    ...(groups.length === 2
      ? [
          '',
          '# The hazard ratio of the other group over the reference group: a Cox model with the group as the only covariate (Wald interval).',
          `print(summary(coxph(Surv(time, event) ~ group, data = d2), conf.int = ${level}))`,
          '',
          '# The log-rank (Mantel-Haenszel) hazard ratio, exp(-(O - E) / V), with an interval from the variance V.',
          'lr <- survdiff(Surv(time, event) ~ group, data = d2)',
          `v <- lr${'$'}var[1, 1]; L <- (lr${'$'}obs[1] - lr${'$'}exp[1]) / v; z <- qnorm(1 - (1 - ${level}) / 2)`,
          'print(c(hr = exp(-L), lower = exp(-L - z / sqrt(v)), upper = exp(-L + z / sqrt(v))))',
        ]
      : [
          '',
          '# Every pair of groups, with a Holm adjustment.',
          ...(weights === 'gehan' ? gehan : []),
          'pairs <- combn(names(groups), 2)',
          'raw <- apply(pairs, 2, function(p) {',
          '  sub <- d[d$group %in% p, ]; sub$group <- factor(as.character(sub$group), levels = p)',
          ...(weights === 'gehan'
            ? ['  pchisq(weighted_chisq(sub$time, sub$event, as.integer(sub$group), 2, function(N) N), 1, lower.tail = FALSE)']
            : [`  pchisq(survdiff(Surv(time, event) ~ group, data = sub, rho = ${rho})${'$'}chisq, 1, lower.tail = FALSE)`]),
          '})',
          'print(data.frame(first = pairs[1, ], second = pairs[2, ], p = raw, p.holm = p.adjust(raw, "holm")), row.names = FALSE)',
        ]),
    '',
    '# The Cox model with the group as a factor (Efron ties): the hazard ratio of each group over the reference group, the tests of the model, and the test of proportional hazards.',
    'cox <- coxph(Surv(time, event) ~ group, data = d2)',
    `print(summary(cox, conf.int = ${level}))`,
    'print(cox.zph(cox))',
    '',
    `# The restricted mean survival time: the area under each Kaplan-Meier curve up to tau (${tau === undefined ? 'the shortest of the longest times of the groups' : 'chosen'}).`,
    tau === undefined ? 'tau <- min(tapply(d$time, d$group, max))' : `tau <- ${rNumber(tau)}`,
    'print(summary(survfit(Surv(time, event) ~ group, data = d2), rmean = tau)$table)',
    ...('parametric' in request.options && request.options.parametric ? parametricScript(request.options.parametric) : []),
    '',
  ].join('\n');
}

/** What is added to log10 of the EC50, times 1 / HillSlope, for the ECx: the asymmetry S of the five-parameter curve enters it. */
const ecxShift = (model: NonlinearModel, ecx: number, from: string): string =>
  model === 'dr5' ? `log10((2^(1 / ${from}[["sym"]]) - 1) / ((${ecx} / 100)^(-1 / ${from}[["sym"]]) - 1))` : `log10(${ecx} / ${100 - ecx})`;

/** The R script of a nonlinear regression: stats::nls with the starting values the server uses, the coefficients with t intervals, what is derived from them, and the comparison of the series. */
export function nonlinearRScript(request: NonlinearRequest, labels: Record<Id, string>, tableName: string, xLabel: string, compareSeries = true): string {
  const series = request.input.series;
  const { names, note } = scriptNames(series.map((g) => g.id), labels);
  const { model, xScale, level } = request.options;
  const ecx = 'ecx' in request.options ? request.options.ecx : undefined;
  const dose = NONLINEAR_INFO[model].doseResponse;
  const log = xScale === 'log10';
  const vec = (values: number[]) => `c(${values.join(', ')})`;
  const lv = rNumber(level);
  const parts = nlsParts(model, log);
  const keep = parts.keep;
  const constraints = 'constraints' in request.options ? request.options.constraints : undefined;
  const cp = constrainParts(parts, constraints);
  const { rhs, start } = cp;
  const hasFixed = cp.fixed.length > 0;
  if ('irls' in request.options && request.options.irls) {
    const all = hasFixed ? 'allp' : 'est';
    const derived = [
      ...(hasFixed ? [`  allp <- c(est, c(${cp.fixed.map(([k, v]) => `${k} = ${rNumber(v)}`).join(', ')}))   # with the fixed parameters`] : []),
      ...(log && dose ? [`  cat("EC50:", 10^${all}[["logec50"]], "\\n")`] : []),
      ...(ecx !== undefined && (model === 'dr4' || model === 'dr5') ? [`  cat("EC${ecx}:", ${log ? `10^(${all}[["logec50"]]` : `10^(log10(${all}[["ec50"]])`} + ${ecxShift(model, ecx, all)} / ${all}[["hill"]]), "\\n")`] : []),
      ...(model === 'twoPhase' ? [`  cat("K fast:", ${all}[["kslow"]] + ${all}[["dk"]], " percent fast:", 100 * ${all}[["afast"]] / (${all}[["afast"]] + ${all}[["aslow"]]), "\\n")`] : []),
      ...(model === 'twoSite' ? [`  cat("Kd2:", ${all}[["kd1"]] + ${all}[["dkd"]], " total Bmax:", ${all}[["bmax1"]] + ${all}[["bmax2"]], "\\n")`] : []),
    ];
    return [
      `# OctavaPlot: robust fit (IRLS) of ${NONLINEAR_EQUATION[model]} to the series of ${rString(tableName)}${xLabel ? ` on ${rString(xLabel)}` : ''}, stats::nls.`,
      '# Estimates and weights only: no standard errors, intervals or P values.',
      ...(hasFixed ? [`# Fixed in the Options: ${cp.fixed.map(([k, v]) => `${k} = ${rNumber(v)}`).join(', ')}.`] : []),
      ...note,
      '',
      ...irlsFunction(request.options.irlsMax),
      '',
      'series <- list(',
      ...series.map((g, i) => `  ${rString(names[g.id])} = data.frame(x = ${vec(g.x)}, y = ${vec(g.y)})${i < series.length - 1 ? ',' : ''}`),
      ')',
      '',
      ...irlsCurveLoop(rhs, start, cp.extra, keep, derived),
    ].join('\n');
  }
  const profile = 'profile' in request.options && request.options.profile === true;
  const other = 'compareWith' in request.options ? request.options.compareWith?.model : undefined;
  const weighting = 'weighting' in request.options ? request.options.weighting : undefined;
  const compared = other ? nlsComparison(model, other, log, constraints, weighting) : { functions: [], call: [] };
  const unknowns = 'unknowns' in request.options && !weighting ? request.options.unknowns : undefined;
  const area = 'area' in request.options ? request.options.area : undefined;
  const predict = 'predict' in request.options ? request.options.predict : undefined;
  const quantities = 'quantities' in request.options ? request.options.quantities : undefined;
  const bootstrap = 'bootstrap' in request.options && weighting !== 'power' ? request.options.bootstrap : undefined;
  const potency = 'potency' in request.options && dose && model !== 'dr5' && !weighting && !constraints ? request.options.potency : undefined;
  const rout = 'rout' in request.options && !weighting ? request.options.rout : undefined;
  const ssr = (m: string) => (weighting ? `sum(${m}$m$resid()^2)` : `sum(resid(${m})^2)`);
  return [
    `# OctavaPlot: nonlinear regression (${NONLINEAR_EQUATION[model]}) of the series of ${rString(tableName)}${xLabel ? ` on ${rString(xLabel)}` : ''}, stats::nls, and lmtest (the Durbin-Watson test of the checks).`,
    '# The starting values are taken from the data; the server tries other starts, and the port algorithm with bounds, if this one does not converge.',
    ...(hasFixed ? [`# Fixed in the Options: ${cp.fixed.map(([k, v]) => `${k} = ${rNumber(v)}`).join(', ')} (their values stand in the formula, so they are not estimated).`] : []),
    ...(cp.bounded && constraints ? ['# Bounds from the Options: the port algorithm keeps each parameter between its lower and upper bound; a parameter at a bound has a standard error that assumes it was free.'] : []),
    ...(cp.bounded && model === 'dr5' ? ['# The five-parameter curve is fitted by the port algorithm with the asymmetry sym held at 0.001 or more.'] : []),
    ...(weighting ? [weightComment(weighting, 'curve')] : []),
    ...note,
    '',
    'series <- list(',
    ...series.map((g, i) => `  ${rString(names[g.id])} = data.frame(x = ${vec(g.x)}, y = ${vec(g.y)})${i < series.length - 1 ? ',' : ''}`),
    ')',
    `level <- ${lv}`,
    ...(weighting === 'power' ? [
      'weights_of <- function(d) {                   # theta estimated with the curve (nlme gnls, varPower on the fitted values), the weights |fitted|^(-2 theta) scaled to a mean of 1',
      '  x <- d$x; y <- d$y',
      `  m0 <- nls(y ~ ${rhs}, data = d, start = ${start}${cp.extra}, control = nls.control(maxiter = 500, scaleOffset = 1e-6 * max(abs(y))))   # the unweighted fit starts the estimate`,
      `  g <- nlme::gnls(y ~ ${rhs}, data = d, start = coef(m0), weights = nlme::varPower(form = ~ fitted(.)))`,
      '  theta <- as.numeric(coef(g$modelStruct$varStruct)); cat("variance power theta =", theta, "\\n")',
      '  w <- abs(fitted(g))^(-2 * theta); w <- w / mean(w); attr(w, "theta") <- theta; w',
      '}',
    ] : weighting ? [`weights_of <- function(d) { w <- ${weightExpr(weighting)}; w / mean(w) }   # ${weightInfo(weighting).text}, scaled to a mean of 1 (every ${weightInfo(weighting).basis.toUpperCase()} must be above 0)`] : []),
    '',
    'fit_one <- function(d) {',
    ...(keep ? [`  d <- subset(d, ${keep})  // the curve is not defined elsewhere`.replace('//', '#')] : []),
    ...(weighting === 'power' ? ['  w <- weights_of(d); d$w <- as.numeric(w)'] : weighting ? ['  d$w <- weights_of(d)'] : []),
    '  x <- d$x; y <- d$y',
    ...(rout !== undefined
      ? [`  m <- try_nls(y ~ ${rhs}, d, ${start}${cp.extra})`, '  if (is.null(m)) cat("no fit of this series\\n")', '  m']
      : [`  ${weighting === 'power' ? 'm <- ' : ''}nls(y ~ ${rhs}, data = d${weighting ? ', weights = w' : ''}, start = ${start}${cp.extra}, control = nls.control(maxiter = 500, scaleOffset = 1e-6 * max(abs(y))))   # scaleOffset: the convergence test of near-exact data`]),
    ...(weighting === 'power' ? ['  attr(m, "theta") <- attr(w, "theta"); m'] : []),
    '}',
    ...(rout !== undefined ? [
      '',
      ...routLines(rout),
      ...NLS_FALLBACKS,
      '# The robust fit starts from the least-squares fit to all the points (or with one left out, when that fails); each step is nls with the Lorentzian weights.',
      'drop_outliers <- function(d) {',
      ...(keep ? [`  d <- subset(d, ${keep})`] : []),
      '  d$w <- NULL; x <- d$x; y <- d$y',
      `  s0 <- ${start}`,
      `  m <- try_nls(y ~ ${rhs}, d, s0${cp.extra})`,
      `  if (is.null(m)) m <- start_without_one(y ~ ${rhs}, d, s0${cp.extra})`,
      '  if (is.null(m)) return(d[, c("x", "y")])',
      '  est <- coef(m)',
      '  step <- function(w) {',
      '    if (is.null(w)) return(as.numeric(predict(m, newdata = d)))',
      `    next_fit <- try_nls(y ~ ${rhs}, d, as.list(coef(m)), weights = w${cp.extra})`,
      '    if (!is.null(next_fit)) m <<- next_fit',
      '    as.numeric(predict(m, newdata = d))',
      '  }',
      '  out <- rout(y, length(est), step)',
      '  cat("ROUT removed:", if (length(out)) paste0("(", d$x[out], ", ", d$y[out], ")") else "nothing", "\\n")',
      '  if (length(out)) d[-out, c("x", "y")] else d[, c("x", "y")]',
      '}',
      'series <- lapply(series, drop_outliers)',
    ] : []),
    'fits <- lapply(series, fit_one)',
    ...(rout !== undefined ? ['fits <- Filter(Negate(is.null), fits)'] : []),
    '',
    ...NLS_CHECKS_FUNCTION,
    ...compared.functions,
    '',
    'for (name in names(fits)) {',
    '  cat("\\n# ", name, "\\n", sep = "")',
    '  m <- fits[[name]]',
    '  print(summary(m))',
    '  est <- coef(m); se <- sqrt(diag(vcov(m))); tq <- qt(1 - (1 - level) / 2, df.residual(m))',
    ...(hasFixed ? [`  allp <- c(est, c(${cp.fixed.map(([k, v]) => `${k} = ${rNumber(v)}`).join(', ')}))   # with the fixed parameters`] : []),
    '  print(cbind(estimate = est, se = se, lower = est - tq * se, upper = est + tq * se))',
    weighting ? '  yy <- fitted(m) + resid(m); cat("R squared:", 1 - sum(m$m$resid()^2) / sum(weights(m) * (yy - weighted.mean(yy, weights(m)))^2), "\\n")   # about the weighted mean' : '  cat("R squared:", 1 - sum(resid(m)^2) / sum((fitted(m) + resid(m) - mean(fitted(m) + resid(m)))^2), "\\n")',
    ...(profile ? ['  print(confint(m, level = level))   # the profile-likelihood intervals (profile.nls), asymmetric where the curve is'].concat(log && dose && constraints?.logec50?.fixed === undefined ? ['  cat("EC50, profile:", 10^confint(m, "logec50", level = level), "\\n")'] : []) : []),
    ...(model === 'twoPhase' ? ['  kf <- est[["kslow"]] + est[["dk"]]; cat("K fast:", kf, " half-life fast:", log(2) / kf, " slow:", log(2) / est[["kslow"]], " percent fast:", 100 * est[["afast"]] / (est[["afast"]] + est[["aslow"]]), "\\n")   # point values; the app adds delta-method intervals'] : []),
    ...(model === 'twoSite' ? ['  cat("Kd2:", est[["kd1"]] + est[["dkd"]], " total Bmax:", est[["bmax1"]] + est[["bmax2"]], "\\n")   # point values; the app adds delta-method intervals'] : []),
    ...(log && dose && constraints?.logec50?.fixed === undefined ? ['  cat("EC50:", 10^est[["logec50"]], " (", 10^(est[["logec50"]] - tq * se[["logec50"]]), " to ", 10^(est[["logec50"]] + tq * se[["logec50"]]), ")\\n")'] : []),
    ...(ecx !== undefined && (model === 'dr4' || model === 'dr5')
      ? [`  # EC${ecx}: ${model === 'dr5' ? 'the X where the curve is at that percent of the way from Bottom to Top' : `EC50 * (${ecx} / ${100 - ecx})^(1 / HillSlope)`}, on the log scale`, `  cat("EC${ecx}:", ${log ? `10^(${hasFixed ? 'allp' : 'est'}[["logec50"]]` : `10^(log10(${hasFixed ? 'allp' : 'est'}[["ec50"]])`} + ${ecxShift(model, ecx, hasFixed ? 'allp' : 'est')} / ${hasFixed ? 'allp' : 'est'}[["hill"]]), "\\n")`]
      : []),
    `  d <- series[[name]]${keep ? `; d <- subset(d, ${keep})` : ''}`,
    ...(unknowns ? unknownsCurveLines(unknowns, rhs.replace(/\(if \(cor\(.*?, y\) >= 0\) 1 else -1\)/, 'hill0'), model === 'dr3' ? `with(d, if (cor(${log ? 'x' : 'log(x)'}, y) >= 0) 1 else -1)` : null, log) : []),
    ...(predict ? predictCurveLines(predict, rhs.replace(/\(if \(cor\(.*?, y\) >= 0\) 1 else -1\)/, 'hill0'), model === 'dr3' ? `with(d, if (cor(${log ? 'x' : 'log(x)'}, y) >= 0) 1 else -1)` : null, weighting) : []),
    ...(area ? areaCurveLines(area, rhs.replace(/\(if \(cor\(.*?, y\) >= 0\) 1 else -1\)/, 'hill0'), model === 'dr3' ? `with(d, if (cor(${log ? 'x' : 'log(x)'}, y) >= 0) 1 else -1)` : null) : []),
    ...(quantities ? quantitiesCurveLines(quantities, cp.fixed) : []),
    ...(bootstrap ? bootstrapCurveLines(bootstrap, quantities ?? [], cp.fixed) : []),
    weighting ? '  checks(m, d$x, weights(m))   # the checks of the fit (weighted residuals)' : '  checks(m, d$x)   # the checks of the fit',
    ...compared.call,
    '}',
    ...(compareSeries && series.length >= 2
      ? [
          '',
          '# The extra sum-of-squares F test: each parameter shared among the series (the others separate) against the separate fits.',
          ...(weighting ? ['d <- do.call(rbind, lapply(seq_along(series), function(i) { s <- ' + (keep ? `subset(series[[i]], ${keep})` : 'series[[i]]') + '; s$w <- weights_of(s); cbind(s, g = i) }))'] : ['d <- do.call(rbind, lapply(seq_along(series), function(i) cbind(' + (keep ? `subset(series[[i]], ${keep})` : 'series[[i]]') + ', g = i)))']),
          `ss_sep <- sum(sapply(fits, function(m) ${ssr('m')})); df_sep <- sum(sapply(fits, df.residual))`,
          ...(model === 'dr3' ? [`hill0 <- with(d[d$g == 1, ], if (cor(${log ? 'x' : 'log(x)'}, y) >= 0) 1 else -1)  # the fixed Hill slope, of the first series`] : []),
          `rhs <- "${rhs.replace(/\(if \(cor\(.*?, y\) >= 0\) 1 else -1\)/, 'hill0')}"`,
          'all <- names(coef(fits[[1]]))',
          'ctl <- nls.control(maxiter = 500, scaleOffset = 1e-6 * max(abs(d$y)))',
          'start <- lapply(setNames(all, all), function(q) sapply(fits, function(m) coef(m)[[q]]))',
          ...(cp.bounded ? [`lo <- c(${Object.entries(cp.lower).map(([k, v]) => `${k} = ${v}`).join(', ')}); up <- c(${Object.entries(cp.upper).map(([k, v]) => `${k} = ${v}`).join(', ')})   # the bounds, repeated for each series where a parameter is separate`, 'bounds_of <- function(st) list(lower = unlist(lapply(names(st), function(q) rep(lo[[q]], length(st[[q]])))), upper = unlist(lapply(names(st), function(q) rep(up[[q]], length(st[[q]])))))'] : []),
          'for (p in all) {',
          '  # p is shared (one value), every other parameter has a value for each series',
          '  text <- rhs; for (q in setdiff(all, p)) text <- gsub(paste0("\\\\b", q, "\\\\b"), paste0(q, "[g]"), text)',
          '  st <- start; st[[p]] <- mean(st[[p]])',
          cp.bounded ? `  b <- bounds_of(st); sh <- nls(as.formula(paste("y ~", text)), data = d${weighting ? ', weights = w' : ''}, start = st, algorithm = "port", lower = b$lower, upper = b$upper, control = ctl)` : `  sh <- nls(as.formula(paste("y ~", text)), data = d${weighting ? ', weights = w' : ''}, start = st, control = ctl)`,
          `  f <- ((${ssr('sh')} - ss_sep) / (df.residual(sh) - df_sep)) / (ss_sep / df_sep)`,
          '  cat("Same", p, "in all the series: F =", f, " P =", pf(f, df.residual(sh) - df_sep, df_sep, lower.tail = FALSE), "\\n")',
          '  print(summary(sh)$coefficients)   # the fit with this parameter shared (contract 69): the shared value, and each series\' own value of the others',
          '}',
          '# One curve for all the series: every parameter shared.',
          cp.bounded ? `st <- lapply(start, mean); b <- bounds_of(st); sh <- nls(as.formula(paste("y ~", rhs)), data = d${weighting ? ', weights = w' : ''}, start = st, algorithm = "port", lower = b$lower, upper = b$upper, control = ctl)` : `sh <- nls(as.formula(paste("y ~", rhs)), data = d${weighting ? ', weights = w' : ''}, start = lapply(start, mean), control = ctl)`,
          `f <- ((${ssr('sh')} - ss_sep) / (df.residual(sh) - df_sep)) / (ss_sep / df_sep)`,
          'cat("One curve for all the series: F =", f, " P =", pf(f, df.residual(sh) - df_sep, df_sep, lower.tail = FALSE), "\\n")',
          'print(summary(sh)$coefficients)   # the common curve (contract 69)',
        ]
      : []),
    ...(potency && names[potency.reference] !== undefined ? potencyCurveLines(rString(names[potency.reference]), model === 'dr3' ? 'dr3' : 'dr4', log, keep) : []),
    '',
  ].join('\n');
}

/** The relative potency of the dose-response curves in base R (contract 50): each series fitted together with the reference, Bottom, Top and Hill shared and a LogEC50 for each; the delta-method interval of the ratio of the EC50 and the F test of parallelism. */
function potencyCurveLines(reference: string, model: 'dr4' | 'dr3', log: boolean, keep: string | null): string[] {
  const lx = log ? 'd$x' : 'log10(d$x)';
  const one = (name: string, g: number) => `cbind(${keep ? `subset(series[[${name}]], ${keep})` : `series[[${name}]]`}, g = ${g})`;
  return [
    '',
    `# Relative potency (contract 50): EC50 of the reference / EC50 of each other series, Bottom, Top and Hill shared, one LogEC50 for each.`,
    `ref <- ${reference}`,
    'for (name in setdiff(names(series), ref)) {',
    `  d <- rbind(${one('ref', 1)}, ${one('name', 2)}); d$x <- ${lx}`,
    ...(model === 'dr3' ? ['  d$hs <- ave(seq_len(nrow(d)), d$g, FUN = function(i) if (cor(d$x[i], d$y[i]) >= 0) 1 else -1)'] : []),
    `  m <- nls(y ~ bottom + (top - bottom) / (1 + 10^((lec[g] - x) * ${model === 'dr3' ? 'hs' : 'hill'})), data = d, start = list(bottom = min(d$y), top = max(d$y), lec = c(median(d$x), median(d$x))${model === 'dr4' ? ', hill = 1' : ''}), control = nls.control(maxiter = 500, scaleOffset = 1e-6 * max(abs(d$y))))`,
    '  cf <- coef(m); V <- vcov(m); dl <- cf[["lec1"]] - cf[["lec2"]]; se <- sqrt(V["lec1", "lec1"] + V["lec2", "lec2"] - 2 * V["lec1", "lec2"]); tq <- qt(1 - (1 - level) / 2, df.residual(m))',
    '  cat("\\n# ", name, " against ", ref, "\\nRelative potency:", 10^dl, " (", 10^(dl - tq * se), " to ", 10^(dl + tq * se), ")\\n", sep = "")',
    '  ss_sep <- sum(resid(fits[[ref]])^2) + sum(resid(fits[[name]])^2); df_sep <- df.residual(fits[[ref]]) + df.residual(fits[[name]])',
    '  f <- ((sum(resid(m)^2) - ss_sep) / (df.residual(m) - df_sep)) / (ss_sep / df_sep)',
    '  cat("Parallelism: F =", f, " P =", pf(f, df.residual(m) - df_sep, df_sep, lower.tail = FALSE), "\\n")',
    '}',
  ];
}

/** The fitted Y at chosen X in base R (contract 52): the curve with its delta-method confidence interval and the interval of a new measurement (sigma^2, or sigma^2 / w of a weighted fit). */
function predictCurveLines(xs: readonly number[], rhs: string, hill: string | null, weighting: FitWeighting | undefined): string[] {
  return [
    `  # Fitted Y at chosen X (contract 52)`,
    ...(weighting === 'power' ? ['  theta <- attr(m, "theta")'] : []),
    `  at <- c(${xs.map(rNumber).join(', ')})`,
    ...(hill ? [`  hill0 <- ${hill}`] : []),
    `  curve <- function(p, xv) eval(parse(text = "${rhs}")[[1]], c(as.list(p), list(x = xv${hill ? ', hill0 = hill0' : ''})))`,
    '  for (x0 in at) {',
    '    g <- sapply(seq_along(est), function(i) { hi <- 1e-6 * max(abs(est[[i]]), 1e-3); up <- est; dn <- est; up[[i]] <- up[[i]] + hi; dn[[i]] <- dn[[i]] - hi; (curve(up, x0) - curve(dn, x0)) / (2 * hi) })',
    '    se <- sqrt(drop(t(g) %*% vcov(m) %*% g)); y0 <- curve(est, x0)',
    ...(weighting ? [`    pv <- sigma(m)^2 / ((${weightExpr(weighting, 'x0', 'y0')}) / mean(${weightExpr(weighting, 'd$x', weighting === 'power' ? 'fitted(m)' : 'd$y')}))   # the weight at this X, scaled as in the fit`] : ['    pv <- sigma(m)^2']),
    '    cat("x =", x0, ": y =", y0, " SE:", se, " CI:", y0 + c(-1, 1) * tq * se, " prediction:", y0 + c(-1, 1) * tq * sqrt(se^2 + pv), "\\n")',
    '  }',
  ];
}

/** The bootstrap of a fit in base R (contract 82): resamples of the points (the draws of boot::boot), the curve refitted, percentile and BCa intervals of the parameters and the own quantities, read between order statistics as boot::norm.inter does. */
function bootstrapCurveLines(resamples: number, quantities: ReadonlyArray<{ name: string; formula: string }>, fixed: ReadonlyArray<readonly [string, number]>): string[] {
  return [
    `  # Bootstrap (contract 82): ${resamples} resamples of the points, the curve refitted to each, percentile and BCa intervals`,
    `  bqfix <- list(${fixed.map(([k, v]) => `${k} = ${rNumber(v)}`).join(', ')})`,
    `  qx <- list(${quantities.map((q) => `parse(text = ${rString(q.formula)})[[1]]`).join(', ')})`,
    '  stat_of <- function(e) c(e, vapply(qx, function(q) eval(q, c(as.list(e), bqfix)), numeric(1)))',
    `  t0 <- stat_of(est); names(t0) <- c(names(est), ${quantities.length ? `c(${quantities.map((q) => rString(q.name)).join(', ')})` : 'NULL'})`,
    `  set.seed(20261222L); n <- nrow(d); B <- ${resamples}L`,
    '  idx <- matrix(sample.int(n, n * B, replace = TRUE), nrow = B, ncol = n)',
    '  reps <- lapply(seq_len(B), function(i) { e <- tryCatch(coef(fit_one(d[idx[i, ], ])), error = function(err) NULL); if (is.null(e)) NULL else stat_of(e) })',
    '  tm <- do.call(rbind, reps[!sapply(reps, is.null)]); cat("resamples that gave a fit:", nrow(tm), "of", B, "\\n")',
    '  jk <- do.call(rbind, lapply(seq_len(n), function(i) stat_of(coef(fit_one(d[-i, ])))))   # the leave-one-out fits, for the acceleration',
    '  alpha <- c((1 - level) / 2, 1 - (1 - level) / 2)',
    '  for (j in seq_along(t0)) {',
    '    t <- sort(tm[, j]); R <- length(t)',
    '    at <- function(p) { rk <- (R + 1) * p; k <- trunc(rk); if (k < 1) t[1] else if (k >= R) t[R] else if (k == rk) t[k] else t[k] + (qnorm(p) - qnorm(k / (R + 1))) / (qnorm((k + 1) / (R + 1)) - qnorm(k / (R + 1))) * (t[k + 1] - t[k]) }',
    '    L <- (n - 1) * (mean(jk[, j]) - jk[, j]); a <- sum(L^3) / (6 * sum(L^2)^1.5); w <- qnorm(mean(t < t0[[j]])); za <- qnorm(alpha)',
    '    adj <- pnorm(w + (w + za) / (1 - a * (w + za)))',
    '    cat(names(t0)[j], ": estimate", t0[[j]], " SE", sd(t), " percentile", sapply(alpha, at), " BCa", sapply(adj, at), "\\n")',
    '  }',
  ];
}

/** The own quantities of a fit in base R (contract 81): each formula at the estimates, with its delta-method interval from the gradient in the free parameters (the fixed ones stand as constants). */
function quantitiesCurveLines(quantities: ReadonlyArray<{ name: string; formula: string }>, fixed: ReadonlyArray<readonly [string, number]>): string[] {
  return [
    '  # Own quantities (contract 81): formulas in the parameters, delta-method interval',
    `  qfix <- list(${fixed.map(([k, v]) => `${k} = ${rNumber(v)}`).join(', ')})`,
    ...quantities.flatMap((q) => [
      `  q_expr <- parse(text = ${rString(q.formula)})[[1]]; q_of <- function(p) eval(q_expr, c(as.list(p), qfix))`,
      '  q_g <- sapply(seq_along(est), function(i) { h <- 1e-6 * max(abs(est[[i]]), 1e-3); up <- est; dn <- est; up[[i]] <- up[[i]] + h; dn[[i]] <- dn[[i]] - h; (q_of(up) - q_of(dn)) / (2 * h) })',
      '  q_se <- sqrt(drop(t(q_g) %*% vcov(m) %*% q_g))',
      `  cat(${rString(q.name)}, ":", q_of(est), " SE:", q_se, " interval:", q_of(est) + c(-1, 1) * tq * q_se, "\\n")`,
    ]),
  ];
}

/** The area under the fitted curve in base R (contract 51): the integral between two X and its delta-method interval from the gradient of the integral in the free parameters. */
function areaCurveLines(area: { from: number; to: number }, rhs: string, hill: string | null): string[] {
  return [
    `  # Area under the curve (contract 51): the integral of the fitted curve from ${rNumber(area.from)} to ${rNumber(area.to)}, delta-method interval`,
    ...(hill ? [`  hill0 <- ${hill}`] : []),
    `  curve <- function(p, xv) eval(parse(text = "${rhs}")[[1]], c(as.list(p), list(x = xv${hill ? ', hill0 = hill0' : ''})))`,
    `  area_of <- function(p) integrate(function(xv) { v <- curve(p, xv); if (length(v) == 1) rep(v, length(xv)) else v }, ${rNumber(area.from)}, ${rNumber(area.to)}, rel.tol = 1e-10, subdivisions = 1000L)$value`,
    '  g <- sapply(seq_along(est), function(i) { hi <- 1e-5 * max(abs(est[[i]]), 1e-3); up <- est; dn <- est; up[[i]] <- up[[i]] + hi; dn[[i]] <- dn[[i]] - hi; (area_of(up) - area_of(dn)) / (2 * hi) })',
    '  se <- sqrt(drop(t(g) %*% vcov(m) %*% g))',
    '  cat("Area under the curve:", area_of(est), " SE:", se, " interval:", area_of(est) + c(-1, 1) * tq * se, "\\n")',
  ];
}

/** The unknowns of a standard curve in base R (contract 49): the X at which the fitted curve reaches each measured Y within the range of the standards, and its delta-method interval by implicit differentiation. */
function unknownsCurveLines(unknowns: readonly number[], rhs: string, hill: string | null, log: boolean): string[] {
  return [
    `  unknowns <- c(${unknowns.map(rNumber).join(', ')})   # measured Y values whose X is read off the curve`,
    ...(hill ? [`  hill0 <- ${hill}`] : []),
    `  curve <- function(p, xv) eval(parse(text = "${rhs}")[[1]], c(as.list(p), list(x = xv${hill ? ', hill0 = hill0' : ''})))`,
    '  xr <- range(d$x); yr <- sort(range(curve(est, seq(xr[1], xr[2], length.out = 201))))',
    '  for (y0 in unknowns) {',
    '    if (y0 < yr[1] || y0 > yr[2]) { cat("y =", y0, ": outside the range of the standards\\n"); next }',
    '    x0 <- uniroot(function(xv) curve(est, xv) - y0, xr, tol = 1e-12 * diff(xr))$root',
    '    h <- 1e-6 * diff(xr); dfdx <- (curve(est, x0 + h) - curve(est, x0 - h)) / (2 * h)   # the delta method of x0(p, y0) by implicit differentiation',
    '    g <- sapply(seq_along(est), function(i) { hi <- 1e-6 * max(abs(est[[i]]), 1e-3); up <- est; dn <- est; up[[i]] <- up[[i]] + hi; dn[[i]] <- dn[[i]] - hi; -(curve(up, x0) - curve(dn, x0)) / (2 * hi) / dfdx })',
    '    se <- sqrt(drop(t(g) %*% vcov(m) %*% g) + sigma(m)^2 / dfdx^2)',
    `    cat("y =", y0, ": x =", x0, " interval:", x0 + c(-1, 1) * tq * se${log ? ', " concentration:", 10^x0, 10^(x0 + c(-1, 1) * tq * se)' : ''}, "\\n")`,
    '  }',
  ];
}

/**
 * Fixed and bounded parameters (contract 42) in the script of a curve: the fixed values replace their names in the formula and leave the start, bounds make the fit
 * use the port algorithm (a concentration then has a lower bound of 1e-300, as the server sets it). `extra` is what follows `start` in the nls call.
 */
function constrainParts(parts: { rhs: string; items: Array<[string, string]> }, constraints: Record<string, ParameterConstraint> | undefined): { rhs: string; start: string; extra: string; fixed: Array<[string, number]>; lower: Record<string, string>; upper: Record<string, string>; bounded: boolean } {
  const c = constraints ?? {};
  let rhs = parts.rhs;
  const fixed: Array<[string, number]> = [];
  for (const [key] of parts.items) {
    const v = c[key]?.fixed;
    if (v === undefined) continue;
    fixed.push([key, v]);
    rhs = rhs.replace(new RegExp(`\\b${key}\\b`, 'g'), `(${rNumber(v)})`);
  }
  const free = parts.items.filter(([k]) => c[k]?.fixed === undefined);
  // The five-parameter curve is fitted inside bounds in any case: the default algorithm can step to an asymmetry below 0, where the curve has no value.
  const bounded = free.some(([k]) => k === 'sym' || c[k]?.lower !== undefined || c[k]?.upper !== undefined);
  const lower: Record<string, string> = {};
  const upper: Record<string, string> = {};
  for (const [k] of free) {
    const conc = k === 'ec50' || k === 'kd' || k === 'km' || k === 'ki';
    const floor = conc ? '1e-300' : k === 'sym' ? '1e-3' : null;
    lower[k] = c[k]?.lower !== undefined ? rNumber(c[k]!.lower!) : floor !== null && bounded ? floor : '-Inf';
    upper[k] = c[k]?.upper !== undefined ? rNumber(c[k]!.upper!) : 'Inf';
  }
  const start = `list(${free.map(([k, v]) => `${k} = ${bounded && (c[k]?.lower !== undefined || c[k]?.upper !== undefined) ? `min(max((${v}), ${lower[k]}), ${upper[k]})` : v}`).join(', ')})`;
  const extra = bounded ? `, algorithm = "port", lower = c(${free.map(([k]) => lower[k]).join(', ')}), upper = c(${free.map(([k]) => upper[k]).join(', ')})` : '';
  return { rhs, start, extra, fixed, lower, upper, bounded };
}

/** The formula of a curve, its start from the data and the points it can take (null: all), as the server writes them. */
export function nlsParts(model: NonlinearModel, log: boolean): { rhs: string; start: string; items: Array<[string, string]>; keep: string | null } {
  const dose = NONLINEAR_INFO[model].doseResponse;
  const hill = model === 'dr3' ? '(if (cor(' + (log ? 'x' : 'log(x)') + ', y) >= 0) 1 else -1)' : 'hill';
  const rhs = {
    dr4: log ? 'bottom + (top - bottom) / (1 + 10^((logec50 - x) * hill))' : 'bottom + (top - bottom) / (1 + (ec50 / x)^hill)',
    dr3: log ? `bottom + (top - bottom) / (1 + 10^((logec50 - x) * ${hill}))` : `bottom + (top - bottom) / (1 + (ec50 / x)^${hill})`,
    dr5: log ? 'bottom + (top - bottom) / (1 + (2^(1 / sym) - 1) * 10^((logec50 - x) * hill))^sym' : 'bottom + (top - bottom) / (1 + (2^(1 / sym) - 1) * (ec50 / x)^hill)^sym',
    hyperbola: 'bmax * x / (kd + x)',
    expDecay: 'plateau + (y0 - plateau) * exp(-k * x)',
    expGrowth: 'y0 * exp(k * x)',
    logistic: 'asym / (1 + exp((xmid - x) / scal))',
    gompertz: 'asym * exp(-exp(-k * (x - xi)))',
    gaussian: 'amp * exp(-(x - mu)^2 / (2 * sdev^2))',
    substrate: 'vmax * x / (km + x * (1 + x / ki))',
    weibull: 'asym - drop * exp(-exp(lrc) * x^pwr)',
    twoPhase: 'plateau + afast * exp(-(kslow + dk) * x) + aslow * exp(-kslow * x)',
    twoSite: 'bmax1 * x / (kd1 + x) + bmax2 * x / (kd1 + dkd + x)',
  }[model];
  const mid = 'x[which.min(abs(y - (min(y) + max(y)) / 2))]';
  const ec = log ? 'logec50' : 'ec50';
  const items: Array<[string, string]> = {
    dr4: [['bottom', 'min(y)'], ['top', 'max(y)'], [ec, mid], ['hill', `if (cor(${log ? 'x' : 'log(x)'}, y) >= 0) 1 else -1`]],
    dr3: [['bottom', 'min(y)'], ['top', 'max(y)'], [ec, mid]],
    dr5: [['bottom', 'min(y)'], ['top', 'max(y)'], [ec, mid], ['hill', `if (cor(${log ? 'x' : 'log(x)'}, y) >= 0) 1 else -1`], ['sym', '1']],
    hyperbola: [['bmax', 'max(y) * 1.2'], ['kd', 'median(x[x > 0])']],
    expDecay: [['y0', 'y[which.min(x)]'], ['plateau', 'y[which.max(x)]'], ['k', '3 / diff(range(x))']],
    expGrowth: [['y0', 'exp(coef(lm(log(y) ~ x))[[1]])'], ['k', 'coef(lm(log(y) ~ x))[[2]]']],
    logistic: [['asym', '(max(y) + 0.05 * diff(range(y)))'], ['xmid', 'x[which.min(abs(y - (max(y) + 0.05 * diff(range(y))) / 2))]'], ['scal', '(if (cor(x, y) >= 0) 1 else -1) * diff(range(x)) / 8']],
    gompertz: [['asym', '(max(y) + 0.05 * diff(range(y)))'], ['k', '(if (cor(x, y) >= 0) 1 else -1) * 5 / diff(range(x))'], ['xi', 'x[which.min(abs(y - (max(y) + 0.05 * diff(range(y))) / exp(1)))]']],
    gaussian: [['amp', 'y[which.max(abs(y))]'], ['mu', 'x[which.max(abs(y))]'], ['sdev', 'diff(range(x)) / 6']],
    substrate: [['vmax', '2 * max(y)'], ['km', 'x[which.max(y)] / 2'], ['ki', '2 * x[which.max(y)]']],
    twoPhase: [['plateau', 'y[which.max(x)]'], ['afast', '0.6 * (y[which.min(x)] - y[which.max(x)])'], ['aslow', '0.4 * (y[which.min(x)] - y[which.max(x)])'], ['kslow', '1 / diff(range(x))'], ['dk', '9 / diff(range(x))']],
    twoSite: [['bmax1', '0.6 * max(y)'], ['kd1', 'median(x[x > 0]) / 4'], ['bmax2', '0.6 * max(y)'], ['dkd', '8 * median(x[x > 0])']],
    weibull: [['asym', '(max(y) + 0.05 * diff(range(y)))'], ['drop', '(max(y) + 0.05 * diff(range(y))) - min(y)'], ['lrc', 'local({ a <- (max(y) + 0.05 * diff(range(y))); r <- (a - y) / (a - min(y)); ok <- x > 0 & r > 0 & r < 1; coef(lm(log(-log(r[ok])) ~ log(x[ok])))[[1]] })'], ['pwr', 'local({ a <- (max(y) + 0.05 * diff(range(y))); r <- (a - y) / (a - min(y)); ok <- x > 0 & r > 0 & r < 1; coef(lm(log(-log(r[ok])) ~ log(x[ok])))[[2]] })']],
  }[model] as Array<[string, string]>;
  const start = `list(${items.map(([k, v]) => `${k} = ${v}`).join(', ')})`;
  return { rhs, start, items, keep: dose && !log ? 'x > 0' : model === 'hyperbola' || model === 'substrate' || model === 'weibull' || model === 'twoSite' ? 'x >= 0' : null };
}

/**
 * The lines of a nonlinear regression that compare its curve `m` with the curve `other` (contract 41): a function that fits the other curve to the same series (starting
 * from the estimates of `m` when it contains that curve, as the server does), and the call in the loop.
 */
function nlsComparison(model: NonlinearModel, other: NonlinearModel, log: boolean, constraints?: Record<string, ParameterConstraint>, weighting?: FitWeighting): { functions: string[]; call: string[] } {
  const o = nlsParts(other, log);
  const oc = constrainParts(o, constraints);
  const constrained = constraints !== undefined;
  const sign = log ? 'x' : 'log(x)';
  const nested: Partial<Record<string, string>> = {
    'dr3>dr4': `c(as.list(coef(m)), list(hill = if (cor(${sign}, y) >= 0) 1 else -1))`,
    'dr4>dr5': 'c(as.list(coef(m)), list(sym = 1))',
    'dr3>dr5': `c(as.list(coef(m)), list(hill = if (cor(${sign}, y) >= 0) 1 else -1, sym = 1))`,
    'hyperbola>dr5': log ? undefined : 'list(bottom = 0, top = coef(m)[["bmax"]], ec50 = coef(m)[["kd"]], hill = 1, sym = 1)',
    'hyperbola>dr4': log ? undefined : 'list(bottom = 0, top = coef(m)[["bmax"]], ec50 = coef(m)[["kd"]], hill = 1)',
    'hyperbola>dr3': log ? undefined : 'list(bottom = 0, top = coef(m)[["bmax"]], ec50 = coef(m)[["kd"]])',
    'expGrowth>expDecay': 'list(y0 = coef(m)[["y0"]], plateau = 0, k = -coef(m)[["k"]])',
  };
  const within = (a: NonlinearModel, b: NonlinearModel) => (a === 'dr3' && (b === 'dr4' || b === 'dr5')) || (a === 'dr4' && b === 'dr5') || (a === 'hyperbola' && !log && (b === 'dr4' || b === 'dr5')) || (a === 'expGrowth' && b === 'expDecay');
  // The hyperbola within the three-parameter curve only when that curve rises (its Hill slope fixed at 1).
  const simpler = constrained ? null : within(model, other) ? '1' : within(other, model) ? '2' : model === 'hyperbola' && other === 'dr3' && !log ? `if (cor(log(d$x[d$x > 0]), d$y[d$x > 0]) >= 0) 1` : null;
  return {
    functions: [
      ...(weighting ? weightedCompare(COMPARE_FUNCTION) : COMPARE_FUNCTION),
      `fit_other <- function(d, m) {   # ${NONLINEAR_EQUATION[other]}, fitted to the same series`,
      ...(o.keep ? [`  d <- subset(d, ${o.keep})`] : []),
      ...(weighting ? ['  d$w <- weights_of(d)'] : []),
      '  x <- d$x; y <- d$y',
      `  nls(y ~ ${oc.rhs}, data = d${weighting ? ', weights = w' : ''}, start = ${constrained ? oc.start : nested[`${model}>${other}`] ?? o.start}${oc.extra}, control = nls.control(maxiter = 500, scaleOffset = 1e-6 * max(abs(y))))`,
      '}',
    ],
    call: [
      '  other <- fit_other(series[[name]], m)',
      `  if (nobs(other) != nobs(m)) cat("Not compared: the curves are fitted to different points\\n") else compare_models(m, other${simpler ? `, simpler = ${simpler}` : ''})`,
    ],
  };
}

/** The equation of each curve, for the headings of the R scripts. */
const NONLINEAR_EQUATION = { dr5: 'dose-response, five parameters', dr4: 'dose-response, four parameters', dr3: 'dose-response, three parameters', hyperbola: 'hyperbola', expDecay: 'exponential decay', expGrowth: 'exponential growth', logistic: 'logistic growth', gompertz: 'Gompertz growth', gaussian: 'Gaussian peak', substrate: 'substrate inhibition', weibull: 'Weibull growth', twoPhase: 'two-phase decay', twoSite: 'two-site binding' } as const;

/** The R script of a repeated-measures analysis: base R only, the same sums of squares and tests as the server. */
export function repeatedRScript(request: RepeatedRequest, labels: Record<Id, string>, tableName: string): string {
  const conditions = request.input.conditions;
  const { names, note } = scriptNames(conditions.map((c) => c.id), labels);
  const friedman = request.procedure === 'friedman';
  const pairwise = request.options.postHoc === 'pairwise' && conditions.length >= 3;
  if (request.procedure === 'rm_mixed') return mixedRScript(request, names, note, tableName, pairwise);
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
      'ss_c <- n * sum((colMeans(Y) - gm)^2); ss_s <- k * sum((rowMeans(Y) - gm)^2); ss_e <- sum((Y - outer(rowMeans(Y), colMeans(Y), "+") + gm)^2)',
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

/** The R script of the mixed model of repeated measures with AR(1) errors (contract 88): nlme::gls, the likelihood-ratio test of the means by ML, Wald t contrasts, as the server. */
function mixedAr1RScript(request: RepeatedRequest, names: Record<string, string>, note: string[], tableName: string, pairwise: boolean): string {
  const conditions = request.input.conditions;
  const level = rNumber(request.options.level);
  return [
    `# OctavaPlot: linear model with AR(1) errors of the ${conditions.length} columns of ${rString(tableName)} (repeated measures with missing values), with nlme.`,
    '# One row for each subject with a value; NA is a value the subject misses. The columns are visits one step apart, in this order.',
    ...note,
    'library(nlme)',
    '',
    'Y <- cbind(',
    ...conditions.map((c, i) => `  ${rString(names[c.id])} = c(${c.values.map((v) => (v === null ? 'NA' : rNumber(v))).join(', ')})${i < conditions.length - 1 ? ',' : ''}`),
    ')',
    'has <- !is.na(Y)',
    'd <- data.frame(y = Y[has], condition = factor(colnames(Y)[col(Y)[has]], levels = colnames(Y)), subject = factor(row(Y)[has]), visit = col(Y)[has])',
    '',
    '# Each value = the mean of its condition + an error; the errors of a subject correlate as phi^|steps| (a gap in the visits is allowed). REML.',
    'ctl <- glsControl(maxIter = 200, msMaxIter = 200, opt = "optim")',
    'ar <- function() corAR1(form = ~ visit | subject)',
    'm <- gls(y ~ 0 + condition, data = d, correlation = ar(), method = "REML", control = ctl)',
    'print(summary(m))',
    `print(intervals(m, level = ${level})$corStruct)   # phi, approximate interval`,
    '',
    '# The test of the conditions: likelihood-ratio test of the means, by maximum likelihood (approximate chi-squared).',
    'ml <- gls(y ~ 0 + condition, data = d, correlation = ar(), method = "ML", control = ctl)',
    'ml0 <- gls(y ~ 1, data = d, correlation = ar(), method = "ML", control = ctl)',
    'chi <- 2 * (as.numeric(logLik(ml)) - as.numeric(logLik(ml0))); k <- nlevels(d$condition)',
    'cat("Chi-squared", chi, "on", k - 1, "df, P =", pchisq(chi, k - 1, lower.tail = FALSE), "\\n")',
    '',
    '# The correlation structures compared (REML, the same means): AR(1), compound symmetry, independent errors.',
    'cs <- gls(y ~ 0 + condition, data = d, correlation = corCompSymm(form = ~ 1 | subject), method = "REML", control = ctl)',
    'ind <- gls(y ~ 0 + condition, data = d, method = "REML")',
    'print(anova(m, cs, ind))   # AIC, BIC, log-likelihoods',
    'cat("Test of phi = 0, chi-squared on 1 df:", 2 * (as.numeric(logLik(m)) - as.numeric(logLik(ind))), "\\n")',
    '',
    '# A contrast L of the means: Wald t on N - k degrees of freedom.',
    'beta <- coef(m); V <- as.matrix(vcov(m)); df <- nrow(d) - k',
    'wald <- function(L) {',
    '  est <- sum(L * beta); se <- sqrt(drop(L %*% V %*% L))',
    `  h <- qt(1 - (1 - ${level}) / 2, df) * se`,
    '  c(estimate = est, se = se, df = df, lower = est - h, upper = est + h, t = est / se, p = 2 * pt(-abs(est / se), df))',
    '}',
    'means <- t(sapply(seq_len(k), function(j) wald(replace(numeric(k), j, 1))))[, 1:5]',
    'rownames(means) <- colnames(Y)',
    'print(means)   # the model mean of each condition',
    ...(pairwise
      ? [
          '',
          "# Every pair of conditions (second minus first), Wald t tests, with a Holm adjustment.",
          'pairs <- combn(k, 2)',
          'out <- t(apply(pairs, 2, function(p) wald(replace(numeric(k), c(p[2], p[1]), c(1, -1)))))',
          'out <- data.frame(first = colnames(Y)[pairs[1, ]], second = colnames(Y)[pairs[2, ]], out)',
          'out$p.holm <- p.adjust(out$p, "holm")',
          'print(out, row.names = FALSE)',
        ]
      : []),
    '',
  ].join('\n');
}

/** The R script of the generalised mixed model of repeated measures (contract 92): lme4::glmer with a random intercept, the same quadrature, likelihood-ratio test and Wald contrasts as the server. */
function mixedGlmmRScript(request: RepeatedRequest, names: Record<string, string>, note: string[], tableName: string, pairwise: boolean): string {
  const conditions = request.input.conditions;
  const level = rNumber(request.options.level);
  const binomial = request.options.family === 'binomial';
  return [
    `# OctavaPlot: mixed-effects ${binomial ? 'logistic' : 'Poisson'} model of the ${conditions.length} columns of ${rString(tableName)} (repeated measures of ${binomial ? '0/1 outcomes' : 'counts'}, missing values allowed), with lme4.`,
    '# One row for each subject with a value; NA is a value the subject misses.',
    ...note,
    'library(lme4)',
    '',
    'Y <- cbind(',
    ...conditions.map((c, i) => `  ${rString(names[c.id])} = c(${c.values.map((v) => (v === null ? 'NA' : rNumber(v))).join(', ')})${i < conditions.length - 1 ? ',' : ''}`),
    ')',
    'has <- !is.na(Y)',
    'd <- data.frame(y = Y[has], condition = factor(colnames(Y)[col(Y)[has]], levels = colnames(Y)), subject = factor(row(Y)[has]))',
    `${binomial ? 'stopifnot(all(d$y %in% c(0, 1)))' : 'stopifnot(all(d$y >= 0 & d$y == round(d$y)))'}      # ${binomial ? 'every value is 0 or 1' : 'every value is a count'}`,
    '',
    `# The ${binomial ? 'logit' : 'log'} of the ${binomial ? 'probability' : 'expected count'} = the mean of the condition + the subject's own level (random intercept); maximum likelihood, adaptive Gauss-Hermite quadrature with 20 points.`,
    'ctl <- glmerControl(optimizer = "bobyqa", optCtrl = list(maxfun = 2e5))',
    `fam <- ${binomial ? 'binomial()' : 'poisson()'}`,
    'm <- glmer(y ~ 0 + condition + (1 | subject), data = d, family = fam, nAGQ = 20, control = ctl)',
    'print(summary(m), correlation = FALSE)',
    '',
    '# The likelihood-ratio test of the conditions (against one common mean), chi-squared on k - 1 df.',
    'm0 <- glmer(y ~ 1 + (1 | subject), data = d, family = fam, nAGQ = 20, control = ctl)',
    'beta <- fixef(m); V <- as.matrix(vcov(m)); k <- length(beta)',
    'chi <- max(0, 2 * (as.numeric(logLik(m)) - as.numeric(logLik(m0)))); cat("Likelihood-ratio test: chi-squared =", chi, "on", k - 1, "df, P =", pchisq(chi, k - 1, lower.tail = FALSE), "\\n")',
    '',
    `# The condition on the response scale (${binomial ? 'probability' : 'rate'} of a subject whose random intercept is 0), with a Wald interval on the link scale.`,
    `z <- qnorm(1 - (1 - ${level}) / 2)`,
    'se <- sqrt(diag(V))',
    'print(data.frame(condition = colnames(Y), estimate = beta, se = se, response = fam$linkinv(beta), lower = fam$linkinv(beta - z * se), upper = fam$linkinv(beta + z * se)), row.names = FALSE)',
    '',
    '# The SD of the random intercept of the subjects, and the median ratio between two subjects (the latent-scale intraclass correlation too, for a logistic model).',
    'v_s <- as.data.frame(VarCorr(m))$vcov[1]; cat("SD between subjects:", sqrt(v_s), " median ratio:", exp(sqrt(2 * v_s) * qnorm(0.75)), "\\n")',
    ...(binomial ? ['cat("Intraclass correlation (latent scale):", v_s / (v_s + pi^2 / 3), "\\n")'] : []),
    ...(pairwise
      ? [
          '',
          '# Every pair of conditions (second minus first), Wald z tests on the link scale, with a Holm adjustment; exp() of an estimate is the ' + (binomial ? 'odds' : 'rate') + ' ratio.',
          'pairs <- combn(k, 2)',
          'out <- t(apply(pairs, 2, function(p) { L <- replace(numeric(k), c(p[2], p[1]), c(1, -1)); est <- sum(L * beta); s <- sqrt(drop(L %*% V %*% L)); c(estimate = est, se = s, lower = est - z * s, upper = est + z * s, z = est / s, p = 2 * pnorm(-abs(est / s))) }))',
          'out <- data.frame(first = colnames(Y)[pairs[1, ]], second = colnames(Y)[pairs[2, ]], out)',
          'out$p.holm <- p.adjust(out$p, "holm")',
          'print(out, row.names = FALSE)',
        ]
      : []),
    '',
  ].join('\n');
}

/** The R script of the mixed-effects model of repeated measures: lme4 and pbkrtest, the same model, F test and Kenward-Roger contrasts as the server. */
function mixedRScript(request: RepeatedRequest, names: Record<string, string>, note: string[], tableName: string, pairwise: boolean): string {
  const conditions = request.input.conditions;
  const level = rNumber(request.options.level);
  if (request.options.correlation === 'ar1') return mixedAr1RScript(request, names, note, tableName, pairwise);
  if (request.options.family !== undefined) return mixedGlmmRScript(request, names, note, tableName, pairwise);
  return [
    `# OctavaPlot: mixed-effects model of the ${conditions.length} columns of ${rString(tableName)} (repeated measures with missing values), with lme4 and pbkrtest.`,
    '# One row for each subject with a value; NA is a value the subject misses.',
    ...note,
    'library(lme4)',
    'library(pbkrtest)',
    '',
    'Y <- cbind(',
    ...conditions.map((c, i) => `  ${rString(names[c.id])} = c(${c.values.map((v) => (v === null ? 'NA' : rNumber(v))).join(', ')})${i < conditions.length - 1 ? ',' : ''}`),
    ')',
    'has <- !is.na(Y)',
    'd <- data.frame(y = Y[has], condition = factor(colnames(Y)[col(Y)[has]], levels = colnames(Y)), subject = factor(row(Y)[has]))',
    '',
    '# Each value = the mean of its condition + the subject\'s own level (random intercept) + error, fitted by REML.',
    'm <- lmer(y ~ 0 + condition + (1 | subject), data = d, REML = TRUE)',
    'print(summary(m), correlation = FALSE)',
    '',
    '# The Kenward-Roger F test of the conditions (against the model with one mean).',
    'print(KRmodcomp(m, lmer(y ~ 1 + (1 | subject), data = d, REML = TRUE)))',
    '',
    '# A contrast L of the means with the Kenward-Roger covariance and degrees of freedom.',
    'beta <- fixef(m); V <- as.matrix(vcovAdj(m)); k <- length(beta)',
    'kr <- function(L) {',
    '  est <- sum(L * beta); se <- sqrt(drop(L %*% V %*% L)); df <- get_Lb_ddf(m, matrix(L, 1))',
    `  h <- qt(1 - (1 - ${level}) / 2, df) * se`,
    '  c(estimate = est, se = se, df = df, lower = est - h, upper = est + h, t = est / se, p = 2 * pt(-abs(est / se), df))',
    '}',
    'means <- t(sapply(seq_len(k), function(j) kr(replace(numeric(k), j, 1))))[, 1:5]',
    'rownames(means) <- colnames(Y)',
    'print(means)   # the model mean of each condition',
    '',
    '# The intraclass correlation (contract 83): the share of the variance between subjects, and the reliability of the mean of the k conditions (Spearman-Brown).',
    'vc <- as.data.frame(VarCorr(m)); v_s <- vc$vcov[vc$grp == "subject"]; v_e <- vc$vcov[vc$grp == "Residual"]',
    'icc <- v_s / (v_s + v_e); cat("ICC:", icc, " ICC of the mean of", k, "measurements:", k * icc / (1 + (k - 1) * icc), "\\n")',
    '',
    '# R squared of the mixed model (contract 86): the variance of the fixed-effect predictions over it plus the variance components (marginal), and with the subject variance added to the numerator (conditional).',
    'v_f <- var(as.numeric(model.matrix(~ 0 + condition, d) %*% fixef(m))); tot <- v_f + v_s + v_e',
    'cat("R squared, marginal:", v_f / tot, " conditional:", (v_f + v_s) / tot, "\\n")',
    '',
    '# The comparison of mixed models (contract 85): the model and the same without the conditions and without the subject effect, by maximum likelihood.',
    'ml <- lmer(y ~ 0 + condition + (1 | subject), data = d, REML = FALSE); ml0 <- lmer(y ~ 1 + (1 | subject), data = d, REML = FALSE); lm0 <- lm(y ~ 0 + condition, data = d)',
    'print(anova(ml0, ml))   # the likelihood-ratio test of the conditions, with AIC and BIC',
    'chi <- 2 * (as.numeric(logLik(ml)) - as.numeric(logLik(lm0))); cat("Subject variance: chi-squared", chi, " P (half the chi-squared tail, the null value is on the boundary):", 0.5 * pchisq(chi, 1, lower.tail = FALSE), " AIC without it:", AIC(lm0), "\\n")',
    '',
    '# Profile-likelihood intervals of the variance components (contract 84), on the REML criterion written out (lme4\'s confint(method = "profile") profiles a REML fit on its ML deviance, which gives other intervals).',
    ...REML_PROFILE_LINES,
    `S <- reml_setup(model.matrix(~ 0 + condition, d), d$y, d$subject); level <- ${level}`,
    'for (kind in c("subjects", "residual", "icc")) { ci <- reml_profile_interval(S, v_s, v_e, kind, level); if (kind == "icc") cat("ICC interval:", ci, " of the mean:", k * ci / (1 + (k - 1) * ci), "\\n") else cat("SD", kind, "interval:", ci, "\\n") }',
    ...(pairwise
      ? [
          '',
          "# Every pair of conditions (second minus first), Kenward-Roger t tests, with a Holm adjustment.",
          'pairs <- combn(k, 2)',
          'out <- t(apply(pairs, 2, function(p) kr(replace(numeric(k), c(p[2], p[1]), c(1, -1)))))',
          'out <- data.frame(first = colnames(Y)[pairs[1, ]], second = colnames(Y)[pairs[2, ]], out)',
          'out$p.holm <- p.adjust(out$p, "holm")',
          'print(out, row.names = FALSE)',
        ]
      : []),
    '',
  ].join('\n');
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

/** The R script of the two-way design with repeated measures when the subjects with missing values are kept: a mixed-effects model and Kenward-Roger F tests (lme4, pbkrtest), as the server. */
function twoWayMixedModelRScript(request: TwoWayRequest & { input: { design: 'mixed' } }, names: Record<Id, string>, note: string[], tableName: string): string {
  const { rows, columns, subjects } = request.input;
  return [
    `# OctavaPlot: two-way design of ${rString(tableName)} with repeated measures on the categories, the subjects with missing values kept (a mixed-effects model).`,
    '# lme4::lmer(y ~ category * series + (1 | subject)), REML, sum-to-zero contrasts; each effect by the Kenward-Roger F test of pbkrtest::KRmodcomp.',
    ...note,
    'library(lme4); library(pbkrtest)',
    '',
    `rows <- c(${rows.map((r) => rString(names[r])).join(', ')})`,
    'Y <- rbind(   # one row for each subject, one column for each category; NA = missing',
    ...subjects.map((sj, i) => `  c(${sj.values.map((v) => (v === null ? 'NA' : String(v))).join(', ')})${i < subjects.length - 1 ? ',' : ''}`),
    ')',
    `grp <- factor(c(${subjects.map((sj) => rString(names[sj.column])).join(', ')}), levels = c(${columns.map((c) => rString(names[c])).join(', ')}))`,
    'has <- !is.na(Y)',
    'd <- data.frame(y = Y[has], cat_ = factor(rows[col(Y)[has]], levels = rows), ser_ = grp[row(Y)[has]], subject = factor(row(Y)[has]))',
    'options(contrasts = c("contr.sum", "contr.poly"))',
    'm <- lmer(y ~ cat_ * ser_ + (1 | subject), data = d, REML = TRUE, control = lmerControl(optimizer = "bobyqa", optCtrl = list(rhoend = 1e-10)))',
    'print(summary(m), correlation = FALSE)',
    '',
    '# The coefficients of each term (1 = categories, 2 = series, 3 = interaction) tested together.',
    'asg <- attr(model.matrix(m), "assign")',
    'for (a in 1:3) print(KRmodcomp(m, diag(length(fixef(m)))[asg == a, , drop = FALSE]))',
    '',
  ].join('\n');
}

/** The R script of a two-way ANOVA with repeated measures on the categories (a mixed design): base R only, the same matrices and tests as the server. */
function twoWayMixedRScript(request: TwoWayRequest & { input: { design: 'mixed' } }, labels: Record<Id, string>, tableName: string): string {
  const { rows, columns, subjects } = request.input;
  const { names, note } = scriptNames([...rows, ...columns], labels);
  if (request.options.mixedModel) return twoWayMixedModelRScript(request, names, note, tableName);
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

/** The R script of a dose-response of proportions: base R only (glm, binomial family), with the data in it; it prints the numbers the server sends. */
export function doseRScript(request: DoseRequest, labels: Record<Id, string>, tableName: string, doseLabel: string): string {
  const [dose, resp, total] = request.input.variables;
  const o = request.options;
  const link = o.link ?? 'logit';
  const quasi = 'quasi' in o && o.quasi === true;
  const vec = (values: Array<number | null>) => `c(${values.map((v) => (v === null ? 'NA' : rNumber(v))).join(', ')})`;
  const probs = [0.5, ...(o.xAt !== undefined && o.xAt !== 50 ? [o.xAt / 100] : [])];
  return [
    `# OctavaPlot: dose-response of proportions of ${rString(tableName)}: ${rString(labels[resp.id] ?? resp.id)} responders out of ${rString(labels[total.id] ?? total.id)} at each dose ${rString(doseLabel)}, base R (glm, ${quasi ? 'quasi-binomial' : 'binomial'} family, ${link} link).`,
    `# ${levelPercent(o.level)}% ${quasi ? 'Wald intervals with the t quantile (a quasi-binomial fit has no profile)' : 'profile-likelihood intervals (Wald intervals when the profile fails)'}; the ED is the dose at a response p, with Fieller's interval. A group with a value empty or excluded is left out.`,
    '',
    `d <- data.frame(x = ${vec(dose.values)}, r = ${vec(resp.values)}, n = ${vec(total.values)})`,
    'd <- d[stats::complete.cases(d), ]',
    `level <- ${rNumber(o.level)}`,
    `probs <- c(${probs.map(rNumber).join(', ')})    # the responses whose dose is given`,
    `link <- ${rString(link)}`,
    '',
    'if (nrow(d) < 3 || any(d$r < 0 | d$r > d$n | d$n < 1 | d$r != round(d$r) | d$n != round(d$n))) stop("need at least 3 dose groups with whole numbers: the responders from 0 to the group size")',
    'if (!any(d$r > 0 & d$r < d$n)) stop("every group is all or none: the slope cannot be estimated")',
    ...(quasi ? [
      'fit <- glm(cbind(r, n - r) ~ x, family = quasibinomial(link = link), data = d)',
      'print(summary(fit))                                     # B0 and B1 with their t tests; the dispersion is estimated',
      'z <- qt(1 - (1 - level) / 2, fit$df.residual); cf <- coef(summary(fit))',
      'ci <- cbind(cf[, 1] - z * cf[, 2], cf[, 1] + z * cf[, 2]); print(ci)                       # Wald intervals with the t quantile',
      'b <- coef(fit); V <- vcov(fit); lk <- make.link(link)                                      # V is already scaled by the dispersion',
    ] : [
      'fit <- glm(cbind(r, n - r) ~ x, family = binomial(link = link), data = d)',
      'print(summary(fit))                                     # B0 and B1 with their Wald z tests',
      'ci <- tryCatch(suppressMessages(confint(fit, level = level)), error = function(e) NULL)    # profile likelihood',
      'if (is.null(ci) || anyNA(ci)) ci <- confint.default(fit, level = level)                    # Wald, when the profile fails',
      'print(ci)',
      'b <- coef(fit); V <- vcov(fit); z <- qnorm(1 - (1 - level) / 2); lk <- make.link(link)',
    ]),
    'for (p in probs) {                                      # the ED: the dose at a response p',
    '  g <- lk$linkfun(p); est <- (g - b[1]) / b[2]',
    '  grad <- c(-1 / b[2], -(g - b[1]) / b[2]^2); se <- sqrt(drop(t(grad) %*% V %*% grad))    # delta method',
    '  A <- b[2]^2 - z^2 * V[2, 2]; B <- 2 * (b[2] * (b[1] - g) - z^2 * V[1, 2]); C <- (b[1] - g)^2 - z^2 * V[1, 1]    # Fieller',
    '  disc <- B^2 - 4 * A * C',
    '  fieller <- if (A > 0 && disc >= 0) sort((-B + c(-1, 1) * sqrt(disc)) / (2 * A)) else c(NA, NA)',
    '  cat("ED", 100 * p, ": dose", est, " SE", se, " Fieller CI", fieller, " delta CI", est + c(-1, 1) * z * se, "\\n")',
    '}',
    ...(quasi ? ['cat("F test of the slope: F", (fit$null.deviance - fit$deviance) / summary(fit)$dispersion, "on 1 and", fit$df.residual, "df, P =", pf((fit$null.deviance - fit$deviance) / summary(fit)$dispersion, 1, fit$df.residual, lower.tail = FALSE), " dispersion", summary(fit)$dispersion, "\\n")']
      : ['cat("likelihood-ratio test of the slope: chi-squared", fit$null.deviance - fit$deviance, "on 1 df, P =", pchisq(fit$null.deviance - fit$deviance, 1, lower.tail = FALSE), "\\n")']),
    'pearson <- sum(residuals(fit, type = "pearson")^2)',
    'cat("residual deviance", fit$deviance, " Pearson chi-squared", pearson, " df", fit$df.residual, " dispersion", pearson / fit$df.residual, "\\n")',
    `cat("deviance explained", 1 - fit$deviance / fit$null.deviance${quasi ? '' : ', " AIC", AIC(fit)'}, "\\n")`,
    'exact <- t(sapply(seq_len(nrow(d)), function(i) c(if (d$r[i] == 0) 0 else qbeta((1 - level) / 2, d$r[i], d$n[i] - d$r[i] + 1), if (d$r[i] == d$n[i]) 1 else qbeta(1 - (1 - level) / 2, d$r[i] + 1, d$n[i] - d$r[i]))))',
    'print(cbind(dose = d$x, n = d$n, responders = d$r, rate = d$r / d$n, lower = exact[, 1], upper = exact[, 2]))    # the observed rates, exact intervals',
    '',
  ].join('\n');
}

/** The R script of Firth's logistic regression: base R only, the penalised likelihood written out (no package); it prints the numbers the server sends. */
function firthRScript(request: LogisticRequest, labels: Record<Id, string>, tableName: string, xLabel: string): string {
  const series = request.input.series;
  const { names, note } = scriptNames(series.map((s) => s.id), labels);
  const vec = (values: number[]) => `c(${values.map(rNumber).join(', ')})`;
  const probs = [0.5, ...(request.options.xAt !== undefined && request.options.xAt !== 50 ? [request.options.xAt / 100] : [])];
  return [
    `# OctavaPlot: Firth's penalised logistic regression of each series of ${rString(tableName)} on ${rString(xLabel)}, base R only.`,
    `# The likelihood with Jeffreys' penalty, l*(b) = l(b) + 0.5 log|X'WX|, is maximised by Newton steps on the modified score X'(y - p + h (0.5 - p)); ${levelPercent(request.options.level)}% profile intervals of the penalised likelihood and penalised likelihood-ratio tests. The estimates are finite when an X separates the 0s and 1s.`,
    ...note,
    '',
    'series <- list(',
    ...series.map((s, i) => `  ${rString(names[s.id])} = data.frame(x = ${vec(s.x)}, y = ${vec(s.y)})${i < series.length - 1 ? ',' : ''}`),
    ')',
    `level <- ${rNumber(request.options.level)}`,
    `probs <- ${vec(probs)}    # the probabilities whose X is given`,
    '',
    'firth_fit <- function(X, y, free = seq_len(ncol(X)), start = numeric(ncol(X))) {',
    '  b <- start',
    '  pen <- function(b) { eta <- drop(X %*% b); p <- plogis(eta); w <- p * (1 - p)',
    '    sum(y * plogis(eta, log.p = TRUE) + (1 - y) * plogis(-eta, log.p = TRUE)) + 0.5 * as.numeric(determinant(crossprod(X, X * w), logarithm = TRUE)$modulus) }',
    '  cur <- pen(b)',
    '  for (it in 1:200) {',
    '    eta <- drop(X %*% b); p <- plogis(eta); w <- p * (1 - p); info <- crossprod(X, X * w); inv <- solve(info)',
    '    h <- w * rowSums((X %*% inv) * X); score <- drop(crossprod(X, y - p + h * (0.5 - p)))',
    '    step <- numeric(ncol(X)); step[free] <- solve(info[free, free, drop = FALSE], score[free])',
    '    if (max(abs(step)) > 5) step <- step * 5 / max(abs(step))',
    '    s <- 1',
    '    repeat { cand <- b + s * step; val <- pen(cand); if (is.finite(val) && val >= cur - 1e-12) break; s <- s / 2; if (s < 1e-10) break }',
    '    if (s < 1e-10) break',
    '    b <- cand; cur <- val',
    '    if (max(abs(s * step)) < 1e-9) break',
    '  }',
    '  eta <- drop(X %*% b); p <- plogis(eta); w <- p * (1 - p)',
    '  list(b = b, pl = cur, info = crossprod(X, X * w), p = p)',
    '}',
    '',
    'for (name in names(series)) {',
    '  d <- series[[name]]',
    '  cat("\\n#", name, "\\n")',
    '  if (nrow(d) == 0 || any(d$y != 0 & d$y != 1)) { cat("no curve: every Y must be 0 or 1\\n"); next }',
    '  if (length(unique(d$y)) < 2 || length(unique(d$x)) < 2) { cat("no curve: every Y, or every X, is the same\\n"); next }',
    '  X <- cbind(1, d$x); y <- d$y',
    '  # The X is centred and scaled for the first iterations, then the coefficients are moved back.',
    '  xm <- mean(d$x); xs <- sd(d$x)',
    '  first <- firth_fit(cbind(1, (d$x - xm) / xs), y)',
    '  fit <- firth_fit(X, y, start = drop(rbind(c(1, -xm / xs), c(0, 1 / xs)) %*% first$b))',
    '  b <- fit$b; V <- solve(fit$info); se <- sqrt(diag(V)); crit <- qchisq(level, 1); z <- qnorm(1 - (1 - level) / 2)',
    '  gap <- function(j, v) { st <- b; st[j] <- v; 2 * (fit$pl - firth_fit(X, y, free = setdiff(1:2, j), start = st)$pl) }',
    '  limit <- function(j, dir) {                             # where twice the fall of the penalised likelihood equals chi-squared on 1 df',
    '    f <- function(d) gap(j, b[j] + dir * d) - crit',
    '    lo <- 0; hi <- 2 * se[j]',
    '    while (f(hi) < 0 && hi < 1e6) { lo <- hi; hi <- hi * 2 }',
    '    b[j] + dir * uniroot(f, c(lo, hi), tol = 1e-10)$root',
    '  }',
    '  ci <- t(sapply(1:2, function(j) c(limit(j, -1), limit(j, 1))))',
    '  lrs <- sapply(1:2, function(j) gap(j, 0))                # the penalised likelihood-ratio test of leaving each coefficient out',
    '  print(cbind(coef = b, se = se, `LR chi-squared` = lrs, P = pchisq(lrs, 1, lower.tail = FALSE), lower = ci[, 1], upper = ci[, 2]))',
    '  cat("odds ratio (one unit of X):", exp(b[2]), " CI", exp(ci[2, ]), "\\n")',
    '  for (p in probs) {                                      # the X at a probability, with a delta-method interval',
    '    l <- qlogis(p); est <- (l - b[1]) / b[2]; g <- c(-1 / b[2], -(l - b[1]) / b[2]^2); s <- sqrt(drop(t(g) %*% V %*% g))',
    '    cat("X at", 100 * p, "%:", est, " CI", est - z * s, est + z * s, "\\n")',
    '  }',
    '  cat("penalised log-likelihood:", fit$pl, "\\n")',
    '  cat("Tjur\'s R squared:", mean(fit$p[y == 1]) - mean(fit$p[y == 0]), "\\n")',
    '}',
    '',
  ].join('\n');
}

/** The R script of a simple logistic regression: base R only (glm), with the data in it; it prints the numbers the server sends. */
export function logisticRScript(request: LogisticRequest, labels: Record<Id, string>, tableName: string, xLabel: string): string {
  if (request.options.firth) return firthRScript(request, labels, tableName, xLabel);
  const series = request.input.series;
  const { names, note } = scriptNames(series.map((s) => s.id), labels);
  const vec = (values: number[]) => `c(${values.map(rNumber).join(', ')})`;
  const probs = [0.5, ...(request.options.xAt !== undefined && request.options.xAt !== 50 ? [request.options.xAt / 100] : [])];
  return [
    `# OctavaPlot: simple logistic regression of each series of ${rString(tableName)} on ${rString(xLabel)}, base R (glm, binomial family, logit link).`,
    `# P(Y = 1) = 1 / (1 + exp(-(B0 + B1 X))); every Y is 0 or 1. ${levelPercent(request.options.level)}% profile-likelihood intervals (Wald intervals when the profile fails). A row with the X or the Y value empty or excluded is left out; replicates are pooled.`,
    ...note,
    '',
    'series <- list(',
    ...series.map((s, i) => `  ${rString(names[s.id])} = data.frame(x = ${vec(s.x)}, y = ${vec(s.y)})${i < series.length - 1 ? ',' : ''}`),
    ')',
    `level <- ${rNumber(request.options.level)}`,
    `probs <- ${vec(probs)}    # the probabilities whose X is given`,
    '',
    'for (name in names(series)) {',
    '  d <- series[[name]]',
    '  cat("\\n#", name, "\\n")',
    '  # A series the server cannot fit is skipped here too.',
    '  if (nrow(d) == 0 || any(d$y != 0 & d$y != 1)) { cat("no curve: every Y must be 0 or 1\\n"); next }',
    '  if (length(unique(d$y)) < 2 || length(unique(d$x)) < 2) { cat("no curve: every Y, or every X, is the same\\n"); next }',
    '  if (max(d$x[d$y == 0]) <= min(d$x[d$y == 1]) || max(d$x[d$y == 1]) <= min(d$x[d$y == 0])) { cat("no curve: an X value separates the 0s from the 1s\\n"); next }',
    '  fit <- glm(y ~ x, family = binomial, data = d)',
    '  print(summary(fit))                                     # B0 and B1 with their Wald z tests',
    '  ci <- tryCatch(suppressMessages(confint(fit, level = level)), error = function(e) NULL)    # profile likelihood',
    '  if (is.null(ci) || anyNA(ci)) ci <- confint.default(fit, level = level)                    # Wald, when the profile fails',
    '  print(ci)',
    '  b <- coef(fit)',
    '  cat("odds ratio (one unit of X):", exp(b[2]), " CI", exp(ci[2, ]), "\\n")',
    '  V <- vcov(fit); z <- qnorm(1 - (1 - level) / 2)',
    '  for (p in probs) {                                      # the X at a probability, with a delta-method interval',
    '    l <- qlogis(p); est <- (l - b[1]) / b[2]; g <- c(-1 / b[2], -(l - b[1]) / b[2]^2); se <- sqrt(drop(t(g) %*% V %*% g))',
    '    cat("X at", 100 * p, "%:", est, " CI", est - z * se, est + z * se, "\\n")',
    '  }',
    '  print(anova(fit, test = "Chisq"))                       # the likelihood-ratio test of the slope',
    '  p <- fitted(fit)',
    '  cat("Tjur\'s R squared:", mean(p[d$y == 1]) - mean(p[d$y == 0]), "\\n")',
    '}',
    '',
  ].join('\n');
}

/** The R script of a multiple logistic regression (contract 59): base R (glm, binomial); it prints the numbers the server sends. */
function multipleLogisticRScript(request: MultipleRequest, names: Record<Id, string>, note: string[], tableName: string, cell: (v: number | null) => string): string {
  const variables = request.input.variables;
  const level = rNumber(request.options.level);
  const calibrationGroups = 'calibrationGroups' in request.options && typeof request.options.calibrationGroups === 'number' ? request.options.calibrationGroups : 10;
  return [
    `# OctavaPlot: multiple logistic regression of ${rString(names[request.options.dependent])} on ${request.options.predictors.map((id) => rString(names[id])).join(', ')} (${rString(tableName)}), base R (glm, binomial family, logit link).`,
    `# On the rows where every variable has a value (NA: an empty or excluded cell); the first column is 0 (no event) or 1 (an event). ${levelPercent(request.options.level)}% profile-likelihood intervals (Wald intervals when the profile fails).`,
    ...note,
    '',
    'data <- data.frame(',
    ...variables.map((v) => `  ${rString(names[v.id])} = c(${v.values.map(cell).join(', ')}),`),
    '  check.names = FALSE',
    ')',
    'd <- data[complete.cases(data), , drop = FALSE]          # the complete rows; the first column is explained by the others',
    'stopifnot(all(d[[1]] %in% c(0, 1)))',
    'fit <- glm(d[[1]] ~ ., family = binomial, data = d[-1])',
    'print(summary(fit))                                       # the coefficients with their Wald z tests',
    `ci <- tryCatch(suppressMessages(confint(fit, level = ${level})), error = function(e) NULL)    # profile likelihood`,
    `if (is.null(ci) || anyNA(ci)) ci <- confint.default(fit, level = ${level})                      # Wald, when the profile fails`,
    'print(ci)',
    'print(exp(cbind(OR = coef(fit), ci)))                     # the adjusted odds ratios with their intervals',
    'if (ncol(d) > 2) print(drop1(fit, test = "Chisq"))        # the likelihood-ratio test of leaving each predictor out',
    'cat("Likelihood-ratio test of the model: chi-squared", fit$null.deviance - fit$deviance, "on", length(coef(fit)) - 1, "df, P =", pchisq(fit$null.deviance - fit$deviance, length(coef(fit)) - 1, lower.tail = FALSE), "\\n")',
    'p <- fitted(fit)',
    'cat("Tjur\'s R squared:", mean(p[d[[1]] == 1]) - mean(p[d[[1]] == 0]), " McFadden\'s R squared:", 1 - fit$deviance / fit$null.deviance, " AIC:", fit$aic, "\\n")',
    '# The variance inflation factor of each predictor: 1 / (1 - R squared of it on the other predictors).',
    'X <- d[-1]',
    'vif <- sapply(seq_along(X), function(j) if (ncol(X) == 1) 1 else 1 / (1 - summary(lm(X[[j]] ~ ., data = X[-j]))$r.squared))',
    'names(vif) <- names(X)',
    'print(vif)',
    `# Calibration (the Hosmer-Lemeshow test): the rows cut at the quantiles of the fitted probability (at most ${calibrationGroups} groups, one for each 5 rows); needs at least 20 rows.`,
    'if (nrow(d) >= 20) {',
    `  g <- min(${calibrationGroups}, nrow(d) %/% 5); brk <- unique(quantile(p, seq(0, 1, length.out = g + 1))); grp <- cut(p, brk, include.lowest = TRUE)`,
    '  O <- tapply(d[[1]], grp, sum); E <- tapply(p, grp, sum); N <- tapply(d[[1]], grp, length); pb <- E / N',
    '  print(data.frame(n = as.vector(N), observed = as.vector(O), expected = as.vector(E), mean_predicted = as.vector(pb), observed_rate = as.vector(O / N)))',
    '  hl <- sum((O - E)^2 / (N * pb * (1 - pb)))',
    '  cat("Hosmer-Lemeshow: chi-squared", hl, "on", nlevels(grp) - 2, "df, P =", pchisq(hl, nlevels(grp) - 2, lower.tail = FALSE), "\\n")',
    '}',
    '',
  ].join('\n');
}

/** The R script of a multiple Poisson regression (contract 61): base R (glm, poisson), the exposure as an offset; it prints the numbers the server sends. */
function multiplePoissonRScript(request: MultipleRequest, names: Record<Id, string>, note: string[], tableName: string, cell: (v: number | null) => string): string {
  const variables = request.input.variables;
  const level = rNumber(request.options.level);
  const offset = request.options.offset;
  const family = request.options.family ?? 'poisson';
  const quasi = family === 'quasipoisson';
  const negbin = family === 'negbin';
  const fit = negbin ? `MASS::glm.nb(d[[1]] ~ .${offset ? ' + offset(log(expo))' : ''}, data = d[-1])` : `glm(d[[1]] ~ ., family = ${quasi ? 'quasipoisson' : 'poisson'}, data = d[-1]${offset ? ', offset = log(expo)' : ''})`;
  return [
    `# OctavaPlot: multiple ${negbin ? 'negative binomial' : quasi ? 'quasi-Poisson' : 'Poisson'} regression of ${rString(names[request.options.dependent])} on ${request.options.predictors.map((id) => rString(names[id])).join(', ')} (${rString(tableName)}), ${negbin ? 'MASS (glm.nb, log link)' : `base R (glm, ${quasi ? 'quasipoisson' : 'poisson'} family, log link)`}.`,
    `# On the rows where every variable has a value (NA: an empty or excluded cell); the first column is a count (a whole number, 0 or more).${offset ? ` ${rString(names[offset])} is the exposure: its log is the offset, so the model is of rates (every value above 0).` : ''} ${levelPercent(request.options.level)}% profile-likelihood intervals (Wald intervals when the profile fails).`,
    ...note,
    '',
    'data <- data.frame(',
    ...variables.map((v) => `  ${rString(names[v.id])} = c(${v.values.map(cell).join(', ')}),`),
    '  check.names = FALSE',
    ')',
    'd <- data[complete.cases(data), , drop = FALSE]          # the complete rows; the first column is explained by the others',
    'stopifnot(all(d[[1]] >= 0 & d[[1]] == round(d[[1]])))',
    ...(offset ? [`expo <- d[[ncol(d)]]; stopifnot(all(expo > 0)); d <- d[-ncol(d)]          # the exposure is the last column: its log is the offset`] : []),
    ...(negbin ? ['library(MASS)'] : []),
    `fit <- ${fit}`,
    'print(summary(fit))                                       # the coefficients with their Wald z tests',
    `ci <- tryCatch(suppressMessages(confint(fit, level = ${level})), error = function(e) NULL)    # profile likelihood`,
    `if (is.null(ci) || anyNA(ci)) ci <- confint.default(fit, level = ${level})                      # Wald, when the profile fails`,
    'print(ci)',
    `print(exp(cbind(RateRatio = coef(fit), ci)))                # the adjusted rate ratios with their intervals`,
    `if (ncol(d) > 2) print(drop1(fit, test = "${quasi ? 'F' : 'Chisq'}"))        # the ${quasi ? 'F' : 'likelihood-ratio'} test of leaving each predictor out`,
    ...(quasi
      ? [
        'fit0 <- update(fit, . ~ 1); disp <- sum(residuals(fit, "pearson")^2) / fit$df.residual; Fm <- (fit0$deviance - fit$deviance) / (length(coef(fit)) - 1) / disp',
        'cat("F test of the model:", Fm, "on", length(coef(fit)) - 1, "and", fit$df.residual, "df, P =", pf(Fm, length(coef(fit)) - 1, fit$df.residual, lower.tail = FALSE), "\\n")',
      ]
      : negbin
        ? [
          `fit0 <- glm.nb(d[[1]] ~ 1${offset ? ' + offset(log(expo))' : ''}, data = d[-1]); lr <- 2 * (as.numeric(logLik(fit)) - as.numeric(logLik(fit0)))`,
          'cat("Likelihood-ratio test of the model: chi-squared", lr, "on", length(coef(fit)) - 1, "df, P =", pchisq(lr, length(coef(fit)) - 1, lower.tail = FALSE), "\\n")',
          'cat("Theta:", fit$theta, "(SE", fit$SE.theta, ")  McFadden\'s R squared:", 1 - as.numeric(logLik(fit)) / as.numeric(logLik(fit0)), " AIC:", fit$aic, "\\n")',
          'cat("Goodness of fit (deviance):", fit$deviance, "on", fit$df.residual, "df, P =", pchisq(fit$deviance, fit$df.residual, lower.tail = FALSE), "\\n")',
        ]
        : [
          'cat("Likelihood-ratio test of the model: chi-squared", fit$null.deviance - fit$deviance, "on", length(coef(fit)) - 1, "df, P =", pchisq(fit$null.deviance - fit$deviance, length(coef(fit)) - 1, lower.tail = FALSE), "\\n")',
          'cat("McFadden\'s R squared:", 1 - fit$deviance / fit$null.deviance, " AIC:", fit$aic, "\\n")',
          'cat("Goodness of fit (deviance):", fit$deviance, "on", fit$df.residual, "df, P =", pchisq(fit$deviance, fit$df.residual, lower.tail = FALSE), "\\n")',
        ]),
    'cat("Dispersion (Pearson chi-squared / df):", sum(residuals(fit, "pearson")^2) / fit$df.residual, "\\n")',
    '# The test of overdispersion (Cameron and Trivedi) on the Poisson fit: the slope of ((y - mu)^2 - y) / mu on mu through the origin, one-sided t test.',
    `pfit <- glm(d[[1]] ~ ., family = poisson, data = d[-1]${offset ? ', offset = log(expo)' : ''}); mu <- fitted(pfit)`,
    'aux <- summary(lm(I(((d[[1]] - mu)^2 - d[[1]]) / mu) ~ 0 + mu))$coefficients',
    'cat("Overdispersion: alpha", aux[1, 1], "(SE", aux[1, 2], "), t =", aux[1, 3], "on", nrow(d) - 1, "df, one-sided P =", pt(aux[1, 3], nrow(d) - 1, lower.tail = FALSE), "\\n")',
    ...(negbin ? ['st <- max(0, 2 * (as.numeric(logLik(fit)) - as.numeric(logLik(pfit)))); cat("Negative binomial against Poisson: chi-squared", st, ", P =", 0.5 * pchisq(st, 1, lower.tail = FALSE), "\\n")'] : []),
    '# The variance inflation factor of each predictor: 1 / (1 - R squared of it on the other predictors).',
    'X <- d[-1]',
    'vif <- sapply(seq_along(X), function(j) if (ncol(X) == 1) 1 else 1 / (1 - summary(lm(X[[j]] ~ ., data = X[-j]))$r.squared))',
    'names(vif) <- names(X)',
    'print(vif)',
    '',
  ].join('\n');
}

/** The R script of a multiple Gamma regression (contract 63): base R (glm, Gamma, log link); it prints the numbers the server sends. */
function multipleGammaRScript(request: MultipleRequest, names: Record<Id, string>, note: string[], tableName: string, cell: (v: number | null) => string): string {
  const variables = request.input.variables;
  const level = rNumber(request.options.level);
  return [
    `# OctavaPlot: multiple Gamma regression of ${rString(names[request.options.dependent])} on ${request.options.predictors.map((id) => rString(names[id])).join(', ')} (${rString(tableName)}), base R (glm, Gamma family, log link).`,
    `# On the rows where every variable has a value (NA: an empty or excluded cell); the first column must be above 0. ${levelPercent(request.options.level)}% profile-likelihood intervals (Wald intervals when the profile fails).`,
    ...note,
    '',
    'data <- data.frame(',
    ...variables.map((v) => `  ${rString(names[v.id])} = c(${v.values.map(cell).join(', ')}),`),
    '  check.names = FALSE',
    ')',
    'd <- data[complete.cases(data), , drop = FALSE]          # the complete rows; the first column is explained by the others',
    'stopifnot(all(d[[1]] > 0))',
    'fit <- glm(d[[1]] ~ ., family = Gamma(link = "log"), data = d[-1])',
    'print(summary(fit))                                       # the coefficients with their t tests (the dispersion is estimated)',
    `ci <- tryCatch(suppressMessages(confint(fit, level = ${level})), error = function(e) NULL)    # profile likelihood`,
    `if (is.null(ci) || anyNA(ci)) ci <- confint.default(fit, level = ${level})                      # Wald, when the profile fails`,
    'print(ci)',
    'print(exp(cbind(Ratio = coef(fit), ci)))                  # the ratios of means with their intervals',
    'if (ncol(d) > 2) print(drop1(fit, test = "F"))            # the F test of leaving each predictor out',
    'fit0 <- update(fit, . ~ 1); disp <- sum(residuals(fit, "pearson")^2) / fit$df.residual; p <- length(coef(fit)) - 1',
    'Fm <- (fit0$deviance - fit$deviance) / p / disp',
    'cat("F test of the model:", Fm, "on", p, "and", fit$df.residual, "df, P =", pf(Fm, p, fit$df.residual, lower.tail = FALSE), "\\n")',
    'cat("Deviance explained:", 1 - fit$deviance / fit0$deviance, " Dispersion (Pearson chi-squared / df):", disp, " AIC:", fit$aic, "\\n")',
    '# The variance inflation factor of each predictor: 1 / (1 - R squared of it on the other predictors).',
    'X <- d[-1]',
    'vif <- sapply(seq_along(X), function(j) if (ncol(X) == 1) 1 else 1 / (1 - summary(lm(X[[j]] ~ ., data = X[-j]))$r.squared))',
    'names(vif) <- names(X)',
    'print(vif)',
    '',
  ].join('\n');
}

/** The R script of a multinomial regression (contract 64): nnet::multinom; it prints the numbers the server sends. */
function multinomialRScript(request: MultipleRequest, names: Record<Id, string>, note: string[], tableName: string, cell: (v: number | null) => string): string {
  const variables = request.input.variables;
  const reference = request.options.reference;
  return [
    `# OctavaPlot: multinomial regression of ${rString(names[request.options.dependent])} on ${request.options.predictors.map((id) => rString(names[id])).join(', ')} (${rString(tableName)}), nnet::multinom (baseline-category logit).`,
    `# On the rows where every variable has a value (NA: an empty or excluded cell); the first column holds the category (3 to 10 different values). ${reference !== undefined ? `The reference category is ${rNumber(reference)}.` : 'The reference category is the smallest value.'} Wald intervals.`,
    ...note,
    '',
    'library(nnet)',
    'data <- data.frame(',
    ...variables.map((v) => `  ${rString(names[v.id])} = c(${v.values.map(cell).join(', ')}),`),
    '  check.names = FALSE',
    ')',
    'd <- data[complete.cases(data), , drop = FALSE]          # the complete rows; the first column is explained by the others',
    'cats <- sort(unique(d[[1]])); stopifnot(length(cats) >= 3, length(cats) <= 10)',
    `ref <- ${reference !== undefined ? rNumber(reference) : 'cats[1]'}; lv <- c(ref, cats[cats != ref])`,
    'y <- factor(d[[1]], levels = lv); X <- d[-1]',
    'fit <- multinom(y ~ ., data = X, trace = FALSE, maxit = 1000, Hess = TRUE)',
    'print(summary(fit))                                       # the coefficients (one row for each category but the reference) with their standard errors',
    'print(exp(coef(fit)))                                     # the relative risk ratios',
    `est <- coef(fit); se <- summary(fit)$standard.errors; z <- qnorm((1 + ${rNumber(request.options.level)}) / 2)`,
    `print(list(lower = exp(est - z * se), upper = exp(est + z * se)))   # Wald ${levelPercent(request.options.level)}% intervals of the ratios`,
    'print(2 * pnorm(-abs(est / se)))                          # the Wald P values',
    'fit0 <- multinom(y ~ 1, data = X, trace = FALSE)',
    'cat("Likelihood-ratio test of the model: chi-squared", fit0$deviance - fit$deviance, "on", (length(lv) - 1) * ncol(X), "df, P =", pchisq(fit0$deviance - fit$deviance, (length(lv) - 1) * ncol(X), lower.tail = FALSE), "\\n")',
    'cat("McFadden\'s R squared:", 1 - fit$deviance / fit0$deviance, " AIC:", fit$AIC, "\\n")',
    '# The likelihood-ratio test of each predictor: the model refitted without it, all categories together.',
    'for (j in seq_along(X)) {',
    '  red <- if (ncol(X) == 1) fit0 else multinom(y ~ ., data = X[-j], trace = FALSE, maxit = 1000)',
    '  cat(names(X)[j], ": chi-squared", red$deviance - fit$deviance, "on", length(lv) - 1, "df, P =", pchisq(red$deviance - fit$deviance, length(lv) - 1, lower.tail = FALSE), "\\n")',
    '}',
    'pred <- predict(fit); print(table(observed = y, predicted = pred))',
    'cat("Classified correctly:", mean(pred == y), " the commonest category alone:", max(table(y)) / length(y), "\\n")',
    '',
  ].join('\n');
}

/** The R script of an ordinal regression (contract 65): MASS::polr, with Brant's test written out; it prints the numbers the server sends. */
function ordinalRScript(request: MultipleRequest, names: Record<Id, string>, note: string[], tableName: string, cell: (v: number | null) => string): string {
  const variables = request.input.variables;
  const level = rNumber(request.options.level);
  return [
    `# OctavaPlot: ordinal regression of ${rString(names[request.options.dependent])} on ${request.options.predictors.map((id) => rString(names[id])).join(', ')} (${rString(tableName)}), MASS::polr (cumulative logit, proportional odds).`,
    `# On the rows where every variable has a value (NA: an empty or excluded cell); the first column holds the category (3 to 10 different values, ordered by value). ${levelPercent(request.options.level)}% profile-likelihood intervals (Wald intervals when the profile fails).`,
    ...note,
    '',
    'library(MASS)',
    'data <- data.frame(',
    ...variables.map((v) => `  ${rString(names[v.id])} = c(${v.values.map(cell).join(', ')}),`),
    '  check.names = FALSE',
    ')',
    'd <- data[complete.cases(data), , drop = FALSE]          # the complete rows; the first column is explained by the others',
    'cats <- sort(unique(d[[1]])); stopifnot(length(cats) >= 3, length(cats) <= 10)',
    'y <- factor(d[[1]], levels = cats, ordered = TRUE); X <- d[-1]',
    'fit <- polr(y ~ ., data = X, Hess = TRUE, method = "logistic")',
    'print(summary(fit))                                       # the coefficients, then the thresholds ("1|2" is the cut between categories 1 and 2)',
    `ci <- tryCatch(suppressMessages(confint(fit, level = ${level})), error = function(e) NULL)    # profile likelihood`,
    `if (is.null(ci) || anyNA(ci)) { est <- coef(summary(fit))[seq_along(X), 1:2, drop = FALSE]; ci <- cbind(est[, 1] - qnorm((1 + ${level}) / 2) * est[, 2], est[, 1] + qnorm((1 + ${level}) / 2) * est[, 2]) }`,
    'print(ci)',
    'print(exp(cbind(OR = coef(fit), ci)))                     # the odds ratios of a higher category, with their intervals',
    'print(2 * pnorm(-abs(coef(summary(fit))[seq_along(X), "t value"])))   # the Wald P values',
    'fit0 <- polr(y ~ 1, Hess = TRUE)',
    'cat("Likelihood-ratio test of the model: chi-squared", fit0$deviance - fit$deviance, "on", length(X), "df, P =", pchisq(fit0$deviance - fit$deviance, length(X), lower.tail = FALSE), "\\n")',
    'cat("McFadden\'s R squared:", 1 - fit$deviance / fit0$deviance, " AIC:", AIC(fit), "\\n")',
    '# The likelihood-ratio test of each predictor: the model refitted without it.',
    'for (j in seq_along(X)) {',
    '  red <- if (ncol(X) == 1) fit0 else polr(y ~ ., data = X[-j], Hess = TRUE)',
    '  cat(names(X)[j], ": chi-squared", red$deviance - fit$deviance, "on 1 df, P =", pchisq(red$deviance - fit$deviance, 1, lower.tail = FALSE), "\\n")',
    '}',
    '# Brant\'s Wald test of proportional odds, from the binary logistic regressions of y above each cut (Brant 1990): their joint covariance',
    '# (X\'W_j X)^-1 X\'W_jl X (X\'W_l X)^-1 with W_j = diag(p_j (1 - p_j)) and W_jl = diag(p_l (1 - p_j)) for j < l, and the differences of neighbouring slopes.',
    'Z <- cbind(1, as.matrix(X)); q <- ncol(Z); mc <- length(cats) - 1',
    'bin <- lapply(cats[-length(cats)], function(cj) glm(as.numeric(d[[1]] > cj) ~ ., family = binomial, data = X))',
    'pis <- sapply(bin, fitted); b <- unlist(lapply(bin, coef))',
    'Ainv <- lapply(seq_len(mc), function(j) solve(crossprod(Z, Z * (pis[, j] * (1 - pis[, j])))))',
    'V <- matrix(0, mc * q, mc * q); blk <- function(j) ((j - 1) * q + 1):(j * q)',
    'for (j in seq_len(mc)) for (l in j:mc) {',
    '  Vjl <- if (j == l) Ainv[[j]] else Ainv[[j]] %*% crossprod(Z, Z * (pis[, l] * (1 - pis[, j]))) %*% Ainv[[l]]',
    '  V[blk(j), blk(l)] <- Vjl; V[blk(l), blk(j)] <- t(Vjl)',
    '}',
    'brant <- function(preds) {',
    '  D <- do.call(rbind, lapply(preds, function(t) do.call(rbind, lapply(seq_len(mc - 1), function(j) { e <- numeric(mc * q); e[(j - 1) * q + t + 1] <- 1; e[j * q + t + 1] <- -1; e }))))',
    '  st <- as.numeric(t(D %*% b) %*% solve(D %*% V %*% t(D), D %*% b)); c(chisq = st, df = nrow(D), p = pchisq(st, nrow(D), lower.tail = FALSE))',
    '}',
    'print(brant(seq_along(X)))                                # all predictors together',
    'for (t in seq_along(X)) { cat(names(X)[t], ": "); print(brant(t)) }',
    'pred <- predict(fit); print(table(observed = y, predicted = pred))',
    'cat("Classified correctly:", mean(as.character(pred) == as.character(y)), " the commonest category alone:", max(table(y)) / length(y), "\\n")',
    '',
  ].join('\n');
}

/** The R script of a Cox regression with several predictors (contract 91): survival::coxph, Efron ties; it prints the numbers the server sends. */
function coxRScript(request: MultipleRequest, names: Record<Id, string>, note: string[], tableName: string, cell: (v: number | null) => string): string {
  const variables = request.input.variables;
  const level = rNumber(request.options.level);
  const event = request.options.event;
  return [
    `# OctavaPlot: Cox regression of the time ${rString(names[request.options.dependent])} on ${request.options.predictors.map((id) => rString(names[id])).join(', ')} (${rString(tableName)}), survival::coxph, Efron ties.`,
    `# On the rows where every variable has a value (NA: an empty or excluded cell); the first column is the time, ${event ? rString(names[event]) : 'the last column'} holds 1 (the event) or 0 (censored). ${levelPercent(request.options.level)}% Wald confidence intervals.`,
    ...note,
    'library(survival)',
    '',
    'data <- data.frame(',
    ...variables.map((v) => `  ${rString(names[v.id])} = c(${v.values.map(cell).join(', ')}),`),
    '  check.names = FALSE',
    ')',
    'd <- data[complete.cases(data), , drop = FALSE]          # the complete rows; the first column is the time, the last the event',
    'stopifnot(all(d[[1]] >= 0), all(d[[ncol(d)]] %in% c(0, 1)))',
    'p <- ncol(d) - 2                                          # the predictors are the columns between',
    'dat <- data.frame(time = d[[1]], status = d[[ncol(d)]], d[, seq_len(p) + 1L, drop = FALSE], check.names = FALSE)',
    'terms <- paste0("`", names(dat)[-(1:2)], "`")',
    'rhs <- function(tt) as.formula(paste("Surv(time, status) ~", paste(tt, collapse = " + ")))',
    'fit <- coxph(rhs(terms), data = dat, ties = "efron")',
    `print(summary(fit, conf.int = ${level}))                 # B, hazard ratios, the likelihood-ratio and score tests, the concordance`,
    'cat("Wald test:", drop(coef(fit) %*% solve(vcov(fit), coef(fit))), "on", p, "df\\n")',
    'if (p > 1) for (j in seq_len(p)) { red <- coxph(rhs(terms[-j]), data = dat, ties = "efron"); cat(names(dat)[j + 2L], ": likelihood-ratio chi-squared", 2 * (fit$loglik[2] - red$loglik[2]), "on 1 df, P =", pchisq(2 * (fit$loglik[2] - red$loglik[2]), 1, lower.tail = FALSE), "\\n") }',
    'print(cox.zph(fit))                                       # the test of proportional hazards',
    'cat("AIC:", -2 * fit$loglik[2] + 2 * p, "\\n")',
    '',
  ].join('\n');
}

/** The R script of a multiple linear regression: base R (lm) and lmtest, with the variables used in it; it prints the numbers the server sends, the checks of the fit included. */
export function multipleRScript(request: MultipleRequest, labels: Record<Id, string>, tableName: string): string {
  const variables = request.input.variables;
  const { names, note } = scriptNames(variables.map((v) => v.id), labels);
  const cell = (v: number | null) => (v === null ? 'NA' : rNumber(v));
  const dependent = names[request.options.dependent];
  if (request.procedure === 'multiple_logistic') return multipleLogisticRScript(request, names, note, tableName, cell);
  if (request.procedure === 'multiple_ordinal') return ordinalRScript(request, names, note, tableName, cell);
  if (request.procedure === 'multiple_multinomial') return multinomialRScript(request, names, note, tableName, cell);
  if (request.procedure === 'multiple_gamma') return multipleGammaRScript(request, names, note, tableName, cell);
  if (request.procedure === 'multiple_poisson') return multiplePoissonRScript(request, names, note, tableName, cell);
  if (request.procedure === 'multiple_cox') return coxRScript(request, names, note, tableName, cell);
  const origin = request.options.origin === true;
  const power = request.options.power !== undefined && !origin ? request.options.power : 1;
  const fitted = power !== 1;
  const inter = 'interactions' in request.options && request.options.interactions === true && !origin;
  return [
    `# OctavaPlot: multiple linear regression of ${rString(dependent)} on ${request.options.predictors.map((id) => rString(names[id])).join(', ')} (${rString(tableName)}), base R (lm) and lmtest (the Durbin-Watson test of the checks).`,
    `# On the rows where every variable has a value (NA: an empty or excluded cell); ${levelPercent(request.options.level)}% confidence intervals.${origin ? ' Through the origin: no intercept.' : ''}`,
    ...(fitted ? [`# The first column is fitted as ${power === 0 ? 'its log' : `its power ${rNumber(power)}`} (every value must be above 0).`] : []),
    ...note,
    '',
    'data <- data.frame(',
    ...variables.map((v) => `  ${rString(names[v.id])} = c(${v.values.map(cell).join(', ')}),`),
    '  check.names = FALSE',
    ')',
    'd <- data[complete.cases(data), , drop = FALSE]          # the complete rows; the first column is explained by the others',
    ...(fitted ? [`d[[1]] <- ${power === 0 ? 'log(d[[1]])' : `d[[1]]^${rNumber(power)}`}                          # the power of the first column`] : []),
    ...(inter ? [
      '# Interactions (contract 75): each predictor centred at its mean on the complete rows, then the product of every pair as a term.',
      'for (j in 2:ncol(d)) d[[j]] <- d[[j]] - mean(d[[j]])',
      'base_names <- names(d)[-1]',
      'for (pr in combn(base_names, 2, simplify = FALSE)) d[[paste(pr, collapse = " \u00d7 ")]] <- d[[pr[1]]] * d[[pr[2]]]',
    ] : []),
    origin ? 'fit <- lm(d[[1]] ~ 0 + ., data = d[-1])                  # no intercept (through the origin)' : 'fit <- lm(d[[1]] ~ ., data = d[-1])',
    'print(summary(fit))                                       # the coefficients with their t tests, R squared, the F test of the model',
    `print(confint(fit, level = ${rNumber(request.options.level)}))`,
    '# The variance inflation factor of each predictor: 1 / (1 - R squared of it on the other predictors).',
    'X <- d[-1]',
    'vif <- sapply(seq_along(X), function(j) if (ncol(X) == 1) 1 else 1 / (1 - summary(lm(X[[j]] ~ ., data = X[-j]))$r.squared))',
    'names(vif) <- names(X)',
    'print(vif)',
    ...(origin ? [] : [
      '# Standardised coefficients (b sd(x) / sd(y)), partial correlations (t / sqrt(t^2 + df)) and semipartial correlations (t sqrt((1 - R^2) / df)).',
      'tt <- coef(summary(fit))[-1, 3]; dfr <- df.residual(fit)',
      'print(data.frame(beta = coef(fit)[-1] * sapply(X, sd) / sd(d[[1]]), partial = tt / sqrt(tt^2 + dfr), semipartial = tt * sqrt((1 - summary(fit)$r.squared) / dfr)))',
    ]),
    ...CHECKS_FUNCTION,
    ...(origin || fitted ? [] : BOXCOX_FUNCTION),
    'checks(fit, NULL, do.call(paste, X), as.matrix(X))   # the checks of the fit, in the order of the rows: residuals, influence, tests of the residuals',
    ...(origin || fitted ? [] : [`boxcox_power(fit, ${rNumber(request.options.level)})`]),
    '',
  ].join('\n');
}

/** The R script of the outliers of the columns: base R only, the same Grubbs' test or ROUT as the server, with the data in it. */
export function outliersRScript(request: OutliersRequest, labels: Record<Id, string>, tableName: string): string {
  const groups = request.input.groups;
  const { names, note } = scriptNames(groups.map((g) => g.id), labels);
  const o = request.options;
  const grubbs = o.method === 'grubbs';
  const alpha = 'alpha' in o ? o.alpha : 0.05;
  const iterate = 'iterate' in o ? o.iterate : true;
  const q = 'q' in o ? o.q : 1;
  return [
    `# OctavaPlot: outliers of the columns of ${rString(tableName)} by ${grubbs ? `Grubbs' test (alpha = ${alpha}${iterate ? ', repeated' : ''})` : `ROUT (Q = ${q}%)`}, base R.`,
    '# Empty and excluded cells were left out.',
    ...note,
    '',
    'columns <- list(',
    ...groups.map((g, i) => `  ${rString(names[g.id])} = c(${g.values.map(rNumber).join(', ')})${i < groups.length - 1 ? ',' : ''}`),
    ')',
    '',
    ...(grubbs
      ? [
          "# Grubbs' test, two-sided: G = |farthest value - mean| / SD; p = 2n P(T > t) on n - 2 df, capped at 1.",
          'grubbs_p <- function(G, n) { den <- (n - 1)^2 - n * G^2; if (den <= 0) 0 else min(1, 2 * n * pt(-sqrt(n * (n - 2) * G^2 / den), n - 2)) }',
          `alpha <- ${rNumber(alpha)}`,
          'grubbs <- function(x) {',
          '  keep <- seq_along(x); steps <- NULL',
          '  repeat {',
          '    v <- x[keep]; m <- length(v)',
          '    if (m < 3 || sd(v) == 0) break',
          '    i <- which.max(abs(v - mean(v))); G <- abs(v[i] - mean(v)) / sd(v)',
          '    tc <- qt(alpha / (2 * m), m - 2)',
          '    step <- data.frame(n = m, value = v[i], G = G, critical = (m - 1) / sqrt(m) * sqrt(tc^2 / (m - 2 + tc^2)), p = grubbs_p(G, m))',
          '    step$outlier <- step$p < alpha',
          '    steps <- rbind(steps, step)',
          `    if (!step$outlier) break`,
          '    keep <- keep[-i]',
          ...(iterate ? [] : ['    break']),
          '  }',
          '  list(steps = steps, kept = x[keep])',
          '}',
          'for (name in names(columns)) {',
          '  res <- grubbs(columns[[name]])',
          '  cat("\\n#", name, "\\n"); print(res$steps, row.names = FALSE)',
          '  print(c(n.kept = length(res$kept), mean.kept = mean(res$kept), sd.kept = sd(res$kept)))',
          '}',
        ]
      : [
          '# ROUT for a column: the robust centre (iteratively reweighted least squares with Lorentzian weights, from the median), then the',
          '# values farthest from it, from the int(0.7 n)th on, tested with the false discovery rate Q (Benjamini-Hochberg step-up).',
          `Q <- ${rNumber(q / 100)}`,
          'rout <- function(x) {',
          '  n <- length(x)',
          '  rsdr <- function(mu) quantile(abs(x - mu), 0.6827, names = FALSE) * n / (n - 1)',
          '  mu <- median(x)',
          '  for (it in 1:200) {',
          '    s <- rsdr(mu); if (!is.finite(s) || s <= 0) break',
          '    w <- 1 / (1 + ((x - mu) / s)^2); nu <- sum(w * x) / sum(w)',
          '    done <- abs(nu - mu) <= 1e-12 * max(1, abs(mu)); mu <- nu',
          '    if (done) break',
          '  }',
          '  s <- rsdr(mu); r <- abs(x - mu); o <- order(r); out <- integer()',
          '  p <- 2 * pt(-r / s, n - 1)',
          '  for (i in max(1, (7 * n) %/% 10):n) if (p[o[i]] < Q * (n - (i - 1)) / n) { out <- o[i:n]; break }',
          '  list(centre = mu, rsdr = s, outliers = x[sort(out)], kept = x[setdiff(seq_len(n), out)])',
          '}',
          'for (name in names(columns)) {',
          '  x <- columns[[name]]',
          '  if (length(x) < 3 || sd(x) == 0) next',
          '  res <- rout(x)',
          '  cat("\\n#", name, "\\n"); print(c(centre = res$centre, RSDR = res$rsdr))',
          '  cat("outliers:", if (length(res$outliers)) res$outliers else "none", "\\n")',
          '  print(c(n.kept = length(res$kept), mean.kept = mean(res$kept), sd.kept = sd(res$kept)))',
          '}',
        ]),
    '',
  ].join('\n');
}

/** The R script of the area under the curve: base R only, with the data in it; it prints the numbers the server sends. */
export function aucRScript(request: AucRequest, labels: Record<Id, string>, tableName: string, xLabel: string): string {
  const series = request.input.series;
  const { names, note } = scriptNames(series.map((s) => s.id), labels);
  const vec = (values: number[]) => `c(${values.map(rNumber).join(', ')})`;
  return [
    `# OctavaPlot: area under the curve of each series of ${rString(tableName)} (X: ${rString(xLabel)}), base R: the trapezoidal rule on the mean Y at each X, from the baseline Y = ${rNumber(request.options.baseline)}.`,
    '# A row with the X or the Y value empty or excluded is left out; the values at one X (replicates, or rows with the same X) are averaged.',
    ...note,
    '',
    'series <- list(',
    ...series.map((s, i) => `  ${rString(names[s.id])} = data.frame(x = ${vec(s.x)}, y = ${vec(s.y)})${i < series.length - 1 ? ',' : ''}`),
    ')',
    `baseline <- ${rNumber(request.options.baseline)}`,
    `level <- ${rNumber(request.options.level)}`,
    '',
    'for (name in names(series)) {',
    '  d <- series[[name]]',
    '  cat("\\n#", name, "\\n")',
    '  xs <- sort(unique(d$x))',
    '  if (length(xs) < 2) { cat("no area: fewer than 2 different X values\\n"); next }',
    '  at <- match(d$x, xs); k <- tabulate(at, length(xs))',
    '  m <- as.vector(tapply(d$y, at, mean)); v <- as.vector(tapply(d$y, at, function(y) if (length(y) > 1) var(y) else NA))',
    '  h <- m - baseline; dx <- diff(xs)',
    '  w <- c(dx, 0) / 2 + c(0, dx) / 2                        # the weight of each mean in the trapezoidal rule',
    '  area <- sum(w * h)',
    '  above <- 0; below <- 0                                  # a segment that crosses the baseline is split where it crosses',
    '  for (i in seq_along(dx)) {',
    '    a <- h[i]; b <- h[i + 1]',
    '    if (a >= 0 && b >= 0) above <- above + dx[i] * (a + b) / 2',
    '    else if (a <= 0 && b <= 0) below <- below + dx[i] * (a + b) / 2',
    '    else { s <- a / (a - b); one <- dx[i] * s * a / 2; two <- dx[i] * (1 - s) * b / 2',
    '           if (a > 0) { above <- above + one; below <- below + two } else { below <- below + one; above <- above + two } }',
    '  }',
    '  print(data.frame(x = xs, n = k, mean = m, weight = w), row.names = FALSE)',
    '  cat("net area:", area, " above the baseline:", above, " below:", below, "\\n")',
    '  if (all(k >= 2)) {                                      # the standard error from those of the means; Satterthwaite\'s degrees of freedom',
    '    parts <- w^2 * v / k; se <- sqrt(sum(parts)); df <- sum(parts)^2 / sum(parts^2 / (k - 1))',
    '    cat("SE:", se, " df:", df, " CI:", area + c(-1, 1) * qt(1 - (1 - level) / 2, df) * se, "\\n")',
    '  }',
    '}',
    '',
  ].join('\n');
}

/** The R script of a ROC curve: base R only, with the data in it; the AUC from the pairs, DeLong's standard error, and the measures at the best cutoff by Youden's J and at the cutoff asked for. */
export function rocRScript(request: RocRequest, labels: Record<Id, string>, tableName: string, xLabel: string): string {
  const series = request.input.series;
  const { names, note } = scriptNames(series.map((s) => s.id), labels);
  const vec = (values: number[]) => `c(${values.map(rNumber).join(', ')})`;
  const { direction, cutoff } = request.options;
  const pauc = 'partialAuc' in request.options ? request.options.partialAuc : undefined;
  return [
    `# OctavaPlot: ROC curve of each series of ${rString(tableName)} (score: ${rString(xLabel)}), base R: the area from the pairs of an event and a non-event (ties count half), DeLong's standard error, Youden's best cutoff.`,
    `# A ${direction} score goes with the event (Y = 1). A row with the score or the Y value empty or excluded is left out.`,
    ...note,
    '',
    'series <- list(',
    ...series.map((s, i) => `  ${rString(names[s.id])} = data.frame(x = ${vec(s.x)}, y = ${vec(s.y)})${i < series.length - 1 ? ',' : ''}`),
    ')',
    `level <- ${rNumber(request.options.level)}`,
    `direction <- ${rString(direction)}`,
    `cutoff <- ${cutoff === undefined ? 'NULL' : rNumber(cutoff)}                       # a score at or beyond the cutoff, in the direction, is called positive`,
    ...(pauc ? [`partial <- c(${rNumber(pauc.from)}, ${rNumber(pauc.to)})              # a range of the false positive rate (1 - specificity): the partial AUC and its bootstrap intervals (contract 77)`] : []),
    '',
    ...(pauc ? [
      'roc_pts <- function(s, y) {                              # one point for each distinct score, from (0, 0) to (1, 1)',
      '  o <- order(-s); last <- c(which(diff(s[o]) != 0), length(s))',
      '  list(fpr = c(0, cumsum(y[o] == 0)[last] / sum(y == 0)), tpr = c(0, cumsum(y[o] == 1)[last] / sum(y == 1)))',
      '}',
      'partial_auc <- function(s, y, a, b) {                    # the area under the polyline between two false positive rates, and the standardised value of McClish (1989)',
      '  p <- roc_pts(s, y); area <- 0',
      '  for (i in seq_len(length(p$fpr) - 1)) {',
      '    x1 <- p$fpr[i]; x2 <- p$fpr[i + 1]; lo <- max(x1, a); hi <- min(x2, b)',
      '    if (x2 > x1 && lo < hi) { f <- function(x) p$tpr[i] + (p$tpr[i + 1] - p$tpr[i]) * (x - x1) / (x2 - x1); area <- area + (hi - lo) * (f(lo) + f(hi)) / 2 }',
      '  }',
      '  mn <- (b - a) * (a + b) / 2',
      '  c(area = area, standardised = 0.5 * (1 + (area - mn) / ((b - a) - mn)))',
      '}',
      '',
    ] : []),
    'measures <- function(s, y, t) {                          # s: the score turned so that higher goes with the event; t: the cutoff in the same turn',
    '  call <- s >= t',
    '  tp <- sum(call & y == 1); fp <- sum(call & y == 0); tn <- sum(!call & y == 0); fn <- sum(!call & y == 1)',
    '  ci <- function(x, n) if (n > 0) c(x / n, binom.test(x, n, conf.level = level)$conf.int) else rep(NA, 3)',
    '  r <- rbind(sensitivity = ci(tp, tp + fn), specificity = ci(tn, tn + fp), PPV = ci(tp, tp + fp), NPV = ci(tn, tn + fn), accuracy = ci(tp + tn, length(y)))',
    '  colnames(r) <- c("value", "lower", "upper"); print(r)',
    '  sens <- tp / (tp + fn); spec <- tn / (tn + fp)',
    '  cat("tp", tp, "fp", fp, "tn", tn, "fn", fn, " LR+:", sens / (1 - spec), " LR-:", (1 - sens) / spec, " Youden J:", sens + spec - 1, "\\n")',
    '}',
    '',
    'for (name in names(series)) {',
    '  d <- series[[name]]',
    '  cat("\\n#", name, "\\n")',
    '  if (!all(d$y %in% c(0, 1)) || sum(d$y == 1) < 1 || sum(d$y == 0) < 1) { cat("no ROC curve: every Y must be 0 or 1, with at least one of each\\n"); next }',
    '  s <- if (direction == "lower") -d$x else d$x',
    '  pos <- s[d$y == 1]; neg <- s[d$y == 0]; m <- length(pos); n0 <- length(neg)',
    '  v10 <- sapply(pos, function(p) mean((neg < p) + 0.5 * (neg == p)))   # the placement value of each event among the non-events',
    '  v01 <- sapply(neg, function(q) mean((pos > q) + 0.5 * (pos == q)))   # and of each non-event among the events',
    '  auc <- mean(v10)',
    '  cat("AUC:", auc, " Mann-Whitney U:", auc * m * n0, " events:", m, " non-events:", n0, "\\n")',
    '  if (m >= 2 && n0 >= 2) {',
    '    se <- sqrt(var(v10) / m + var(v01) / n0); z <- (auc - 0.5) / se',
    '    cat("DeLong SE:", se, " CI:", pmax(0, pmin(1, auc + c(-1, 1) * qnorm(1 - (1 - level) / 2) * se)), " z:", z, " P (AUC = 0.5):", 2 * pnorm(-abs(z)), "\\n")',
    '  }',
    '  cuts <- sort(unique(s), decreasing = TRUE)',
    '  J <- sapply(cuts, function(t) mean(s[d$y == 1] >= t) + mean(s[d$y == 0] < t) - 1)',
    '  best <- cuts[which.max(J)]                              # the first (stricter) of equal ones',
    '  cat("\\nBest cutoff by Youden\'s J:", if (direction == "lower") -best else best, "\\n"); measures(s, d$y, best)',
    '  if (!is.null(cutoff)) { cat("\\nAt the cutoff", cutoff, "\\n"); measures(s, d$y, if (direction == "lower") -cutoff else cutoff) }',
    ...(pauc ? [
      '  pa <- partial_auc(s, d$y, partial[1], partial[2])',
      '  set.seed(20261222L); pi1 <- which(d$y == 1); pi0 <- which(d$y == 0)',
      '  bt <- replicate(2000, { k <- c(pi1[sample.int(length(pi1), length(pi1), replace = TRUE)], pi0[sample.int(length(pi0), length(pi0), replace = TRUE)]); partial_auc(s[k], d$y[k], partial[1], partial[2]) })',
      '  pq <- c((1 - level) / 2, 1 - (1 - level) / 2)',
      '  cat("\\nPartial AUC:", pa[["area"]], " bootstrap CI:", quantile(bt[1, ], pq), " standardised:", pa[["standardised"]], " bootstrap CI:", quantile(bt[2, ], pq), "\\n")',
    ] : []),
    '}',
    '',
  ].join('\n');
}

/** The R script of a Bland-Altman analysis: base R only, with the data in it; it prints the numbers the server sends. */
export function blandRScript(request: BlandRequest, labels: Record<Id, string>, tableName: string, xLabel: string): string {
  const series = request.input.series;
  const delta = 'deming' in request.options && typeof request.options.deming === 'number' ? request.options.deming : null;
  const pb = 'passingBablok' in request.options && request.options.passingBablok === true;
  const lines = delta !== null || pb;
  const regLimits = 'regressionLimits' in request.options && request.options.regressionLimits === true;
  const boot = 'bootstrap' in request.options && typeof request.options.bootstrap === 'number' && lines ? request.options.bootstrap : null;
  const { names, note } = scriptNames(series.map((s) => s.id), labels);
  const vec = (values: number[]) => `c(${values.map(rNumber).join(', ')})`;
  return [
    `# OctavaPlot: Bland-Altman agreement of each series of ${rString(tableName)} (B) against ${rString(xLabel)} (A), base R: the bias, the 95% limits of agreement with their intervals, the proportional bias.`,
    `# The scale is "${request.options.scale}": ${request.options.scale === 'ratio' ? 'the differences of the logarithms, given back as ratios B / A' : 'B - A'}. A row with a value empty or excluded is left out.`,
    ...note,
    '',
    'series <- list(',
    ...series.map((s, i) => `  ${rString(names[s.id])} = data.frame(a = ${vec(s.x)}, b = ${vec(s.y)})${i < series.length - 1 ? ',' : ''}`),
    ')',
    `level <- ${rNumber(request.options.level)}`,
    `ratio <- ${request.options.scale === 'ratio' ? 'TRUE' : 'FALSE'}`,
    ...(delta !== null ? [
      `delta <- ${rNumber(delta)}                                  # the error ratio: variance of the error of B / variance of the error of A`,
      'deming_fit <- function(a, b) {',
      '  sxx <- var(a); syy <- var(b); sxy <- cov(a, b); d <- syy - delta * sxx',
      '  s <- (d + sqrt(d^2 + 4 * delta * sxy^2)) / (2 * sxy)',
      '  c(intercept = mean(b) - s * mean(a), slope = s)',
      '}',
    ] : []),
    ...(boot !== null ? [
      `B <- ${boot}                                              # resamples of the bootstrap of the lines (percentile intervals, the pairs of points resampled, a fixed seed)`,
      'boot_line <- function(a, b, fit) {',
      '  set.seed(20261222L); n <- length(a)',
      '  est <- sapply(seq_len(B), function(i) { k <- sample.int(n, n, replace = TRUE); fit(a[k], b[k]) })',
      '  est <- est[, colSums(is.na(est)) == 0, drop = FALSE]',
      '  p <- c((1 - level) / 2, 1 - (1 - level) / 2)',
      '  cat("  bootstrap,", ncol(est), "of", B, "resamples: slope", quantile(est[2, ], p, type = 7), " intercept", quantile(est[1, ], p, type = 7), "\\n")',
      '}',
    ] : []),
    ...(boot !== null && pb ? [
      'pb_fit <- function(a, b) {',
      '  n <- length(a); ij <- which(upper.tri(matrix(0, n, n)), arr.ind = TRUE)',
      '  dx <- a[ij[, 2]] - a[ij[, 1]]; dy <- b[ij[, 2]] - b[ij[, 1]]',
      '  s <- dy[dx != 0] / dx[dx != 0]; s <- sort(s[s != -1]); N <- length(s)',
      '  if (n < 3 || N < 1) return(c(NA_real_, NA_real_))',
      '  K <- sum(s < -1)',
      '  slope <- if (N %% 2 == 1) s[(N + 1) / 2 + K] else mean(s[N / 2 + K + 0:1])',
      '  if (!is.finite(slope)) return(c(NA_real_, NA_real_))',
      '  c(median(b - slope * a), slope)',
      '}',
    ] : []),
    ...(lines ? [
      'comparison <- function(a, b) {',
      '  n <- length(a)',
      ...(delta !== null ? [
        '  est <- deming_fit(a, b)                                 # Deming regression, standard errors by the leave-one-out jackknife',
        '  loo <- t(sapply(seq_len(n), function(i) deming_fit(a[-i], b[-i])))',
        '  se <- sqrt((n - 1) / n * colSums(sweep(loo, 2, colMeans(loo))^2)); tq <- qt(1 - (1 - level) / 2, n - 2)',
        '  cat("Deming regression, error ratio", delta, "\\n"); print(cbind(estimate = est, se = se, lower = est - tq * se, upper = est + tq * se))',
        ...(boot !== null ? ['  boot_line(a, b, deming_fit)'] : []),
      ] : []),
      ...(pb ? [
        '  ij <- which(upper.tri(matrix(0, n, n)), arr.ind = TRUE)  # Passing-Bablok: the median of the slopes of all pairs of points',
        '  dx <- a[ij[, 2]] - a[ij[, 1]]; dy <- b[ij[, 2]] - b[ij[, 1]]',
        '  s <- dy[dx != 0] / dx[dx != 0]; s <- sort(s[s != -1]); N <- length(s); K <- sum(s < -1)',
        '  slope <- if (N %% 2 == 1) s[(N + 1) / 2 + K] else mean(s[N / 2 + K + 0:1])',
        '  C <- qnorm(1 - (1 - level) / 2) * sqrt(n * (n - 1) * (2 * n + 5) / 18); m1 <- round((N - C) / 2); m2 <- N - m1 + 1',
        '  lo <- s[m1 + K]; hi <- s[m2 + K]',
        '  cat("Passing-Bablok regression: slope", slope, " CI:", lo, hi, " intercept", median(b - slope * a), " CI:", median(b - hi * a), median(b - lo * a), "\\n")',
        '  res <- b - median(b - slope * a) - slope * a; up <- sum(res > 0); dn <- sum(res < 0)   # Cusum statistic of linearity (no P value)',
        '  if (up > 0 && dn > 0) {',
        '    sc <- ifelse(res > 0, sqrt(dn / up), ifelse(res < 0, -sqrt(up / dn), 0))',
        '    along <- (b + a / slope - median(b - slope * a)) / sqrt(1 + 1 / slope^2)',
        '    mx <- max(abs(cumsum(sc[order(along)]))); cat("Cusum: above", up, "below", dn, "largest cumulative sum", mx, "H", mx / sqrt(up + dn), "\\n")',
        '  }',
        ...(boot !== null ? ['  boot_line(a, b, pb_fit)'] : []),
      ] : []),
      '}',
    ] : []),
    '',
    'for (name in names(series)) {',
    '  d0 <- series[[name]]; n <- nrow(d0)',
    '  cat("\\n#", name, "\\n")',
    '  if (n < 3) { cat("no analysis: 3 or more pairs are needed\\n"); next }',
    `  if (ratio && any(d0$a <= 0 | d0$b <= 0)) { cat("no analysis: a ratio needs every value above 0\\n"); ${lines ? 'comparison(d0$a, d0$b); ' : ''}next }`,
    '  d <- if (ratio) log(d0$b) - log(d0$a) else d0$b - d0$a',
    '  m <- if (ratio) (log(d0$a) + log(d0$b)) / 2 else (d0$a + d0$b) / 2',
    '  back <- function(v) if (ratio) exp(v) else v',
    '  tq <- qt(1 - (1 - level) / 2, n - 1); k <- qnorm(0.975)',
    '  bias <- mean(d); s <- sd(d); se <- s / sqrt(n); sel <- s * sqrt(1 / n + k^2 / (2 * (n - 1)))   # SE of a limit: Bland and Altman (1999)',
    '  cat("bias:", back(bias), " CI:", back(bias + c(-1, 1) * tq * se), " SD:", s, " t:", bias / se, " df:", n - 1, " P:", 2 * pt(-abs(bias / se), n - 1), "\\n")',
    '  cat("lower limit:", back(bias - k * s), " CI:", back(bias - k * s + c(-1, 1) * tq * sel), "\\n")',
    '  cat("upper limit:", back(bias + k * s), " CI:", back(bias + k * s + c(-1, 1) * tq * sel), "\\n")',
    '  fit <- lm(d ~ m)                                        # a proportional bias: the difference grows with the size',
    '  print(summary(fit)$coefficients); print(confint(fit, level = level))',
    '  if (n <= 5000 && s > 0) print(shapiro.test(d))',
    ...(regLimits ? [
      '  if (n >= 4 && var(m) > 0) {                             # limits from a regression on the mean (Bland and Altman 1999, contract 76)',
      '    sp <- lm(abs(resid(fit)) ~ m); kk <- qnorm(0.975) * sqrt(pi / 2)',
      '    for (mm in c(min(m), (min(m) + max(m)) / 2, max(m))) { bl <- coef(fit)[[1]] + coef(fit)[[2]] * mm; sdm <- coef(sp)[[1]] + coef(sp)[[2]] * mm',
      '      cat("at mean", back(mm), ": bias", back(bl), " limits", back(bl - kk * sdm), "to", back(bl + kk * sdm), "\\n") }',
      '  }',
    ] : []),
    ...(lines ? ['  comparison(d0$a, d0$b)'] : []),
    '}',
    '',
  ].join('\n');
}
