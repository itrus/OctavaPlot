import type { Id } from '../types';
import { PROCEDURE_INFO, SIDES_INFO, type OneSampleRequest } from './oneSample';
import { twoGroupHeading, type TwoGroupRequest } from './twoGroup';

/** A text as an R string literal. */
const rString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
/** A number as R reads it back exactly: JavaScript's shortest form is valid R. */
const rNumber = (v: number) => String(v);

/**
 * The R script that does what the server does for this request, with rstatix and the data in it: it runs in an R with
 * rstatix installed and prints the same numbers. The column names are the names in the table (they are not sent to the
 * server).
 */
export function oneSampleRScript(request: OneSampleRequest, labels: Record<Id, string>, tableName: string): string {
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
    'library(rstatix)',
    '',
    'data <- data.frame(',
    `  column = c(${groups.map((g) => `rep(${rString(labels[g.id] ?? g.id)}, ${g.values.length})`).join(', ')}),`,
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
    ...(options.normality
      ? [
          '# Shapiro-Wilk test of normality of each column (3 to 5000 values), and of the logarithms of its values (lognormality; all values above 0), for information only: it did not choose the test.',
          'for (name in levels(data$column)) {',
          '  x <- data$value[data$column == name]',
          '  if (length(x) >= 3 && length(x) <= 5000) { cat("\n#", name, "\n"); print(shapiro.test(x)) }',
          '  if (all(x > 0) && length(x) >= 3 && length(x) <= 5000) { cat("\n#", name, ", logarithms\n"); print(shapiro.test(log(x))) }',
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
  const { procedure, options } = request;
  const t = procedure === 'two_sample_t';
  const paired = options.paired;
  const alternative = rString(SIDES_INFO[options.sides].r);
  const pct = Math.round(options.level * 1000) / 10;
  const name = (id: string) => labels[id] ?? id;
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
    `# OctavaPlot: ${twoGroupHeading({ procedure, paired, variances: options.variances })} of the columns of ${rString(tableName)}, with rstatix.`,
    `# ${paired ? 'Paired' : 'Independent'} groups; ${options.sides === 'two' ? 'two-sided' : `one-sided (${options.sides}): the first group against the second`}; ${pct}% confidence; ${options.adjust === 'holm' ? "p-values adjusted by Holm's method over the comparisons" : 'p-values not adjusted'}.`,
    `# ${paired ? 'A pair with an empty or excluded value is left out whole.' : 'Empty and excluded cells are left out.'}`,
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
    ...(options.adjust === 'holm' ? ["tests <- adjust_pvalue(tests, method = \"holm\")  # Holm's adjustment over the comparisons"] : []),
    'print(tests)',
    '',
    ...(options.normality
      ? [
          `# Shapiro-Wilk test of normality of ${paired ? 'the differences of each comparison' : 'each group (and of the logarithms of its values when all are above 0)'}, for information (3 to 5000 values).`,
          'for (name in names(comparisons)) {',
          '  cmp <- comparisons[[name]]',
          ...(paired
            ? ['  x <- cmp$a - cmp$b', '  if (length(x) >= 3 && length(x) <= 5000) { cat("\n#", name, ", differences\n"); print(shapiro.test(x)) }']
            : [
                '  for (w in c("a", "b")) {',
                '    x <- cmp[[w]]',
                '    if (length(x) >= 3 && length(x) <= 5000) { cat("\n#", name, ", group", w, "\n"); print(shapiro.test(x)) }',
                '    if (all(x > 0) && length(x) >= 3 && length(x) <= 5000) { cat("\n#", name, ", group", w, ", logarithms\n"); print(shapiro.test(log(x))) }',
                '  }',
              ]),
          '}',
        ]
      : []),
    '',
  ];
  return lines.join('\n');
}
