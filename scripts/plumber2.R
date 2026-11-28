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
CONTRACT_VERSION <- 5L
TWO_GROUP <- c("two_sample_t", "two_sample_wilcoxon")
PROCEDURES <- c("one_sample_t", "wilcoxon_signed_rank", TWO_GROUP, "descriptive")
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

# The three numbers every group of a test is described by, in the browser's results.
basic_describe <- function(x) {
  n <- length(x)
  list(mean = num(if (n > 0) mean(x) else NA, "no values"),
       sd = num(if (n > 1) stats::sd(x) else NA, "needs 2 values"),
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
                      se = num(stats::sd(x) / sqrt(n))),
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
    calculation <- if (length(x) < 50L && length(y) < 50L && !ties) "exact" else "normal approximation with continuity correction"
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

# ---- Descriptive statistics of each column, in base R (stats only). Percentiles are of type 6 (the (n + 1) p kind);
# the interval of the mean is t-based; the geometric mean, its SD factor and interval come from the logarithms (all values
# must be above 0); skewness and kurtosis are the sample-adjusted G1 and G2 (as Excel and SPSS give them). A statistic
# that cannot be calculated is NA with the reason.
describe_values <- function(x, level) {
  n <- length(x)
  na <- function(reason) num(NA, reason)
  if (n == 0L) return(list(n = 0L))
  mu <- mean(x)
  s <- if (n > 1L) stats::sd(x) else NA_real_
  se <- s / sqrt(n)
  t_crit <- if (n > 1L) stats::qt(1 - (1 - level) / 2, df = n - 1) else NA_real_
  q <- stats::quantile(x, c(0.25, 0.75), type = 6, names = FALSE)
  positive <- all(x > 0)
  log_x <- if (positive) log(x) else NA_real_
  log_mean <- if (positive) mean(log_x) else NA_real_
  log_sd <- if (positive && n > 1L) stats::sd(log_x) else NA_real_
  log_margin <- t_crit * log_sd / sqrt(n)
  centered <- x - mu
  m2 <- mean(centered^2)
  g1 <- mean(centered^3) / m2^(3 / 2)
  g2 <- mean(centered^4) / m2^2 - 3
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
    skewness = if (n > 2L && m2 > 0) num(sqrt(n * (n - 1)) / (n - 2) * g1) else na(if (n > 2L) "all values are equal" else "needs 3 values"),
    kurtosis = if (n > 3L && m2 > 0) num((n - 1) * ((n + 1) * g2 + 6) / ((n - 2) * (n - 3))) else na(if (n > 3L) "all values are equal" else "needs 4 values"),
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
  tests <- if (r$normality) lapply(r$ids, function(id) list(n = normality_of(r$values[[id]]), l = lognormality_of(r$values[[id]]))) else NULL
  extra <- if (is.null(tests)) character() else unlist(lapply(seq_along(r$ids), function(i) {
    t <- tests[[i]]
    c(if (nzchar(t$n$output)) paste0("# ", r$ids[[i]], "\n", t$n$output), if (nzchar(t$l$output)) paste0("# ", r$ids[[i]], ", logarithms of the values\n", t$l$output))
  }))
  list(
    status = "ok",
    procedure = "descriptive",
    options = list(level = r$level, normality = r$normality),
    results = lapply(seq_along(r$ids), function(i) c(list(id = r$ids[[i]], stats = stats_of[[i]]),
                                                    if (is.null(tests)) list() else list(normality = tests[[i]]$n$result, lognormality = tests[[i]]$l$result))),
    output = paste(c(utils::capture.output(print(formatC(table, digits = 8, format = "g"), quote = FALSE)), if (length(extra) > 0) c("", extra)), collapse = "\n"),
    errors = list(),
    provenance = provenance(started)
  )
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
  adjust <- o$adjust %||% "none"
  if (!is.character(adjust) || !(adjust %in% c("none", "holm"))) return(problem("options.adjust", "adjust must be none or holm"))
  input <- b$input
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
    return(list(procedure = b$procedure, mu = 0, sides = sides, level = as.numeric(level), adjust = adjust, normality = normality, paired = paired, variances = variances, hedges = hedges, ids = ids, pairs = pairs))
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
  list(procedure = b$procedure, mu = as.numeric(mu), sides = sides, level = as.numeric(level), adjust = adjust, normality = normality, ids = ids, values = values)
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
  two_group <- r$procedure %in% TWO_GROUP
  results <- lapply(r$ids, function(id) {
    if (two_group) {
      cmp <- r$pairs[[id]]
      g <- two_group_comparison(r$procedure, id, cmp$a, cmp$b, r$paired, r$variances, r$hedges, r$sides, r$level)
      if (r$normality) {
        # The Shapiro-Wilk tests are of the values of each group; of the differences when the groups are paired (the
        # assumption of the paired t test is about them).
        out <- character()
        if (r$paired) {
          sw <- normality_of(cmp$a$values - cmp$b$values)
          g$differences <- list(normality = sw$result)
          if (nzchar(sw$output)) out <- c(out, paste0("Differences (A - B):\n", sw$output))
        } else {
          for (w in c("a", "b")) {
            sw <- normality_of(cmp[[w]]$values)
            lw <- lognormality_of(cmp[[w]]$values)
            g[[w]]$normality <- sw$result
            g[[w]]$lognormality <- lw$result
            if (nzchar(sw$output)) out <- c(out, paste0("Group ", toupper(w), ":\n", sw$output))
            if (nzchar(lw$output)) out <- c(out, paste0("Logarithms of group ", toupper(w), ":\n", lw$output))
          }
        }
        g$output <- paste(c(g$output %||% character(), out), collapse = "\n")
      }
      return(g)
    }
    g <- one_sample_group(r$procedure, id, r$values[[id]], r$mu, r$sides, r$level)
    if (r$normality) {
      sw <- normality_of(r$values[[id]])
      lw <- lognormality_of(r$values[[id]])
      g$normality <- sw$result
      g$lognormality <- lw$result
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
    options = c(list(mu = r$mu, sides = r$sides, level = r$level, adjust = r$adjust, normality = r$normality),
                   if (two_group) list(paired = r$paired, variances = r$variances, hedges = r$hedges)),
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
  if (!has_rstatix && r$procedure != "descriptive") return(failed(500L, list(list(code = "no_rstatix", message = "the R package rstatix is not installed on the server"))))
  done <- catching(run_request(r))
  if (is.null(done$value)) return(failed(500L, list(list(code = "r_error", message = done$error))))
  done$value
}
