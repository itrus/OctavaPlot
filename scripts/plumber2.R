# OctavaPlot statistics API (plumber2). The same file runs on Windows (development) and on the VPS.
#
# Windows, from the repository root (Rscript is in C:\Program Files\R\R-<version>\bin unless that folder is on PATH):
#   Rscript -e "plumber2::api('scripts/plumber2.R') |> plumber2::api_run(host = '127.0.0.1', port = 51000)"
# VPS: the systemd unit octava-stats.service runs the same call in /opt/octava-stats (see the plan, section 14).
#
# R listens on 127.0.0.1:51000 only. The browser calls /api/stats/<route> on its own origin; Vite (development) and
# Caddy (VPS) forward everything under /api/stats/ with that prefix removed, so this file alone decides what is served.

# ---- The machine, read once when the API starts: the system, the CPU, its cores and threads and the total memory do not
# change while it runs. Base R only: /proc on Linux (the VPS); the registry and one PowerShell call (under a second) on
# Windows (development). A part that cannot be read is NA and is left out of the answer.
on_windows <- .Platform$OS.type == "windows"

read_or_na <- function(expr) tryCatch(suppressWarnings(expr), error = function(e) NA)

# A field of /proc/meminfo, in bytes (the file gives kB). Linux only.
meminfo_bytes <- function(field) {
  line <- grep(paste0("^", field, ":"), readLines("/proc/meminfo", warn = FALSE), value = TRUE)[1]
  as.numeric(sub("^[^:]*:[[:space:]]*([0-9]+).*$", "\\1", line)) * 1024
}

machine_facts <- local({
  cpuinfo <- if (on_windows) character() else read_or_na(readLines("/proc/cpuinfo", warn = FALSE))
  field <- function(name) trimws(sub("^[^:]*:", "", grep(paste0("^", name, "[[:space:]]*:"), cpuinfo, value = TRUE)))
  list(
    os = utils::osVersion,
    cpu = read_or_na(trimws(if (on_windows) {
      utils::readRegistry(r"(HARDWARE\DESCRIPTION\System\CentralProcessor\0)", "HLM")$ProcessorNameString
    } else {
      field("model name")[1]
    })),
    # detectCores(logical = FALSE) counts physical cores on Windows and macOS only; on Linux they are the distinct
    # (physical id, core id) pairs of /proc/cpuinfo, when it lists them.
    cores = read_or_na(if (on_windows || Sys.info()[["sysname"]] == "Darwin") {
      parallel::detectCores(logical = FALSE)
    } else if (length(field("core id")) > 0) {
      length(unique(paste(field("physical id"), field("core id"))))
    } else {
      NA
    }),
    threads = read_or_na(parallel::detectCores(logical = TRUE)),
    memory = read_or_na(if (on_windows) {
      kib <- system2("powershell", c("-NoProfile", "-Command", shQuote("(Get-CimInstance Win32_OperatingSystem).TotalVisibleMemorySize")), stdout = TRUE, timeout = 10)
      as.numeric(kib[1]) * 1024
    } else {
      meminfo_bytes("MemTotal")
    })
  )
})

# The parts of a list that are one value, not NA and not empty.
present <- function(x) Filter(function(v) length(v) == 1L && !is.na(v) && !identical(v, ""), x)

# ---- The benchmark of Info -> Benchmark: three workloads that take well under a second in all on a laptop. The
# cross-product (linear algebra, the BLAS) and the sort come from R Benchmark 2.5 (Simon Urbanek and Philippe Grosjean,
# 2008; GPL-2 or later); the bootstrap stands for R's own speed in loops and random numbers, which bootstrap and
# permutation tests need. Each is run once to warm up (R compiles a function on its first calls), then BENCH_RUNS times
# (data made before the clock starts, a garbage collection before each run); the answer has the mean and its standard
# error in ms, and GFLOP/s for the cross-product. The random numbers come from a fixed seed,
# and R's own random state is put back afterwards. There is no limit on how often it is asked (none yet, like /v1/run).
BENCH_RUNS <- 3L

run_benchmark <- function() {
  seed <- get0(".Random.seed", envir = globalenv(), inherits = FALSE)
  on.exit(if (is.null(seed)) {
    if (exists(".Random.seed", envir = globalenv(), inherits = FALSE)) rm(".Random.seed", envir = globalenv())
  } else {
    assign(".Random.seed", seed, envir = globalenv())
  })
  set.seed(2008)
  step <- function(id, label, setup, work, flops = NA_real_) {
    work(setup())
    ms <- vapply(seq_len(BENCH_RUNS), function(i) {
      invisible(gc())
      state <- setup()
      t0 <- Sys.time()
      work(state)
      as.numeric(difftime(Sys.time(), t0, units = "secs")) * 1000
    }, numeric(1))
    m <- mean(ms)
    present(list(id = id, label = label, mean = m, se = sd(ms) / sqrt(length(ms)), n = length(ms),
                 gflops = if (is.na(flops) || m <= 0) NA_real_ else flops / (m / 1000) / 1e9))
  }
  # The multiplication sign, made from its code point so that this file stays ASCII (R may run in a C locale).
  x <- intToUtf8(215L)
  list(
    # crossprod(a) is a symmetric rank-k update (BLAS dsyrk): n^3 floating-point operations.
    step("crossprod", sprintf("Cross-product of a 500 %s 500 matrix", x),
         function() matrix(rnorm(500 * 500), 500), function(a) crossprod(a), flops = 500^3),
    step("sort", "Sort of 500,000 random numbers", function() rnorm(5e5), function(a) sort(a, method = "quick")),
    # 2,000 resamples, a usual number for a bootstrap confidence interval, of 100 values, the size of a large lab data set.
    step("bootstrap", "Bootstrap of a mean: 2,000 resamples of 100 values", function() rnorm(100), function(v) {
      vapply(seq_len(2000L), function(i) mean(sample(v, replace = TRUE)), numeric(1))
    })
  )
}

# ==== Statistical tests: POST /v1/run ====================================================================================
# The browser sends a procedure name, its options and the numbers of each group (by ID; the names stay in the browser).
# No R code travels: each procedure is a fixed function here. The reply has the numbers R calculated, R's own printed
# output, R's warnings, and the provenance (versions of R and of the packages used). Numbers are JSON numbers at full
# precision; a value that is missing, not a number or infinite is an object {"special": "NA" | "NaN" | "Inf" | "-Inf",
# "reason": "..."}, never null. Protocol 1: see docs/FILE_FORMAT.md (statistical tests) for the request and the reply.
PROTOCOL <- 1L
# What each procedure calculates (its estimate, interval, effect size and adjustment); raised when that changes.
# 2 (28 Nov 2026): the tests run through rstatix; Cohen's d has no interval; ties are not rounded (rstatix's default).
# 3 (28 Nov 2026): Shapiro-Wilk of the values and of their logarithms (lognormality) only when options.normality is true.
# 6 (29 Nov 2026): tests of three or more groups: one-way ANOVA (classic or Welch) and Kruskal-Wallis, with Tukey HSD,
# Games-Howell, pairwise t tests (pooled SD) or Dunn's test as the post-test.
# 7 (29 Nov 2026): Shapiro-Wilk of the logarithms (lognormality) is its own option, options.lognormality (false when absent),
# apart from options.normality.
# 8 (29 Nov 2026): correlation of x with each of several y series (Pearson, Spearman, Kendall).
# 9 (29 Nov 2026): correlation of every variable with every other (input.design "matrix": one result for each pair, on the
# rows where both values are present).
# 10 (29 Nov 2026): a correlation with no result has unavailableCode: too_few_pairs, constant_x, constant_y or error.
# 11 (29 Nov 2026): the p-value of a two-sample Wilcoxon test with ties is exact (conditional on the ranks) under 50 values in each
# group, as R 4.6 calculates it, and says so; SD, SEM, intervals, CV, skewness and kurtosis of values of any magnitude (not 0 for
# 1e-200, not Inf for 1e200, not "all equal" for five distinct small values).
# 18 (29 Nov 2026): linear regression of y on x for each series (procedure lm: stats::lm, its coefficients, analysis of variance table and
# the fitted line with its confidence and prediction bands on a grid of x), replacing the fits made in the browser.
# 17 (29 Nov 2026): tests of three or more groups may come in several families (input.families: one family of groups for each category of a
# grouped table); the reply has one result for each family, with the id of the family. input.groups is one family with the id "groups".
# 16 (29 Nov 2026): McNemar's test also takes the counts of the four kinds of pair (input.design "pairs": both, firstOnly, secondOnly,
# neither), as a 2 x 2 table of pair counts; the reply is the same as for subject-level values.
# 15 (29 Nov 2026): matched binary outcomes, one value 0 or 1 per subject and condition (input.design "matched"): McNemar's test of two
# conditions (procedure mcnemar: chi-squared with continuity correction or exact binomial, the discordant pairs and their odds ratio)
# and Cochran's Q test of two or more conditions (procedure cochran_q: rstatix::cochran_qtest).
# 14 (29 Nov 2026): tests of a whole outcomes x groups table (procedure table_test: Pearson chi-squared or Fisher-Freeman-Halton, Cramer's V,
# expected counts) and the trend of a proportion over ordered groups (procedure proportion_trend: stats::prop.trend.test, scores 1, 2, 3...).
# 13 (29 Nov 2026): two groups of a contingency table as a 2 x 2 table (procedure two_by_two): risk difference (prop.test), odds ratio
# (fisher.test), and Fisher's exact or the chi-squared test of the two proportions; the request names exactly two groups.
# 12 (29 Nov 2026): response rate of each group of a contingency table (procedure response_rate): the proportion x / n with a
# Clopper-Pearson, Wilson score or Agresti-Coull interval, from base R (binom.test, prop.test) and a short function.
# 19 (8 Dec 2026): the Estimation plot of the tests of groups and of the one-sample test (each result has `estimation`: the mean minus the test value, group `reference`) (options.estimation true; independent groups of a column table): each result of a
# two-group test (independent) has `estimation`, the mean difference of group B against group A (the control) with a BCa bootstrap interval (5000
# resamples, fixed seed) and the density of the bootstrap distribution; the result of a test of three or more groups has `estimation`, a list of the same
# for each group against the first.
CONTRACT_VERSION <- 19L
LM_GRID <- 201L
MAX_MATRIX_VARIABLES <- 30L
TWO_GROUP <- c("two_sample_t", "two_sample_wilcoxon")
MULTI_GROUP <- c("anova", "kruskal")
# The post-tests each procedure allows (the first is the default of the browser).
POST_HOC <- list(anova = c("tukey", "games_howell", "pairwise_t", "none"), kruskal = c("dunn", "none"))
CORRELATION_METHODS <- c("pearson", "spearman", "kendall")
RESPONSE_INTERVALS <- c("clopper_pearson", "wilson", "agresti_coull")
MAX_COUNT_GROUPS <- 100L
MAX_TABLE_SIDE <- 50L
MAX_FAMILIES <- 100L
MAX_FAMILY_GROUPS <- 1000L
MAX_COUNT <- 2147483647
MCNEMAR_TESTS <- c("chisq", "exact")
PROCEDURES <- c("one_sample_t", "wilcoxon_signed_rank", TWO_GROUP, MULTI_GROUP, "correlation", "response_rate", "two_by_two", "table_test", "proportion_trend", "mcnemar", "cochran_q", "descriptive", "lm")
SIDES <- c(two = "two.sided", less = "less", greater = "greater")

# JSON at full precision (15 significant digits) for the replies of the tests; plumber2's own JSON keeps 4 decimals.
plumber2::register_serializer("exactJSON", function(...) {
  function(x) as.character(jsonlite::toJSON(x, auto_unbox = TRUE, digits = NA, null = "null"))
}, "application/json", default = FALSE)

`%||%` <- function(a, b) if (is.null(a)) b else a

# A number of the reply: a plain number, or a typed special value with the reason.
num <- function(x, reason = "not calculated") {
  if (is.null(x) || length(x) != 1L) return(list(special = "NA", reason = reason))
  x <- unname(as.numeric(x))
  if (is.nan(x)) return(list(special = "NaN", reason = reason))
  if (is.na(x)) return(list(special = "NA", reason = reason))
  if (is.infinite(x)) return(list(special = if (x > 0) "Inf" else "-Inf", reason = reason))
  x
}
# An interval: its two ends; the open end of a one-sided interval is -Inf or Inf.
interval <- function(ci, reason = "not calculated") {
  if (is.null(ci) || length(ci) != 2L) return(list(num(NA, reason), num(NA, reason)))
  list(num(ci[1], "one-sided interval: no lower limit"), num(ci[2], "one-sided interval: no upper limit"))
}

# Runs `expr`, keeping its warnings (as text) instead of printing them; an error gives list(error = message).
catching <- function(expr) {
  warnings <- character()
  value <- withCallingHandlers(
    tryCatch(expr, error = function(e) structure(list(message = conditionMessage(e)), class = "caught_error")),
    warning = function(w) {
      warnings <<- c(warnings, conditionMessage(w))
      invokeRestart("muffleWarning")
    }
  )
  list(value = if (inherits(value, "caught_error")) NULL else value,
       error = if (inherits(value, "caught_error")) value$message else NULL,
       warnings = unique(warnings))
}

printed <- function(x) paste(utils::capture.output(print(as.data.frame(x))), collapse = "\n")

# The tests are run with rstatix (Kassambara), which calls R's own stats::t.test, stats::wilcox.test and
# stats::shapiro.test and returns their results as a table. Loaded once here, so that a run does not pay for it.
has_rstatix <- requireNamespace("rstatix", quietly = TRUE)

# Shapiro-Wilk test (stats::shapiro.test, which rstatix::shapiro_test calls) of the values, for information beside the
# result: it never chooses the test. It is asked for by the option normality; base R only, so descriptive statistics need no
# rstatix.
shapiro_of <- function(x, test) {
  n <- length(x)
  if (n < 3L || n > 5000L) {
    return(list(result = list(test = test, unavailable = sprintf("needs 3 to 5000 values; there are %d", n)), output = ""))
  }
  sw <- catching(stats::shapiro.test(x))
  if (is.null(sw$value)) return(list(result = list(test = test, unavailable = sw$error), output = ""))
  list(result = list(test = test, W = num(unname(sw$value$statistic)), p = num(sw$value$p.value), warnings = sw$warnings),
       output = paste(utils::capture.output(print(sw$value)), collapse = "\n"))
}
normality_of <- function(x) shapiro_of(x, "Shapiro-Wilk")
# Lognormality: the same test on the logarithms (all values must be above 0).
lognormality_of <- function(x) {
  if (any(x <= 0)) return(list(result = list(test = "Shapiro-Wilk (logarithms)", unavailable = "needs all values above 0"), output = ""))
  shapiro_of(log(x), "Shapiro-Wilk (logarithms)")
}

# The deviations of the values from their mean in units of the largest one, for statistics of values of any magnitude: stats::sd
# squares the deviations, which underflows to 0 for values near 1e-200 and overflows to Inf near 1e200. A deviation that itself
# passes the largest number (values of opposite sign near it) is avoided by halving the values first (`half` is then 2). NULL when
# all the values are equal (their mean is then that value exactly, not a rounded sum).
scaled_deviations <- function(x) {
  if (all(x == x[1])) return(NULL)
  half <- 1
  y <- x
  d <- y - mean(y)
  if (any(!is.finite(d))) {
    y <- x / 2
    half <- 2
    d <- y - mean(y)
  }
  scale <- max(abs(d))
  if (!is.finite(scale) || scale == 0) return(NULL)
  list(z = d / scale, scale = scale, half = half)
}
# The standard deviation (n - 1) from the scaled deviations; 0 for equal values, NA for fewer than 2.
robust_sd <- function(x) {
  n <- length(x)
  if (n < 2L) return(NA_real_)
  s <- scaled_deviations(x)
  if (is.null(s)) return(0)
  s$scale * sqrt(sum(s$z^2) / (n - 1)) * s$half
}

# The three numbers every group of a test is described by, in the browser's results.
basic_describe <- function(x) {
  n <- length(x)
  list(mean = num(if (n > 0) mean(x) else NA, "no values"),
       sd = num(if (n > 1) robust_sd(x) else NA, "needs 2 values"),
       median = num(if (n > 0) stats::median(x) else NA, "no values"))
}

# What R 4.6 does in a signed-rank test of the values d = x - mu (or the differences of pairs, mu = 0), read in
# stats:::wilcox.test.default: under 50 values the exact test, where values equal to mu keep their place in the ranking
# (they take the lowest ranks and add nothing to V: Pratt's method), and with ties or such values the p-value comes from
# the distribution conditional on the ranks; from 50 values the normal approximation with a continuity correction, where
# values equal to mu are left out (Wilcoxon's method). The matched-pairs rank-biserial correlation (R+ - R-) / (R+ + R-)
# is worked out from the ranks used, because rstatix has no effect size for it without the coin package.
signed_rank_details <- function(d) {
  n <- length(d)
  zeros <- sum(d == 0)
  exact <- n < 50L
  ranked <- if (exact) d else d[d != 0]
  r <- rank(abs(ranked))
  ties <- length(r) != length(unique(r))
  r_plus <- sum(r[ranked > 0])
  r_minus <- sum(r[ranked < 0])
  list(zeros = zeros,
       calculation = if (!exact) "normal approximation with continuity correction" else if (ties || zeros > 0) "exact, conditional on the ranks" else "exact",
       zeros_handling = if (zeros > 0) (if (exact) "ranked with the others, adding nothing to V (Pratt)" else "left out (Wilcoxon)") else NULL,
       r = (r_plus - r_minus) / (r_plus + r_minus))
}

# One group of a one-sample procedure, with rstatix. The values are those the browser sent: missing and excluded values
# are already left out there, and are counted in the browser.
one_sample_group <- function(procedure, id, x, mu, sides, level) {
  n <- length(x)
  data <- data.frame(value = x)
  base <- list(id = id, n = n, describe = basic_describe(x))
  if (procedure == "one_sample_t") {
    if (n < 2L) return(c(base, list(unavailable = "the t test needs at least 2 values")))
    # rstatix::t_test calls stats::t.test; with effect.size = TRUE it adds Cohen's d = (mean - mu) / SD and its magnitude.
    run <- catching(rstatix::t_test(data, value ~ 1, mu = mu, alternative = SIDES[[sides]], conf.level = level, detailed = TRUE, effect.size = TRUE))
    if (is.null(run$value)) return(c(base, list(unavailable = run$error, warnings = run$warnings)))
    tt <- run$value
    out <- list(
      method = tt$method,
      statistic = list(name = "t", value = num(tt$statistic), df = list(num(tt$df))),
      p = list(raw = num(tt$p), calculation = "t distribution"),
      estimate = list(name = "mean", value = num(tt$estimate), interval = interval(c(tt$conf.low, tt$conf.high)), level = level, sides = sides,
                      se = num(robust_sd(x) / sqrt(n))),
      effect = list(name = "Cohen's d", definition = "(mean - mu) / SD", value = num(tt$cohens.d), magnitude = as.character(tt$magnitude)),
      warnings = run$warnings
    )
    return(c(base, out, list(output = printed(tt))))
  }
  # Wilcoxon signed-rank (rstatix::wilcox_test, which calls stats::wilcox.test with conf.int = TRUE): the estimate is the
  # pseudo-median (Hodges-Lehmann: the median of the pairwise averages), with its interval. What R 4.6 does (read in
  # stats:::wilcox.test.default and the functions it calls): under 50 values the exact test, where values equal to mu
  # keep their place in the ranking (they take the lowest ranks and add nothing to V: Pratt's method), and with ties or
  # such values the p-value comes from the distribution conditional on the ranks; from 50 values the normal approximation
  # with a continuity correction, where values equal to mu are left out (Wilcoxon's method). An exact interval reaches a
  # level close to the one asked for (R prints it; rstatix does not return it).
  zeros <- sum(x == mu)
  base$zeros <- zeros
  if (zeros == n) return(c(base, list(unavailable = "every value equals the test value")))
  run <- catching(rstatix::wilcox_test(data, value ~ 1, mu = mu, alternative = SIDES[[sides]], conf.level = level, detailed = TRUE))
  interval_note <- NULL
  if (is.null(run$value)) {
    # The interval cannot always be found (too few values): the test is run again without it.
    interval_note <- run$error
    run <- catching(rstatix::wilcox_test(data, value ~ 1, mu = mu, alternative = SIDES[[sides]]))
    if (is.null(run$value)) return(c(base, list(unavailable = run$error, warnings = run$warnings)))
  }
  wt <- run$value
  sr <- signed_rank_details(x - mu)
  calculation <- sr$calculation
  if (zeros > 0) base$zerosHandling <- sr$zeros_handling
  out <- list(
    method = wt$method,
    statistic = list(name = "V", value = num(wt$statistic), df = list()),
    p = list(raw = num(wt$p), calculation = calculation),
    estimate = list(name = "pseudo-median", value = num(if (is.null(wt$estimate)) NA else wt$estimate, interval_note %||% "not calculated"),
                    interval = if (is.null(wt$conf.low)) interval(NULL, interval_note %||% "not calculated") else interval(c(wt$conf.low, wt$conf.high)),
                    level = level, sides = sides),
    effect = list(name = "rank-biserial r", definition = "(R+ - R-) / (R+ + R-)", value = num(sr$r)),
    warnings = c(run$warnings, if (!is.null(interval_note)) paste("no confidence interval:", interval_note))
  )
  c(base, out, list(output = printed(wt)))
}

# The two-sided interval of an effect size d (or of Hedges' g, d times the correction j) at the confidence level. Exact from
# the noncentral t distribution when d is the pooled-SD d of independent groups (Student) or the d of paired values: the
# t statistic is d / sqrt(h), with h = 1/n1 + 1/n2 (1/n for pairs) and the noncentrality that puts t at the two tails.
# For Welch's d (root mean square of the two SDs) there is no exact interval: the normal approximation of Hedges and
# Olkin is used, and the answer says so.
effect_interval <- function(d, kind, n1, n2, level, j) {
  alpha <- 1 - level
  if (kind == "welch") {
    se <- sqrt((n1 + n2) / (n1 * n2) + d^2 / (2 * (n1 + n2)))
    z <- stats::qnorm(1 - alpha / 2)
    return(list(interval = c(d - z * se, d + z * se) * c(1, 1), method = "normal approximation (Hedges and Olkin)", j = j))
  }
  h <- if (kind == "paired") 1 / n1 else 1 / n1 + 1 / n2
  df <- if (kind == "paired") n1 - 1 else n1 + n2 - 2
  t <- d / sqrt(h)
  ncp_at <- function(p) stats::uniroot(function(ncp) stats::pt(t, df, ncp = ncp) - p, interval = c(t - 40, t + 40), extendInt = "yes", tol = 1e-10)$root
  bounds <- tryCatch(c(ncp_at(1 - alpha / 2), ncp_at(alpha / 2)) * sqrt(h), error = function(e) NULL)
  list(interval = bounds, method = "noncentral t distribution", j = j)
}

# One comparison of two groups, A and B, with rstatix: the t test (Welch's, or Student's with equal variances; paired by the
# order of the values when paired) or the Wilcoxon test (rank-sum, the Mann-Whitney test; signed-rank of the differences
# when paired). The values are those the browser sent: missing and excluded values are already left out there (a pair with
# one of them is left out whole when paired), and are counted in the browser. The estimate is A - B.
two_group_comparison <- function(procedure, id, a, b, paired, variances, hedges, sides, level) {
  x <- a$values
  y <- b$values
  side <- function(g) list(id = g$id, n = length(g$values), describe = basic_describe(g$values))
  base <- list(id = id, a = side(a), b = side(b))
  t_test_run <- procedure == "two_sample_t"
  need <- 2L
  if (t_test_run && (length(x) < need || length(y) < need)) {
    return(c(base, list(unavailable = if (paired) "the paired t test needs at least 2 pairs" else "the t test needs at least 2 values in each group")))
  }
  if (length(x) < 1L || length(y) < 1L) return(c(base, list(unavailable = "each group needs at least 1 value")))
  data <- data.frame(value = c(x, y), group = factor(rep(c("a", "b"), c(length(x), length(y))), levels = c("a", "b")))
  if (t_test_run) {
    # Independent groups: Levene's test of equal variances (rstatix::levene_test: centred on the medians, the Brown-Forsythe
    # form) is always reported; with variances = "levene" it also chooses the test: Student's when its p-value is above 0.05,
    # Welch's otherwise (and when it cannot be calculated).
    levene <- NULL
    levene_note <- NULL
    equal_var <- variances == "student"
    if (!paired) {
      lv <- catching(rstatix::levene_test(data, value ~ group))
      if (!is.null(lv$value)) {
        levene <- list(test = "Levene (centred on the medians)", statistic = num(lv$value$statistic), df = list(num(lv$value$df1), num(lv$value$df2)), p = num(lv$value$p), center = "median")
        if (variances == "levene") equal_var <- is.finite(lv$value$p) && lv$value$p > 0.05
      } else {
        levene <- list(test = "Levene (centred on the medians)", unavailable = lv$error)
        if (variances == "levene") levene_note <- paste0("Levene's test could not be calculated (", lv$error, "): Welch's test was used")
      }
    }
    run <- catching(rstatix::t_test(data, value ~ group, paired = paired, var.equal = equal_var, alternative = SIDES[[sides]], conf.level = level, detailed = TRUE))
    if (is.null(run$value)) return(c(base, list(unavailable = run$error, warnings = run$warnings)))
    tt <- run$value
    d <- catching(rstatix::cohens_d(data, value ~ group, paired = paired, var.equal = equal_var, hedges.correction = hedges))
    kind <- if (paired) "paired" else if (equal_var) "student" else "welch"
    n1 <- length(x)
    n2 <- length(y)
    dfj <- if (paired) n1 - 1 else n1 + n2 - 2
    j <- if (hedges) 1 - 3 / (4 * dfj - 1) else 1
    d_unit <- if (is.null(d$value)) NULL else d$value$effsize / j
    ci <- if (is.null(d_unit) || !is.finite(d_unit)) NULL else effect_interval(d_unit, kind, n1, n2, level, j)
    se <- if (paired) stats::sd(x - y) / sqrt(length(x))
          else if (kind == "student") sqrt(((length(x) - 1) * stats::var(x) + (length(y) - 1) * stats::var(y)) / (length(x) + length(y) - 2) * (1 / length(x) + 1 / length(y)))
          else sqrt(stats::var(x) / length(x) + stats::var(y) / length(y))
    out <- list(
      method = tt$method,
      statistic = list(name = "t", value = num(tt$statistic), df = list(num(tt$df))),
      p = list(raw = num(tt$p), calculation = "t distribution"),
      estimate = list(name = "mean difference", value = num(tt$estimate), interval = interval(c(tt$conf.low, tt$conf.high)), level = level, sides = sides, se = num(se)),
      variances = if (paired) NULL else if (equal_var) "student" else "welch",
      levene = levene,
      effect = if (is.null(d$value)) list(name = if (hedges) "Hedges' g" else "Cohen's d", definition = "not calculated", value = num(NA, d$error))
               else c(list(name = if (hedges) "Hedges' g" else "Cohen's d",
                           definition = paste0(if (paired) "mean of the differences / SD of the differences" else if (equal_var) "(mean A - mean B) / pooled SD" else "(mean A - mean B) / root mean square of the two SDs",
                                               if (hedges) paste0(", times the small-sample correction J = ", format(j, digits = 6)) else ""),
                           value = num(d$value$effsize), magnitude = as.character(d$value$magnitude)),
                      if (!is.null(ci) && !is.null(ci$interval)) list(interval = interval(ci$interval * j), intervalMethod = ci$method, intervalLevel = level)),
      warnings = c(run$warnings, d$warnings, levene_note)
    )
    return(c(base, out, list(output = printed(tt))))
  }
  # Wilcoxon: the estimate is the Hodges-Lehmann estimate: the shift in location (the median of the differences between
  # a value of A and a value of B) for two groups, the pseudo-median of the differences for pairs.
  run <- catching(rstatix::wilcox_test(data, value ~ group, paired = paired, alternative = SIDES[[sides]], conf.level = level, detailed = TRUE))
  interval_note <- NULL
  if (is.null(run$value)) {
    interval_note <- run$error
    run <- catching(rstatix::wilcox_test(data, value ~ group, paired = paired, alternative = SIDES[[sides]]))
    if (is.null(run$value)) return(c(base, list(unavailable = run$error, warnings = run$warnings)))
  }
  wt <- run$value
  if (paired) {
    sr <- signed_rank_details(x - y)
    if (sr$zeros == length(x)) return(c(base, list(unavailable = "every difference is 0")))
    calculation <- sr$calculation
    effect <- list(name = "rank-biserial r", definition = "(R+ - R-) / (R+ + R-) of the differences", value = num(sr$r))
    statistic <- list(name = "V", value = num(wt$statistic), df = list())
    est_name <- "pseudo-median of the differences"
    extra <- if (sr$zeros > 0) list(zeros = sr$zeros, zerosHandling = sr$zeros_handling) else list()
  } else {
    ties <- anyDuplicated(c(x, y)) > 0
    # R 4.6: exact when both groups have under 50 values, with ties too (the exact distribution conditional on the ranks); from 50 the
    # normal approximation with a continuity correction.
    calculation <- if (length(x) >= 50L || length(y) >= 50L) "normal approximation with continuity correction" else if (ties) "exact, conditional on the ranks" else "exact"
    effect <- list(name = "rank-biserial r", definition = "2 U / (n A * n B) - 1, U = W: the pairs where A is above B, ties half", value = num(2 * unname(wt$statistic) / (length(x) * length(y)) - 1))
    statistic <- list(name = "W", value = num(wt$statistic), df = list())
    est_name <- "location shift (Hodges-Lehmann)"
    extra <- list()
  }
  out <- list(
    method = wt$method,
    statistic = statistic,
    p = list(raw = num(wt$p), calculation = calculation),
    estimate = list(name = est_name, value = num(if (is.null(wt$estimate)) NA else wt$estimate, interval_note %||% "not calculated"),
                    interval = if (is.null(wt$conf.low)) interval(NULL, interval_note %||% "not calculated") else interval(c(wt$conf.low, wt$conf.high)),
                    level = level, sides = sides),
    effect = effect,
    warnings = c(run$warnings, if (!is.null(interval_note)) paste("no confidence interval:", interval_note))
  )
  c(base, extra, out, list(output = printed(wt)))
}

# ---- Three or more groups with rstatix: the omnibus test (one-way ANOVA, classic or Welch's; or Kruskal-Wallis) and, when
# asked for, a post-test of every pair of groups: Tukey HSD or Games-Howell (differences of means, with intervals), pairwise
# t tests with the pooled SD (Holm), or Dunn's test (Holm). The groups are those the browser sent (a column with no value is
# left out there), in the order of the table. Differences are second minus first, as rstatix and TukeyHSD give them.
# F, p and eta squared of a one-way ANOVA do not change when every value is shifted and scaled (by a positive number), but the
# arithmetic of the sums of squares does: values near 1e12 that differ in the first decimal lose most of their digits, and values
# that differ only in the 7th digit are taken for a perfect fit. The ANOVA is therefore done on the values centred on their mean
# and in units of their SD. The groups' means, the Levene test and the post-tests keep the original units.
conditioned <- function(data) {
  s <- stats::sd(data$value)
  if (is.finite(s) && s > 0) data$value <- (data$value - mean(data$value)) / s
  data
}

multi_group_omnibus <- function(procedure, variances, data) {
  if (procedure == "kruskal") {
    run <- catching(rstatix::kruskal_test(data, value ~ group))
    if (is.null(run$value)) return(list(unavailable = run$error, warnings = run$warnings))
    kt <- run$value
    es <- catching(rstatix::kruskal_effsize(data, value ~ group))
    effect <- list(name = "eta squared (H)", definition = "(H - k + 1) / (n - k)", value = num(if (is.null(es$value)) NA else es$value$effsize, es$error %||% "not calculated"))
    if (!is.null(es$value)) effect$magnitude <- as.character(es$value$magnitude)
    return(list(method = "Kruskal-Wallis rank sum test",
                statistic = list(name = "H", value = num(kt$statistic), df = list(num(kt$df))),
                p = list(raw = num(kt$p), calculation = "chi-squared distribution"),
                effect = effect, warnings = unique(c(run$warnings, es$warnings)), output = printed(kt)))
  }
  welch <- variances == "welch"
  data <- conditioned(data)
  run <- catching(if (welch) rstatix::welch_anova_test(data, value ~ group) else rstatix::anova_test(data, value ~ group))
  if (is.null(run$value)) return(list(unavailable = run$error, warnings = run$warnings))
  at <- run$value
  # rstatix rounds F and p of both ANOVA functions to 3 decimals; the numbers come at full precision from stats::oneway.test
  # (which rstatix::welch_anova_test calls, and whose classic form is the same F test), and rstatix's table is what is printed.
  ow <- catching(stats::oneway.test(value ~ group, data, var.equal = !welch))
  if (is.null(ow$value)) return(list(unavailable = ow$error, warnings = run$warnings))
  eta <- catching(unname(rstatix::eta_squared(stats::aov(value ~ group, data))[1]))
  effect <- list(name = "eta squared", definition = if (welch) "SS(between) / SS(total) of the classic one-way ANOVA" else "SS(between) / SS(total)",
                 value = num(if (is.null(eta$value)) NA else eta$value, eta$error %||% "not calculated"))
  stat <- list(name = "F", value = num(ow$value$statistic), df = list(num(ow$value$parameter[[1]]), num(ow$value$parameter[[2]])))
  list(method = if (welch) "Welch's one-way ANOVA" else "One-way ANOVA", statistic = stat,
       p = list(raw = num(ow$value$p.value), calculation = "F distribution"), effect = effect,
       warnings = unique(c(run$warnings, ow$warnings, eta$warnings)), output = printed(at))
}

multi_group_levene <- function(data) {
  lv <- catching(rstatix::levene_test(data, value ~ group))
  if (is.null(lv$value)) return(list(test = "Levene (centred on the medians)", unavailable = lv$error))
  list(test = "Levene (centred on the medians)", statistic = num(lv$value$statistic), df = list(num(lv$value$df1), num(lv$value$df2)), p = num(lv$value$p), center = "median")
}

# The post-test: one row for each pair of groups (the earlier group is the first), or why there is none.
multi_group_post_hoc <- function(kind, data, level, groups) {
  info <- list(
    tukey = list(label = "Tukey HSD", adjustment = "Tukey's studentized range distribution (family-wise)", estimate = "difference of the means (second - first)"),
    games_howell = list(label = "Games-Howell", adjustment = "Games-Howell (studentized range with Welch's degrees of freedom; family-wise)", estimate = "difference of the means (second - first)"),
    pairwise_t = list(label = "Pairwise t tests (pooled SD)", adjustment = "Holm's method (family-wise)", estimate = "difference of the means (second - first)"),
    dunn = list(label = "Dunn's test", adjustment = "Holm's method (family-wise)", estimate = "difference of the mean ranks (second - first)")
  )[[kind]]
  base <- list(method = kind, label = info$label, adjustment = info$adjustment, estimateName = info$estimate)
  if (kind %in% c("tukey", "games_howell")) base$level <- level
  run <- catching(switch(kind,
    tukey = rstatix::tukey_hsd(data, value ~ group, conf.level = level),
    games_howell = rstatix::games_howell_test(data, value ~ group, conf.level = level),
    pairwise_t = rstatix::pairwise_t_test(data, value ~ group, p.adjust.method = "holm", pool.sd = TRUE),
    dunn = rstatix::dunn_test(data, value ~ group, p.adjust.method = "holm", detailed = TRUE)))
  if (is.null(run$value)) return(c(base, list(unavailable = run$error, warnings = run$warnings)))
  tab <- as.data.frame(run$value)
  means <- tapply(data$value, data$group, mean)
  size <- vapply(groups, function(g) as.numeric(g$n), numeric(1))
  names(size) <- vapply(groups, function(g) g$id, character(1))
  rows <- lapply(seq_len(nrow(tab)), function(i) {
    a <- as.character(tab$group1[i])
    b <- as.character(tab$group2[i])
    row <- list(a = a, b = b, n1 = unname(size[a]), n2 = unname(size[b]))
    if (kind == "pairwise_t") {
      row$estimate <- num(means[[b]] - means[[a]])
      row$p <- list(raw = num(tab$p[i]), adjusted = num(tab$p.adj[i]))
    } else {
      row$estimate <- num(tab$estimate[i])
      if (kind == "dunn") {
        row$statistic <- list(name = "z", value = num(tab$statistic[i]))
        row$p <- list(raw = num(tab$p[i]), adjusted = num(tab$p.adj[i]))
      } else {
        row$interval <- if (anyNA(c(tab$conf.low[i], tab$conf.high[i]))) interval(NULL) else interval(c(tab$conf.low[i], tab$conf.high[i]))
        row$p <- list(adjusted = num(tab$p.adj[i]))
      }
    }
    row
  })
  c(base, list(comparisons = rows, warnings = run$warnings, output = printed(run$value)))
}

# The groups of one family (the whole table, or one category of a grouped table): the overall test, Levene's test and the post-test.
multi_group_family <- function(r, ids, values, family_id) {
  values <- values[ids]
  groups <- lapply(ids, function(id) list(id = id, n = length(values[[id]]), describe = basic_describe(values[[id]])))
  k <- length(ids)
  n <- sum(lengths(values))
  entry <- list(id = family_id, groups = groups)
  enough <- k >= 2L && n > k
  data <- if (enough) data.frame(value = unlist(values, use.names = FALSE), group = factor(rep(ids, lengths(values)), levels = ids))
  omnibus <- if (k < 2L) list(unavailable = "needs at least 2 groups with values")
             else if (!enough) list(unavailable = "needs more values than groups")
             else multi_group_omnibus(r$procedure, r$variances, data)
  entry <- c(entry, omnibus)
  if (enough) {
    if (r$procedure == "anova") entry$levene <- multi_group_levene(data)
    if (!identical(r$post_hoc, "none")) entry$postHoc <- multi_group_post_hoc(r$post_hoc, data, r$level, groups)
  }
  if (isTRUE(r$estimation) && length(ids) >= 2L) entry$estimation <- lapply(seq_along(ids)[-1], function(i) estimation_entry(ids[[1]], values[[1]], ids[[i]], values[[i]], r$level, seed_value = r$seed))
  extra <- character()
  for (i in seq_along(ids)) {
    if (r$normality) {
      sw <- normality_of(values[[i]])
      entry$groups[[i]]$normality <- sw$result
      if (nzchar(sw$output)) extra <- c(extra, paste0("Group ", ids[[i]], ":\n", sw$output))
    }
    if (r$lognormality) {
      lw <- lognormality_of(values[[i]])
      entry$groups[[i]]$lognormality <- lw$result
      if (nzchar(lw$output)) extra <- c(extra, paste0("Logarithms of group ", ids[[i]], ":\n", lw$output))
    }
  }
  post_output <- if (is.null(entry$postHoc$output)) NULL else paste0("Post-test (", entry$postHoc$label, "):\n", entry$postHoc$output)
  entry$output <- paste(c(entry$output, post_output, extra), collapse = "\n\n")
  done <- is.null(omnibus$unavailable)
  post_done <- !is.null(entry$postHoc) && is.null(entry$postHoc$unavailable)
  list(entry = entry, ok = done && (is.null(entry$postHoc) || post_done), some = done || post_done)
}

run_multi_group <- function(r, started) {
  families <- lapply(r$families, function(f) multi_group_family(r, f$ids, f$values, f$id))
  list(
    status = if (all(vapply(families, function(f) f$ok, logical(1)))) "ok" else if (any(vapply(families, function(f) f$some, logical(1)))) "partial" else "failed",
    procedure = r$procedure,
    options = c(list(level = r$level, normality = r$normality, lognormality = r$lognormality, postHoc = r$post_hoc), if (r$procedure == "anova") list(variances = r$variances)),
    results = lapply(families, function(f) f$entry),
    adjustment = NULL,
    errors = list(),
    provenance = provenance(started)
  )
}

# ---- Response rate of the groups of a contingency table: for each group (a column), x subjects with the outcome out of n, the
# proportion x / n and its confidence interval, base R only: Clopper-Pearson (exact: stats::binom.test), Wilson score
# (stats::prop.test without the continuity correction) or Agresti-Coull (the interval of the adjusted proportion, below). The
# groups are those the browser sent (a column with no subject is left out there).
agresti_coull <- function(x, n, conf.level = 0.95) {
  z <- stats::qnorm((1 + conf.level) / 2)
  n_adj <- n + z^2
  p_adj <- (x + z^2 / 2) / n_adj
  margin <- z * sqrt(p_adj * (1 - p_adj) / n_adj)
  data.frame(estimate = x / n, conf.low = max(0, p_adj - margin), conf.high = min(1, p_adj + margin))
}

RESPONSE_INTERVAL_LABELS <- c(clopper_pearson = "Clopper-Pearson (exact)", wilson = "Wilson score", agresti_coull = "Agresti-Coull")

response_rate_group <- function(id, x, n, method, level) {
  base <- list(id = id, n = n, events = x, method = unname(RESPONSE_INTERVAL_LABELS[method]))
  run <- catching(switch(method,
    clopper_pearson = stats::binom.test(x, n, conf.level = level),
    wilson = stats::prop.test(x, n, conf.level = level, correct = FALSE),
    agresti_coull = agresti_coull(x, n, level)))
  if (is.null(run$value)) return(c(base, list(unavailable = run$error, warnings = run$warnings)))
  ci <- if (method == "agresti_coull") c(run$value$conf.low, run$value$conf.high) else as.numeric(run$value$conf.int)
  # prop.test also tests p = 0.5 and warns when its chi-squared approximation is poor; only its interval is used here.
  warnings <- run$warnings[!grepl("Chi-squared approximation", run$warnings, fixed = TRUE)]
  c(base, list(
    estimate = list(name = "proportion", value = num(x / n), interval = interval(ci), level = level),
    warnings = warnings,
    output = if (method == "agresti_coull") paste0("Agresti-Coull ", level * 100, "% interval, ", x, " of ", n, "\n", printed(run$value)) else paste(utils::capture.output(print(run$value)), collapse = "\n")))
}

# ---- Two groups of a contingency table as a 2 x 2 table (group a then group b; with the outcome, without it): the risk
# difference a - b with the interval of stats::prop.test (correct = FALSE; Wald-type, as R gives it), the odds ratio a / b with
# stats::fisher.test's conditional maximum-likelihood estimate and exact interval, and a test of the two proportions: Fisher's
# exact test (two-sided) or the chi-squared test of stats::chisq.test (with Yates' continuity correction, R's default for a
# 2 x 2 table). Each part is calculated on its own: one that R cannot give is marked unavailable and the others go on.
COMPARISON_TESTS <- c("fisher", "chisq")

two_by_two_part <- function(run, build) {
  if (is.null(run$value)) return(list(unavailable = run$error, warnings = run$warnings))
  build(run$value)
}

run_two_by_two <- function(r, started) {
  a <- list(id = r$ids[[1]], events = r$events[[r$ids[[1]]]], n = r$sizes[[r$ids[[1]]]])
  b <- list(id = r$ids[[2]], events = r$events[[r$ids[[2]]]], n = r$sizes[[r$ids[[2]]]])
  tab <- matrix(c(a$events, a$n - a$events, b$events, b$n - b$events), nrow = 2, byrow = TRUE,
                dimnames = list(group = c(a$id, b$id), outcome = c("with", "without")))
  level <- r$level
  side <- function(g) list(id = g$id, n = g$n, events = g$events, proportion = num(g$events / g$n))
  rd_run <- catching(stats::prop.test(c(a$events, b$events), c(a$n, b$n), conf.level = level, correct = FALSE))
  fe_run <- catching(stats::fisher.test(tab, conf.level = level))
  rd <- two_by_two_part(rd_run, function(v) list(
    name = "risk difference", definition = "proportion of group A minus proportion of group B",
    value = num(a$events / a$n - b$events / b$n), interval = interval(as.numeric(v$conf.int)), level = level,
    method = "prop.test, no continuity correction"))
  test_run <- if (r$test == "fisher") fe_run else catching(stats::chisq.test(tab))
  # With no subject having the outcome (or all of them having it) the odds ratio and the tests are not defined: R would give 0 or
  # NaN without saying so.
  if (min(colSums(tab)) == 0) {
    why <- "needs subjects with the outcome and subjects without it (one of the two is empty in both groups)"
    fe_run <- list(value = NULL, error = why, warnings = character())
    if (r$test == "chisq") test_run <- fe_run
  }
  or <- two_by_two_part(fe_run, function(v) list(
    name = "odds ratio", definition = "odds of the outcome in group A over the odds in group B",
    value = num(unname(v$estimate)), interval = interval(as.numeric(v$conf.int)), level = level,
    method = "conditional maximum-likelihood estimate and exact interval (fisher.test)"))
  test <- two_by_two_part(test_run, function(v) if (r$test == "fisher") list(
    name = "Fisher's exact test", method = v$method, p = num(v$p.value), calculation = "exact, two-sided") else list(
    name = "Chi-squared test", method = v$method, statistic = list(name = "chi-squared", value = num(unname(v$statistic)), df = list(num(unname(v$parameter)))),
    p = num(v$p.value), calculation = "chi-squared distribution"))
  out <- paste(c(
    if (!is.null(rd_run$value)) paste0("Risk difference (prop.test):\n", paste(utils::capture.output(print(rd_run$value)), collapse = "\n")),
    if (!is.null(fe_run$value)) paste0("Odds ratio (fisher.test):\n", paste(utils::capture.output(print(fe_run$value)), collapse = "\n")),
    if (r$test == "chisq" && !is.null(test_run$value)) paste0("Chi-squared test:\n", paste(utils::capture.output(print(test_run$value)), collapse = "\n"))),
    collapse = "\n\n")
  # prop.test's chi-squared warning is about its own test of equal proportions, which is not used here.
  warnings <- unique(c(rd_run$warnings[!grepl("Chi-squared approximation", rd_run$warnings, fixed = TRUE)], fe_run$warnings,
                       if (r$test == "chisq") test_run$warnings))
  entry <- list(id = "comparison", a = side(a), b = side(b), riskDifference = rd, oddsRatio = or, test = test, warnings = warnings, output = out)
  parts <- c(is.null(rd$unavailable), is.null(or$unavailable), is.null(test$unavailable))
  list(
    status = if (all(parts)) "ok" else if (any(parts)) "partial" else "failed",
    procedure = "two_by_two",
    options = list(level = level, test = r$test),
    results = list(entry),
    adjustment = NULL,
    errors = list(),
    provenance = provenance(started)
  )
}

# ---- A whole table of counts (rows are outcomes, columns are groups): the test of independence of outcome and group, Pearson's
# chi-squared (stats::chisq.test; R applies Yates' continuity correction only to a 2 x 2 table) or Fisher's exact test for an
# r x c table (Freeman-Halton, stats::fisher.test), Cramer's V from the uncorrected chi-squared, and the expected counts (the
# smallest, and how many cells are under 5), which say whether the chi-squared approximation can be trusted.
run_table_test <- function(r, started) {
  tab <- do.call(cbind, unname(r$counts[r$ids]))
  dimnames(tab) <- list(outcome = r$rows, group = r$ids)
  total <- sum(tab)
  raw <- catching(stats::chisq.test(tab, correct = FALSE))
  effect <- if (is.null(raw$value)) list(unavailable = raw$error) else list(
    name = "Cramer's V", definition = "sqrt(chi-squared / (n * (min(rows, columns) - 1))), chi-squared without continuity correction",
    value = num(sqrt(unname(raw$value$statistic) / (total * (min(dim(tab)) - 1)))))
  expected <- if (is.null(raw$value)) list(unavailable = raw$error) else list(
    min = num(min(raw$value$expected)), below5 = sum(raw$value$expected < 5), cells = length(raw$value$expected))
  run <- if (r$test == "fisher") catching(stats::fisher.test(tab, workspace = 2e7)) else catching(stats::chisq.test(tab))
  if (r$test == "fisher" && !is.null(run$error) && grepl("FEXACT", run$error, fixed = TRUE)) {
    run$error <- "the exact test cannot be calculated for a table this large (R's algorithm ran out of room); the chi-squared test can be used"
  }
  test <- if (is.null(run$value)) list(unavailable = run$error) else if (r$test == "fisher") list(
    name = "Fisher's exact test", method = run$value$method, p = num(run$value$p.value),
    calculation = if (all(dim(tab) == 2L)) "exact, two-sided" else "exact (Freeman-Halton), r x c table") else list(
    name = "Chi-squared test", method = run$value$method, statistic = list(name = "chi-squared", value = num(unname(run$value$statistic)), df = list(num(unname(run$value$parameter)))),
    p = num(run$value$p.value), calculation = "chi-squared distribution")
  entry <- list(id = "table", n = total, rows = as.list(r$rows), groups = lapply(r$ids, function(id) list(id = id, n = sum(r$counts[[id]]))),
                test = test, effect = effect, expected = expected, warnings = run$warnings,
                output = if (is.null(run$value)) "" else paste(utils::capture.output(print(run$value)), collapse = "\n"))
  parts <- c(is.null(test$unavailable), is.null(effect$unavailable))
  list(
    status = if (all(parts)) "ok" else if (any(parts)) "partial" else "failed",
    procedure = "table_test",
    options = list(level = r$level, test = r$test),
    results = list(entry),
    adjustment = NULL,
    errors = list(),
    provenance = provenance(started)
  )
}

# ---- The trend of the response over ordered groups: stats::prop.trend.test of the counts with the outcome and the group sizes, with
# scores 1, 2, 3... for the groups in the order of the columns (a chi-squared on 1 df); and the slope of the proportion per step,
# from the weighted least squares line that the test is based on, to show the direction.
run_proportion_trend <- function(r, started) {
  x <- unlist(r$events[r$ids], use.names = FALSE)
  n <- unlist(r$sizes[r$ids], use.names = FALSE)
  score <- seq_along(x)
  # With no subject having the outcome, or all of them, the proportions are all alike and the test is not defined (R fails with NaN).
  run <- if (sum(x) == 0 || sum(x) == sum(n)) list(value = NULL, error = "needs subjects with the outcome and subjects without it (nobody has it, or everybody)", warnings = character()) else catching(stats::prop.trend.test(x, n, score))
  fit <- catching(unname(stats::coef(stats::lm(x / n ~ score, weights = n))[2]))
  test <- if (is.null(run$value)) list(unavailable = run$error) else list(
    name = "Chi-squared test for trend in proportions", method = run$value$method,
    statistic = list(name = "chi-squared", value = num(unname(run$value$statistic)), df = list(num(unname(run$value$parameter)))),
    p = num(run$value$p.value), calculation = "chi-squared distribution")
  entry <- list(
    id = "trend",
    groups = lapply(seq_along(r$ids), function(i) list(id = r$ids[[i]], n = n[[i]], events = x[[i]], proportion = num(x[[i]] / n[[i]]), score = score[[i]])),
    test = test,
    slope = if (is.null(fit$value)) list(unavailable = fit$error) else list(value = num(fit$value), definition = "change of the proportion per step, weighted least squares"),
    warnings = unique(c(run$warnings, fit$warnings)),
    output = if (is.null(run$value)) "" else paste(utils::capture.output(print(run$value)), collapse = "\n"))
  list(
    status = if (is.null(test$unavailable)) "ok" else "failed",
    procedure = "proportion_trend",
    options = list(level = r$level),
    results = list(entry),
    adjustment = NULL,
    errors = list(),
    provenance = provenance(started)
  )
}

# ---- Matched binary outcomes: each subject has a 0 or 1 under each condition (1 = the outcome). McNemar's test compares two
# conditions through the subjects whose outcomes differ (b: outcome under the first only, c: under the second only), by the
# chi-squared test of stats::mcnemar.test (with R's continuity correction) or the exact binomial test of b against b + c at 0.5
# (stats::binom.test); the odds ratio of the discordant pairs b / c has the exact interval of binom.test (Clopper-Pearson for
# b / (b + c), turned into odds). Cochran's Q compares two or more conditions (rstatix::cochran_qtest, which has the statistic,
# df and p of the chi-squared distribution).
run_mcnemar <- function(r, started) {
  both <- r$counts[["both"]]; only_a <- r$counts[["firstOnly"]]; only_b <- r$counts[["secondOnly"]]; neither <- r$counts[["neither"]]
  subjects <- both + only_a + only_b + neither
  tab <- matrix(c(both, only_a, only_b, neither), nrow = 2, byrow = TRUE, dimnames = list(first = c("1", "0"), second = c("1", "0")))
  discordant <- only_a + only_b
  none <- "no discordant pairs: the two conditions agree for every subject"
  tst <- if (discordant == 0) list(unavailable = none) else NULL
  run <- NULL
  if (is.null(tst)) {
    run <- if (r$test == "exact") catching(stats::binom.test(only_a, discordant, 0.5)) else catching(stats::mcnemar.test(tab))
    tst <- if (is.null(run$value)) list(unavailable = run$error) else if (r$test == "exact") list(
      name = "McNemar's exact test", method = run$value$method, p = num(run$value$p.value),
      calculation = "exact binomial test of the discordant pairs against 0.5, two-sided") else list(
      name = "McNemar's test", method = run$value$method, statistic = list(name = "chi-squared", value = num(unname(run$value$statistic)), df = list(num(unname(run$value$parameter)))),
      p = num(run$value$p.value), calculation = "chi-squared distribution, with continuity correction")
  }
  bt <- if (discordant == 0) NULL else catching(stats::binom.test(only_a, discordant, 0.5, conf.level = r$level))
  orr <- if (is.null(bt)) list(unavailable = none) else if (is.null(bt$value)) list(unavailable = bt$error) else {
    p <- as.numeric(bt$value$conf.int)
    list(name = "odds ratio of the discordant pairs", definition = "pairs with the outcome under the first condition only over pairs with it under the second only",
         value = num(only_a / only_b), interval = list(num(p[1] / (1 - p[1])), num(p[2] / (1 - p[2]))), level = r$level,
         method = "exact interval (Clopper-Pearson for the share of the first among the discordant pairs)")
  }
  side <- function(id, events) list(id = id, n = subjects, events = events, proportion = num(events / subjects))
  entry <- list(id = "mcnemar", n = subjects, a = side(r$ids[[1]], both + only_a), b = side(r$ids[[2]], both + only_b),
                table = list(both = both, firstOnly = only_a, secondOnly = only_b, neither = neither),
                test = tst, oddsRatio = orr,
                warnings = unique(c(run$warnings, bt$warnings)),
                output = paste(c(paste(utils::capture.output(print(tab)), collapse = "\n"),
                                 if (!is.null(run$value)) paste(utils::capture.output(print(run$value)), collapse = "\n")), collapse = "\n"))
  list(
    status = if (is.null(tst$unavailable)) (if (is.null(orr$unavailable)) "ok" else "partial") else "failed",
    procedure = "mcnemar",
    options = list(level = r$level, test = r$test),
    results = list(entry),
    adjustment = NULL,
    errors = list(),
    provenance = provenance(started)
  )
}

run_cochran_q <- function(r, started) {
  k <- length(r$ids)
  n <- length(r$values[[r$ids[[1]]]])
  data <- data.frame(id = factor(rep(seq_len(n), k)), group = factor(rep(r$ids, each = n), levels = r$ids),
                     value = unlist(r$values[r$ids], use.names = FALSE))
  # With every subject having the same outcome under every condition Q is 0 / 0 (R and rstatix give NaN without saying why).
  m <- do.call(cbind, unname(r$values[r$ids]))
  undefined <- k * sum(m) - sum(rowSums(m)^2) == 0
  run <- if (undefined) list(value = NULL, error = "the outcome is the same under every condition for every subject, so Q is not defined", warnings = character()) else catching(rstatix::cochran_qtest(data, value ~ group | id))
  tst <- if (is.null(run$value)) list(unavailable = run$error) else list(
    name = "Cochran's Q test", method = as.character(run$value$method),
    statistic = list(name = "Q", value = num(run$value$statistic), df = list(num(run$value$df))),
    p = num(run$value$p), calculation = "chi-squared distribution")
  entry <- list(id = "cochran_q", n = n,
                groups = lapply(r$ids, function(id) list(id = id, n = n, events = sum(r$values[[id]] == 1), proportion = num(mean(r$values[[id]])))),
                test = tst, warnings = run$warnings,
                output = if (is.null(run$value)) "" else paste(utils::capture.output(print(as.data.frame(run$value), digits = 7)), collapse = "\n"))
  list(
    status = if (is.null(tst$unavailable)) "ok" else "failed",
    procedure = "cochran_q",
    options = list(level = r$level),
    results = list(entry),
    adjustment = NULL,
    errors = list(),
    provenance = provenance(started)
  )
}

# ---- Estimation plot (Cumming), part of the tests of groups: the mean difference of a group against the control (the first group), with a bootstrap
# confidence interval. Fixed method, no options but the level: 5000 resamples, each group resampled on its own, the BCa
# (bias-corrected and accelerated, Efron 1987) interval; the acceleration is the jackknife of both groups
# together. The random numbers come from a fixed seed for each comparison (so the answer does not depend on the other
# comparisons or on the history of this R), and R's own random state is put back afterwards. The reply has the density of
# the bootstrap distribution (stats::density, Silverman's bandwidth) for the plot to draw.
ESTIMATION_RESAMPLES <- 5000L
ESTIMATION_SEED <- 2012L   # the default; a request may have options.seed (a whole number from 1 to 2147483647)
ESTIMATION_GRID <- 128L

# `control` is NULL for one sample: the difference is then the mean minus `mu` (the test value).
bca_mean_difference <- function(control, treated, level, mu = 0, seed_value = ESTIMATION_SEED) {
  one <- is.null(control)
  n1 <- length(control); n2 <- length(treated)
  estimate <- if (one) mean(treated) - mu else mean(treated) - mean(control)
  B <- ESTIMATION_RESAMPLES
  seed <- get0(".Random.seed", envir = globalenv(), inherits = FALSE)
  on.exit(if (is.null(seed)) {
    if (exists(".Random.seed", envir = globalenv(), inherits = FALSE)) rm(".Random.seed", envir = globalenv())
  } else {
    assign(".Random.seed", seed, envir = globalenv())
  })
  set.seed(seed_value)
  boot <- colMeans(matrix(sample(treated, n2 * B, replace = TRUE), nrow = n2)) - (if (one) mu else colMeans(matrix(sample(control, n1 * B, replace = TRUE), nrow = n1)))
  share <- mean(boot < estimate)
  if (share <= 0 || share >= 1) stop("the bootstrap distribution lies wholly on one side of the estimate, so its bias correction is not defined")
  z0 <- stats::qnorm(share)
  loo <- function(x) (sum(x) - x) / (length(x) - 1)
  jack <- if (one) loo(treated) - mu else c(mean(treated) - loo(control), loo(treated) - mean(control))
  dev <- mean(jack) - jack
  accel <- if (sum(dev^2) > 0) sum(dev^3) / (6 * sum(dev^2)^1.5) else 0
  alpha <- (1 - level) / 2
  adjusted <- function(p) { z <- stats::qnorm(p); stats::pnorm(z0 + (z0 + z) / (1 - accel * (z0 + z))) }
  ci <- as.numeric(stats::quantile(boot, c(adjusted(alpha), adjusted(1 - alpha)), names = FALSE))
  d <- stats::density(boot, bw = "nrd0", n = ESTIMATION_GRID)
  list(estimate = estimate, ci = ci, z0 = z0, acceleration = accel, density = list(x = as.numeric(d$x), y = as.numeric(d$y)), boot_mean = mean(boot), boot_sd = stats::sd(boot))
}

# The comparison of one group with the control, as the reply has it (the Estimation plot of the tests of groups).
# Paired values (the same number, in the same order): the mean of the differences, the pairs resampled (the difference of each pair is the one sample).
estimation_entry <- function(control_id, control, id, treated, level, mu = NULL, paired = FALSE, seed_value = ESTIMATION_SEED) {
  side <- function(id, v) list(id = id, n = length(v), mean = num(if (length(v) > 0L) mean(v) else NA, "no values"), sd = num(if (length(v) > 1L) stats::sd(v) else NA, "needs 2 values"))
  # One sample: the reference is the test value, with no values of its own.
  one <- !is.null(mu)
  entry <- list(id = paste0(control_id, "~", id), a = if (one) list(id = control_id, n = 0L, mean = mu, sd = num(NA, "a test value")) else side(control_id, control), b = side(id, treated))
  if (paired) entry$paired <- TRUE
  too_few <- if (paired && length(treated) < 2L) "the paired comparison needs at least 2 pairs" else if (!one && !paired && length(control) < 2L) "the control has fewer than 2 values" else if (length(treated) < 2L) "this group has fewer than 2 values" else NULL
  if (!is.null(too_few)) return(c(entry, list(unavailable = too_few, warnings = character(), output = "")))
  run <- catching(if (one) bca_mean_difference(NULL, treated, level, mu, seed_value) else if (paired) bca_mean_difference(NULL, treated - control, level, 0, seed_value) else bca_mean_difference(control, treated, level, 0, seed_value))
  if (is.null(run$value)) return(c(entry, list(unavailable = run$error, warnings = run$warnings, output = "")))
  v <- run$value
  printed <- data.frame(`mean difference` = v$estimate, lower = v$ci[1], upper = v$ci[2], `bias z0` = v$z0, acceleration = v$acceleration, check.names = FALSE)
  c(entry, list(
    estimate = list(name = "mean difference", definition = if (one) "mean of the sample minus the test value" else if (paired) "mean of the differences of the pairs (second minus first)" else "mean of the group minus mean of the control", value = num(v$estimate), interval = interval(v$ci), level = level,
                    method = sprintf("BCa bootstrap, %d resamples of %s, seed %d", ESTIMATION_RESAMPLES, if (paired) "the pairs" else "each group", seed_value)),
    bootstrap = list(resamples = ESTIMATION_RESAMPLES, seed = seed_value, bias = num(v$z0), acceleration = num(v$acceleration), mean = num(v$boot_mean), sd = num(v$boot_sd), density = v$density),
    warnings = run$warnings,
    output = paste(utils::capture.output(print(printed, digits = 7, row.names = FALSE)), collapse = "
")))
}

run_response_rate <- function(r, started) {
  results <- lapply(r$ids, function(id) response_rate_group(id, r$events[[id]], r$sizes[[id]], r$interval, r$level))
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  list(
    status = if (all(done)) "ok" else if (any(done)) "partial" else "failed",
    procedure = "response_rate",
    options = list(level = r$level, interval = r$interval),
    results = results,
    adjustment = NULL,
    errors = list(),
    provenance = provenance(started)
  )
}

# ---- Correlation of x with one y series, with rstatix::cor_test for the printed table and stats::cor.test for the numbers
# (rstatix rounds the coefficient to 2 decimals). The pairs are those the browser sent: a row with x or y missing or
# excluded is already left out there, and counted. Pearson: r, t, df, p, and the Fisher z interval of cor.test (4 pairs or
# more); r squared. Spearman: rho and S; the p-value is exact for no ties (R's prho: enumeration up to 9 pairs, an Edgeworth
# series approximation from 10 to 1289) and a t approximation with ties or from 1290 pairs; the interval is an approximation
# (Fisher z with the Bonett-Wright standard error sqrt((1 + rho^2 / 2) / (n - 3))), 4 pairs or more. Kendall: tau-b, T (exact
# below 50 pairs without ties) or z; no interval.
correlation_series <- function(id, x, y, method, sides, level) {
  n <- length(x)
  base <- list(id = id, n = n)
  if (n < 3L) return(c(base, list(unavailable = "the correlation needs at least 3 pairs", unavailableCode = "too_few_pairs")))
  # Constant is "all values equal", not a standard deviation of 0: that is also what stats::sd gives for values near 1e-200.
  if (all(x == x[1])) return(c(base, list(unavailable = "every x value is the same", unavailableCode = "constant_x")))
  if (all(y == y[1])) return(c(base, list(unavailable = "every y value is the same", unavailableCode = "constant_y")))
  alt <- SIDES[[sides]]
  ct <- catching(stats::cor.test(x, y, method = method, alternative = alt, conf.level = level, exact = NULL))
  if (is.null(ct$value)) return(c(base, list(unavailable = ct$error, unavailableCode = "error", warnings = ct$warnings)))
  tt <- ct$value
  rs <- catching(rstatix::cor_test(data.frame(x = x, y = y), vars = "x", vars2 = "y", method = method, alternative = alt, conf.level = level))
  ties <- anyDuplicated(x) > 0 || anyDuplicated(y) > 0
  r <- unname(tt$estimate)
  z_interval <- function(se) {
    if (n < 4L) return(NULL)
    z <- atanh(r)
    q <- if (sides == "two") stats::qnorm(1 - (1 - level) / 2) else stats::qnorm(level)
    lo <- if (sides == "less") -1 else tanh(z - q * se)
    hi <- if (sides == "greater") 1 else tanh(z + q * se)
    c(lo, hi)
  }
  out <- list(method = tt$method, warnings = ct$warnings, output = paste(c(if (!is.null(rs$value)) printed(rs$value), paste(utils::capture.output(print(tt)), collapse = "\n")), collapse = "\n\n"))
  if (method == "pearson") {
    ci <- if (n >= 4L) as.numeric(tt$conf.int) else NULL
    out$statistic <- list(name = "t", value = num(tt$statistic), df = list(num(tt$parameter)))
    out$p <- list(raw = num(tt$p.value), calculation = "t distribution")
    out$estimate <- list(name = "r", value = num(r), interval = if (is.null(ci)) interval(NULL, "needs 4 pairs") else interval(ci), level = level, sides = sides)
    out$intervalMethod <- "Fisher z transformation"
    out$effect <- list(name = "r squared", definition = "r squared", value = num(r^2))
  } else if (method == "spearman") {
    ci <- z_interval(sqrt((1 + r^2 / 2) / (n - 3)))
    exact <- !ties && n < 1290L
    out$statistic <- list(name = "S", value = num(tt$statistic), df = list())
    out$p <- list(raw = num(tt$p.value), calculation = if (!exact) "t approximation (ties or 1290 pairs or more)" else if (n <= 9L) "exact" else "Edgeworth series approximation")
    out$estimate <- list(name = "rho", value = num(r), interval = if (is.null(ci)) interval(NULL, "needs 4 pairs") else interval(ci), level = level, sides = sides)
    out$intervalMethod <- "approximation: Fisher z with the Bonett-Wright standard error"
  } else {
    exact <- !ties && n < 50L
    out$statistic <- list(name = if (exact) "T" else "z", value = num(tt$statistic), df = list())
    out$p <- list(raw = num(tt$p.value), calculation = if (exact) "exact" else "normal approximation")
    out$estimate <- list(name = "tau", value = num(r), interval = interval(NULL, "Kendall's tau has no confidence interval here"), level = level, sides = sides)
  }
  c(base, out)
}

# ---- Linear regression of y on x (stats::lm), for one series: the coefficients with their t tests and intervals, the analysis of
# variance table, R squared and the residual standard error, and the fitted line with the confidence and prediction limits on a grid
# of x that runs over the data and half of its range beyond each end (the graph draws what it needs of it).
lm_series <- function(id, x, y, level) {
  n <- length(x)
  base <- list(id = id, n = n)
  if (n < 3L) return(c(base, list(unavailable = "a line needs at least 3 points", unavailableCode = "too_few_points")))
  if (all(x == x[1])) return(c(base, list(unavailable = "every x value is the same", unavailableCode = "constant_x")))
  data <- data.frame(x = x, y = y)
  fit <- catching(lm(y ~ x, data = data))
  if (is.null(fit$value)) return(c(base, list(unavailable = fit$error, unavailableCode = "error", warnings = fit$warnings)))
  m <- fit$value
  s <- summary(m)
  co <- stats::coef(s)
  ci <- stats::confint(m, level = level)
  coefficient <- function(i, name) list(name = name, estimate = num(co[i, 1]), se = num(co[i, 2]), statistic = num(co[i, 3]), p = num(co[i, 4]), interval = interval(ci[i, ]))
  av <- stats::anova(m)
  anova_row <- function(i, name) list(source = name, df = as.integer(av[i, "Df"]), sumSq = num(av[i, "Sum Sq"]), meanSq = num(av[i, "Mean Sq"]),
                                      statistic = num(av[i, "F value"]), p = num(av[i, "Pr(>F)"]))
  span <- diff(range(x))
  grid <- seq(min(x) - span / 2, max(x) + span / 2, length.out = LM_GRID)
  nd <- data.frame(x = grid)
  conf <- stats::predict(m, nd, interval = "confidence", level = level)
  pred <- suppressWarnings(stats::predict(m, nd, interval = "prediction", level = level))
  column <- function(v) lapply(unname(v), num)
  out <- list(
    df = as.integer(m$df.residual),
    coefficients = list(coefficient(1L, "Intercept"), coefficient(2L, "Slope")),
    anova = list(anova_row(1L, "x"), anova_row(2L, "Residuals")),
    rSquared = num(s$r.squared), adjustedRSquared = num(s$adj.r.squared), sigma = num(s$sigma),
    curve = list(x = column(grid), fit = column(conf[, "fit"]), confLower = column(conf[, "lwr"]), confUpper = column(conf[, "upr"]),
                 predLower = column(pred[, "lwr"]), predUpper = column(pred[, "upr"]), from = num(min(x)), to = num(max(x))),
    warnings = fit$warnings,
    output = paste(c(paste(utils::capture.output(print(s)), collapse = "\n"), paste(utils::capture.output(print(av)), collapse = "\n")), collapse = "\n\n")
  )
  c(base, out)
}

run_lm <- function(r, started) {
  results <- lapply(r$ids, function(id) lm_series(id, r$pairs[[id]]$x, r$pairs[[id]]$y, r$level))
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  list(
    status = if (all(done)) "ok" else if (any(done)) "partial" else "failed",
    procedure = "lm",
    options = list(level = r$level),
    results = results,
    adjustment = NULL,
    errors = list(),
    provenance = provenance(started)
  )
}

# ---- Descriptive statistics of each column, in base R (stats only). Percentiles are of type 6 (the (n + 1) p kind);
# the interval of the mean is t-based; the geometric mean, its SD factor and interval come from the logarithms (all values
# must be above 0); skewness and kurtosis are the sample-adjusted G1 and G2 (as Excel and SPSS give them). A statistic
# that cannot be calculated is NA with the reason.
describe_values <- function(x, level) {
  n <- length(x)
  na <- function(reason) num(NA, reason)
  if (n == 0L) return(list(n = 0L))
  mu <- if (all(x == x[1])) x[1] else mean(x)
  sd_parts <- if (n > 1L) scaled_deviations(x) else NULL
  s <- if (n > 1L) robust_sd(x) else NA_real_
  se <- s / sqrt(n)
  t_crit <- if (n > 1L) stats::qt(1 - (1 - level) / 2, df = n - 1) else NA_real_
  q <- stats::quantile(x, c(0.25, 0.75), type = 6, names = FALSE)
  positive <- all(x > 0)
  log_x <- if (positive) log(x) else NA_real_
  log_mean <- if (positive) mean(log_x) else NA_real_
  log_sd <- if (positive && n > 1L) stats::sd(log_x) else NA_real_
  log_margin <- t_crit * log_sd / sqrt(n)
  # Skewness and kurtosis do not change with the scale, so they are worked out from the scaled deviations (nothing underflows or
  # overflows); they exist when the values are not all equal.
  varies <- !is.null(sd_parts)
  m2 <- if (varies) mean(sd_parts$z^2) else NA_real_
  g1 <- if (varies) mean(sd_parts$z^3) / m2^(3 / 2) else NA_real_
  g2 <- if (varies) mean(sd_parts$z^4) / m2^2 - 3 else NA_real_
  need2 <- "needs 2 values"
  geo <- if (!positive) "needs all values above 0" else need2
  list(
    n = n,
    min = num(min(x)),
    q1 = num(q[1]),
    median = num(stats::median(x)),
    q3 = num(q[2]),
    max = num(max(x)),
    range = num(diff(range(x))),
    mean = num(mu),
    sd = if (n > 1L) num(s) else na(need2),
    sem = if (n > 1L) num(se) else na(need2),
    ciLow = if (n > 1L) num(mu - t_crit * se) else na(need2),
    ciHigh = if (n > 1L) num(mu + t_crit * se) else na(need2),
    cv = if (n > 1L && mu != 0) num(100 * s / mu) else na(if (n > 1L) "the mean is 0" else need2),
    geoMean = if (positive) num(exp(log_mean)) else na("needs all values above 0"),
    geoSdFactor = if (positive && n > 1L) num(exp(log_sd)) else na(geo),
    geoCiLow = if (positive && n > 1L) num(exp(log_mean - log_margin)) else na(geo),
    geoCiHigh = if (positive && n > 1L) num(exp(log_mean + log_margin)) else na(geo),
    skewness = if (n > 2L && varies) num(sqrt(n * (n - 1)) / (n - 2) * g1) else na(if (n > 2L) "all values are equal" else "needs 3 values"),
    kurtosis = if (n > 3L && varies) num((n - 1) * ((n + 1) * g2 + 6) / ((n - 2) * (n - 3))) else na(if (n > 3L) "all values are equal" else "needs 4 values"),
    sum = num(sum(x))
  )
}

# The descriptive statistics of all the columns, and R's printed table of them (as the user's script prints it).
run_descriptive <- function(r, started) {
  stats_of <- lapply(r$ids, function(id) describe_values(r$values[[id]], r$level))
  table <- do.call(cbind, lapply(stats_of, function(s) {
    keys <- c("n", "min", "q1", "median", "q3", "max", "range", "mean", "sd", "sem", "ciLow", "ciHigh", "cv",
              "geoMean", "geoSdFactor", "geoCiLow", "geoCiHigh", "skewness", "kurtosis", "sum")
    vapply(keys, function(k) { v <- s[[k]]; if (is.numeric(v)) as.numeric(v) else NA_real_ }, numeric(1))
  }))
  colnames(table) <- r$ids
  rownames(table) <- c("Number of values", "Minimum", "25% Percentile", "Median", "75% Percentile", "Maximum", "Range", "Mean",
                       "Std. Deviation", "Std. Error of Mean", "Lower CI of mean", "Upper CI of mean", "Coefficient of variation",
                       "Geometric mean", "Geometric SD factor", "Lower CI of geo. mean", "Upper CI of geo. mean", "Skewness", "Kurtosis", "Sum")
  # Shapiro-Wilk of each column and of its logarithms, when asked for.
  none <- list(result = NULL, output = "")
  tests <- if (r$normality || r$lognormality) lapply(r$ids, function(id) list(n = if (r$normality) normality_of(r$values[[id]]) else none, l = if (r$lognormality) lognormality_of(r$values[[id]]) else none)) else NULL
  extra <- if (is.null(tests)) character() else unlist(lapply(seq_along(r$ids), function(i) {
    t <- tests[[i]]
    c(if (nzchar(t$n$output)) paste0("# ", r$ids[[i]], "\n", t$n$output), if (nzchar(t$l$output)) paste0("# ", r$ids[[i]], ", logarithms of the values\n", t$l$output))
  }))
  list(
    status = "ok",
    procedure = "descriptive",
    options = list(level = r$level, normality = r$normality, lognormality = r$lognormality),
    results = lapply(seq_along(r$ids), function(i) c(list(id = r$ids[[i]], stats = stats_of[[i]]),
                                                    if (is.null(tests)) list() else c(if (r$normality) list(normality = tests[[i]]$n$result), if (r$lognormality) list(lognormality = tests[[i]]$l$result)))),
    output = paste(c(utils::capture.output(print(formatC(table, digits = 8, format = "g"), quote = FALSE)), if (length(extra) > 0) c("", extra)), collapse = "\n"),
    errors = list(),
    provenance = provenance(started)
  )
}

# The values of a variable of a matrix: numbers, with null for a cell that is empty; NULL when a cell is anything else.
as_cells <- function(v) {
  if (!is.list(v) && !is.numeric(v)) return(NULL)
  out <- vapply(v, function(x) if (is.null(x)) NA_real_ else if (is.numeric(x) && length(x) == 1L && is.finite(x)) as.numeric(x) else NaN, numeric(1))
  if (any(is.nan(out))) NULL else unname(out)
}

as_values <- function(v) {
  if (!is.list(v) && !is.numeric(v)) return(NULL)
  out <- vapply(v, function(x) if (is.numeric(x) && length(x) == 1L && is.finite(x)) as.numeric(x) else NA_real_, numeric(1))
  if (anyNA(out)) NULL else unname(out)
}

# Reads and checks a request (parsed with simplifyVector = FALSE). The problems found, or the request as R values.
read_request <- function(b) {
  problem <- function(code, message) list(errors = list(list(code = code, message = message)))
  if (!is.list(b) || is.null(names(b))) return(problem("bad_request", "the body must be a JSON object"))
  if (!identical(as.integer(b$protocol %||% NA), PROTOCOL)) return(problem("protocol", "this server speaks protocol 1: reload the page"))
  if (!is.character(b$procedure) || !(b$procedure %in% PROCEDURES)) return(problem("procedure", paste("unknown procedure; known:", paste(PROCEDURES, collapse = ", "))))
  o <- b$options %||% list()
  mu <- o$mu %||% 0
  if (!is.numeric(mu) || length(mu) != 1L || !is.finite(mu)) return(problem("options.mu", "the test value must be a finite number"))
  sides <- o$sides %||% "two"
  if (!is.character(sides) || !(sides %in% names(SIDES))) return(problem("options.sides", "sides must be two, less or greater"))
  level <- o$level %||% 0.95
  if (!is.numeric(level) || length(level) != 1L || !(level > 0 && level < 1)) return(problem("options.level", "the confidence level must be between 0 and 1"))
  normality <- o$normality %||% FALSE
  if (!is.logical(normality) || length(normality) != 1L) return(problem("options.normality", "normality must be true or false"))
  lognormality <- o$lognormality %||% FALSE
  if (!is.logical(lognormality) || length(lognormality) != 1L) return(problem("options.lognormality", "lognormality must be true or false"))
  estimation <- o$estimation %||% FALSE
  if (!is.logical(estimation) || length(estimation) != 1L) return(problem("options.estimation", "estimation must be true or false"))
  seed <- o$seed %||% ESTIMATION_SEED
  if (!is.numeric(seed) || length(seed) != 1L || !is.finite(seed) || seed != round(seed) || seed < 1 || seed > 2147483647) return(problem("options.seed", "seed must be a whole number from 1 to 2147483647"))
  seed <- as.integer(seed)
  adjust <- o$adjust %||% "none"
  if (!is.character(adjust) || !(adjust %in% c("none", "holm"))) return(problem("options.adjust", "adjust must be none or holm"))
  input <- b$input
  if (b$procedure %in% MULTI_GROUP) {
    variances <- o$variances %||% "classic"
    post_hoc <- o$postHoc %||% POST_HOC[[b$procedure]][1]
    if (!is.character(variances) || length(variances) != 1L || !(variances %in% c("classic", "welch"))) return(problem("options.variances", "variances must be classic or welch"))
    if (!is.character(post_hoc) || length(post_hoc) != 1L || !(post_hoc %in% POST_HOC[[b$procedure]])) return(problem("options.postHoc", paste("postHoc must be one of:", paste(POST_HOC[[b$procedure]], collapse = ", "))))
    if (!is.list(input) || !identical(input$design, "multi-group")) return(problem("input.design", "the design must be multi-group"))
    # One family of groups (input.groups), or several (input.families: a category of a grouped table each).
    raw_families <- if (!is.null(input$families)) input$families else list(list(id = "groups", groups = input$groups))
    if (!is.list(raw_families) || length(raw_families) == 0L || length(raw_families) > MAX_FAMILIES) return(problem("input.families", sprintf("there must be 1 to %d families of groups", MAX_FAMILIES)))
    families <- list()
    family_ids <- character()
    total <- 0L
    for (fi in seq_along(raw_families)) {
      fam <- raw_families[[fi]]
      fid <- fam$id
      at <- if (!is.null(input$families)) sprintf("input.families[%d]", fi - 1L) else "input"
      if (!is.character(fid) || length(fid) != 1L || !nzchar(fid) || fid %in% family_ids) return(problem(paste0(at, ".id"), "each family needs an ID of its own"))
      groups <- fam$groups
      if (!is.list(groups) || length(groups) == 0L) return(problem(paste0(at, ".groups"), "there must be at least one group"))
      total <- total + length(groups)
      if (total > MAX_FAMILY_GROUPS) return(problem(paste0(at, ".groups"), sprintf("at most %d groups in all", MAX_FAMILY_GROUPS)))
      ids <- character()
      values <- list()
      for (i in seq_along(groups)) {
        g <- groups[[i]]
        id <- g$id
        if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(problem(sprintf("%s.groups[%d].id", at, i - 1L), "each group needs an ID of its own"))
        v <- as_values(g$values %||% list())
        if (is.null(v)) return(problem(sprintf("%s.groups[%d].values", at, i - 1L), "values must be finite numbers (leave missing values out)"))
        ids <- c(ids, id)
        values[[id]] <- v
      }
      family_ids <- c(family_ids, fid)
      families[[length(families) + 1L]] <- list(id = fid, ids = ids, values = values)
    }
    return(list(procedure = b$procedure, level = as.numeric(level), normality = normality, lognormality = lognormality, variances = variances, post_hoc = post_hoc, families = families, estimation = estimation, seed = seed))
  }
  if (b$procedure %in% c("mcnemar", "cochran_q")) {
    test <- o$test %||% "chisq"
    if (identical(b$procedure, "mcnemar") && (!is.character(test) || length(test) != 1L || !(test %in% MCNEMAR_TESTS))) return(problem("options.test", paste("test must be one of:", paste(MCNEMAR_TESTS, collapse = ", "))))
    if (identical(b$procedure, "mcnemar") && is.list(input) && identical(input$design, "pairs")) {
      # The counts of the four kinds of pair, typed as a 2 x 2 table.
      kinds <- c("both", "firstOnly", "secondOnly", "neither")
      pair <- vapply(kinds, function(k) { v <- input[[k]]; if (is.numeric(v) && length(v) == 1L && is.finite(v) && v == floor(v) && v >= 0 && v <= MAX_COUNT) as.numeric(v) else NA_real_ }, numeric(1))
      if (anyNA(pair)) return(problem("input.pairs", "both, firstOnly, secondOnly and neither must be whole numbers of 0 or more"))
      if (sum(pair) < 1) return(problem("input.pairs", "there must be at least one pair"))
      return(list(procedure = "mcnemar", level = as.numeric(level), test = test, ids = c("first", "second"), counts = pair))
    }
    if (!is.list(input) || !identical(input$design, "matched")) return(problem("input.design", "the design must be matched"))
    conditions <- input$conditions
    least <- 2L
    most <- if (identical(b$procedure, "mcnemar")) 2L else MAX_TABLE_SIDE
    if (!is.list(conditions) || length(conditions) < least || length(conditions) > most) return(problem("input.conditions", if (identical(b$procedure, "mcnemar")) "McNemar's test needs exactly 2 conditions" else sprintf("Cochran's Q needs 2 to %d conditions", MAX_TABLE_SIDE)))
    ids <- character()
    values <- list()
    for (i in seq_along(conditions)) {
      g <- conditions[[i]]
      id <- g$id
      if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(problem(sprintf("input.conditions[%d].id", i - 1L), "each condition needs an ID of its own"))
      v <- g$values
      ok <- is.list(v) && length(v) >= 1L && all(vapply(v, function(x) is.numeric(x) && length(x) == 1L && (x == 0 || x == 1), logical(1)))
      if (!ok) return(problem(sprintf("input.conditions[%d].values", i - 1L), "values must be 0 or 1, one for each subject"))
      ids <- c(ids, id)
      values[[id]] <- as.numeric(unlist(v))
    }
    if (length(unique(lengths(values))) != 1L) return(problem("input.conditions", "every condition needs one value for each subject"))
    counts <- NULL
    if (identical(b$procedure, "mcnemar")) {
      x <- values[[ids[[1]]]]; y <- values[[ids[[2]]]]
      counts <- c(both = sum(x == 1 & y == 1), firstOnly = sum(x == 1 & y == 0), secondOnly = sum(x == 0 & y == 1), neither = sum(x == 0 & y == 0))
    }
    return(list(procedure = b$procedure, level = as.numeric(level), test = test, ids = ids, values = values, counts = counts))
  }
  if (identical(b$procedure, "table_test")) {
    test <- o$test %||% "fisher"
    if (!is.character(test) || length(test) != 1L || !(test %in% COMPARISON_TESTS)) return(problem("options.test", paste("test must be one of:", paste(COMPARISON_TESTS, collapse = ", "))))
    if (!is.list(input) || !identical(input$design, "table")) return(problem("input.design", "the design must be table"))
    rows <- input$rows
    if (!is.list(rows) || length(rows) < 2L) return(problem("input.rows", "there must be at least 2 rows"))
    if (length(rows) > MAX_TABLE_SIDE) return(problem("input.rows", sprintf("at most %d rows", MAX_TABLE_SIDE)))
    row_ids <- vapply(rows, function(x) if (is.character(x) && length(x) == 1L && nzchar(x)) x else NA_character_, character(1))
    if (anyNA(row_ids) || anyDuplicated(row_ids)) return(problem("input.rows", "each row needs an ID of its own"))
    groups <- input$groups
    if (!is.list(groups) || length(groups) < 2L) return(problem("input.groups", "there must be at least 2 groups"))
    if (length(groups) > MAX_TABLE_SIDE) return(problem("input.groups", sprintf("at most %d groups", MAX_TABLE_SIDE)))
    ids <- character()
    counts <- list()
    for (i in seq_along(groups)) {
      g <- groups[[i]]
      id <- g$id
      if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(problem(sprintf("input.groups[%d].id", i - 1L), "each group needs an ID of its own"))
      v <- g$counts
      ok <- is.list(v) && length(v) == length(rows) && all(vapply(v, function(x) is.numeric(x) && length(x) == 1L && is.finite(x) && x == floor(x) && x >= 0 && x <= MAX_COUNT, logical(1)))
      if (!ok) return(problem(sprintf("input.groups[%d].counts", i - 1L), "counts must be whole numbers of 0 or more, one for each row"))
      v <- as.numeric(unlist(v))
      if (sum(v) == 0) return(problem(sprintf("input.groups[%d].counts", i - 1L), "a group needs at least one subject"))
      ids <- c(ids, id)
      counts[[id]] <- v
    }
    if (any(rowSums(do.call(cbind, counts)) == 0)) return(problem("input.rows", "a row needs at least one subject"))
    return(list(procedure = "table_test", level = as.numeric(level), test = test, rows = row_ids, ids = ids, counts = counts))
  }
  if (b$procedure %in% c("response_rate", "two_by_two", "proportion_trend")) {
    two <- identical(b$procedure, "two_by_two")
    interval <- o$interval %||% "clopper_pearson"
    if (!two && (!is.character(interval) || length(interval) != 1L || !(interval %in% RESPONSE_INTERVALS))) return(problem("options.interval", paste("interval must be one of:", paste(RESPONSE_INTERVALS, collapse = ", "))))
    test <- o$test %||% "fisher"
    if (two && (!is.character(test) || length(test) != 1L || !(test %in% COMPARISON_TESTS))) return(problem("options.test", paste("test must be one of:", paste(COMPARISON_TESTS, collapse = ", "))))
    if (!is.list(input) || !identical(input$design, "counts")) return(problem("input.design", "the design must be counts"))
    groups <- input$groups
    if (!is.list(groups) || length(groups) == 0L) return(problem("input.groups", "there must be at least one group"))
    if (length(groups) > MAX_COUNT_GROUPS) return(problem("input.groups", sprintf("at most %d groups", MAX_COUNT_GROUPS)))
    if (two && length(groups) != 2L) return(problem("input.groups", "a comparison needs exactly 2 groups"))
    if (identical(b$procedure, "proportion_trend") && length(groups) < 2L) return(problem("input.groups", "a trend needs at least 2 groups"))
    whole <- function(v) is.numeric(v) && length(v) == 1L && is.finite(v) && v == floor(v) && v >= 0 && v <= MAX_COUNT
    ids <- character()
    events <- list()
    sizes <- list()
    for (i in seq_along(groups)) {
      g <- groups[[i]]
      id <- g$id
      if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(problem(sprintf("input.groups[%d].id", i - 1L), "each group needs an ID of its own"))
      if (!whole(g$n) || g$n < 1) return(problem(sprintf("input.groups[%d].n", i - 1L), "n must be a whole number of 1 or more"))
      if (!whole(g$events) || g$events > g$n) return(problem(sprintf("input.groups[%d].events", i - 1L), "events must be a whole number from 0 to n"))
      ids <- c(ids, id)
      events[[id]] <- as.numeric(g$events)
      sizes[[id]] <- as.numeric(g$n)
    }
    return(list(procedure = b$procedure, level = as.numeric(level), interval = interval, test = test, ids = ids, events = events, sizes = sizes))
  }
  if (identical(b$procedure, "lm")) {
    if (!is.list(input) || !identical(input$design, "xy")) return(problem("input.design", "the design must be xy"))
    series <- input$series
    if (!is.list(series) || length(series) == 0L) return(problem("input.series", "there must be at least one series"))
    ids <- character()
    pairs <- list()
    for (i in seq_along(series)) {
      g <- series[[i]]
      id <- g$id
      if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(problem(sprintf("input.series[%d].id", i - 1L), "each series needs an ID of its own"))
      x <- as_values(g$x %||% list())
      y <- as_values(g$y %||% list())
      if (is.null(x) || is.null(y)) return(problem(sprintf("input.series[%d]", i - 1L), "x and y must be finite numbers (leave missing values out)"))
      if (length(x) != length(y)) return(problem(sprintf("input.series[%d]", i - 1L), "x and y must have the same number of values"))
      ids <- c(ids, id)
      pairs[[id]] <- list(x = x, y = y)
    }
    return(list(procedure = "lm", level = as.numeric(level), ids = ids, pairs = pairs))
  }
  if (identical(b$procedure, "correlation")) {
    method <- o$method %||% "pearson"
    if (!is.character(method) || length(method) != 1L || !(method %in% CORRELATION_METHODS)) return(problem("options.method", "method must be pearson, spearman or kendall"))
    if (is.list(input) && identical(input$design, "matrix")) {
      variables <- input$variables
      if (!is.list(variables) || length(variables) < 2L) return(problem("input.variables", "there must be at least 2 variables"))
      if (length(variables) > MAX_MATRIX_VARIABLES) return(problem("input.variables", sprintf("at most %d variables", MAX_MATRIX_VARIABLES)))
      ids <- character()
      cells <- list()
      for (i in seq_along(variables)) {
        v <- variables[[i]]
        id <- v$id
        if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(problem(sprintf("input.variables[%d].id", i - 1L), "each variable needs an ID of its own"))
        x <- as_cells(v$values %||% list())
        if (is.null(x)) return(problem(sprintf("input.variables[%d].values", i - 1L), "values must be numbers or null for an empty cell"))
        if (length(cells) > 0L && length(x) != length(cells[[1]])) return(problem(sprintf("input.variables[%d].values", i - 1L), "every variable must have the same number of rows"))
        ids <- c(ids, id)
        cells[[id]] <- x
      }
      pair_ids <- character()
      pairs <- list()
      for (i in seq_len(length(ids) - 1L)) for (j in (i + 1L):length(ids)) {
        keep <- !is.na(cells[[ids[i]]]) & !is.na(cells[[ids[j]]])
        pid <- paste0(ids[i], "~", ids[j])
        pair_ids <- c(pair_ids, pid)
        pairs[[pid]] <- list(x = cells[[ids[i]]][keep], y = cells[[ids[j]]][keep], a = ids[i], b = ids[j])
      }
      return(list(procedure = "correlation", mu = 0, sides = sides, level = as.numeric(level), adjust = adjust, normality = FALSE, lognormality = FALSE, method = method, design = "matrix", ids = pair_ids, pairs = pairs))
    }
    if (!is.list(input) || !identical(input$design, "xy")) return(problem("input.design", "the design must be xy or matrix"))
    series <- input$series
    if (!is.list(series) || length(series) == 0L) return(problem("input.series", "there must be at least one series"))
    ids <- character()
    pairs <- list()
    for (i in seq_along(series)) {
      g <- series[[i]]
      id <- g$id
      if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(problem(sprintf("input.series[%d].id", i - 1L), "each series needs an ID of its own"))
      x <- as_values(g$x %||% list())
      y <- as_values(g$y %||% list())
      if (is.null(x) || is.null(y)) return(problem(sprintf("input.series[%d]", i - 1L), "x and y must be finite numbers (leave missing values out)"))
      if (length(x) != length(y)) return(problem(sprintf("input.series[%d]", i - 1L), "x and y must have the same number of values"))
      ids <- c(ids, id)
      pairs[[id]] <- list(x = x, y = y)
    }
    return(list(procedure = "correlation", mu = 0, sides = sides, level = as.numeric(level), adjust = adjust, normality = FALSE, lognormality = FALSE, method = method, design = "xy", ids = ids, pairs = pairs))
  }
  if (b$procedure %in% TWO_GROUP) {
    paired <- o$paired %||% FALSE
    variances <- o$variances %||% "welch"
    hedges <- o$hedges %||% FALSE
    if (!is.logical(paired) || length(paired) != 1L) return(problem("options.paired", "paired must be true or false"))
    if (!is.character(variances) || length(variances) != 1L || !(variances %in% c("welch", "student", "levene"))) return(problem("options.variances", "variances must be welch, student or levene"))
    if (!is.logical(hedges) || length(hedges) != 1L) return(problem("options.hedges", "hedges must be true or false"))
    if (!is.list(input) || !identical(input$design, "two-group")) return(problem("input.design", "the design must be two-group"))
    comparisons <- input$comparisons
    if (!is.list(comparisons) || length(comparisons) == 0L) return(problem("input.comparisons", "there must be at least one comparison"))
    ids <- character()
    pairs <- list()
    for (i in seq_along(comparisons)) {
      cmp <- comparisons[[i]]
      id <- cmp$id
      if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(problem(sprintf("input.comparisons[%d].id", i - 1L), "each comparison needs an ID of its own"))
      sides_of <- list()
      for (w in c("a", "b")) {
        g <- cmp[[w]]
        gid <- g$id
        if (!is.character(gid) || length(gid) != 1L || !nzchar(gid)) return(problem(sprintf("input.comparisons[%d].%s.id", i - 1L, w), "each group needs an ID"))
        v <- as_values(g$values %||% list())
        if (is.null(v)) return(problem(sprintf("input.comparisons[%d].%s.values", i - 1L, w), "values must be finite numbers (leave missing values out)"))
        sides_of[[w]] <- list(id = gid, values = v)
      }
      if (paired && length(sides_of$a$values) != length(sides_of$b$values)) return(problem(sprintf("input.comparisons[%d]", i - 1L), "paired groups must have the same number of values"))
      ids <- c(ids, id)
      pairs[[id]] <- sides_of
    }
    return(list(procedure = b$procedure, mu = 0, sides = sides, level = as.numeric(level), adjust = adjust, normality = normality, lognormality = lognormality, paired = paired, variances = variances, hedges = hedges, estimation = estimation, seed = seed, ids = ids, pairs = pairs))
  }
  design <- if (b$procedure == "descriptive") "columns" else "one-sample"
  if (!is.list(input) || !identical(input$design, design)) return(problem("input.design", paste("the design must be", design)))
  groups <- input$groups
  if (!is.list(groups) || length(groups) == 0L) return(problem("input.groups", "there must be at least one group"))
  ids <- character()
  values <- list()
  for (i in seq_along(groups)) {
    g <- groups[[i]]
    id <- g$id
    if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(problem(sprintf("input.groups[%d].id", i - 1L), "each group needs an ID of its own"))
    v <- as_values(g$values %||% list())
    if (is.null(v)) return(problem(sprintf("input.groups[%d].values", i - 1L), "values must be finite numbers (leave missing values out)"))
    ids <- c(ids, id)
    values[[id]] <- v
  }
  list(procedure = b$procedure, mu = as.numeric(mu), sides = sides, level = as.numeric(level), adjust = adjust, normality = normality, lognormality = lognormality, estimation = estimation, seed = seed, ids = ids, values = values)
}

# The provenance of a run: what calculated it.
provenance <- function(started) {
  blas <- extSoftVersion()[["BLAS"]]
  present(list(
    build = Sys.getenv("OCTAVA_BUILD", ""),
    protocol = PROTOCOL,
    contract = CONTRACT_VERSION,
    r = as.character(getRversion()),
    platform = R.version$platform,
    lapack = La_version(),
    blas = if (nzchar(blas)) basename(blas) else "R's own",
    time = format(started, "%Y-%m-%dT%H:%M:%OS3Z", tz = "UTC"),
    durationMs = round(as.numeric(difftime(Sys.time(), started, units = "secs")) * 1000, 1),
    # The process and the start in microseconds: unique for one R process, and it uses no random numbers (R's random
    # state belongs to the procedures).
    requestId = sprintf("%d-%.0f", Sys.getpid(), as.numeric(started) * 1e6)
  )) |> c(list(packages = list(stats = as.character(utils::packageVersion("stats")),
                                rstatix = if (has_rstatix) as.character(utils::packageVersion("rstatix")) else "not installed",
                                plumber2 = as.character(utils::packageVersion("plumber2")),
                                jsonlite = as.character(utils::packageVersion("jsonlite")))))
}

# Runs a checked request. The status is ok when every group has its result, partial when some have none, failed when none do.
run_request <- function(r) {
  started <- Sys.time()
  if (r$procedure == "descriptive") return(run_descriptive(r, started))
  if (r$procedure %in% MULTI_GROUP) return(run_multi_group(r, started))
  if (identical(r$procedure, "lm")) return(run_lm(r, started))
  if (identical(r$procedure, "response_rate")) return(run_response_rate(r, started))
  if (identical(r$procedure, "two_by_two")) return(run_two_by_two(r, started))
  if (identical(r$procedure, "table_test")) return(run_table_test(r, started))
  if (identical(r$procedure, "mcnemar")) return(run_mcnemar(r, started))
  if (identical(r$procedure, "cochran_q")) return(run_cochran_q(r, started))
  if (identical(r$procedure, "proportion_trend")) return(run_proportion_trend(r, started))
  two_group <- r$procedure %in% TWO_GROUP
  correlation <- identical(r$procedure, "correlation")
  results <- lapply(r$ids, function(id) {
    if (correlation) {
      cp <- r$pairs[[id]]
      g <- correlation_series(id, cp$x, cp$y, r$method, r$sides, r$level)
      # A pair of a matrix names its two variables.
      if (!is.null(cp$a)) g <- c(list(id = g$id, a = cp$a, b = cp$b), g[names(g) != "id"])
      return(g)
    }
    if (two_group) {
      cmp <- r$pairs[[id]]
      g <- two_group_comparison(r$procedure, id, cmp$a, cmp$b, r$paired, r$variances, r$hedges, r$sides, r$level)
      if (isTRUE(r$estimation)) g$estimation <- estimation_entry(cmp$a$id, cmp$a$values, cmp$b$id, cmp$b$values, r$level, paired = r$paired, seed_value = r$seed)
      if (r$normality || r$lognormality) {
        # The Shapiro-Wilk tests are of the values of each group (and of their logarithms, when asked for); of the
        # differences when the groups are paired (the assumption of the paired t test is about them; no lognormality).
        out <- character()
        if (r$paired) {
          if (r$normality) {
            sw <- normality_of(cmp$a$values - cmp$b$values)
            g$differences <- list(normality = sw$result)
            if (nzchar(sw$output)) out <- c(out, paste0("Differences (A - B):\n", sw$output))
          }
        } else {
          for (w in c("a", "b")) {
            if (r$normality) {
              sw <- normality_of(cmp[[w]]$values)
              g[[w]]$normality <- sw$result
              if (nzchar(sw$output)) out <- c(out, paste0("Group ", toupper(w), ":\n", sw$output))
            }
            if (r$lognormality) {
              lw <- lognormality_of(cmp[[w]]$values)
              g[[w]]$lognormality <- lw$result
              if (nzchar(lw$output)) out <- c(out, paste0("Logarithms of group ", toupper(w), ":\n", lw$output))
            }
          }
        }
        g$output <- paste(c(g$output %||% character(), out), collapse = "\n")
      }
      return(g)
    }
    g <- one_sample_group(r$procedure, id, r$values[[id]], r$mu, r$sides, r$level)
    if (isTRUE(r$estimation) && r$procedure %in% c("one_sample_t", "wilcoxon_signed_rank")) g$estimation <- estimation_entry("reference", NULL, id, r$values[[id]], r$level, r$mu, seed_value = r$seed)
    if (r$normality || r$lognormality) {
      sw <- if (r$normality) normality_of(r$values[[id]]) else list(result = NULL, output = "")
      lw <- if (r$lognormality) lognormality_of(r$values[[id]]) else list(result = NULL, output = "")
      if (r$normality) g$normality <- sw$result
      if (r$lognormality) g$lognormality <- lw$result
      g$output <- paste(c(g$output %||% character(), if (nzchar(sw$output)) sw$output,
                          if (nzchar(lw$output)) paste0("Logarithms of the values:\n", lw$output)), collapse = "\n")
    }
    g
  })
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  adjustment <- NULL
  if (r$adjust == "holm" && any(done)) {
    raw <- vapply(results[done], function(g) g$p$raw, numeric(1))
    adjusted <- rstatix::adjust_pvalue(data.frame(p = raw), p.col = "p", method = "holm")$p.adj
    k <- 0L
    for (i in which(done)) {
      k <- k + 1L
      results[[i]]$p$adjusted <- num(adjusted[k])
    }
    adjustment <- list(method = "holm", controls = "family-wise error rate", family = as.list(r$ids[done]), size = sum(done))
  }
  list(
    status = if (all(done)) "ok" else if (any(done)) "partial" else "failed",
    procedure = r$procedure,
    options = c(list(mu = r$mu, sides = r$sides, level = r$level, adjust = r$adjust, normality = r$normality, lognormality = r$lognormality),
                   if (two_group) list(paired = r$paired, variances = r$variances, hedges = r$hedges),
                   if (correlation) list(method = r$method, design = r$design)),
    results = results,
    adjustment = adjustment,
    errors = list(),
    provenance = provenance(started)
  )
}

#* Server settings, applied before the API starts.
#* @plumber
function(api) {
  # No documentation page (/__docs__/) and no /openapi.json. Setting it here because plumber2 0.2.0 ignores
  # api(doc_type = NULL): Plumber2$new() only sets the type when it is not NULL, so the default "rapidoc" stays.
  api$doc_type <- NULL
  # No cookie: fiery's default client id sets a "fiery_id" cookie on every reply. Nothing here uses client ids.
  api$set_client_id_converter(function(request) "anonymous")
  api
}

#* Liveness: answers while R is running. Takes no input and returns only the status.
#* @get /health
#* @serializer unboxedJSON
function() {
  list(status = "ok")
}

#* What the server runs: the version of R and its release date, the platform, the linear algebra libraries, the packages
#* of the API and the machine (system, CPU, cores, threads, memory in bytes). Takes no input and does no work (no
#* benchmark, no allocation), so it is cheap to ask; Info -> R shows it. BLAS is the file name of an external BLAS, or ""
#* when R uses its own; no paths are sent. The available memory is read at each request, on Linux only.
#* @get /version
#* @serializer unboxedJSON
function() {
  blas <- extSoftVersion()[["BLAS"]]
  list(
    r = list(
      version = as.character(getRversion()),
      date = sprintf("%s-%s-%s", R.version$year, R.version$month, R.version$day),
      platform = R.version$platform,
      bits = 8L * .Machine$sizeof.pointer,
      lapack = La_version(),
      blas = if (nzchar(blas)) basename(blas) else ""
    ),
    packages = list(plumber2 = as.character(packageVersion("plumber2"))),
    machine = present(c(machine_facts, list(memoryAvailable = if (on_windows) NA else read_or_na(meminfo_bytes("MemAvailable")))))
  )
}

#* The benchmark of Info -> Benchmark (see run_benchmark above): the steps with their mean time and standard error in ms.
#* Takes no input; it runs each time it is asked.
#* @get /benchmark
#* @serializer unboxedJSON
function() {
  list(runs = BENCH_RUNS, steps = run_benchmark())
}

#* Runs one statistical procedure on the numbers sent (see "Statistical tests" above). A body that is not JSON or not a
#* valid request gets 400, another protocol 409, each with status "failed" and the errors; a run that R could not finish
#* gets 500. The raw body is read with jsonlite (simplifyVector = FALSE) so that the groups keep their shape.
#* @post /v1/run
#* @serializer exactJSON
function(request, response) {
  failed <- function(status, errors) {
    response$status <- status
    list(status = "failed", errors = errors)
  }
  body <- tryCatch(jsonlite::fromJSON(rawToChar(request$body_raw), simplifyVector = FALSE), error = function(e) NULL)
  if (is.null(body)) return(failed(400L, list(list(code = "bad_json", message = "the body is not JSON"))))
  r <- read_request(body)
  if (!is.null(r$errors)) return(failed(if (r$errors[[1]]$code == "protocol") 409L else 400L, r$errors))
  if (!has_rstatix && !(r$procedure %in% c("descriptive", "response_rate", "two_by_two", "table_test", "proportion_trend", "mcnemar", "lm"))) return(failed(500L, list(list(code = "no_rstatix", message = "the R package rstatix is not installed on the server"))))
  done <- catching(run_request(r))
  if (is.null(done$value)) return(failed(500L, list(list(code = "r_error", message = done$error))))
  done$value
}
