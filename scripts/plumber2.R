# OctavaPlot statistics API (plumber2). The same file runs on Windows (development) and on the VPS.
#
# Windows, from the repository root (Rscript is in C:\Program Files\R\R-<version>\bin unless that folder is on PATH):
#   Rscript -e "plumber2::api('scripts/plumber2.R') |> plumber2::api_run(host = '127.0.0.1', port = 51000)"
# VPS: the systemd unit octava-stats.service runs the same call in /opt/octava-stats.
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
# two-group test (independent) has `estimation`, the mean difference of group A against group B (the control, since 25 December 2026, so that it is first minus second as the test's) with a BCa bootstrap interval (5000
# resamples, fixed seed) and the density of the bootstrap distribution; the result of a test of three or more groups has `estimation`, a list of the same
# for each group against the first.
# 20 (12 Dec 2026): the Estimation plot of the rank tests (two_sample_wilcoxon, kruskal, wilcoxon_signed_rank) is based on ranks: `estimation.ranked` is
# "pooled" (the midranks of the values of the groups compared, together; the estimate is the difference of mean ranks) or "signed" (one sample: the signed
# ranks sign(x - mu) * rank(|x - mu|), the estimate the mean signed rank), and each side has `ranks`, the numbers the plot draws.
# 21 (12 Dec 2026): the log-rank test of survival data (procedure logrank, input.design "survival": groups with times and events 1 = event, 0 = censored;
# options.weights "logrank" (Mantel-Cox) or "peto" (Peto-Peto, Fleming-Harrington rho = 1, which weights early events more); survival::survdiff), with the number
# of events and the expected number in each group, the median survival of each (survfit, log-log interval), for two groups the hazard ratio of the second over the
# first (survival::coxph, Wald interval), and for three or more groups every pair of groups tested, with a Holm adjustment.
# 22 (12 Dec 2026): the tests that compare three or more groups of counts have the pairs tested after them: the test of a whole table (table_test) and Cochran's Q test (cochran_q) send
# `pairwise`, every pair of groups (conditions) with a statistic, a p-value and a p-value adjusted by Holm's method over the pairs: for a table the same test as the whole (Fisher's exact
# or chi-squared) on the two columns; for Cochran's Q McNemar's chi-squared test (stats::mcnemar.test, continuity correction) of the two conditions. A pair with no test says why.
# 23 (12 Dec 2026): repeated measures of one group of subjects under three or more conditions (procedures rm_anova and friedman; input.design "repeated": conditions with the values of the same subjects in the same order):
# the one-way repeated-measures ANOVA (sums of squares worked out directly: F, generalized and partial eta squared, Mauchly's test of sphericity, the Greenhouse-Geisser and Huynh-Feldt epsilons and corrected p-values)
# and the Friedman rank sum test (stats::friedman.test, Kendall's W); options.postHoc "pairwise" tests every pair of conditions (paired t tests after the ANOVA, paired Wilcoxon signed-rank tests after Friedman's test), with a Holm adjustment.
# 24 (12 Dec 2026): assumption checks of the columns of a column table (procedure assumptions, input.design "columns", options.center "median" or "mean"): for each column the Shapiro-Wilk test and the outliers
# by Tukey's fences (1.5 and 3 times the interquartile range, as rstatix::identify_outliers); for two or more columns with two values each the equality of variances by Levene's test (about the median:
# Brown-Forsythe, or the mean), Bartlett's test and the Fligner-Killeen test, for exactly two columns also the F test of two variances (var.test, with the ratio and its interval) and the two-sample
# Kolmogorov-Smirnov test (ks.test) of whether the two have one distribution.
# 25 (12 Dec 2026): options.adjust of the one-sample test, the tests of two groups (grouped tables) and the correlation takes none, holm, bonferroni, hochberg, hommel or bh (Benjamini-Hochberg, which
# controls the false discovery rate); the reply's adjustment names it.
# 26 (12 Dec 2026): the two-way ANOVA (procedure twoway, input.design "twoway": cells with a row level, a column level and their values; options.ssType "II" or "III", options.postHoc "none", "tukey",
# "series" or "categories"): the factorial model y ~ row * column with replicates in every cell, balanced or not; sums of squares of type III (sum-to-zero contrasts, drop1) or type II (differences of residual sums of squares),
# F tests, partial eta squared, Levene's test of the cells and the Shapiro-Wilk test of the residuals; postHoc tukey: Tukey's HSD of the main effects; series / categories: the columns within each row (or the rows within each column)
# compared by t tests with the pooled error of the model, Holm-adjusted over the comparisons.
# 27 (12 Dec 2026): the two-way ANOVA with repeated measures on the rows (options.repeated true, input.design "mixed": rows = the repeated factor, columns = the groups of subjects, subjects = [{id, column, values: one for each row}]): the mixed
# design, a between-subjects factor and a within-subjects factor, type III, balanced or not: F tests of the groups (on the subject means), the rows and their interaction with the error terms subjects and residuals, partial eta squared,
# Mauchly's test of sphericity and the Greenhouse-Geisser and Huynh-Feldt corrected p-values of the rows and the interaction; postHoc series (the groups compared at each row, Welch t tests) or categories (the rows compared in each group,
# paired t tests), Holm-adjusted. Equal to rstatix::anova_test(wid, between, within, type = 3). Every term of a twoway reply has dfError.
# 28 (13 Dec 2026): the sign test (procedures sign_test, one sample: the median against the test value; paired_sign_test, two groups, paired only: the median of the differences, first minus second; rstatix::sign_test, an exact binomial test of
# the signs with the order-statistic interval of the median; zeros are left out, the reply has the signs above, below and zero); the Conover-Iman post-test of Kruskal-Wallis (postHoc conover: rstatix::conover_test on the pooled ranks,
# Holm; the estimate is the difference of the mean ranks); the standardised residuals of the test of a whole table (table_test: stats::chisq.test()$stdres, with the critical value 1.96 and its Bonferroni value for the number of cells).
# 29 (17 Dec 2026): the survival analysis (logrank) also sends `cox`, the Cox proportional hazards model with the group as a factor (survival::coxph, Efron ties): the hazard ratio of each group
# over the first with its Wald interval, z and p, the likelihood-ratio, Wald and score tests of the whole model, the concordance, and the test of proportional hazards (survival::cox.zph, global);
# and `rmst`, the restricted mean survival time up to tau (options.tau, a number above 0; absent = the shortest of the longest times of the groups) of each group (the area under the Kaplan-Meier curve,
# survfit's summary(rmean = tau), with its standard error and a normal interval) and of the difference of each group from the first (the standard errors of independent groups added, a z test).
# 30 (17 Dec 2026): the survival analysis (logrank) has two more tests (options.weights "gehan": the Gehan-Breslow-Wilcoxon test, every event time weighted by the number at risk, the statistic and its variance
# worked out here because survdiff has no such weights; "trend": the log-rank test for trend, the groups' observed minus expected events weighted by their place 1, 2, 3 ... in the request, one degree of freedom, 3 or more groups);
# options.reference, the ID of the group the hazard ratios and the restricted mean survival time differences are against (absent = the first); and for two groups `mantelHaenszel`, the hazard ratio exp(-(O - E) / V) of the
# other group over the reference from the log-rank statistics (survdiff, rho = 0), with an interval from sqrt(V). The pairs of the Gehan-Breslow-Wilcoxon test are of the same test, those of the trend test log-rank.
# 31 (17 Dec 2026): nonlinear regression (procedure nonlinear, input.design "xy": series with x and y, as lm; options.model "dr4" (four-parameter dose-response), "dr3" (three parameters, the Hill slope fixed at 1 or -1 by the trend of the data), "dr5" (five parameters: an asymmetry S, key sym; added 25 Dec 2026), "hyperbola"
# (Bmax x / (Kd + x): one-site binding, Michaelis-Menten), "expDecay" (plateau + (Y0 - plateau) exp(-K x)) or "expGrowth" (Y0 exp(K x)); options.xScale "conc" (X is the concentration; points with X <= 0 are left out of a dose-response fit) or "log10" (X is the
# logarithm of the concentration; the dose-response curve has LogEC50); options.ecx, a percent above 0 and below 100, adds the ECx of a dose-response curve): stats::nls for each series, the coefficients with asymptotic standard errors, t tests and
# intervals, the derived quantities (EC50 from LogEC50, the span, ECx, half-life or doubling time) with intervals, R squared, adjusted R squared, the residual standard error, the curve on a grid of x with its confidence and prediction limits
# (the delta method), and, for two or more series, `comparison`: the extra sum-of-squares F test of each parameter being the same in all the series, and of all of them together.
# 32 (17 Dec 2026): simple logistic regression (procedure logistic, input.design "xy" as lm, every Y 0 or 1; options.xAt, a percent above 0 and below 100, adds the X at that probability to the X at 50%):
# stats::glm (binomial, logit) of each series, the coefficients with Wald z tests and profile-likelihood intervals (Wald intervals when the profile fails: intervalMethod), the odds ratio of one unit of X,
# the X at a probability with a delta-method interval, the likelihood-ratio test of the slope, Tjur's R squared and the AIC; a series whose 0s and 1s an X separates (complete or quasi-complete separation)
# is refused. Multiple linear regression (procedure multiple_lm, input.design "variables": variables [{id, values: numbers or null}]; options.dependent, the ID of one variable, options.predictors, the IDs
# of one or more others): stats::lm on the complete rows, the coefficients with t tests, intervals and variance inflation factors, R squared, adjusted R squared, the residual standard error and the F test
# of the model; a predictor that is constant on those rows or a combination of the others is named (aliased). The area under the curve (procedure auc, input.design "xy" as lm; options.baseline, default 0):
# the trapezoidal rule on the mean Y at each distinct X, the net area and the areas above and below the baseline, the highest and lowest points, and, when every X has two or more values, the standard
# error of the area with a t interval on Satterthwaite's degrees of freedom.
# 33 (18 Dec 2026): the mixed-effects model of repeated measures (procedure rm_mixed, input as rm_anova but a value may be null: a subject that misses it): lme4::lmer(y ~ 0 + condition + (1 | subject)),
# REML, with the Kenward-Roger F test of the conditions (pbkrtest::KRmodcomp), the model mean of each condition and the pairs (second - first) with Kenward-Roger standard errors, df and
# t intervals, Holm-adjusted; the result has values, missing and model (SDs between and within subjects, singular). A pair of a reply may carry df, estimate, se and interval. Outliers
# of each column (procedure outliers, input.design "columns" as assumptions; options.method "grubbs" (options.alpha, options.iterate) or "rout" (options.q, a percent)): Grubbs' test,
# once or repeated, with each step; ROUT with the robust centre and RSDR; each result lists its outliers by position in the values sent, and the values kept. The tests of two groups
# take variances "pooled" (independent groups, the t test): Student's t of each comparison on one SD pooled over all the comparisons tested (result field pooled: sd, df, comparisons).
# 34 (18 Dec 2026): the linear regression may be forced through the origin (options.origin true, default false: lm(y ~ 0 + x)): one coefficient, the slope, with the residual degrees of freedom
# n - 1, R squared and adjusted R squared about 0 (as R gives them for a model without an intercept), and the fitted line drawn from the origin: curve.from and curve.to then hold the range of the
# data together with 0, and the grid of the curve covers it. At least 2 points; every x equal to 0 has no slope (constant_x). The reply echoes options.origin only when it is true.
# 35 (19 Dec 2026): the linear regression may be a polynomial in x (options.degree, a whole number from 1 to 10, default 1 = the line; not with options.origin): x is centred on its
# mean and scaled by its SD before the powers are taken (z = (x - mean) / SD, lm(y ~ poly(z, degree, raw = TRUE))), because the powers of an x far from 0 are nearly collinear and lm would drop one
# (NIST Filip, degree 10); the coefficients and their covariance are then converted back to the powers of x (Intercept, x, x^2, ...), with t tests and t intervals on n - degree - 1 df. The analysis of
# variance has one row for the polynomial (degree df) and the residuals. At least degree + 2 points and degree + 1 different x values (too_few_points). The reply echoes options.degree only above 1.
# 36 (20 Dec 2026): the checks of a linear fit (lm, with or without the origin or a polynomial, and multiple_lm): each result has `diagnostics`: for each point (`points`, columns in the order
# of the values sent, by `position` from 0; above 1000 points only the influential ones, allPoints false) the fitted value, the residual, the standardised and studentised residuals, the leverage,
# Cook's distance, DFFITS, the covariance ratio, the DFBETAS of each coefficient and the measures that flag it (the rules of stats::influence.measures), the number of influential points, and the
# tests of the residuals: Shapiro-Wilk, Breusch-Pagan (Koenker), Durbin-Watson (lmtest::dwtest, two-sided), the runs test of the signs (exact, too few runs), the lack-of-fit F test against the
# pure error of points with the same x, and the Bonferroni test of the largest studentised residual. The residuals are taken in the order of x (`order` "x"), or of the rows for a multiple regression ("rows").
# 37 (20 Dec 2026): the plots of the residuals: each point of `diagnostics` has normalQuantile (its normal quantile among the standardised residuals, as qqnorm), `scatter` is false for a fit
# through every point, and above 1000 points (up to 5000) `plot` has the fitted value, the standardised residual and the normal quantile of every point.
# 38 (20 Dec 2026): the checks of a nonlinear fit: each result of "nonlinear" has `diagnostics` (fit "nls") with the points (fitted value, residual, the residual standardised
# by the leverage of the tangent plane, that leverage, the normal quantile, the flag of high leverage) and Shapiro-Wilk, Breusch-Pagan on the fitted value, Durbin-Watson (the P value on
# the tangent plane), the runs test and the lack of fit, in the order of x. No studentised residuals, Cook's distance, DFFITS, DFBETAS, covariance ratio or outlier test.
# `plot` (linear and nonlinear fits) also has the position of each point, which is not its index when points were left out.
# 39 (21 Dec 2026): the checks of a linear fit (lm and multiple_lm) have `boxCox`: the power λ of Y with the highest profile likelihood (Box and Cox 1964), its likelihood-ratio interval at
# the level of the analysis, the likelihood-ratio tests of λ = 1 (Y as it is) and λ = 0 (log Y), and the suggested power of the usual ladder; or why there is none (some Y at or below 0,
# a line through the origin, a fit with no scatter). Not for a nonlinear fit.
# 40 (21 Dec 2026): the Box-Cox power has `profile` (the log-likelihood around the interval, for a plot), and a line through the origin has none. The checks of
# a nonlinear fit have the influence measures of the tangent plane (studentised residual, Cook's distance, DFFITS; points flagged by them and the leverage)
# and the Bonferroni test of the largest studentised residual; nls converges on data it fits almost exactly (scaleOffset). The polynomial may go through the
# origin (options.origin with options.degree: x scaled, not centred), the multiple regression may go through the origin (options.origin), and the linear and
# multiple regressions may fit a power of Y (options.power: -2, -1, -0.5, 0 = log, 0.5 or 2; every Y above 0).
# 41 (21 Dec 2026): two models of the same data compared. options.compareWith ({origin, degree} for lm, {model} for nonlinear) fits a second model to the same points
# (the same power of Y, the same scale of X); each fitted result has `modelComparison`: for each model its parameters, residual df and sum of squares, log-likelihood,
# AIC, AICc, BIC and Akaike weight (from AICc), the evidence ratio, and when one model is a special case of the other (`simpler`) the extra sum-of-squares F test
# (`fTest`); `preferred` (0 the model fitted, 1 the other) by the F test at 5% when the models are nested, otherwise by the smaller AICc; or why there is no comparison.
# The checks of a nonlinear fit also have the covariance ratio and the DFBETAS of the tangent plane, and flag points by all five rules of influence.measures.
# 46 (21 Dec 2026): ROC curve and AUC (procedure roc, XY input: X the score, each Y series the 0/1 outcome; options.direction higher or lower, options.cutoff optional): the AUC (Mann-Whitney) with DeLong's
# standard error, interval and z test, the ROC curve, the best cutoff by Youden's J and the measures at a cutoff (sensitivity, specificity, PPV, NPV, accuracy with Clopper-Pearson intervals, likelihood ratios).
# 45 (21 Dec 2026): fixed weights. options.weighting ("1/y", "1/y2", "1/x" or "1/x2") fits the line, the polynomial (lm) and the nonlinear curves (nls) by weighted least squares, each point weighted
# by its observed Y or X (every one above 0; not with a power of Y), the weights scaled to a mean of 1 so that sigma and the sums of squares stay on the scale of Y. The sums of squares, R squared, sigma, the
# checks of the fit (weighted residuals sqrt(w) (y - fit)), the lack of fit and the comparisons of models (same weights for both) are weighted; the prediction band has the variance sigma^2 / w(x). The reply echoes options.weighting.
# 44 (21 Dec 2026): nl_fit has a last resort for a fit that stops at its minimum without meeting the convergence tolerance of nls (data of few digits): the iterate of nls(warnOnly = TRUE)
# is taken when its criterion (convInfo$finTol) is at most 1e-3, with a warning that gives it. Nothing else changes in the replies.
# 43 (21 Dec 2026): profile-likelihood intervals of a nonlinear fit. options.profile (true) adds to each fitted result `profile`: the interval of every estimated parameter from
# stats::confint of the nls fit (the profile t statistic of profile.nls, not the Wald interval), by key; an end the profile did not reach is cut at the bound of a bounded parameter
# (`cut`) or is NA with its reason; with a log10 X the interval of the EC50 is 10 to the power of that of LogEC50. The Wald intervals of `coefficients` are unchanged. The reply echoes options.profile.
# 42 (21 Dec 2026): fixed and bounded parameters of a nonlinear fit. options.constraints ({key: {fixed} or {lower, upper}}, the keys of the parameters of the curve: bottom, top,
# ec50 or logec50, hill, bmax, kd, y0, plateau, k) fixes a parameter at a value (written into the formula, so the fit has one parameter fewer and the residual df one more) or keeps it
# between bounds (nls algorithm "port"; ec50 and kd stay above 0 either way). The result has `fixed` (also the parameters fixed by the user, with their value) and `bounds` (each
# bounded parameter, its limits and which one it reached: its standard error and interval then assume it was free); the shared fits of the comparison of series keep the constraints; a comparison of two curves
# (contract 41) is then by AICc only. The reply echoes options.constraints.
# 47 (21 Dec 2026): Bland-Altman agreement (procedure bland, XY input: X the first method, each Y series a second one; options.scale difference or ratio): the bias with its interval and t test, the limits
# of agreement with their intervals, the proportional bias (lm of the difference on the mean), normality of the differences, and the points for the plot.
# 48 (22 Dec 2026): lines for the comparison of two methods, asked for in the request of the agreement analysis (procedure bland). options.deming (the error ratio, above 0) adds to each result `deming`: the Deming
# regression with its slope, intercept, jackknife standard errors and t intervals; options.passingBablok (true) adds `passingBablok`: the Passing-Bablok slope and intercept with their intervals (the number of
# slopes, those left out for a shared X, the shift K). With either, the result has `pairs` (the values of A and B) for the scatter plot. The reply echoes options.deming and options.passingBablok.
# 49 (22 Dec 2026): unknowns read off a standard curve (plan items 4.1 and 4.2). options.unknowns (a list of measured Y values, 1 to 1000) on the procedures lm (a straight line, with or without the origin) and nonlinear adds to each
# fitted result `unknowns`: for each value the X it gives on the curve with an interval, or "below" / "above" when it lies outside the range of the curve over the X of the standards (no extrapolation), or no interval when the
# line is too flat to give one. Not with a power of Y, a polynomial or weights (`unknowns` then says why). The reply echoes options.unknowns.
# 50 (22 Dec 2026): relative potency of dose-response curves (plan item 4.3). options.potency ({reference: the ID of a series}) on the procedure nonlinear with the model dr4 or dr3 (no fixed or bounded parameters, no
# weights) fits each other series (the test) together with the reference, sharing Bottom, Top and the Hill slope and keeping a LogEC50 for each, and adds to the reply `potency`: for each test series the relative
# potency EC50(reference) / EC50(test) with its interval (the delta method on the difference of the two LogEC50, t at the residual df), both EC50 and the test of parallelism (the F test of the shared Bottom, Top and
# Hill against the two separate fits). A curve that is not parallel to the reference has a potency that is not constant: the browser warns. The reply echoes options.potency.
# 51 (22 Dec 2026): area under the fitted curve (plan item 4.4). options.area ({from, to}: two finite numbers, from below to, on the X of the fit: the log10 of the concentration when xScale is log10) on the procedure nonlinear adds to each fitted
# series `area`: the integral of the fitted curve from `from` to `to` (stats::integrate), with its standard error and interval by the delta method (central differences of the integral in each free parameter, the covariance of the
# parameters, t at the residual df) and `outside`, true when the range reaches beyond the X of the data. Any model, weighted or not; fixed parameters are in the formula. The reply echoes options.area.
# 52 (22 Dec 2026): Y read at chosen X of a nonlinear fit (plan item 4.5). options.predict (1 to 1000 finite numbers, X on the X of the fit: the log10 of the concentration when xScale is log10) on the procedure nonlinear adds to each fitted
# series `predicted`: for each X the fitted Y, its standard error and confidence interval by the delta method (nl_delta), and the prediction interval of a new measurement (the variance of the mean plus sigma^2, or
# sigma^2 / w(x) of a weighted fit, which has none where its weight is not defined), and `outside` when X is beyond the X of the data. The reply echoes options.predict.
# 53 (22 Dec 2026): robust regression (plan item 5.1). options.robust (a string, "huber" or "bisquare") on the procedure lm adds to each fitted series `robust`: the straight line (with or without the origin) refitted by M-estimation
# (MASS::rlm, the psi function of Huber, k = 1.345, or Tukey's bisquare, c = 4.685, MAD scale, iteratively reweighted least squares, at most 100 iterations), with its coefficients (estimates, standard errors,
# t statistics, P and intervals from the t distribution on n - p degrees of freedom: MASS gives no P value, so these are approximate), the residual scale, whether it converged, and for each point its fitted value,
# residual and final weight (1 = counted fully; a point is `downweighted` when its weight is below 0.5). Not with a polynomial, a power of Y or weights (`robust.unavailable` says so). The reply echoes options.robust.
# 54 (22 Dec 2026): quantile regression (plan item 5.2). options.quantiles (1 to 9 numbers above 0 and below 1) on the procedure lm adds to each fitted series `quantile`: the straight line (with or without the origin) fitted at each
# quantile by quantreg::rq (the Barrodale-Roberts simplex), with for each quantile the coefficients (estimates; standard errors, t and P from the Hendricks-Koenker kernel estimate, summary(se = "nid"), t on n - p df;
# intervals by the inversion of the rank test, summary(se = "rank", alpha = 1 - level), Koenker 1994, with an infinite end where the interval is unbounded; the nid interval when n is above 1000), the
# value of the objective (rho) and the warnings of the fit, and the points. Not with a polynomial, a power of Y or weights (`quantile.unavailable` says so). The reply echoes options.quantiles.
# 55 (22 Dec 2026): smooth trend with a band (plan item 5.3). options.smooth (true) on the procedure lm adds to each fitted series `smooth`: a penalised regression spline of Y on X, mgcv::gam(y ~ s(x, k), method = "REML"),
# k = 10 or the number of different X when that is fewer (at least 4 different X are needed), the amount of smoothing chosen by REML. It has the effective degrees of freedom of the smooth (about 1 is a straight line),
# the F test of the smooth against no trend (summary.gam: edf, Ref.df, F, P; approximate), adjusted R squared, the deviance explained, the residual standard deviation, the curve on a grid over the range of X
# with its confidence band (the fit +- t SE, the Bayesian posterior standard error of mgcv, t on the residual df of the model), and the points. Not with weights (`smooth.unavailable` says so). The reply echoes options.smooth.
# 56 (22 Dec 2026): segmented regression (plan item 5.4). options.segmented (true) on the procedure lm adds to each fitted series `segmented`: two straight lines joined at a breakpoint psi, y = b0 + b1 x + b2 max(0, x - psi),
# found by profiling the residual sum of squares over psi (401 equally spaced values and every x between the second smallest and the second largest different x, so that each line has at least two different x, refined by
# optimize) and then refitted by nls for the standard errors of all four parameters (the breakpoint included, t on n - 4 df). Its interval is the profile one: the psi whose residual sum of squares is within
# SSmin (1 + F(level; 1, n - 4) / (n - 4)) of the least, interpolated between grid values, with a flag where it reaches the edge of the allowed range. The slopes before and after (b1, b1 + b2) and the change of slope b2 have
# intervals from the same covariance. The fit is compared with one straight line by the extra sum-of-squares F test on 2 and n - 4 df, which is approximate (a breakpoint that is not in the model under the
# null breaks the usual F distribution: Davies, 1977). At least 6 points and 4 different x are needed; not with weights (`segmented.unavailable` says so). The reply echoes options.segmented.
# 57 (22 Dec 2026): more nonlinear models (plan item 5.7). options.model on the procedure nonlinear also takes "logistic" (Asym / (1 + exp((Xmid - x) / Scal)), as SSlogis), "gompertz" (Asym exp(-exp(-K (x - Xi))): Xi is the X of
# the inflection), "gaussian" (Amp exp(-(x - Mu)^2 / (2 SD^2)), no baseline), "substrate" (Vmax x / (Km + x (1 + x / Ki)): substrate inhibition) and "weibull" (Asym - Drop exp(-exp(Lrc) x^Pwr), as SSweibull). Each is fitted
# on its own by nls from a start taken from the data (several tries), with the coefficients, R squared, the curve with its bands, the comparison with another curve (by AICc: none of them is nested in another), fixed and
# bounded parameters, weights, profile intervals, fitted Y at X and the area under the curve as for the other curves. Derived: the full width at half maximum of the Gaussian (2 sqrt(2 ln 2) |SD|) and the X of the highest Y
# of the substrate-inhibition curve (sqrt(Km Ki)), by the delta method. Unknowns are read off a curve only where it is monotone over the range of the standards (as before), so a Gaussian or substrate-inhibition curve refuses them.
# The substrate and Weibull curves take X from 0 up (a point with X below 0 is left out and counted); Km and Ki must be fixed or bounded above 0 like a concentration.
# 95 (24 Dec 2026): outliers of a curve removed by ROUT before the fit (Motulsky and Brown 2006). options.rout (Q, a percent above 0 and at most 10) on the procedures lm and nonlinear, not with weights
# or a power of Y. For each series: a robust fit of the model asked for (iteratively reweighted least squares, Lorentzian weights), the FDR test of the points farthest from it, and then everything the
# procedure does (least squares, checks, comparisons, unknowns) on the points kept. Each result has `rout` {q, rsdr, removed [{position, x, y}], converged} or {q, unavailable} (nothing is then removed).
# Positions, those of `diagnostics` too, count the values sent. The reply echoes options.rout. options.irls (true) on the same two procedures is the robust fit alone (the estimates, curve and
# weights; no standard errors, intervals, P values or checks): each result has `irls` {rsdr, converged, iterations, points [{position, x, y, fitted, residual, weight}]}. The reply echoes options.irls
# and options.irlsMax (1 to 1000, 200 when absent). 96 (25 Dec 2026): the curve dr5; options.irlsMax; a robust fit starts without one point when the curve cannot be fitted to all (start_without_one). The ROUT of the procedure outliers now tests from the point int(0.7 n) as the paper does (before: floor(0.3 n) points).
# 94 (24 Dec 2026): growth curves with random slopes (plan item 7.6): the procedure growth, see growth_result (lme4::lmer(y ~ time * group + (time | subject)), Kenward-Roger; input.groups, each group its subjects, each subject its times and values; options.random "slope" or "intercept").
# 93 (24 Dec 2026): nonlinear mixed-effects model (plan item 7.10): the procedure nonlinear_mixed, see run_nonlinear_mixed (nlme::nlme; each series a subject; options.random, the parameters that vary between subjects).
# 92 (24 Dec 2026): the generalised mixed model of repeated measures (plan item 7.9): rm_mixed takes options.family "binomial" or "poisson" (see rm_glmm_result); the reply's options carry family only then, the entry has `glmm` in place of `model`.
# 91 (24 Dec 2026): Cox regression with several predictors (plan item 8.2): the procedure multiple_cox, see run_multiple_cox (options.event, the variable that holds 1 for the event and 0 for a censored subject).
# 90 (24 Dec 2026): parametric survival models (plan item 8.1). procedure logrank takes options.parametric, one of "weibull", "lognormal", "loglogistic", "exponential" (absent = none; the reply's options echo it only then). The entry
# gains `parametric`: survival::survreg(Surv(time, event) ~ group, dist = ...) with the groups in the order of the reference (the first, or options.reference, is the intercept). `distribution`; for each group `timeRatio` (exp of its coefficient: the
# time of the group over the reference's, an accelerated-failure-time ratio, with the Wald interval at the analysis's level, z and p; absent for the reference), `hazardRatio` (Weibull and exponential only, where the model is also proportional hazards:
# exp(-coefficient / scale), delta-method interval on the log scale from the covariance of the coefficient and the log scale) and `median` (the model's median time exp(lp + scale q) with q = log(log 2) for the Weibull and exponential, 0 for the log-normal
# and log-logistic, and an interval by the delta method on the log scale, from the full covariance including log(scale)); `scale` (the scale sigma, with an interval from the log scale, absent for the exponential, where it is fixed at 1) and `shape`
# (Weibull: 1 / sigma, with the reciprocal interval); `logLik`, `parameters`, `aic`, `bic`; `lrTest` (the likelihood-ratio test of the groups: twice the difference of the log-likelihood from the model with no group, chi-squared on groups - 1 df); and
# `distributions` (the four distributions fitted to the same data: logLik, parameters, aic, deltaAic; one that fails is left out) so that the AIC tells which fits best. A fit that fails says why (`parametric.unavailable`) and the rest of the reply is as without
# the option. Not done: a curve of the model, covariates, a distribution chosen by the user beyond these four, left or interval censoring.
# 89 (24 Dec 2026): nested replicates (plan item 7.8). procedure "nested", the input of the two-way ANOVA (input.design "twoway": cells with a row, a column and their values; at least 2 rows and 2 columns, every row in every column) and options.level only.
# The rows are experiments (random), the columns groups (fixed) and the values of a cell the wells of one plate (experiment x group): lme4::lmer(y ~ 0 + group + (1 | experiment) + (1 | plate), REML) with plate = the cell, so the variation
# is split into experiments, plates (the cell-to-cell variation within an experiment) and wells (the residual). The reply's options are {level}. The entry has `groups` (id, n wells, plates, mean and sd of the raw wells, naiveSe = sd / sqrt(n) as if
# every well were independent, and modelMean {value, se, df, interval}: the Kenward-Roger standard error, df and t interval of the group's mean, pbkrtest::vcovAdj / get_Lb_ddf), `components` (level "experiment", "plate", "well": sd, variance and
# share of the total variance), `singular`, `experiments`, `plates`, the `test` (Kenward-Roger F test of the groups against y ~ 1 + (1 | experiment) + (1 | plate), pbkrtest::KRmodcomp), `pairwise` (every pair of groups, second - first, Kenward-Roger
# t tests with Holm adjustment) and the `cells` as the twoway reply has them. The optimiser is bobyqa, rhoend 1e-10. Refused with a reason: no cell with two wells (the plate variance cannot be told from the wells'), too few values, no variation
# within the plates. No interval for the variance components, no random slopes, no further level (the plates of an experiment are the cells; a third level above the experiment is not offered).
# 88 (24 Dec 2026): AR(1) correlation of the mixed model of repeated measures (plan item 7.7). procedure rm_mixed takes options.correlation "compound" (the default, as before: a random intercept for each subject, lme4) or "ar1" (the
# conditions are visits one step apart, in the order given, and the errors of one subject are correlated as phi^|step|: nlme::gls(y ~ 0 + condition, correlation = corAR1(form = ~ visit | subject), method = "REML"); a missing value
# leaves a gap in the visits and the correlation across the gap is phi^2, phi^3, ... as it should be). The reply's options carry correlation only when it is "ar1". With "ar1" the entry has no `model` but `ar1`: phi with its interval
# (nlme::intervals at the analysis's level, an approximation; or an unavailable reason), sigma (the SD of one error), reml (-2 the REML log-likelihood), `models` (AR(1), compound symmetry and independent errors, all by REML with the
# same fixed effects, so their AIC and BIC compare: name, parameters, logLik, aic, bic, deltaAic) and `phiTest` (the likelihood-ratio test of phi = 0, REML, chi-squared on 1 df). The test of the conditions is the likelihood-ratio test of
# the means by maximum likelihood (gls ML, y ~ 0 + condition against y ~ 1, chi-squared on k - 1 df: asymptotic, so too small a p in a small sample), not an F test. The model means and the pairs (second - first, Holm) are Wald t on
# N - k df (the df of nlme, not a small-sample correction) with the covariance of the gls fit. No random intercept together with AR(1), no unequal spacing (corCAR1), no heteroscedastic variances.
# 87 (24 Dec 2026): the two-way repeated-measures design with missing values (plan item 7.5). procedure twoway with options.repeated and options.mixedModel true (postHoc must be none) and input.design "mixed": a subject's values may be null (a value missing),
# at least one value for each subject. The model is lme4::lmer(y ~ category * series + (1 | subject), REML) with sum-to-zero contrasts, on the long data of the values present, so a subject that misses some values keeps the ones it has. Each effect (categories, series,
# interaction) is the Kenward-Roger F test of pbkrtest::KRmodcomp(model, L), L selecting the coefficients of the term (the type III test under sum coding); with complete data it equals the F, df and p of the classical mixed ANOVA of contract 27 (no sphericity
# assumption is needed, compound symmetry is the model). The reply is the twoway shape: design "mixed", terms with df, dfError (the Kenward-Roger denominator df), F and p, and ss, ms and the eta squared as typed NA (not defined in a mixed model); result.model holds
# sdSubjects, sdResidual, icc, singular, values, missing, subjects. The optimiser is bobyqa with rhoend 1e-10 (lme4's default stops early: the F of complete data then differed from the classical one in the 5th digit). No sphericity, Levene or residual test, no simple effects.
# 86 (24 Dec 2026): R squared of the mixed model (plan item 7.4). The model of rm_mixed (result.model) gains varFixed (the variance of the fixed-effect predictions, var() of X beta over the values, divisor n - 1 as MuMIn and performance
# take it), r2Marginal = varFixed / (varFixed + sd_subjects^2 + sd_residual^2) (Nakagawa and Schielzeth 2013: the share of the variance the conditions explain) and r2Conditional = (varFixed + sd_subjects^2) / (the same total) (the share the
# conditions and the subjects explain together); the variance components are the REML ones of the model. No interval.
# 85 (24 Dec 2026): comparison of mixed models (plan item 7.3). The model of rm_mixed (result.model) gains `comparison`: the model fitted (conditions as fixed effects, a random intercept for each subject) and the two models
# with one term left out, all refitted by maximum likelihood (REML values are not comparable between models with different fixed effects): `models` = [{name, formula, parameters, logLik, aic, bic, deltaAic}] (full, without the conditions =
# one mean, without the subject effect = lm) and `tests` = [{term "conditions" or "subjects", against (the name of the model left out), chiSquare, df, p, boundary}]: the likelihood-ratio test of each term, chi-squared on the
# difference in parameters; for the subject variance the null value is on the boundary of the parameter space (a variance of 0), so p is half the chi-squared tail (the usual 50:50 mixture of chi-squared on 0 and 1 df). AIC = -2 logLik + 2 parameters,
# BIC = -2 logLik + log(number of values) parameters, parameters counting the means and the variances (k + 2, 3, k + 1). `comparison` is {unavailable: reason} when a refit fails.
# 84 (24 Dec 2026): profile-likelihood intervals of the variance components of the mixed-effects model of repeated measures (plan item 7.2). The model of rm_mixed (result.model) gains sdSubjectsInterval,
# sdResidualInterval and iccInterval (each an interval at the analysis's level, or an interval with a reason when no end can be found) and iccMeanInterval (the Spearman-Brown step of the ends of iccInterval). They are the ends where twice the
# drop of the REML log-likelihood from its maximum reaches the chi-squared quantile on 1 df (the other variance re-maximised at each value): the likelihood-ratio interval, asymmetric, from 0 up for an SD the data cannot tell from 0.
# Written by hand on the REML criterion (reml_dev), not by lme4::confint(method = "profile"): lme4 profiles a REML fit on its ML deviance, which gives the intervals of the ML estimates (smaller than the REML ones; the two differ
# 0.2168 to 0.4376 against 0.2274 to 0.4824 for the residual SD of the test data). Not for a model with a singular fit, where the profile of the between-subjects SD still works but the ICC is 0 (the interval is given from 0). A step of
# the search that does not converge gives that interval an unavailable reason; the model is still reported.
# 83 (24 Dec 2026): the intraclass correlation of the mixed-effects model of repeated measures (plan item 7.1). The model of rm_mixed (result.model) gains icc, the share of the variance that lies between subjects,
# sd_subjects^2 / (sd_subjects^2 + sd_residual^2) (the consistency ICC of the model with the conditions as fixed effects, ICC(3,1) of Shrout and Fleiss in the language of the ANOVA, which it equals for complete data), and iccMean, the
# reliability of the mean of the conditions' k measurements, k icc / (1 + (k - 1) icc) (the Spearman-Brown step, ICC(3,k)), and iccK, the k. A singular fit has icc 0. No interval (the profile intervals of the variance components are plan item 7.2).
# 82 (23 Dec 2026): bootstrap intervals of a nonlinear fit (plan item 2.2). options.bootstrap (a whole number of resamples, 200 to 5000) on the procedure nonlinear, not with weights estimated from the data (weighting power): each fitted series
# gets `bootstrap`: the pairs of points are resampled with replacement (one fixed seed, BOOTSTRAP_SEED, the stream of the session restored; the draws are those of boot::boot, which the check uses), the curve is refitted to each resample from the
# estimates of the full fit (nl_fit, the bounds and the weights of the Options, weights recomputed for the resample), and every free parameter and every own quantity (options.quantities, contract 81) is kept. `resamples`, `used` (the
# resamples that gave a fit), `failed`, `seed`, `jackknife` (true when all n leave-one-out fits converged), and `rows` in the order parameters then quantities: key (parameters), name, kind ("parameter" or "quantity"), estimate, bias (mean of the
# resamples minus the estimate), se (their standard deviation), `percentile` (the interval from the resamples) and `bca` (the bias-corrected and accelerated interval of Efron: z0 from the share of resamples below the estimate, the acceleration from
# the n leave-one-out fits; ends read between order statistics on the normal scale as boot::boot.ci does) or `bcaUnavailable` with the reason (a leave-one-out fit failed, the estimate is at the edge of the resamples, the statistic does not vary
# over the leave-one-out fits), and `bcaExtreme` true when an end is the smallest or largest resample. `unavailable` instead of the whole when fewer than half of the resamples gave a fit. The reply echoes options.bootstrap.
# 81 (23 Dec 2026): own quantities of a nonlinear fit (plan item 2.1, the general delta method). options.quantities (1 to 5 objects {name, formula}; name 1 to 60 characters, formula up to 200) on the procedure nonlinear: each formula is an R
# expression in the keys of the parameters of the curve (the free and the fixed ones: top, bottom, ec50 or logec50, hill, ...), numbers, pi, + - * / ^ ( ) and exp, log, log10, log2, sqrt, abs, nothing else (a formula that does not parse, uses another
# function or a name that is not a parameter of the curve is a problem of options.quantities). Each fitted series gets `quantities`, in the order asked: name, formula, value, se, interval and df (the delta method: central differences of the formula
# in the free parameters, their covariance, t at the residual df), or `unavailable` when the formula is not a finite number at the estimates. The reply echoes options.quantities.
# 80 (23 Dec 2026): comparison of the lines of two or more series (plan item 3.2). options.compareLines (true; procedure lm, a straight line with an intercept, Y as it is, no weights) adds to the reply `lineComparison`: the series
# that have a fit are stacked and three nested models are fitted, y ~ x * g (a line for each series), y ~ x + g (parallel lines) and y ~ x (one line); the F tests are anova(parallel, separate) for the slopes (k - 1 df),
# anova(one, parallel) for the heights given a common slope (k - 1 df) and anova(one, separate) for the coincident lines (2 (k - 1) df). `commonSlope` and the `gaps` (the vertical distance of each series from the first, at any
# X, with its standard error, t test and t interval) are those of y ~ x + g. The reply echoes options.compareLines.
# 79 (22 Dec 2026): quasi-binomial dose-response of proportions (plan item 6.6). options.quasi (true; dose_proportion only) fits stats::glm(cbind(r, n - r) ~ dose, quasibinomial(link)): the same coefficients, with the dispersion
# (Pearson chi-squared / df) estimated and the standard errors scaled by its square root, t tests on the residual df, Wald intervals with the t quantile (no profile), an F test of the slope ((null deviance - deviance) / dispersion on 1
# and df), no AIC, and the Fieller and delta-method intervals of the ED and the band of the curve with the t quantile and the scaled covariance. The reply echoes options.quasi; each result has quasi (true) and testKind "t".
# 78 (22 Dec 2026): the number of groups of the Hosmer-Lemeshow calibration (plan item 6.4). options.calibrationGroups (a whole number from 4 to 20; absent = 10; multiple_logistic only) is the most groups the rows are cut into
# (still at most one group for each 5 rows, and fewer when fitted probabilities tie). The reply echoes options.calibrationGroups; calibration.groups is the number made.
# 77 (22 Dec 2026): partial area under the ROC curve (plan item 6.2). options.partialAuc ({from, to}: two numbers, 0 <= from < to <= 1, a range of the false positive rate, that is 1 - specificity) on the procedure roc adds to each
# result `partialAuc`: the area under the curve between them (the curve is the polyline through its points, so the area is exact), the standardised value of McClish (1989) 0.5 (1 + (area - min) / (max - min)), min the area under
# the diagonal and max the width of the range, and percentile bootstrap intervals of both (2000 stratified resamples of the events and the non-events, the fixed seed of the bootstrap of contract 72, the stream restored).
# 76 (22 Dec 2026): limits of agreement from a regression on the mean (plan item 5.9, in part). options.regressionLimits (true) on bland adds to each result `regressionLimits` (Bland and Altman 1999): the difference regressed on the mean of
# the pair (the bias line), the absolute residuals regressed on the mean (the spread line), and the limits bias(m) +- 1.96 sqrt(pi / 2) spread(m), which slope with the mean; the lines, and the bias and limits at the smallest, middle and largest mean.
# On the ratio scale the lines are of the logarithms and the values at a mean are given back as ratios. The reply echoes options.regressionLimits.
# 75 (22 Dec 2026): interactions in the multiple linear regression (plan item 5.8, in part). options.interactions (true; multiple_lm only, 2 or more predictors, not through the origin) centres each predictor at its mean on the complete rows
# and adds the product of every pair as a term (named "A × B" with the IDs of the variables): the coefficient of a predictor is then its effect at the mean of the others. The reply echoes options.interactions.
# 74 (22 Dec 2026): two more nonlinear models (plan item 5.7). options.model on the procedure nonlinear also takes "twoPhase" (two-phase decay, plateau + afast exp(-(kslow + dk) x) + aslow exp(-kslow x), dk above 0 so that the
# fast phase is the one with the larger rate and the fit has one labelling) and "twoSite" (two-site binding, bmax1 x / (kd1 + x) + bmax2 x / (kd1 + dkd + x), dkd above 0: site 1 is the one of higher affinity). Their derived values
# (the fast rate, the half-lives, the percent fast; Kd2, the total Bmax) are by the delta method. A fit whose dk or dkd comes out below 0 (the same curve with the phases swapped) is refitted by the port algorithm with that parameter bounded above 0.
# The one-phase association is the exponential decay with K above 0 (same equation).
# 73 (22 Dec 2026): the Cusum statistic of linearity for the Passing-Bablok regression (plan item 5.6): `passingBablok.cusum` (the points above and below the line, the largest absolute cumulative sum of the scores and H = that / sqrt(points scored)). No P value.
# 72 (22 Dec 2026): bootstrap intervals for the lines of the comparison of two methods (plan item 5.5). options.bootstrap (a whole number of resamples, 200 to 10000), with options.deming and/or options.passingBablok, adds
# to `deming` and `passingBablok` a `bootstrap` of the percentile intervals of the slope and the intercept from resampling the pairs of points (the seed is fixed, so a run repeats; the reply echoes options.bootstrap).
# 71 (22 Dec 2026): more of the segmented regression (plan item 5.4). With options.segmented true on lm: options.segmentedAt (a number strictly inside the range of x, with at least 2 different x on each side) fixes the breakpoint at that
# value instead of searching for it, and options.segmentedJump (true) adds a jump to the model, y = b0 + b1 x + b2 max(0, x - psi) + b3 [x > psi], the difference between the second line and the first at psi. Both use a design fitted by lm at the
# breakpoint (given, or found by the same profile over the 401 values and the x between the second smallest and the second largest different x, cut to the x below the second largest with a jump, since the jump needs 2 different x after it;
# no nls refinement, as the jump makes the sum of squares discontinuous in psi). The standard errors and t tests are those of lm on n - p df (p = 3, or 4 with the jump) with a fixed breakpoint, and conditional on the breakpoint found, on n - p - 1 df, otherwise
# (so the breakpoint has no standard error then: `se` is NA with `seMethod` "conditional"). A given breakpoint has `fixed` true, `intervalMethod` "given" and no interval. A jump has the coefficient "Jump" (estimate, se, t, p, interval). The F test against one
# straight line is on p + (1 if the breakpoint was searched) - 2 and the residual df: exact when the breakpoint is given, approximate when it was searched. The reply echoes options.segmentedAt and options.segmentedJump.
# 70 (22 Dec 2026): more of the smooth trend (plan item 5.3). options.smoothK (a whole number 4 to 50, default 10; the basis dimension of the spline, cut to the number of different X, with a warning) and
# options.smoothMethod ("gam", default, or "loess") with options.smoothSpan (0.1 to 1, default 0.75) go with options.smooth. A gam `smooth` has `method` "gam" and `linearTest`: the approximate F test of the smooth against
# a straight line (mgcv's anova.gam of gam(y ~ x) against the smooth: `statistic`, `df1`, `df2`, `p`, `sumSqLine`, `sumSqSmooth`; `unavailable` instead when the effective df is below 1.05, where the test has no degrees of freedom), and `kLimited` (the effective df is above 0.9 (k - 1): k may be too small; the fit then
# has a warning). A loess `smooth` (stats::loess, local quadratic, family gaussian, span `span`) has `method` "loess", `span`, `edf` (the trace of the smoother matrix), `enp` (loess's equivalent number of parameters), `sigma`,
# `df` (the look-up degrees of freedom of predict.loess, one.delta^2 / two.delta, not whole), `rSquared` (1 - RSS / TSS), the curve with its band (the fit +- t SE, t on that df) and the points; it has no test.
# 69 (22 Dec 2026): the shared fit as a result (plan item 3.7), nonlinear regression with 2 or more series: each row of `comparison.rows` that has a test also has `shared`, the fit that the F test used (the parameter of the row shared
# by all the series, the others separate; for "All parameters", every parameter shared): `df`, `sumSq`, `sigma` (the root of its sum of squares over its degrees of freedom), and `parameters`, one for each parameter of the fit in the
# order of the parameters: `key`, `name`, `series` (the id of the series whose own value it is; absent for a shared parameter), `estimate`, `se`, `statistic`, `p` and `interval` (t on its residual df, the level of the request). The
# standard errors are those of that nls fit (weights as in the separate fits). The sheet shows the shared parameters beside the F test, and the Interpretation gives the common value of a parameter that the test did not reject.
# 68 (22 Dec 2026): weights estimated from the data (plan item 3.4): options.weighting "power" on lm and nonlinear (line, polynomial, curves; not with a power of Y, a comparison of models, unknowns or a potency) fits the
# variance as sigma^2 |fitted|^(2 theta) (nlme's varPower on the fitted values), by hand: the fit is repeated with the weights |fitted|^(-2 theta) and theta re-estimated, each time by maximising the Gaussian
# pseudo-likelihood n/2 log(mean(r^2 |f|^(-2 theta))) + theta sum(log|f|) of the last fit's residuals r and fitted values f (optimize on -5 to 5), until theta moves less than 1e-6 (at most 60 rounds); the fitted values
# must not be 0. Each fitted result has `variancePower`: theta, its profile interval (the pseudo-likelihood profiled with the fit repeated at each theta, as nlme does for varPower on the fitted values; NA at an end not reached within 6 of theta and -5 to 5), the likelihood-ratio test of theta = 0 against the
# unweighted fit (both maximum-likelihood log-likelihoods, 1 df), the rounds, `atBound` and `converged`. The weights are then those of the final fit, scaled to a mean of 1, as for the fixed weights of contract 45; a
# standard error does not allow for theta being estimated. The reply echoes options.weighting "power".
# 67 (22 Dec 2026): Firth logistic regression (plan item 6.7): options.firth (true) on the procedure logistic fits each series by Firth's penalised likelihood (Jeffreys prior), written by hand: finite estimates when an X separates
# the 0s and 1s (which the ordinary fit refuses), profile penalised-likelihood intervals, penalised likelihood-ratio P values; the results have firth, separated and penalisedLogLik, and no aic or deviances.
# 66 (22 Dec 2026): dose-response of proportions (plan item 6.6): the procedure dose_proportion, input.design "variables" (the same rows in each variable: a dose, the responders and the group size of each dose group) and
# options.dose, options.responders, options.total (three different IDs), options.link ("logit" default, "probit" or "cloglog") and options.xAt (an extra response in percent whose dose is given besides 50%). glm(cbind(r, n - r)
# ~ x, binomial(link)). One result: `groups` [{x, n, responders, rate, interval (Clopper-Pearson)}], `coefficients` (Intercept, Slope), `intervalMethod`, `ed` [{probability, value, se (delta method), interval (Fieller, unbounded
# = NA), intervalDelta}], `likelihoodRatio`, `goodnessOfFit` (residual deviance), `pearson`, `dispersion`, `devianceExplained`, `aic`, `deviance`, `nullDeviance`, `curve` {x, p, lower, upper} on 201 doses, `responders`
# and `total` (sums). Refused: not_counts, too_few_points (fewer than 3 groups), constant_x, constant_y, separation, error.
# 65 (22 Dec 2026): ordinal regression (plan item 6.12): the procedure multiple_ordinal, the request of multiple_lm (no origin, no power, no options besides level, dependent and predictors). The variable explained has 3 to 10
# different values on the complete rows, ordered by value. MASS::polr (cumulative logit, proportional odds). One result: `categories` [{value, n}], `coefficients` (one for each predictor: Wald z, P, profile interval of the log odds
# of a higher category for one unit, `oddsRatio` {value, interval}, `vif`, `lrTest` {statistic, df 1, p}), `thresholds` [{name "a|b", estimate, se}], `likelihoodRatio` (df = predictors), `mcFadden`, `aic`, `deviance`,
# `nullDeviance`, `classification` (as multinomial), `proportionalOdds` ({all {statistic, df, p}, byPredictor [{name, statistic, df, p}]} from Brant's Wald test written here, or {unavailable}). Refused: too_few_categories,
# too_many_categories, too_few_points, collinear (`aliased`), separation, error.
# 64 (22 Dec 2026): multinomial regression (plan item 6.11): the procedure multiple_multinomial, the request of multiple_lm (no origin, no power) and an optional options.reference, a value of the variable explained that is the
# reference category (default the smallest). The variable explained has 3 to 10 different values on the complete rows (categories coded by numbers). nnet::multinom. One result: `categories` [{value, n}], `reference`, `models`
# [{value, coefficients}] (one for each category but the reference: Intercept, then each predictor with Wald z, P and interval of the log odds against the reference, and `relativeRisk` {value, interval} = exp), `predictors`
# [{name, vif, lrTest {statistic, df = categories - 1, p}}] (refit without the predictor), `likelihoodRatio` (against the intercepts alone, df = (categories - 1) predictors), `mcFadden`, `aic`, `deviance`, `nullDeviance`,
# `classification` {categories, counts (rows observed, columns predicted), accuracy, commonest}. Refused: too_few_categories, too_many_categories, bad_reference, too_few_points, collinear (`aliased`), separation, error.
# 63 (22 Dec 2026): Gamma regression (plan item 6.10): the procedure multiple_gamma, the request of multiple_lm (input.design "variables", options.dependent / options.predictors / options.level; no origin, no power, no offset, no
# family). The variable explained must be above 0 on the complete rows. stats::glm(v1 ~ ., Gamma("log")). One result like multiple_poisson with `family` "gamma", `testKind` "t": `coefficients` (Intercept, then each predictor
# with `vif`, `rateRatio` {value, interval} = exp of the coefficient and of its profile interval (the factor on the mean of Y for one unit), `lrTest` {statistic, df 1, p, test "F", dfResidual}: drop1(test = "F"; with one predictor the
# test of the model)), `likelihoodRatio` (the F test of the model: (null deviance - deviance) / p over the dispersion, on p and the residual df), `deviance`, `nullDeviance`, `devianceExplained`, `dispersion` (Pearson chi-squared
# over the residual df), `aic`, `meanCount` (the mean of Y). Refused: nonpositive_y, constant_y, too_few_points, collinear, error.
# 62 (22 Dec 2026): overdispersed counts (plan item 6.9): multiple_poisson takes options.family: "poisson" (default), "quasipoisson" (stats::glm; the same coefficients, standard errors times the square root of the
# dispersion, t tests, F tests of each predictor and of the model; no AIC, McFadden or goodness of fit) or "negbin" (MASS::glm.nb: the negative binomial with its theta and the SE of theta, 2 (logLik difference) as the test of the
# model, drop1 chi-squared tests, AIC, McFadden by the log-likelihoods). Every result has `family` and, from the Poisson fit, `dispersionTest` {alpha, se, statistic, df, p}: the regression-based test of Cameron and Trivedi, the
# slope alpha of ((y - mu)^2 - y) / mu on mu through the origin (variance mu + alpha mu^2), one-sided t test of alpha > 0 on n - 1 df; the negative binomial also has `poissonVsNegbin` {statistic, p}: twice the log-likelihood
# difference from the Poisson fit with the P halved (theta at its boundary). An lrTest has `test` "chisq" or "F" (and `dfResidual` for F); `testKind` of the result is "z" or "t" for the coefficient tests (t with `df`).
# 61 (22 Dec 2026): Poisson regression (plan item 6.8): the procedure multiple_poisson, input.design "variables" and options.dependent / options.predictors as multiple_lm (no origin, no power), and options.offset, the ID of a variable
# of exposure (every value above 0, not the dependent and not a predictor; absent = none) whose log is the offset. The variable explained must be a count (a whole number, 0 or more). stats::glm(v1 ~ ., poisson). One result: `coefficients`
# (Intercept, then each predictor with `vif`, `rateRatio` {value, interval} = exp of the coefficient and of its interval, and `lrTest` {statistic, df 1, p}, the likelihood-ratio test of leaving that predictor out (drop1; with one
# predictor the test of the model)), `intervalMethod`, `likelihoodRatio` (the model against the intercept and offset alone), `mcFadden`, `aic`, `deviance`, `nullDeviance`, `goodnessOfFit` (the residual deviance on the residual df,
# P of the chi-squared: a small P says the model does not fit), `dispersion` (Pearson chi-squared over the residual df: above 1 is overdispersion), `total` (the sum of the counts), `meanCount`. Refused with a reason: a value that is
# not a count (`not_count`), an exposure that is not above 0 (`bad_offset`), all counts 0, too few rows, an aliased predictor. The reply echoes options.offset.
# 60 (22 Dec 2026): calibration of the multiple logistic regression (plan item 6.4): each fitted result of multiple_logistic has `calibration`: the Hosmer-Lemeshow test (`test`: statistic, df = groups - 2, p) and the `table` of the
# groups of rows ordered by fitted probability (ten at the deciles; fewer when there are ties or fewer than 50 rows, at most one for each 5 rows): n, observed events, expected events, mean fitted probability, observed rate with its exact
# Clopper-Pearson interval at the level; `groups`, and `lowExpected`, the groups with fewer than 5 expected events or non-events (the test is then unreliable). `calibration.unavailable` says why there is none (fewer than 20 rows, or fewer than
# 4 different groups). The test is approximate and depends on the grouping.
# 59 (22 Dec 2026): multiple logistic regression (plan items 6.1 and 6.5): the procedure multiple_logistic, input.design "variables" and options.dependent / options.predictors as multiple_lm (no origin, no power). The variable
# explained must be 0 or 1 on the complete rows; stats::glm(v1 ~ ., binomial). One result: `coefficients` (Intercept, then each predictor with `vif`, `oddsRatio` {value, interval} = exp of the coefficient and its interval, and `lrTest`
# {statistic, df 1, p}, the likelihood-ratio test of leaving that predictor out (drop1; with one predictor the test of the model)), `intervalMethod` ("profile", or "wald" when the profile fails), `likelihoodRatio` (the whole
# model against the intercept alone), `tjur`, `mcFadden` (1 - deviance / null deviance), `aic`, `deviance`, `nullDeviance`, `eventsPerPredictor` (the smaller count of events and non-events over the predictors), `events`, `nonEvents`.
# Refused with a reason: a value that is not 0 or 1, no events or no non-events, too few rows, an aliased predictor (`aliased`), separation (`unavailableCode` "separation").
# 58 (22 Dec 2026): multiple regression (multiple_lm), plan item 5.8 in part: each predictor's coefficient also has `beta` (the standardised coefficient b sd(x) / sd(y), which says which predictor matters most: the change of
# Y in SDs of Y for one SD of the predictor, the other predictors held fixed), `betaSe` and `betaInterval` (the SE and the interval of b scaled the same way), `partial` (the partial correlation of the predictor with Y, the
# others held fixed: t / sqrt(t^2 + df)) and `semipartial` (the semipartial correlation: t sqrt((1 - R^2) / df), whose square is the part of the variance of Y that this predictor alone explains). Not through the origin (the
# variables are not centred there, so there is no standardised coefficient): the fields are then absent. With a power of Y they are those of the power of Y.
# Loading car after lme4 prints "Registered S3 method overwritten" (both define na.action.merMod): harmless, so it is not printed.
Sys.setenv("_R_S3_METHOD_REGISTRATION_NOTE_OVERWRITES_" = "false")

CONTRACT_VERSION <- 96L
LM_GRID <- 201L
MAX_MATRIX_VARIABLES <- 30L
TWO_GROUP <- c("two_sample_t", "two_sample_wilcoxon", "paired_sign_test")
MULTI_GROUP <- c("anova", "kruskal")
# The post-tests each procedure allows (the first is the default of the browser).
POST_HOC <- list(anova = c("tukey", "games_howell", "pairwise_t", "none"), kruskal = c("dunn", "conover", "none"))
CORRELATION_METHODS <- c("pearson", "spearman", "kendall")
RESPONSE_INTERVALS <- c("clopper_pearson", "wilson", "agresti_coull")
MAX_COUNT_GROUPS <- 100L
MAX_TABLE_SIDE <- 50L
MAX_FAMILIES <- 100L
MAX_FAMILY_GROUPS <- 1000L
MAX_COUNT <- 2147483647
MCNEMAR_TESTS <- c("chisq", "exact")
PROCEDURES <- c("one_sample_t", "wilcoxon_signed_rank", "sign_test", TWO_GROUP, MULTI_GROUP, "correlation", "response_rate", "two_by_two", "table_test", "proportion_trend", "mcnemar", "cochran_q", "logrank", "rm_anova", "friedman", "rm_mixed", "assumptions", "twoway", "nested", "descriptive", "lm", "nonlinear", "nonlinear_mixed", "growth", "logistic", "multiple_lm", "multiple_logistic", "multiple_poisson", "multiple_gamma", "multiple_multinomial", "multiple_ordinal", "multiple_cox", "dose_proportion", "auc", "roc", "bland", "outliers")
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
has_survival <- requireNamespace("survival", quietly = TRUE)
# The mixed-effects model of repeated measures: lme4 fits it (REML), pbkrtest gives the Kenward-Roger F test and covariance.
has_mixed <- requireNamespace("lme4", quietly = TRUE) && requireNamespace("pbkrtest", quietly = TRUE)
# The Durbin-Watson test of the checks of a linear fit (its exact p-value, by the algorithm of Pan).
has_lmtest <- requireNamespace("lmtest", quietly = TRUE)
has_nlme <- requireNamespace("nlme", quietly = TRUE)
LOGRANK_WEIGHTS <- c("logrank", "peto", "gehan", "trend")
SURVREG_DISTS <- c("weibull", "lognormal", "loglogistic", "exponential")
# The adjustments of the p-values for several tests at once (stats::p.adjust): the name in a request, and what it controls.
ADJUST_METHODS <- c(none = "none", holm = "holm", bonferroni = "bonferroni", hochberg = "hochberg", hommel = "hommel", bh = "BH")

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

# The sign test (rstatix::sign_test, `test()`) of `above` and `below` signs, `zeros` left out (`zeros_note` says how), for one sample or for pairs:
# an exact binomial test of the signs; the estimate (`estimate`: its name) is the median, with the interval from the order statistics.
sign_answer <- function(base, above, below, zeros, zeros_note, none_note, test, estimate, level, sides) {
  base$zeros <- zeros
  if (zeros > 0) base$zerosHandling <- zeros_note
  base$signs <- list(above = above, below = below)
  if (above + below == 0L) return(c(base, list(unavailable = none_note)))
  run <- catching(test())
  if (is.null(run$value)) return(c(base, list(unavailable = run$error, warnings = run$warnings)))
  st <- run$value
  out <- list(
    method = "Sign test",
    statistic = list(name = "S", value = num(above), df = list()),
    p = list(raw = num(st$p), calculation = "exact binomial test of the signs"),
    estimate = list(name = estimate, value = num(st$estimate), interval = interval(c(st$conf.low, st$conf.high)), level = level, sides = sides),
    warnings = run$warnings
  )
  c(base, out, list(output = printed(st)))
}

# rstatix::wilcox_test of `formula` with its interval; when the interval cannot be found (too few values), the test again without it, and why.
wilcox_run <- function(data, formula, level, ...) {
  run <- catching(rstatix::wilcox_test(data, formula, ..., conf.level = level, detailed = TRUE))
  if (!is.null(run$value)) return(list(run = run, note = NULL))
  list(run = catching(rstatix::wilcox_test(data, formula, ...)), note = run$error)
}

# The estimate (the Hodges-Lehmann one, named `name`) of a Wilcoxon test with its interval, or why there is none; and the test's warnings.
wilcox_estimate <- function(w, name, level, sides) {
  wt <- w$run$value
  # An open end of a two-sided interval is not a one-sided interval: there are too few different values for one.
  if (sides == "two" && !is.null(wt$conf.low) && !all(is.finite(wt$conf.int %||% c(wt$conf.low, wt$conf.high)))) { wt$conf.low <- NULL; w$note <- w$note %||% "too few different values for an interval at this level" }
  list(estimate = list(name = name, value = num(if (is.null(wt$estimate)) NA else wt$estimate, w$note %||% "not calculated"),
                       interval = if (is.null(wt$conf.low)) interval(NULL, w$note %||% "not calculated") else interval(c(wt$conf.low, wt$conf.high)),
                       level = level, sides = sides),
       warnings = c(w$run$warnings, if (!is.null(w$note)) paste("no confidence interval:", w$note)))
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
  if (procedure == "sign_test") {
    # The sign test (rstatix::sign_test): only whether each value is above or below the test value counts; values equal to it are left out. An exact binomial test of the signs; the estimate is the median,
    # with the interval from the order statistics (its level is at least the one asked for).
    above <- sum(x > mu); below <- sum(x < mu)
    return(sign_answer(base, above, below, n - above - below, "left out of the sign test: they are neither above nor below the test value", "every value equals the test value",
                       function() rstatix::sign_test(data, value ~ 1, mu = mu, alternative = SIDES[[sides]], conf.level = level, detailed = TRUE), "median", level, sides))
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
  w <- wilcox_run(data, value ~ 1, level, mu = mu, alternative = SIDES[[sides]])
  if (is.null(w$run$value)) return(c(base, list(unavailable = w$run$error, warnings = w$run$warnings)))
  wt <- w$run$value
  sr <- signed_rank_details(x - mu)
  if (zeros > 0) base$zerosHandling <- sr$zeros_handling
  est <- wilcox_estimate(w, "pseudo-median", level, sides)
  out <- list(
    method = wt$method,
    statistic = list(name = "V", value = num(wt$statistic), df = list()),
    p = list(raw = num(wt$p), calculation = sr$calculation),
    estimate = est$estimate,
    effect = list(name = "rank-biserial r", definition = "(R+ - R-) / (R+ + R-)", value = num(sr$r)),
    warnings = est$warnings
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
    equal_var <- variances %in% c("student", "pooled")
    if (!paired) {
      levene <- levene_rstatix(data)
      if (variances == "levene") {
        # num() gives a number only when the p-value is finite.
        if (is.null(levene$unavailable)) equal_var <- is.numeric(levene$p) && levene$p > 0.05
        else levene_note <- paste0("Levene's test could not be calculated (", levene$unavailable, "): Welch's test was used")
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
  if (procedure == "paired_sign_test") {
    # The sign test of pairs (rstatix::sign_test of the two paired groups): only the sign of each difference (first minus second) counts; pairs with no difference are left out.
    d <- x - y
    return(sign_answer(base, sum(d > 0), sum(d < 0), sum(d == 0), "left out of the sign test: neither value is above the other", "every difference is 0",
                       function() rstatix::sign_test(data, value ~ group, alternative = SIDES[[sides]], conf.level = level, detailed = TRUE), "median of the differences", level, sides))
  }
  # Wilcoxon: the estimate is the Hodges-Lehmann estimate: the shift in location (the median of the differences between
  # a value of A and a value of B) for two groups, the pseudo-median of the differences for pairs.
  w <- wilcox_run(data, value ~ group, level, paired = paired, alternative = SIDES[[sides]])
  if (is.null(w$run$value)) return(c(base, list(unavailable = w$run$error, warnings = w$run$warnings)))
  wt <- w$run$value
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
  est <- wilcox_estimate(w, est_name, level, sides)
  out <- list(
    method = wt$method,
    statistic = statistic,
    p = list(raw = num(wt$p), calculation = calculation),
    estimate = est$estimate,
    effect = effect,
    warnings = est$warnings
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
    if (!is.finite(kt$statistic)) return(list(unavailable = "all values are tied, so the test is not defined", warnings = run$warnings))
    es <- catching(rstatix::kruskal_effsize(data, value ~ group))
    effect <- list(name = "eta squared (H)", definition = "(H - k + 1) / (n - k)", value = num(if (is.null(es$value)) NA else es$value$effsize, es$error %||% "not calculated"))
    if (!is.null(es$value)) effect$magnitude <- as.character(es$value$magnitude)
    return(list(method = "Kruskal-Wallis rank sum test",
                statistic = list(name = "H", value = num(kt$statistic), df = list(num(kt$df))),
                p = list(raw = num(kt$p), calculation = "chi-squared distribution"),
                effect = effect, warnings = unique(c(run$warnings, es$warnings)), output = printed(kt)))
  }
  welch <- variances == "welch"
  if (welch && any(table(data$group) < 2L)) return(list(unavailable = "Welch's ANOVA needs at least 2 values in each group", warnings = character()))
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

# Levene's test of the groups of `data` (value ~ group) by rstatix, centred on the medians (Brown-Forsythe): of two groups and of three or more.
levene_rstatix <- function(data) {
  flat <- levene_flat(split(data$value, data$group, drop = TRUE), "median")
  lv <- if (flat) list(value = NULL, error = LEVENE_FLAT) else catching(rstatix::levene_test(data, value ~ group))
  if (is.null(lv$value)) return(list(test = "Levene (centred on the medians)", unavailable = lv$error))
  list(test = "Levene (centred on the medians)", statistic = num(lv$value$statistic), df = list(num(lv$value$df1), num(lv$value$df2)), p = num(lv$value$p), center = "median")
}

# The post-test: one row for each pair of groups (the earlier group is the first), or why there is none.
multi_group_post_hoc <- function(kind, data, level, groups) {
  info <- list(
    tukey = list(label = "Tukey HSD", adjustment = "Tukey's studentized range distribution (family-wise)", estimate = "difference of the means (second - first)"),
    games_howell = list(label = "Games-Howell", adjustment = "Games-Howell (studentized range with Welch's degrees of freedom; family-wise)", estimate = "difference of the means (second - first)"),
    pairwise_t = list(label = "Pairwise t tests (pooled SD)", adjustment = "Holm's method (family-wise)", estimate = "difference of the means (second - first)"),
    dunn = list(label = "Dunn's test", adjustment = "Holm's method (family-wise)", estimate = "difference of the mean ranks (second - first)"),
    conover = list(label = "Conover-Iman test", adjustment = "Holm's method (family-wise)", estimate = "difference of the mean ranks (second - first)")
  )[[kind]]
  base <- list(method = kind, label = info$label, adjustment = info$adjustment, estimateName = info$estimate)
  if (kind %in% c("tukey", "games_howell")) base$level <- level
  run <- catching(switch(kind,
    tukey = rstatix::tukey_hsd(data, value ~ group, conf.level = level),
    games_howell = rstatix::games_howell_test(data, value ~ group, conf.level = level),
    pairwise_t = rstatix::pairwise_t_test(data, value ~ group, p.adjust.method = "holm", pool.sd = TRUE),
    dunn = rstatix::dunn_test(data, value ~ group, p.adjust.method = "holm", detailed = TRUE),
    conover = rstatix::conover_test(data, value ~ group, p.adjust.method = "holm")))
  if (is.null(run$value)) return(c(base, list(unavailable = run$error, warnings = run$warnings)))
  tab <- as.data.frame(run$value)
  means <- tapply(data$value, data$group, mean)
  mean_ranks <- tapply(rank(data$value), data$group, mean)
  size <- vapply(groups, function(g) as.numeric(g$n), numeric(1))
  names(size) <- vapply(groups, function(g) g$id, character(1))
  rows <- lapply(seq_len(nrow(tab)), function(i) {
    a <- as.character(tab$group1[i])
    b <- as.character(tab$group2[i])
    row <- list(a = a, b = b, n1 = unname(size[a]), n2 = unname(size[b]))
    if (kind == "pairwise_t") {
      row$estimate <- num(means[[b]] - means[[a]])
      row$p <- list(raw = num(tab$p[i]), adjusted = num(tab$p.adj[i]))
    } else if (kind == "conover") {
      # The Conover-Iman t test of the pooled ranks (the t statistic on N - k df); the estimate is the difference of the mean ranks, second minus first.
      row$estimate <- num(mean_ranks[[b]] - mean_ranks[[a]])
      row$statistic <- list(name = "t", value = num(tab$statistic[i]))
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
    if (r$procedure == "anova") entry$levene <- levene_rstatix(data)
    if (!identical(r$post_hoc, "none")) entry$postHoc <- multi_group_post_hoc(r$post_hoc, data, r$level, groups)
  }
  if (isTRUE(r$estimation) && length(ids) >= 2L) {
    # Kruskal-Wallis: the plot is of the ranks of all the values together (the midranks the test uses).
    est <- if (identical(r$procedure, "kruskal")) split(rank(unlist(values, use.names = FALSE)), factor(rep(seq_along(values), lengths(values)), levels = seq_along(values))) else values
    entry$estimation <- lapply(seq_along(ids)[-1], function(i) estimation_entry(ids[[1]], est[[1]], ids[[i]], est[[i]], r$level, seed_value = r$seed, rank = if (identical(r$procedure, "kruskal")) "pooled"))
  }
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
  reply(if (all(vapply(families, function(f) f$ok, logical(1)))) "ok" else if (any(vapply(families, function(f) f$some, logical(1)))) "partial" else "failed", r$procedure,
        c(list(level = r$level, normality = r$normality, lognormality = r$lognormality, postHoc = r$post_hoc), if (r$procedure == "anova") list(variances = r$variances)),
        lapply(families, function(f) f$entry), started)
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
  reply(status_of(parts), "two_by_two",
        list(level = level, test = r$test),
        list(entry), started)
}

# The pairs of groups after a test of three or more: `one(a, b)` gives list(statistic, p) or list(unavailable) for the pair of the IDs; the p-values are adjusted by Holm's method over the pairs that have one.
pairs_holm <- function(ids, one) {
  combos <- utils::combn(length(ids), 2L)
  rows <- lapply(seq_len(ncol(combos)), function(k) {
    a <- ids[[combos[1, k]]]; b <- ids[[combos[2, k]]]
    res <- catching(one(a, b))
    if (is.null(res$value)) return(list(a = a, b = b, unavailable = res$error))
    if (!is.null(res$value$unavailable)) return(list(a = a, b = b, unavailable = res$value$unavailable))
    c(list(a = a, b = b), if (!is.null(res$value$statistic)) list(statistic = res$value$statistic), res$value[intersect(names(res$value), c("df", "estimate", "se", "interval"))], list(p = list(raw = num(res$value$p)), warnings = res$warnings))
  })
  h <- holm_rows(rows)
  list(rows = lapply(h$rows, function(row) { row$warnings <- NULL; row }),
       warnings = unique(unlist(lapply(rows, function(x) x$warnings))),
       printed = data.frame(first = vapply(rows, function(x) x$a, character(1)), second = vapply(rows, function(x) x$b, character(1)), p = h$raw, p.holm = h$adjusted))
}

# Holm's adjustment over the rows that have a raw p-value (p$raw; rows with no p are left out of it): each of them gets p$adjusted. The rows, and the raw and adjusted p-values (NA for a row with none).
holm_rows <- function(rows) {
  raw <- vapply(rows, function(x) if (is.null(x$p)) NA_real_ else x$p$raw, numeric(1))
  adj <- stats::p.adjust(raw, method = "holm")
  list(rows = lapply(seq_along(rows), function(k) { row <- rows[[k]]; if (!is.null(row$p)) row$p$adjusted <- num(adj[[k]]); row }), raw = raw, adjusted = adj)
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
  # Three or more groups: every pair of groups (the two columns, outcomes with no subject in either left out), with the same test as the whole table.
  pairs <- NULL
  if (length(r$ids) >= 3L) pairs <- pairs_holm(r$ids, function(a, b) {
    sub <- tab[, c(a, b), drop = FALSE]
    sub <- sub[rowSums(sub) > 0, , drop = FALSE]
    if (nrow(sub) < 2L) return(list(unavailable = "the two groups have all their subjects under one outcome, so there is nothing to compare"))
    res <- if (r$test == "fisher") stats::fisher.test(sub, workspace = 2e7) else stats::chisq.test(sub)
    list(statistic = if (r$test == "fisher") NULL else num(unname(res$statistic)), p = res$p.value)
  })
  # The standardised (adjusted) residuals of the cells, (observed - expected) / sqrt(expected (1 - row share)(1 - column share)): about standard normal under independence.
  residuals <- if (is.null(raw$value)) list(unavailable = raw$error) else {
    sr <- raw$value$stdres
    list(values = stats::setNames(lapply(r$ids, function(id) lapply(as.numeric(sr[, id]), num)), r$ids), critical = num(stats::qnorm(0.975)), bonferroni = num(stats::qnorm(1 - 0.05 / (2 * length(sr)))), cells = length(sr))
  }
  entry <- list(id = "table", n = total, rows = as.list(r$rows), groups = lapply(r$ids, function(id) list(id = id, n = sum(r$counts[[id]]))),
                test = test, effect = effect, expected = expected, warnings = unique(c(run$warnings, pairs$warnings)),
                output = paste(c(if (!is.null(run$value)) paste(utils::capture.output(print(run$value)), collapse = "\n"),
                                 if (!is.null(pairs)) paste(c("Pairs of groups (Holm adjustment):", utils::capture.output(print(pairs$printed, row.names = FALSE))), collapse = "\n")), collapse = "\n\n"))
  if (!is.null(pairs)) entry$pairwise <- pairs$rows
  entry$residuals <- residuals
  if (is.null(raw$value)) NULL else entry$output <- paste(c(entry$output, paste(c("Standardised residuals:", utils::capture.output(print(round(raw$value$stdres, 3)))), collapse = "\n")), collapse = "\n\n")
  parts <- c(is.null(test$unavailable), is.null(effect$unavailable))
  reply(status_of(parts), "table_test",
        list(level = r$level, test = r$test),
        list(entry), started)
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
  reply(if (is.null(test$unavailable)) "ok" else "failed", "proportion_trend",
        list(level = r$level),
        list(entry), started)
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
  reply(if (is.null(tst$unavailable)) (if (is.null(orr$unavailable)) "ok" else "partial") else "failed", "mcnemar",
        list(level = r$level, test = r$test),
        list(entry), started)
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
  # Three or more conditions: McNemar's test (chi-squared with continuity correction) of every pair of conditions, with a Holm adjustment.
  pairs <- NULL
  if (k >= 3L) pairs <- pairs_holm(r$ids, function(a, b) {
    x <- r$values[[a]]; y <- r$values[[b]]
    if (sum(x != y) == 0) return(list(unavailable = "the two conditions agree for every subject (no discordant pairs)"))
    res <- stats::mcnemar.test(table(factor(x, levels = c(1, 0)), factor(y, levels = c(1, 0))))
    list(statistic = num(unname(res$statistic)), p = res$p.value)
  })
  entry <- list(id = "cochran_q", n = n,
                groups = lapply(r$ids, function(id) list(id = id, n = n, events = sum(r$values[[id]] == 1), proportion = num(mean(r$values[[id]])))),
                test = tst, warnings = unique(c(run$warnings, pairs$warnings)),
                output = paste(c(if (!is.null(run$value)) paste(utils::capture.output(print(as.data.frame(run$value), digits = 7)), collapse = "\n"),
                                 if (!is.null(pairs)) paste(c("Pairs of conditions, McNemar's test (Holm adjustment):", utils::capture.output(print(pairs$printed, row.names = FALSE))), collapse = "\n")), collapse = "\n\n"))
  if (!is.null(pairs)) entry$pairwise <- pairs$rows
  reply(if (is.null(tst$unavailable)) "ok" else "failed", "cochran_q",
        list(level = r$level),
        list(entry), started)
}

# ---- Repeated measures: the same subjects (rows) under three or more conditions (columns), complete rows only. The one-way repeated-measures ANOVA is worked
# out from the sums of squares (conditions, subjects, error; it equals aov(y ~ cond + Error(subject/cond)) and rstatix::anova_test): F on (k - 1) and (n - 1)(k - 1)
# df, the generalized eta squared SS_c / (SS_c + SS_subjects + SS_error) and the partial eta squared SS_c / (SS_c + SS_error). Sphericity is Mauchly's test
# (stats::mauchly.test of the multivariate model), with the Greenhouse-Geisser epsilon (from the double-centred covariance matrix), the Huynh-Feldt epsilon (capped
# at 1) and the p-values with the degrees of freedom multiplied by each. The Friedman test is stats::friedman.test with Kendall's W = chi-squared / (n (k - 1)) and the
# mean rank of each condition. postHoc "pairwise": paired t tests after the ANOVA, paired Wilcoxon signed-rank tests after Friedman's, Holm over the pairs.
# The sphericity of a repeated factor of k levels (here and in the mixed two-way ANOVA): Mauchly's test (`mauchly`, stats::mauchly.test run by catching()), the
# Greenhouse-Geisser epsilon tr(S)^2 / ((k - 1) tr(S^2)) of S, the covariance (or residual SSP) matrix of the contrasts, and the Huynh-Feldt epsilon
# ((dfE + 1)(k - 1) e - 2) / ((k - 1)(dfE - (k - 1) e)) capped at 1, dfE the error df of the subjects; `correct(eps)` gives the tests corrected by an epsilon.
sphericity <- function(mauchly, S, k, dfE, correct) {
  gg <- min(1, sum(diag(S))^2 / ((k - 1) * sum(S * S)))
  hf <- if (dfE - (k - 1) * gg > 0) min(1, ((dfE + 1) * (k - 1) * gg - 2) / ((k - 1) * (dfE - (k - 1) * gg))) else NA_real_
  corr <- function(eps) if (is.na(eps)) list(unavailable = "not defined for this many subjects") else c(list(epsilon = num(eps)), correct(eps))
  list(sphericity = if (is.null(mauchly$value)) list(unavailable = mauchly$error) else list(name = "Mauchly's test of sphericity", W = num(unname(mauchly$value$statistic)), p = num(mauchly$value$p.value)),
       greenhouseGeisser = corr(gg), huynhFeldt = corr(hf))
}

run_repeated <- function(r, started) {
  ids <- r$ids
  Y <- do.call(cbind, unname(r$values[ids])); colnames(Y) <- ids
  n <- nrow(Y); k <- ncol(Y)
  groups <- lapply(seq_len(k), function(j) list(id = ids[[j]], n = n, mean = num(mean(Y[, j])), sd = num(stats::sd(Y[, j])), median = num(stats::median(Y[, j]))))
  warnings <- character()
  entry <- list(id = "repeated", n = n)
  if (r$procedure == "rm_anova") {
    gm <- mean(Y)
    ss_c <- n * sum((colMeans(Y) - gm)^2); ss_s <- k * sum((rowMeans(Y) - gm)^2)
    # The error is summed from the residuals themselves (subtracting the other two from the total loses it to rounding when it is small), and is judged against the size of the values, not against a fixed number: a change of unit does not change F.
    ss_e <- sum((Y - outer(rowMeans(Y), colMeans(Y), "+") + gm)^2)
    df1 <- k - 1L; df2 <- (n - 1L) * (k - 1L)
    test <- if (!(ss_e > 1e-20 * sum(Y^2))) list(unavailable = "the values leave no error variation (every subject changes by the same amount, or nothing changes), so F is not defined") else {
      f <- (ss_c / df1) / (ss_e / df2)
      list(name = "One-way repeated-measures ANOVA", method = "sums of squares of conditions, subjects and error",
           statistic = list(name = "F", value = num(f), df = list(num(df1), num(df2))), p = num(stats::pf(f, df1, df2, lower.tail = FALSE)), calculation = "F distribution")
    }
    entry$groups <- groups
    entry$test <- test
    if (is.null(test$unavailable)) {
      f <- test$statistic$value
      entry$effect <- list(generalizedEtaSquared = num(ss_c / (ss_c + ss_s + ss_e)), partialEtaSquared = num(ss_c / (ss_c + ss_e)))
      if (k >= 3L) {
        sph <- catching(stats::mauchly.test(stats::lm(Y ~ 1), X = ~1))
        warnings <- c(warnings, sph$warnings)
        P <- diag(k) - 1 / k
        entry <- c(entry, sphericity(sph, P %*% stats::cov(Y) %*% P, k, n - 1L,
                                     function(eps) list(df = list(num(eps * df1), num(eps * df2)), p = num(stats::pf(f, eps * df1, eps * df2, lower.tail = FALSE)))))
      } else entry$sphericity <- list(unavailable = "with two conditions there is one difference, so sphericity holds")
    }
  } else {
    run <- catching(stats::friedman.test(Y))
    warnings <- c(warnings, run$warnings)
    rk <- t(apply(Y, 1, rank))
    groups <- lapply(seq_len(k), function(j) c(groups[[j]], list(meanRank = num(mean(rk[, j])))))
    entry$groups <- groups
    tied <- !is.null(run$value) && !is.finite(run$value$statistic)
    entry$test <- if (is.null(run$value) || tied) list(unavailable = if (tied) "all values are tied, so the test is not defined" else run$error) else list(
      name = "Friedman test", method = run$value$method, statistic = list(name = "chi-squared", value = num(unname(run$value$statistic)), df = list(num(unname(run$value$parameter)))),
      p = num(run$value$p.value), calculation = "chi-squared distribution")
    if (!is.null(run$value) && !tied) entry$effect <- list(kendallW = num(unname(run$value$statistic) / (n * (k - 1))))
  }
  pairs <- NULL
  if (r$post_hoc == "pairwise" && k >= 3L) pairs <- pairs_holm(ids, function(a, b) {
    if (r$procedure == "rm_anova") {
      d <- Y[, b] - Y[, a]
      if (stats::sd(d) == 0) return(list(unavailable = "every subject changes by the same amount, so the t test is not defined"))
      res <- stats::t.test(Y[, b], Y[, a], paired = TRUE)
      list(statistic = num(unname(res$statistic)), p = res$p.value)
    } else {
      if (all(Y[, a] == Y[, b])) return(list(unavailable = "the two conditions are equal for every subject"))
      res <- stats::wilcox.test(Y[, b], Y[, a], paired = TRUE)
      list(statistic = num(unname(res$statistic)), p = res$p.value)
    }
  })
  entry$warnings <- unique(c(warnings, pairs$warnings))
  entry$output <- paste(c(
    if (r$procedure == "friedman" && is.null(entry$test$unavailable)) paste(utils::capture.output(print(stats::friedman.test(Y))), collapse = "\n"),
    if (r$procedure == "rm_anova") paste(utils::capture.output(print(data.frame(condition = ids, mean = colMeans(Y), sd = apply(Y, 2, stats::sd)), row.names = FALSE)), collapse = "\n"),
    if (!is.null(pairs)) paste(c(if (r$procedure == "rm_anova") "Pairs of conditions, paired t tests (Holm adjustment):" else "Pairs of conditions, paired Wilcoxon signed-rank tests (Holm adjustment):", utils::capture.output(print(pairs$printed, row.names = FALSE))), collapse = "\n")), collapse = "\n\n")
  if (!is.null(pairs)) entry$pairwise <- pairs$rows
  reply(if (is.null(entry$test$unavailable)) "ok" else "failed", r$procedure,
        list(level = r$level, postHoc = r$post_hoc),
        list(entry), started)
}

# The REML criterion (-2 restricted log-likelihood without its constant) of y = X beta + subject effect + error at the variances vs (between subjects) and ve (within), by hand from the blocks of the subjects:
# V_i = ve I + vs J, whose inverse is (I - g J) / ve with g = vs / (ve + n_i vs); log|V_i| = (n_i - 1) log ve + log(ve + n_i vs); then log|X'V^-1 X| and the weighted residual sum of squares.
reml_setup <- function(X, y, subject) {
  rows <- split(seq_along(y), subject)
  list(n = vapply(rows, length, numeric(1)), xtx = lapply(rows, function(i) crossprod(X[i, , drop = FALSE])), xs = lapply(rows, function(i) colSums(X[i, , drop = FALSE])),
       xy = lapply(rows, function(i) drop(crossprod(X[i, , drop = FALSE], y[i]))), ys = vapply(rows, function(i) sum(y[i]), numeric(1)), yy = vapply(rows, function(i) sum(y[i]^2), numeric(1)))
}
reml_dev <- function(vs, ve, S) {
  g <- vs / (ve + S$n * vs)
  A <- Reduce("+", Map(function(xtx, xs, gi) (xtx - gi * tcrossprod(xs)) / ve, S$xtx, S$xs, g))
  b <- Reduce("+", Map(function(xy, xs, ys, gi) (xy - gi * xs * ys) / ve, S$xy, S$xs, S$ys, g))
  cc <- sum((S$yy - g * S$ys^2) / ve)
  rss <- cc - drop(crossprod(b, solve(A, b)))
  sum((S$n - 1) * log(ve) + log(ve + S$n * vs)) + as.numeric(determinant(A, logarithm = TRUE)$modulus) + rss
}
# The likelihood-ratio interval of one function of the variances: its profile (the other free parameter re-maximised), the ends where the profile reaches the cutoff above the minimum.
reml_profile_interval <- function(S, vs_hat, ve_hat, kind, level) {
  cut <- stats::qchisq(level, 1)
  d0 <- reml_dev(vs_hat, ve_hat, S)
  scale <- max(sqrt(vs_hat), sqrt(ve_hat))
  # kind: "residual" (fix the residual SD), "subjects" (fix the SD between subjects), "icc" (fix vs / (vs + ve)); the free one is found by optimize.
  prof <- function(v) switch(kind,
    residual = stats::optimize(function(s) reml_dev(s^2, v^2, S), c(0, 1000 * scale), tol = 1e-12 * scale)$objective,
    subjects = stats::optimize(function(s) reml_dev(v^2, s^2, S), c(1e-6 * scale, 1000 * scale), tol = 1e-12 * scale)$objective,
    icc = stats::optimize(function(s) reml_dev(v / (1 - v) * s^2, s^2, S), c(1e-6 * scale, 1000 * scale), tol = 1e-12 * scale)$objective)
  f <- function(v) prof(v) - d0 - cut
  hat <- switch(kind, residual = sqrt(ve_hat), subjects = sqrt(vs_hat), icc = vs_hat / (vs_hat + ve_hat))
  lo_edge <- if (kind == "residual") 1e-3 * sqrt(ve_hat) else 0
  hi_edge <- if (kind == "icc") 1 - 1e-9 else Inf
  lower <- if (kind != "residual" && f(lo_edge) < 0) 0 else if (hat <= lo_edge) 0 else {
    r <- tryCatch(stats::uniroot(f, c(lo_edge, hat), tol = 1e-12 * max(hat, 1e-3)), error = function(e) NULL)
    if (is.null(r)) NA_real_ else r$root
  }
  upper <- NA_real_
  if (kind == "icc") {
    if (f(hi_edge) < 0) upper <- 1 else { r <- tryCatch(stats::uniroot(f, c(hat, hi_edge), tol = 1e-12), error = function(e) NULL); if (!is.null(r)) upper <- r$root }
  } else {
    top <- max(2 * hat, scale)
    for (i in 1:40) { if (f(top) > 0) break; top <- top * 2 }
    if (f(top) > 0) { r <- tryCatch(stats::uniroot(f, c(hat, top), tol = 1e-12 * max(hat, 1e-3)), error = function(e) NULL); if (!is.null(r)) upper <- r$root }
  }
  c(lower, upper)
}
# The model, and the same without the conditions and without the subject effect, by maximum likelihood, with AIC, BIC and the likelihood-ratio test of each term (contract 85).
mixed_comparison <- function(d) {
  full <- suppressMessages(lme4::lmer(y ~ 0 + condition + (1 | subject), data = d, REML = FALSE))
  nocond <- suppressMessages(lme4::lmer(y ~ 1 + (1 | subject), data = d, REML = FALSE))
  nosubj <- stats::lm(y ~ 0 + condition, data = d)
  N <- nrow(d)
  info <- function(fit) { ll <- stats::logLik(fit); list(ll = as.numeric(ll), npar = attr(ll, "df")) }
  fits <- list(info(full), info(nocond), info(nosubj))
  specs <- list(list(name = "Conditions and subjects", formula = "y ~ 0 + condition + (1 | subject)"),
                list(name = "Without the conditions (one mean)", formula = "y ~ 1 + (1 | subject)"),
                list(name = "Without the subject effect", formula = "y ~ 0 + condition (lm)"))
  aic <- vapply(fits, function(f) -2 * f$ll + 2 * f$npar, numeric(1))
  models <- lapply(seq_along(fits), function(i) c(specs[[i]], list(parameters = as.integer(fits[[i]]$npar), logLik = num(fits[[i]]$ll), aic = num(aic[[i]]), bic = num(-2 * fits[[i]]$ll + log(N) * fits[[i]]$npar), deltaAic = num(aic[[i]] - min(aic)))))
  lrt <- function(term, i, boundary) {
    chi <- max(0, 2 * (fits[[1]]$ll - fits[[i]]$ll)); df <- as.integer(fits[[1]]$npar - fits[[i]]$npar)
    p <- stats::pchisq(chi, df, lower.tail = FALSE)
    if (boundary) p <- if (chi > 0) 0.5 * p else 1
    list(term = term, against = specs[[i]]$name, chiSquare = num(chi), df = df, p = num(p), boundary = boundary)
  }
  list(values = N, models = models, tests = list(lrt("conditions", 2L, FALSE), lrt("subjects", 3L, TRUE)))
}

# The intervals of the model's variance components, or NULL values with the reason.
mixed_profile_intervals <- function(m, d, level) {
  S <- reml_setup(stats::model.matrix(~ 0 + condition, d), d$y, d$subject)
  vc <- as.data.frame(lme4::VarCorr(m))
  vs <- vc$vcov[vc$grp == "subject"]; ve <- vc$vcov[vc$grp == "Residual"]
  one <- function(kind) {
    ci <- tryCatch(reml_profile_interval(S, vs, ve, kind, level), error = function(e) c(NA_real_, NA_real_))
    if (anyNA(ci)) NULL else ci
  }
  list(subjects = one("subjects"), residual = one("residual"), icc = one("icc"))
}

# The mixed model of repeated measures with AR(1) errors (contract 88): gls with corAR1 on the visit number within the subject, REML; the means and pairs by Wald t on N - k df, the conditions by the
# likelihood-ratio test of the means (ML). `entry` has the groups; `done` and `fail` close the reply.
rm_ar1_result <- function(r, d, entry, ids, has, done, fail) {
  k <- length(ids); N <- nrow(d)
  gls <- function(f, cor, method) { g <- nlme::gls(f, data = d, correlation = cor, method = method, control = nlme::glsControl(maxIter = 200L, msMaxIter = 200L, opt = "optim")); g$call$model <- f; g }
  ar <- function() nlme::corAR1(form = ~ visit | subject)
  fit <- catching(suppressMessages(gls(y ~ 0 + condition, ar(), "REML")))
  if (is.null(fit$value)) return(fail(fit$error))
  m <- fit$value
  warnings <- fit$warnings
  sigma <- m$sigma
  if (!(sigma > 1e-10 * max(abs(d$y)))) return(fail("the values leave no variation within the subjects, so the model is not defined"))
  phi <- unname(stats::coef(m$modelStruct$corStruct, unconstrained = FALSE))
  ci <- tryCatch(unname(nlme::intervals(m, level = r$level)$corStruct[1, c("lower", "upper")]), error = function(e) NULL)
  cs <- catching(suppressMessages(gls(y ~ 0 + condition, nlme::corCompSymm(form = ~ 1 | subject), "REML")))
  ind <- catching(suppressMessages(nlme::gls(y ~ 0 + condition, data = d, method = "REML")))
  fits <- list(list(name = "AR(1) errors", formula = "corAR1(~ visit | subject)", fit = m), list(name = "Compound symmetry", formula = "corCompSymm(~ 1 | subject)", fit = cs$value), list(name = "Independent errors", formula = "no correlation", fit = ind$value))
  fits <- Filter(function(x) !is.null(x$fit), fits)
  aic <- vapply(fits, function(x) stats::AIC(x$fit), numeric(1))
  models <- lapply(seq_along(fits), function(i) { f <- fits[[i]]$fit; ll <- stats::logLik(f)
    list(name = fits[[i]]$name, formula = fits[[i]]$formula, parameters = as.integer(attr(ll, "df")), logLik = num(as.numeric(ll)), aic = num(aic[[i]]), bic = num(stats::BIC(f)), deltaAic = num(aic[[i]] - min(aic))) })
  entry$ar1 <- list(phi = num(phi), phiInterval = interval(ci, "the interval of nlme could not be computed"), sigma = num(sigma),
                    reml = num(-2 * as.numeric(stats::logLik(m))), models = models)
  if (!is.null(ind$value)) {
    chi <- max(0, 2 * (as.numeric(stats::logLik(m)) - as.numeric(stats::logLik(ind$value))))
    entry$ar1$phiTest <- list(chiSquare = num(chi), df = 1L, p = num(stats::pchisq(chi, 1, lower.tail = FALSE)))
  }
  ml <- catching(suppressMessages(gls(y ~ 0 + condition, ar(), "ML")))
  ml0 <- catching(suppressMessages(gls(y ~ 1, ar(), "ML")))
  if (is.null(ml$value) || is.null(ml0$value)) return(fail(paste("the refit by maximum likelihood failed:", ml$error %||% ml0$error)))
  chi <- max(0, 2 * (as.numeric(stats::logLik(ml$value)) - as.numeric(stats::logLik(ml0$value))))
  entry$test <- list(name = "AR(1) mixed model (REML), likelihood-ratio test of the means", method = "nlme::gls with corAR1; likelihood-ratio test of the conditions by maximum likelihood",
                     statistic = list(name = "chi-squared", value = num(chi), df = list(num(k - 1L))), p = num(stats::pchisq(chi, k - 1L, lower.tail = FALSE)), calculation = "chi-squared distribution (asymptotic)")
  beta <- stats::coef(m); V <- as.matrix(stats::vcov(m)); df <- N - k
  contrast <- function(L) {
    est <- sum(L * beta); se <- sqrt(drop(L %*% V %*% L)); h <- stats::qt(1 - (1 - r$level) / 2, df) * se
    list(estimate = est, se = se, df = df, t = est / se, interval = c(est - h, est + h))
  }
  for (j in seq_len(k)) {
    cj <- contrast(replace(numeric(k), j, 1))
    entry$groups[[j]]$modelMean <- list(value = num(cj$estimate), se = num(cj$se), df = num(cj$df), interval = interval(cj$interval))
  }
  pairs <- NULL
  if (r$post_hoc == "pairwise" && k >= 3L) pairs <- pairs_holm(ids, function(a, b) {
    cc <- contrast(replace(numeric(k), match(c(b, a), ids), c(1, -1)))
    list(statistic = num(cc$t), p = 2 * stats::pt(-abs(cc$t), cc$df), df = num(cc$df), estimate = num(cc$estimate), se = num(cc$se), interval = interval(cc$interval))
  })
  if (!is.null(ci) && (phi > 0.99 || phi < -0.99)) warnings <- c(warnings, "the correlation is at the edge of its range: the fit may be unreliable")
  entry$warnings <- unique(c(warnings, ml$warnings, ml0$warnings, pairs$warnings))
  means <- data.frame(condition = ids, n = colSums(has), model.mean = beta, se = sqrt(diag(V)))
  entry$output <- paste(c(
    paste(utils::capture.output(print(summary(m))), collapse = "\n"),
    paste(c(sprintf("Likelihood-ratio test of the means (ML): chi-squared = %s on %d df, p = %s", format(chi), k - 1L, format(stats::pchisq(chi, k - 1L, lower.tail = FALSE)))), collapse = "\n"),
    paste(c("Model means (Wald standard errors):", utils::capture.output(print(means, row.names = FALSE))), collapse = "\n"),
    if (!is.null(pairs)) paste(c("Pairs of conditions, Wald t tests of the model means (Holm adjustment):", utils::capture.output(print(pairs$printed, row.names = FALSE))), collapse = "\n")), collapse = "\n\n")
  if (!is.null(pairs)) entry$pairwise <- pairs$rows
  done("ok", entry)
}

# ---- Contract 92: the generalised mixed model of repeated measures (plan item 7.9): rm_mixed with options.family "binomial" (a 0/1 outcome under each condition: logistic) or "poisson" (a count: log link), a random intercept
# for each subject, lme4::glmer(y ~ 0 + condition + (1 | subject), nAGQ = 20) (adaptive Gauss-Hermite quadrature: more exact than the Laplace default for a random intercept). The entry has no `model` and no `ar1` but `glmm`:
# family, link, nAGQ, sdSubjects (the SD of the subjects' random intercept on the link scale), variance, singular, logLik, aic, bic, icc (binomial only: the latent-scale intraclass correlation var / (var + pi^2 / 3)),
# medianRatio (the median odds ratio or rate ratio between two random subjects, exp(sqrt(2 var) qnorm(0.75))), means [{id, estimate (link scale), se, response {value, interval}}] (the probability or the rate of a subject whose
# random intercept is 0, with a Wald interval on the link scale), and the test of the conditions (the likelihood-ratio test against y ~ 1 + (1 | subject), chi-squared on k - 1 df, asymptotic). The pairs (3 or more conditions) are
# Wald z tests of the difference of the link-scale means, second minus first, with Holm's adjustment (estimate, se, interval on the link scale; the browser takes exp for the odds or rate ratio).
rm_glmm_result <- function(r, d, entry, ids, has, done, fail) {
  k <- length(ids); fam <- r$family
  y <- d$y
  if (identical(fam, "binomial")) {
    if (!all(y %in% c(0, 1))) return(fail("every value must be 0 or 1 (the outcome of a subject under a condition)"))
    if (length(unique(y)) < 2L) return(fail("every value is the same, so there is nothing to model"))
  } else {
    if (any(y < 0) || any(abs(y - round(y)) > 1e-8)) return(fail("every value must be a count: a whole number, 0 or more"))
    if (sum(y) == 0) return(fail("every count is 0, so there is nothing to model"))
  }
  famobj <- if (identical(fam, "binomial")) stats::binomial() else stats::poisson()
  ctl <- lme4::glmerControl(optimizer = "bobyqa", optCtrl = list(maxfun = 2e5))
  fitf <- function(f) catching(suppressMessages(lme4::glmer(f, data = d, family = famobj, nAGQ = 20L, control = ctl)))
  fit <- fitf(y ~ 0 + condition + (1 | subject))
  if (is.null(fit$value)) return(fail(fit$error))
  m <- fit$value
  warnings <- fit$warnings
  red <- fitf(y ~ 1 + (1 | subject))
  if (is.null(red$value)) return(fail(paste("the model without the conditions failed:", red$error)))
  vc <- as.data.frame(lme4::VarCorr(m))
  sd_s <- vc$sdcor[vc$grp == "subject"]; v_s <- sd_s^2
  ll <- as.numeric(stats::logLik(m)); ll0 <- as.numeric(stats::logLik(red$value))
  chi <- max(0, 2 * (ll - ll0))
  beta <- lme4::fixef(m); V <- as.matrix(stats::vcov(m))
  z <- stats::qnorm(1 - (1 - r$level) / 2)
  inv <- famobj$linkinv
  means <- lapply(seq_len(k), function(j) { se <- sqrt(V[j, j]); list(id = ids[[j]], estimate = num(beta[[j]]), se = num(se), response = list(value = num(inv(beta[[j]])), interval = interval(inv(beta[[j]] + c(-1, 1) * z * se)))) })
  singular <- lme4::isSingular(m)
  entry$glmm <- list(family = fam, link = famobj$link, nAGQ = 20L, sdSubjects = num(sd_s), variance = num(v_s), singular = singular, logLik = num(ll), aic = num(stats::AIC(m)), bic = num(stats::BIC(m)),
                     medianRatio = num(exp(sqrt(2 * v_s) * stats::qnorm(0.75))), means = means)
  if (identical(fam, "binomial")) entry$glmm$icc <- num(v_s / (v_s + pi^2 / 3))
  entry$test <- list(name = sprintf("Mixed-effects %s model (random intercept), likelihood-ratio test of the conditions", if (identical(fam, "binomial")) "logistic" else "Poisson"),
                     method = "lme4::glmer with a random intercept for each subject (nAGQ = 20); the likelihood-ratio test of the conditions against one common mean",
                     statistic = list(name = "chi-squared", value = num(chi), df = list(num(k - 1L))), p = num(stats::pchisq(chi, k - 1L, lower.tail = FALSE)), calculation = "chi-squared distribution (asymptotic)")
  contrast <- function(L) {
    est <- sum(L * beta); se <- sqrt(drop(L %*% V %*% L))
    list(estimate = est, se = se, z = est / se, interval = est + c(-1, 1) * z * se)
  }
  pairs <- NULL
  if (r$post_hoc == "pairwise" && k >= 3L) pairs <- pairs_holm(ids, function(a, b) {
    cc <- contrast(replace(numeric(k), match(c(b, a), ids), c(1, -1)))
    list(statistic = num(cc$z), p = 2 * stats::pnorm(-abs(cc$z)), estimate = num(cc$estimate), se = num(cc$se), interval = interval(cc$interval))
  })
  # A condition whose outcomes are all alike has no finite estimate.
  tot <- tapply(d$y, d$condition, sum); cnt <- tapply(d$y, d$condition, length)
  alike <- if (identical(fam, "binomial")) names(tot)[tot == 0 | tot == cnt] else names(tot)[tot == 0]
  if (length(alike) > 0L) warnings <- c(warnings, sprintf("%s: every outcome is alike, so the estimate has no finite value (separation); its interval is not to be trusted", paste(alike, collapse = ", ")))
  if (singular) warnings <- c(warnings, "the variance between subjects was estimated as 0 (a singular fit): the model is then an ordinary one without a subject effect")
  entry$warnings <- unique(c(warnings, red$warnings, pairs$warnings))
  tab <- data.frame(condition = ids, n = as.integer(cnt), estimate = beta, se = sqrt(diag(V)), response = inv(beta))
  entry$output <- paste(c(
    paste(utils::capture.output(print(summary(m), correlation = FALSE)), collapse = "\n"),
    sprintf("Likelihood-ratio test of the conditions: chi-squared = %s on %d df, p = %s", format(chi), k - 1L, format(stats::pchisq(chi, k - 1L, lower.tail = FALSE))),
    paste(c(sprintf("Conditions (link scale %s, Wald standard errors; response = %s of a subject whose random intercept is 0):", famobj$link, if (identical(fam, "binomial")) "probability" else "rate"), utils::capture.output(print(tab, row.names = FALSE))), collapse = "\n"),
    if (!is.null(pairs)) paste(c("Pairs of conditions, Wald z tests of the difference of the link-scale means (Holm adjustment):", utils::capture.output(print(pairs$printed, row.names = FALSE))), collapse = "\n")), collapse = "\n\n")
  if (!is.null(pairs)) entry$pairwise <- pairs$rows
  done("ok", entry)
}

# ---- The mixed-effects model of repeated measures (procedure rm_mixed), for subjects that miss some values: y = the mean of the condition + the subject's own level
# (a random intercept, normal) + an error, fitted by REML (lme4::lmer(y ~ 0 + condition + (1 | subject))), so every value counts and no subject is left out for a gap.
# It assumes compound symmetry (one variance between subjects, one within). The F test of the conditions is Kenward and Roger's (pbkrtest::KRmodcomp against
# y ~ 1 + (1 | subject)): with every subject complete it equals the repeated-measures ANOVA with sphericity assumed. The model mean of each condition and the
# difference of each pair (second - first) use the Kenward-Roger covariance (pbkrtest::vcovAdj) and degrees of freedom (pbkrtest::get_Lb_ddf), with t intervals
# at the analysis's level; the pairs' p-values are adjusted by Holm's method.
run_rm_mixed <- function(r, started) {
  ids <- r$ids
  k <- length(ids)
  Y <- do.call(cbind, unname(r$values[ids])); colnames(Y) <- ids
  n <- nrow(Y)
  has <- !is.na(Y)
  groups <- lapply(seq_len(k), function(j) {
    x <- Y[has[, j], j]
    list(id = ids[[j]], n = length(x), mean = num(if (length(x)) mean(x) else NA), sd = num(if (length(x) > 1L) stats::sd(x) else NA, "fewer than 2 values"), median = num(if (length(x)) stats::median(x) else NA))
  })
  entry <- list(id = "repeated", n = sum(rowSums(has) > 0L), values = sum(has), missing = sum(rowSums(has) > 0L) * k - sum(has), groups = groups)
  ar1 <- identical(r$correlation, "ar1")
  done <- function(status, e = entry) reply(status, r$procedure, c(list(level = r$level, postHoc = r$post_hoc), if (ar1) list(correlation = "ar1"), if (!is.null(r$family)) list(family = r$family)), list(e), started)
  fail <- function(why) { entry$test <<- list(unavailable = why); entry$warnings <<- list(); entry$output <<- ""; done("failed") }
  if (ar1 && !requireNamespace("nlme", quietly = TRUE)) return(fail("the R package nlme is not installed on the server"))
  if (!ar1 && !has_mixed) return(fail("the R packages lme4 and pbkrtest are not installed on the server"))
  if (!any(rowSums(has) >= 2L)) return(fail("no subject has values under two conditions, so nothing is matched"))
  if (any(colSums(has) == 0L)) return(fail("a condition has no value"))
  if (sum(has) <= k + 1L) return(fail(sprintf("the model needs more values than its %d means and 2 variances", k)))
  d <- data.frame(y = Y[has], condition = factor(ids[col(Y)[has]], levels = ids), subject = factor(row(Y)[has]), visit = col(Y)[has])
  if (ar1) return(rm_ar1_result(r, d, entry, ids, has, done, fail))
  if (!is.null(r$family)) return(rm_glmm_result(r, d, entry, ids, has, done, fail))
  fit <- catching(suppressMessages(lme4::lmer(y ~ 0 + condition + (1 | subject), data = d, REML = TRUE)))
  if (is.null(fit$value)) return(fail(fit$error))
  m <- fit$value
  warnings <- fit$warnings
  vc <- as.data.frame(lme4::VarCorr(m))
  sd_s <- vc$sdcor[vc$grp == "subject"]; sd_e <- vc$sdcor[vc$grp == "Residual"]
  if (!(sd_e > 1e-10 * max(abs(d$y)))) return(fail("the values leave no variation within the subjects (every subject changes by the same amount, or nothing changes), so F is not defined"))
  singular <- lme4::isSingular(m)
  icc <- sd_s^2 / (sd_s^2 + sd_e^2)
  entry$model <- list(sdSubjects = num(sd_s), sdResidual = num(sd_e), singular = singular, reml = num(stats::deviance(m, REML = TRUE)), icc = num(icc), iccMean = num(k * icc / (1 + (k - 1) * icc)), iccK = as.integer(k))
  pi_ <- catching(mixed_profile_intervals(m, d, r$level))
  sb <- function(x) k * x / (1 + (k - 1) * x)
  why <- "the profile of the restricted likelihood did not reach the cutoff on both sides"
  if (is.null(pi_$value)) why <- paste("the profile failed:", pi_$error)
  pv <- if (is.null(pi_$value)) list() else pi_$value
  entry$model$sdSubjectsInterval <- interval(pv$subjects, why)
  entry$model$sdResidualInterval <- interval(pv$residual, why)
  entry$model$iccInterval <- interval(pv$icc, why)
  entry$model$iccMeanInterval <- interval(if (is.null(pv$icc)) NULL else sb(pv$icc), why)
  var_f <- stats::var(as.numeric(stats::model.matrix(~ 0 + condition, d) %*% lme4::fixef(m)))
  tot <- var_f + sd_s^2 + sd_e^2
  entry$model$varFixed <- num(var_f); entry$model$r2Marginal <- num(var_f / tot); entry$model$r2Conditional <- num((var_f + sd_s^2) / tot)
  cmp <- catching(mixed_comparison(d))
  entry$model$comparison <- if (is.null(cmp$value)) list(unavailable = paste("a refit failed:", cmp$error)) else cmp$value
  red <- suppressMessages(lme4::lmer(y ~ 1 + (1 | subject), data = d, REML = TRUE))
  kr <- catching(pbkrtest::KRmodcomp(m, red))
  warnings <- c(warnings, kr$warnings)
  if (is.null(kr$value)) return(fail(kr$error))
  ft <- kr$value$test["Ftest", ]
  entry$test <- list(name = "Mixed-effects model (REML), Kenward-Roger F test", method = "lme4::lmer with a random intercept for each subject; pbkrtest::KRmodcomp",
                     statistic = list(name = "F", value = num(ft$stat), df = list(num(ft$ndf), num(ft$ddf))), p = num(ft$p.value), calculation = "F distribution (Kenward-Roger)")
  beta <- lme4::fixef(m)
  V <- as.matrix(pbkrtest::vcovAdj(m))
  contrast <- function(L) {
    est <- sum(L * beta); se <- sqrt(drop(L %*% V %*% L)); df <- pbkrtest::get_Lb_ddf(m, matrix(L, 1))
    h <- stats::qt(1 - (1 - r$level) / 2, df) * se
    list(estimate = est, se = se, df = df, t = est / se, interval = c(est - h, est + h))
  }
  for (j in seq_len(k)) {
    cj <- contrast(replace(numeric(k), j, 1))
    entry$groups[[j]]$modelMean <- list(value = num(cj$estimate), se = num(cj$se), df = num(cj$df), interval = interval(cj$interval))
  }
  pairs <- NULL
  if (r$post_hoc == "pairwise" && k >= 3L) pairs <- pairs_holm(ids, function(a, b) {
    cc <- contrast(replace(numeric(k), match(c(b, a), ids), c(1, -1)))
    list(statistic = num(cc$t), p = 2 * stats::pt(-abs(cc$t), cc$df), df = num(cc$df), estimate = num(cc$estimate), se = num(cc$se), interval = interval(cc$interval))
  })
  if (singular) warnings <- c(warnings, "the variance between subjects was estimated as 0 (a singular fit): the model is then the one-way ANOVA of the values")
  entry$warnings <- unique(c(warnings, pairs$warnings))
  means <- data.frame(condition = ids, n = colSums(has), model.mean = beta, se = sqrt(diag(V)))
  entry$output <- paste(c(
    paste(utils::capture.output(print(summary(m), correlation = FALSE)), collapse = "\n"),
    paste(utils::capture.output(print(kr$value)), collapse = "\n"),
    paste(c("Model means (Kenward-Roger standard errors):", utils::capture.output(print(means, row.names = FALSE))), collapse = "\n"),
    if (!is.null(pairs)) paste(c("Pairs of conditions, Kenward-Roger t tests of the model means (Holm adjustment):", utils::capture.output(print(pairs$printed, row.names = FALSE))), collapse = "\n")), collapse = "\n\n")
  if (!is.null(pairs)) entry$pairwise <- pairs$rows
  done("ok")
}

# ---- Outliers of each column (procedure outliers). Grubbs' test (Grubbs 1969): G = the largest |value - mean| / SD; its two-sided p-value is 2n times the upper tail of t on
# n - 2 df at t = sqrt(n (n - 2) G^2 / ((n - 1)^2 - n G^2)) (capped at 1), and the critical G at alpha is (n - 1) / sqrt(n) * sqrt(t^2 / (n - 2 + t^2)) with t = the
# alpha / (2n) quantile. With iterate the value found is removed and the test repeated until none is found or 3 values remain. It assumes that the other values
# are from a normal distribution. ROUT (Motulsky and Brown 2006) for a column: the robust centre (the column's curve is a constant), fitted from the median by
# iteratively reweighted least squares with Lorentzian (Cauchy) weights 1 / (1 + (r / RSDR)^2), RSDR = the 68.27th percentile of |r| times n / (n - 1); then the
# values farthest from it (from the int(0.7 n)th on) are tested with the false discovery rate Q: from the nearest of them outwards, the first whose two-sided
# p-value (t = |r| / RSDR on n - 1 df) is below Q (n - (i - 1)) / n is an outlier with every value farther out (Benjamini and Hochberg's step-up).
grubbs_p <- function(G, n) {
  den <- (n - 1)^2 - n * G^2
  if (den <= 0) return(0)
  min(1, 2 * n * stats::pt(-sqrt(n * (n - 2) * G^2 / den), n - 2))
}
grubbs_steps <- function(x, alpha, iterate) {
  keep <- seq_along(x); steps <- list(); out <- integer()
  repeat {
    v <- x[keep]; m <- length(v)
    if (m < 3L) break
    s <- stats::sd(v)
    if (!(s > 0)) break
    i <- which.max(abs(v - mean(v))); G <- abs(v[i] - mean(v)) / s
    p <- grubbs_p(G, m); tc <- stats::qt(alpha / (2 * m), m - 2); crit <- (m - 1) / sqrt(m) * sqrt(tc^2 / (m - 2 + tc^2))
    hit <- p < alpha
    steps[[length(steps) + 1L]] <- list(n = m, position = keep[i] - 1L, value = num(v[i]), mean = num(mean(v)), sd = num(s), G = num(G), critical = num(crit), p = num(p), outlier = hit)
    if (!hit) break
    out <- c(out, keep[i]); keep <- keep[-i]
    if (!iterate) break
  }
  list(steps = steps, out = out)
}
# The outlier step of ROUT (Motulsky and Brown 2006), from the residuals r of the robust fit and its RSDR s: the points ordered by |r|, tested from the int(0.7 n)th to the farthest
# (t = |r| / RSDR on n - K df, alpha_i = q (n - (i - 1)) / n); the first one below alpha_i is an outlier, and so is every point farther out. Returns the positions of the outliers.
rout_test <- function(r, s, K, q) {
  n <- length(r); r <- abs(r); o <- order(r)
  first <- max(1L, (7L * n) %/% 10L)
  p <- 2 * stats::pt(-r / s, n - K)
  out <- integer()
  for (i in first:n) if (p[o[i]] < q * (n - (i - 1L)) / n) { out <- o[i:n]; break }
  list(out = sort(out), tested = n - first + 1L, p = p)
}
rout_of <- function(x, q) {
  n <- length(x); K <- 1L
  rsdr <- function(mu) stats::quantile(abs(x - mu), 0.6827, names = FALSE) * n / (n - K)
  mu <- stats::median(x)
  for (it in 1:200) {
    s <- rsdr(mu)
    if (!is.finite(s) || s <= 0) break
    w <- 1 / (1 + ((x - mu) / s)^2)
    nu <- sum(w * x) / sum(w)
    done <- abs(nu - mu) <= 1e-12 * max(1, abs(mu))
    mu <- nu
    if (done) break
  }
  s <- rsdr(mu)
  if (!is.finite(s) || s <= 0) return(list(unavailable = "more than two thirds of the values are equal, so the robust SD of the residuals is 0"))
  t <- rout_test(x - mu, s, K, q)
  list(centre = mu, rsdr = s, tested = t$tested, p = t$p, out = t$out)
}
# ROUT for a fitted model (contract 95). `fitter(w)` returns the fitted values of the model fitted with the weights w (NULL: unweighted, the start), or NULL when that fit fails; K is the number
# of parameters fitted. The robust fit: iteratively reweighted least squares with Lorentzian weights 1 / (1 + (res / RSDR)^2), RSDR = the 68.27th percentile of |res| times n / (n - K), taken again at
# each step. RSDR is held above 1e-8 of the spread of y, so that points that lie exactly on the curve do not make rounding errors into outliers. Returns the positions of the outliers.
lorentz_fit <- function(y, K, fitter, maxit = 200L) {
  n <- length(y)
  none <- function(why) list(unavailable = why)
  if (n < K + 2L) return(none(sprintf("the robust fit needs at least %d points for this model", K + 2L)))
  f <- fitter(NULL)
  if (is.null(f)) return(none("the model could not be fitted to all the points"))
  floor_s <- 1e-8 * max(abs(y - stats::median(y)))
  if (!(floor_s > 0)) return(none("every y value is the same"))
  rsdr <- function(f) max(floor_s, stats::quantile(abs(y - f), 0.6827, names = FALSE) * n / (n - K))
  converged <- FALSE
  for (it in seq_len(maxit)) {
    s <- rsdr(f)
    nf <- fitter(1 / (1 + ((y - f) / s)^2))
    if (is.null(nf)) return(none("the robust fit did not converge"))
    converged <- max(abs(nf - f)) <= 1e-6 * s
    f <- nf
    if (converged) break
  }
  s <- rsdr(f)
  list(f = f, rsdr = s, weight = 1 / (1 + ((y - f) / s)^2), converged = converged, iterations = it)
}
rout_fit <- function(y, K, fitter, q) {
  got <- lorentz_fit(y, K, fitter)
  if (!is.null(got$unavailable)) return(got)
  none <- function(why) list(unavailable = why)
  n <- length(y); s <- got$rsdr; converged <- got$converged
  out <- rout_test(y - got$f, s, K, q)$out
  if (n - length(out) < K + 1L) return(none("removing the outliers would leave too few points"))
  list(out = out, rsdr = s, converged = converged)
}
# The straight line or polynomial of a series. X is centred and scaled (only scaled through the origin), which leaves the fitted values the same.
rout_line <- function(x, y, origin, degree, q) line_model(x, y, origin, degree, function(K, fitter) rout_fit(y, K, fitter, q))
line_model <- function(x, y, origin, degree, fit) {
  d <- if (origin) max(abs(x)) else stats::sd(x)
  if (!is.finite(d) || !(d > 0)) return(list(unavailable = "every x value is the same"))
  z <- if (origin) x / d else (x - mean(x)) / d
  X <- outer(z, if (origin) seq_len(degree) else 0:degree, "^")
  fit(ncol(X), function(w) {
    m <- if (is.null(w)) stats::lm.fit(X, y) else stats::lm.wfit(X, y, w)
    if (m$rank < ncol(X)) NULL else as.numeric(m$fitted.values)
  })
}
# A nonlinear curve of a series: the fit to all the points (nl_series, which also drops the x the curve cannot take) gives the start; each weighted step is nl_fit from the estimates before it.
# The positions returned are those of the series sent.
rout_curve <- function(id, x, y, r) curve_model(id, x, y, r, function(y, K, fitter) rout_fit(y, K, fitter, r$rout / 100))
# The start of a robust fit when the curve cannot be fitted to all the points (one far outlier is enough): the curve fitted with each point left out in turn,
# and of those the one with the smallest median absolute residual over all the points. At most 200 points, one fit each.
start_without_one <- function(id, x, y, r) {
  keep <- if (r$model %in% c("dr4", "dr3", "dr5") && r$xscale == "conc") x > 0 else if (r$model %in% c("hyperbola", "substrate", "weibull", "twoSite")) x >= 0 else rep(TRUE, length(x))
  position <- which(keep) - 1L; x <- x[keep]; y <- y[keep]
  if (length(x) > 200L) return(NULL)
  best <- NULL; spread <- Inf
  for (i in seq_along(x)) {
    g <- nl_series(id, x[-i], y[-i], r$level, r$model, r$xscale, NULL, NULL, r$constraints, FALSE, NULL)
    if (!is.null(g$unavailable)) next
    f <- g$.fit
    s <- stats::median(abs(y - eval(parse(text = f$rhs)[[1]], c(as.list(f$est), list(x = x)))))
    if (is.finite(s) && s < spread) { spread <- s; best <- f }
  }
  if (is.null(best)) NULL else utils::modifyList(best, list(x = x, y = y, position = position))
}
curve_model <- function(id, x, y, r, robust) {
  g <- nl_series(id, x, y, r$level, r$model, r$xscale, NULL, NULL, r$constraints, FALSE, NULL)
  fit <- if (is.null(g$unavailable)) g$.fit else start_without_one(id, x, y, r)
  if (is.null(fit)) return(list(unavailable = "the curve could not be fitted to all the points, nor with any one of them left out"))
  d <- data.frame(x = fit$x, y = fit$y)
  est <- as.list(fit$est)
  got <- robust(fit$y, length(fit$est), function(w) {
    if (is.null(w)) return(as.numeric(eval(parse(text = fit$rhs)[[1]], c(est, list(x = fit$x)))))
    d$w <- w
    ft <- nl_fit(fit$rhs, d, est, NULL, fit$bounds)
    if (is.null(ft$fit)) return(NULL)
    est <<- as.list(stats::coef(ft$fit))
    as.numeric(stats::fitted(ft$fit))
  })
  if (is.null(got$unavailable)) {
    got$out <- fit$position[got$out] + 1L
    got$x <- fit$x; got$y <- fit$y; got$position <- fit$position; got$est <- est; got$dropped <- g$dropped
  }
  got
}
# The robust-only method (contract 95, options.irls): the estimates of the iteratively reweighted fit with Lorentzian weights and nothing that needs a standard error. The model is fitted once
# more by least squares with the final weights (the same estimates) and everything inferential is taken out of that result.
IRLS_NO_SE <- "a robust (IRLS) fit has no standard error"
irls_only <- function(g, got, x, y, position) {
  na <- function() num(NA, IRLS_NO_SE)
  g$coefficients <- lapply(g$coefficients, function(c) { c$se <- na(); c$statistic <- na(); c$p <- na(); c$interval <- list(na(), na()); c })
  if (!is.null(g$derived)) g$derived <- lapply(g$derived, function(d) { d$interval <- list(na(), na()); d$method <- "point estimate"; d })
  if (!is.null(g$anova)) g$anova <- list()
  g$diagnostics <- NULL; g$rSquared <- NULL; g$adjustedRSquared <- NULL; g$sumSq <- NULL; g$sigma <- NULL; g$variancePower <- NULL
  for (k in c("confLower", "confUpper", "predLower", "predUpper")) g$curve[[k]] <- lapply(g$curve[[k]], function(v) na())
  g$warnings <- as.list(if (got$converged) character() else sprintf("the robust fit had not settled after %d steps: raise the most iterations in Options", got$iterations))
  fitted <- got$f
  g$irls <- list(rsdr = num(got$rsdr), converged = got$converged, iterations = got$iterations, points = lapply(seq_along(y), function(i)
    list(position = as.integer(position[i]), x = num(x[i]), y = num(y[i]), fitted = num(fitted[i]), residual = num(y[i] - fitted[i]), weight = num(got$weight[i]))))
  est <- data.frame(parameter = vapply(g$coefficients, function(c) c$name, character(1)), estimate = vapply(g$coefficients, function(c) as.numeric(c$estimate), numeric(1)))
  g$output <- paste(c(sprintf("Robust fit (iteratively reweighted least squares, Lorentzian weights): RSDR = %s. No standard errors, intervals or P values.", format(got$rsdr, digits = 7)),
                      paste(utils::capture.output(print(est, row.names = FALSE, digits = 7)), collapse = "\n")), collapse = "\n")
  g
}
irls_refused <- function(id, n, why) list(id = id, n = n, unavailable = why, coefficients = list(), anova = list(), derived = list(), fixed = list(), bounds = list(), warnings = list(), output = "")
irls_line <- function(id, x, y, r) {
  got <- line_model(x, y, r$origin, r$degree, function(K, fitter) lorentz_fit(y, K, fitter, r$irls_max))
  if (!is.null(got$unavailable)) return(irls_refused(id, length(x), got$unavailable))
  g <- lm_series(id, x, y, r$level, r$origin, r$degree, 1, with_box_cox = FALSE, weighting = list(kind = "given", w = got$weight))
  if (!is.null(g$unavailable)) g else irls_only(g, got, x, y, seq_along(x) - 1L)
}
irls_curve <- function(id, x, y, r) {
  got <- curve_model(id, x, y, r, function(y, K, fitter) lorentz_fit(y, K, fitter, r$irls_max))
  if (!is.null(got$unavailable)) return(irls_refused(id, length(x), got$unavailable))
  g <- nl_series(id, got$x, got$y, r$level, r$model, r$xscale, r$ecx, got$est, r$constraints, FALSE, list(kind = "given", w = got$weight))
  if (!is.null(g$unavailable)) return(g)
  g$dropped <- got$dropped
  irls_only(g, got, got$x, got$y, got$position)
}
# The series of a request without their outliers: `pairs` to fit, and for each series what was found and the positions kept (in the values sent).
rout_pairs <- function(r, find) {
  if (is.null(r$rout)) return(NULL)
  lapply(stats::setNames(r$ids, r$ids), function(id) {
    p <- r$pairs[[id]]
    got <- find(id, p$x, p$y)
    out <- got$out %||% integer()
    keep <- setdiff(seq_along(p$x), out)
    list(keep = keep, pair = utils::modifyList(p, list(x = p$x[keep], y = p$y[keep])),
         rout = if (!is.null(got$unavailable)) list(q = r$rout, unavailable = got$unavailable)
                else list(q = r$rout, rsdr = num(got$rsdr), converged = got$converged, removed = lapply(out, function(i) list(position = i - 1L, x = num(p$x[i]), y = num(p$y[i])))),
         x = p$x[out], y = p$y[out])
  })
}
# The result of a series fitted without its outliers: `rout`, the positions of the checks back to those of the values sent, and what was removed at the top of the output.
with_rout <- function(g, found) {
  at <- function(v) as.integer(found$keep[as.integer(unlist(v)) + 1L] - 1L)
  d <- g$diagnostics
  if (!is.null(d$points$position)) d$points$position <- as.list(at(d$points$position))
  if (!is.null(d$plot$position)) d$plot$position <- as.list(at(d$plot$position))
  if (!is.null(d$outlier$position)) d$outlier$position <- at(d$outlier$position)
  if (!is.null(d)) g$diagnostics <- d
  g$rout <- found$rout
  head <- if (!is.null(found$rout$unavailable)) sprintf("ROUT, Q = %s%%: not done, %s. Every point is fitted.", format(found$rout$q), found$rout$unavailable)
          else sprintf("ROUT, Q = %s%%: %s removed%s. The least-squares fit below is of the points kept; the positions in it count those points.", format(found$rout$q),
                       if (length(found$x) == 1L) "1 outlier" else sprintf("%d outliers", length(found$x)),
                       if (length(found$x)) paste0(" (", paste(sprintf("x = %s, y = %s", format(found$x, digits = 7, trim = TRUE), format(found$y, digits = 7, trim = TRUE)), collapse = "; "), ")") else "")
  g$output <- paste(c(head, g$output), collapse = "\n\n")
  g
}
run_outliers <- function(r, started) {
  results <- lapply(r$ids, function(id) {
    x <- r$values[[id]]; n <- length(x)
    base <- list(id = id, n = n, describe = basic_describe(x))
    if (n < 3L) return(c(base, list(unavailable = "the test needs at least 3 values")))
    if (stats::sd(x) == 0) return(c(base, list(unavailable = "every value is the same")))
    if (r$method == "grubbs") {
      g <- grubbs_steps(x, r$alpha, r$iterate)
      out <- g$out
      entry <- c(base, list(steps = g$steps))
      tab <- do.call(rbind, lapply(g$steps, function(st) data.frame(n = st$n, value = st$value, G = st$G, critical = st$critical, p = st$p, outlier = st$outlier)))
      entry$output <- paste(c(paste0(id, ": Grubbs' test", if (r$iterate) ", repeated" else ""), utils::capture.output(print(tab, row.names = FALSE))), collapse = "\n")
    } else {
      ro <- rout_of(x, r$q / 100)
      if (!is.null(ro$unavailable)) return(c(base, list(unavailable = ro$unavailable)))
      out <- ro$out
      entry <- c(base, list(robust = list(centre = num(ro$centre), rsdr = num(ro$rsdr), tested = ro$tested)))
      entry$output <- paste0(id, ": ROUT, Q = ", format(r$q), "%: robust centre ", format(ro$centre, digits = 7), ", RSDR ", format(ro$rsdr, digits = 7),
                                    ", outliers: ", if (length(out)) paste(format(x[out], digits = 7), collapse = ", ") else "none")
    }
    kept <- x[setdiff(seq_len(n), out)]
    c(entry, list(outliers = lapply(out, function(i) list(position = i - 1L, value = num(x[i]))), kept = list(n = length(kept), describe = basic_describe(kept))))
  })
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  reply(status_of(done), "outliers",
       list(level = r$level, method = r$method, alpha = r$alpha, q = r$q, iterate = r$iterate), results, started)
}

# ---- Assumption checks of the columns of a table: for each column the Shapiro-Wilk test and the outliers by Tukey's fences (values beyond Q1 - 1.5 IQR or
# Q3 + 1.5 IQR are outliers, beyond 3 IQR extreme; the quartiles of quantile type 7, as rstatix::identify_outliers). For the columns with two values or more: Levene's
# test of equal variances (the analysis of variance of the absolute deviations from the median, Brown-Forsythe, or from the mean), Bartlett's test (stats::bartlett.test,
# sensitive to non-normality) and the Fligner-Killeen test (stats::fligner.test, robust). Two columns also have the F test of the ratio of the variances (stats::var.test,
# first over second, with the interval of the analysis's level) and the two-sample Kolmogorov-Smirnov test (stats::ks.test) of whether they have one distribution.
LEVENE_FLAT <- "the distances from the centre do not vary within any group (as with 2 values in each), so the test cannot be made"
# Whether they differ by rounding only: the F test would then divide by noise.
levene_flat <- function(values, center) {
  z <- lapply(values, function(x) abs(x - if (center == "median") stats::median(x) else mean(x)))
  tolerance <- 1e-8 * max(unlist(z)) + 8 * .Machine$double.eps * max(abs(unlist(values)))
  all(vapply(z, function(v) diff(range(v)) <= tolerance, logical(1)))
}
levene_of <- function(values, center) {
  if (levene_flat(values, center)) stop(LEVENE_FLAT, call. = FALSE)
  z <- lapply(values, function(x) abs(x - if (center == "median") stats::median(x) else mean(x)))
  grp <- factor(rep(seq_along(z), lengths(z)))
  a <- stats::anova(stats::lm(unlist(z, use.names = FALSE) ~ grp))
  list(statistic = a[["F value"]][[1]], df = c(a[["Df"]][[1]], a[["Df"]][[2]]), p = a[["Pr(>F)"]][[1]])
}
run_assumptions <- function(r, started) {
  ids <- r$ids
  warnings <- character(); printed <- character()
  test_part <- function(name, method, run, statistic = NULL, df = NULL, calculation = "") {
    if (is.null(run$value)) return(list(unavailable = run$error))
    out <- list(name = name, method = method, p = num(run$value$p), calculation = calculation)
    if (!is.null(statistic)) out$statistic <- list(name = statistic, value = num(run$value$statistic), df = lapply(run$value$df, num))
    out
  }
  columns <- lapply(ids, function(id) {
    x <- r$values[[id]]
    sw <- shapiro_of(x, "Shapiro-Wilk")
    q <- if (length(x) >= 1L) unname(stats::quantile(x, c(0.25, 0.75), type = 7)) else c(NA_real_, NA_real_)
    iqr <- q[[2]] - q[[1]]
    lo <- q[[1]] - 1.5 * iqr; hi <- q[[2]] + 1.5 * iqr
    elo <- q[[1]] - 3 * iqr; ehi <- q[[2]] + 3 * iqr
    out_of <- if (length(x) >= 1L) x < lo | x > hi else logical()
    ext_of <- if (length(x) >= 1L) x < elo | x > ehi else logical()
    if (sw$output != "") printed <<- c(printed, paste0("# ", id, ": ", sw$output))
    list(id = id, n = length(x), normality = sw$result,
         outliers = list(lower = num(lo), upper = num(hi), count = sum(out_of), extreme = sum(ext_of), values = as.list(x[out_of]), extremeValues = as.list(x[ext_of])))
  })
  entry <- list(id = "assumptions", columns = columns)
  usable <- r$ids[lengths(r$values[r$ids]) >= 2L]
  if (length(usable) >= 2L) {
    vals <- r$values[usable]
    centre <- if (r$center == "mean") "mean" else "median"
    lev <- catching(levene_of(vals, centre))
    bar <- catching(stats::bartlett.test(vals))
    fli <- catching(stats::fligner.test(vals))
    warnings <- c(warnings, lev$warnings, bar$warnings, fli$warnings)
    v <- list(
      groups = as.list(usable),
      levene = test_part(if (centre == "median") "Levene's test (Brown-Forsythe, about the median)" else "Levene's test (about the mean)", "analysis of variance of the absolute deviations", lev, "F", calculation = "F distribution"),
      bartlett = test_part("Bartlett's test", bar$value$method %||% "stats::bartlett.test", if (is.null(bar$value)) bar else list(value = list(statistic = unname(bar$value$statistic), df = unname(bar$value$parameter), p = bar$value$p.value)), "chi-squared", calculation = "chi-squared distribution"),
      fligner = test_part("Fligner-Killeen test", fli$value$method %||% "stats::fligner.test", if (is.null(fli$value)) fli else list(value = list(statistic = unname(fli$value$statistic), df = unname(fli$value$parameter), p = fli$value$p.value)), "chi-squared", calculation = "chi-squared distribution"))
    entry$variances <- v
    printed <- c(printed, paste(utils::capture.output(print(data.frame(test = c("Levene", "Bartlett", "Fligner-Killeen"), statistic = c(if (is.null(lev$value)) NA else lev$value$statistic, if (is.null(bar$value)) NA else unname(bar$value$statistic), if (is.null(fli$value)) NA else unname(fli$value$statistic)), p = c(if (is.null(lev$value)) NA else lev$value$p, if (is.null(bar$value)) NA else bar$value$p.value, if (is.null(fli$value)) NA else fli$value$p.value)), row.names = FALSE)), collapse = "\n"))
    if (length(usable) == 2L) {
      a <- vals[[1]]; b <- vals[[2]]
      vt <- catching(stats::var.test(a, b, conf.level = r$level))
      kt <- catching(stats::ks.test(a, b))
      warnings <- c(warnings, vt$warnings, kt$warnings)
      entry$varianceRatio <- if (is.null(vt$value)) list(unavailable = vt$error) else list(
        name = "F test of two variances", statistic = list(name = "F", value = num(unname(vt$value$statistic)), df = list(num(unname(vt$value$parameter[[1]])), num(unname(vt$value$parameter[[2]])))),
        p = num(vt$value$p.value), ratio = num(unname(vt$value$estimate)), interval = interval(as.numeric(vt$value$conf.int)), level = r$level, calculation = "F distribution")
      entry$distribution <- if (is.null(kt$value)) list(unavailable = kt$error) else list(
        name = "Two-sample Kolmogorov-Smirnov test", method = kt$value$method, statistic = list(name = "D", value = num(unname(kt$value$statistic)), df = list()), p = num(kt$value$p.value), calculation = if (grepl("exact", kt$value$method, ignore.case = TRUE)) "exact" else "asymptotic")
      printed <- c(printed, if (!is.null(vt$value)) paste(utils::capture.output(print(vt$value)), collapse = "\n"), if (!is.null(kt$value)) paste(utils::capture.output(print(kt$value)), collapse = "\n"))
    }
  } else entry$variances <- list(unavailable = "needs at least 2 columns with 2 values or more")
  entry$warnings <- unique(warnings)
  entry$output <- paste(printed, collapse = "\n\n")
  reply("ok", "assumptions",
        list(level = r$level, center = r$center),
        list(entry), started)
}

# ---- The two-way ANOVA with repeated measures on the rows (the mixed design): the columns are groups of subjects (the between-subjects factor), the rows the conditions every subject
# is measured in (the within-subjects factor). With Y the subjects by rows matrix, C an orthonormal basis of the contrasts orthogonal to the constant, Z = Y C and the subject scores s = (row sums) / sqrt(k):
# the groups are the one-way ANOVA of s (SS in the units of the data, df g - 1 on N - g); the rows are the test of the intercept of the multivariate regression Z ~ groups with sum-to-zero coding and the interaction
# the test of the group coefficients, each the trace of the hypothesis SSP matrix over the trace of the residual one (type III: the rows are tested on the unweighted mean of the groups when unbalanced), df (k - 1) and (g - 1)(k - 1)
# on (N - g)(k - 1). Sphericity: stats::mauchly.test(lm(Y ~ groups), X = ~1); the Greenhouse-Geisser epsilon is tr(E)^2 / ((k - 1) tr(E^2)) of the residual SSP matrix, the Huynh-Feldt epsilon
# ((N - g + 1)(k - 1) e - 2) / ((k - 1)(N - g - (k - 1) e)) capped at 1 (car's, as rstatix); each corrected p-value multiplies both df by the epsilon. Equal to rstatix::anova_test(wid, between, within, type = 3).
# postHoc series: the groups compared at each row by Welch t tests; categories: the rows compared in each group by paired t tests; Holm over all the comparisons made.
run_mixed_model <- function(r, started) {
  ids <- r$subject_ids
  Y <- do.call(rbind, unname(r$subject_values[ids])); k <- ncol(Y); N <- nrow(Y)
  has <- !is.na(Y)
  grp <- factor(r$subject_col, levels = r$cols); g <- nlevels(grp)
  sizes <- as.integer(table(grp))
  cells <- unlist(lapply(seq_along(r$rows), function(j) lapply(seq_along(r$cols), function(h) {
    v <- Y[grp == r$cols[[h]] & has[, j], j]
    list(id = paste0(r$rows[[j]], "§", r$cols[[h]]), row = r$rows[[j]], column = r$cols[[h]], n = length(v), mean = num(if (length(v)) mean(v) else NA), sd = num(if (length(v) > 1L) stats::sd(v) else NA, "needs 2 values"))
  })), recursive = FALSE)
  opts <- list(level = r$level, ssType = "III", postHoc = "none", repeated = TRUE, mixedModel = TRUE)
  entry <- list(id = "twoway", n = N, design = "mixed", rows = as.list(r$rows), columns = as.list(r$cols), balanced = length(unique(sizes)) == 1L, cells = cells)
  fail <- function(why) reply("failed", "twoway", opts, list(c(entry, list(anova = list(unavailable = why), warnings = list(), output = ""))), started)
  if (!has_mixed) return(fail("the R packages lme4 and pbkrtest are not installed on the server"))
  if (any(vapply(cells, function(x) x$n, numeric(1)) == 0)) return(fail("a category has no value in some series, so its cell of the model is empty"))
  if (sum(has) <= k * g + 1L) return(fail(sprintf("the model needs more values than its %d cell means and 2 variances", k * g)))
  if (!any(rowSums(has) >= 2L)) return(fail("no subject has values in two categories, so nothing is matched"))
  d <- data.frame(y = Y[has], cat_ = factor(r$rows[col(Y)[has]], levels = r$rows), ser_ = grp[row(Y)[has]], subject = factor(row(Y)[has]))
  old <- options(contrasts = c("contr.sum", "contr.poly")); on.exit(options(old), add = TRUE)
  fit <- catching(suppressMessages(lme4::lmer(y ~ cat_ * ser_ + (1 | subject), data = d, REML = TRUE, control = lme4::lmerControl(optimizer = "bobyqa", optCtrl = list(rhoend = 1e-10)))))
  if (is.null(fit$value)) return(fail(fit$error))
  m <- fit$value
  warnings <- fit$warnings
  vc <- as.data.frame(lme4::VarCorr(m))
  sd_s <- vc$sdcor[vc$grp == "subject"]; sd_e <- vc$sdcor[vc$grp == "Residual"]
  if (!(sd_e > 1e-10 * max(abs(d$y)))) return(fail("the values leave no variation within the subjects, so F is not defined"))
  asg <- attr(stats::model.matrix(m), "assign"); nb <- length(lme4::fixef(m))
  tests <- lapply(1:3, function(a) catching(pbkrtest::KRmodcomp(m, diag(nb)[asg == a, , drop = FALSE])))
  bad <- Filter(function(x) is.null(x$value), tests)
  if (length(bad) > 0L) return(fail(bad[[1L]]$error))
  na_ <- num(NA, "not defined in a mixed-effects model")
  nm <- c("row", "column", "interaction")
  terms <- lapply(1:3, function(a) {
    ft <- tests[[a]]$value$test["Ftest", ]; warnings <<- c(warnings, tests[[a]]$warnings)
    list(term = nm[[a]], ss = na_, df = num(ft$ndf), dfError = num(ft$ddf), ms = na_, f = num(ft$stat), p = num(ft$p.value), partialEtaSquared = na_, etaSquared = na_, within = nm[[a]] != "column")
  })
  entry$anova <- list(terms = terms, residuals = list(ss = na_, df = na_, ms = na_), ssType = "III", repeated = TRUE)
  entry$sphericity <- list(unavailable = "a mixed-effects model assumes compound symmetry instead of testing sphericity")
  singular <- lme4::isSingular(m)
  entry$model <- list(sdSubjects = num(sd_s), sdResidual = num(sd_e), icc = num(sd_s^2 / (sd_s^2 + sd_e^2)), singular = singular, values = sum(has), missing = sum(rowSums(has) > 0L) * k - sum(has), subjects = N)
  if (singular) warnings <- c(warnings, "the variance between subjects was estimated as 0 (a singular fit)")
  entry$warnings <- unique(warnings)
  entry$output <- paste(c(paste(utils::capture.output(print(summary(m), correlation = FALSE)), collapse = "\n"),
                          paste(c("Kenward-Roger F tests (categories, series, interaction):", unlist(lapply(tests, function(x) utils::capture.output(print(x$value))))), collapse = "\n")), collapse = "\n\n")
  reply("ok", "twoway", opts, list(entry), started)
}

run_mixed <- function(r, started) {
  ids <- r$subject_ids
  Y <- do.call(rbind, unname(r$subject_values[ids])); k <- ncol(Y); N <- nrow(Y)
  grp <- factor(r$subject_col, levels = r$cols); g <- nlevels(grp)
  sizes <- as.integer(table(grp))
  cells <- unlist(lapply(seq_along(r$rows), function(j) lapply(seq_along(r$cols), function(h) {
    v <- Y[grp == r$cols[[h]], j]
    list(id = paste0(r$rows[[j]], "§", r$cols[[h]]), row = r$rows[[j]], column = r$cols[[h]], n = length(v), mean = num(mean(v)), sd = num(if (length(v) > 1L) stats::sd(v) else NA, "needs 2 values"))
  })), recursive = FALSE)
  entry <- list(id = "twoway", n = N, design = "mixed", rows = as.list(r$rows), columns = as.list(r$cols), balanced = length(unique(sizes)) == 1L, cells = cells)
  fail <- function(why) reply("failed", "twoway", list(level = r$level, ssType = "III", postHoc = r$post_hoc, repeated = TRUE), list(c(entry, list(anova = list(unavailable = why), warnings = list(), output = ""))), started)
  dfE <- N - g
  if (dfE < 1L) return(fail("needs more subjects than groups: at least one group needs 2 subjects"))
  old <- options(contrasts = c("contr.sum", "contr.poly")); on.exit(options(old), add = TRUE)
  C <- qr.Q(qr(cbind(1, diag(k)[, -1, drop = FALSE])))[, -1, drop = FALSE]
  Z <- Y %*% C; s <- rowSums(Y) / sqrt(k)
  X <- stats::model.matrix(~ grp); XtXi <- solve(crossprod(X))
  fitZ <- stats::lm(Z ~ grp); B <- as.matrix(stats::coef(fitZ)); E <- crossprod(as.matrix(stats::resid(fitZ)))
  hyp <- function(L) { LB <- L %*% B; t(LB) %*% solve(L %*% XtXi %*% t(L)) %*% LB }
  ss_row <- sum(diag(hyp(matrix(c(1, rep(0, g - 1L)), nrow = 1L))))
  ss_int <- sum(diag(hyp(cbind(0, diag(g - 1L)))))
  ss_res <- sum(diag(E))
  fs <- stats::lm(s ~ grp); an <- stats::anova(fs)
  ss_col <- an["grp", "Sum Sq"]; ss_sub <- an["Residuals", "Sum Sq"]
  df_row <- k - 1L; df_col <- g - 1L; df_int <- (g - 1L) * (k - 1L); df_res <- dfE * (k - 1L)
  if (!(ss_res > 1e-20 * sum(Y^2)) || !(ss_sub > 1e-20 * sum(Y^2))) return(fail("the values leave no error variation, so F is not defined"))
  ms_sub <- ss_sub / dfE; ms_res <- ss_res / df_res
  total <- ss_col + ss_row + ss_int + ss_sub + ss_res
  term <- function(name, ss, df, ms_err, df_err, ss_err) {
    f <- (ss / df) / ms_err
    list(term = name, ss = num(ss), df = num(df), dfError = num(df_err), ms = num(ss / df), f = num(f), p = num(stats::pf(f, df, df_err, lower.tail = FALSE)), partialEtaSquared = num(ss / (ss + ss_err)), etaSquared = num(ss / total), within = name != "column")
  }
  entry$anova <- list(terms = list(term("row", ss_row, df_row, ms_res, df_res, ss_res), term("column", ss_col, df_col, ms_sub, dfE, ss_sub), term("interaction", ss_int, df_int, ms_res, df_res, ss_res)),
                      subjects = list(ss = num(ss_sub), df = num(dfE), ms = num(ms_sub)), residuals = list(ss = num(ss_res), df = num(df_res), ms = num(ms_res)), ssType = "III", repeated = TRUE)
  warnings <- character(); printed <- character()
  f_row <- (ss_row / df_row) / ms_res; f_int <- (ss_int / df_int) / ms_res
  if (k >= 3L) {
    sph <- catching(stats::mauchly.test(stats::lm(Y ~ grp), X = ~1))
    warnings <- c(warnings, sph$warnings)
    entry <- c(entry, sphericity(sph, E, k, dfE, function(eps) list(
      row = list(df = list(num(eps * df_row), num(eps * df_res)), p = num(stats::pf(f_row, eps * df_row, eps * df_res, lower.tail = FALSE))),
      interaction = list(df = list(num(eps * df_int), num(eps * df_res)), p = num(stats::pf(f_int, eps * df_int, eps * df_res, lower.tail = FALSE))))))
  } else entry$sphericity <- list(unavailable = "with two rows there is one difference, so sphericity holds")
  printed <- c(paste(utils::capture.output(print(data.frame(term = c("groups", "rows", "groups x rows", "subjects", "residuals"), ss = c(ss_col, ss_row, ss_int, ss_sub, ss_res), df = c(df_col, df_row, df_int, dfE, df_res), F = c(an["grp", "F value"], f_row, f_int, NA, NA)), row.names = FALSE, digits = 7)), collapse = "\n"))
  if (r$post_hoc %in% c("series", "categories")) {
    by_row <- r$post_hoc == "series"
    rows <- list()
    pr_levels <- function(x) utils::combn(x, 2L)
    if (by_row) {
      for (j in seq_along(r$rows)) {
        pr <- pr_levels(r$cols)
        for (m in seq_len(ncol(pr))) {
          x <- Y[grp == pr[1, m], j]; y <- Y[grp == pr[2, m], j]
          a <- paste0(r$rows[[j]], "§", pr[1, m]); b <- paste0(r$rows[[j]], "§", pr[2, m])
          rows[[length(rows) + 1L]] <- compare_means(a, b, x, y, FALSE, r$level)
        }
      }
    } else {
      for (h in r$cols) {
        pr <- pr_levels(r$rows)
        for (m in seq_len(ncol(pr))) {
          ja <- match(pr[1, m], r$rows); jb <- match(pr[2, m], r$rows)
          x <- Y[grp == h, ja]; y <- Y[grp == h, jb]
          rows[[length(rows) + 1L]] <- compare_means(paste0(pr[1, m], "§", h), paste0(pr[2, m], "§", h), x, y, TRUE, r$level)
        }
      }
    }
    done <- vapply(rows, function(x) is.null(x$unavailable), logical(1))
    h <- holm_rows(rows)
    entry$simple <- list(by = if (by_row) "groups within each row (Welch t tests)" else "rows within each group (paired t tests)", comparisons = h$rows[done], skipped = lapply(rows[!done], function(x) list(a = x$a, b = x$b, unavailable = x$unavailable)))
    printed <- c(printed, simple_printed(rows[done], h$raw[done], h$adjusted[done]))
  }
  entry$warnings <- unique(warnings)
  entry$output <- paste(printed, collapse = "\n\n")
  reply("ok", "twoway", list(level = r$level, ssType = "III", postHoc = r$post_hoc, repeated = TRUE), list(entry), started)
}

# The printed table of the simple effects of a two-way analysis: each pair, its difference, and its raw and Holm-adjusted p-values.
simple_printed <- function(rows, raw, adj) {
  tab <- data.frame(first = vapply(rows, function(x) x$a, character(1)), second = vapply(rows, function(x) x$b, character(1)),
                    difference = vapply(rows, function(x) x$difference, numeric(1)), p = raw, p.holm = adj)
  paste(utils::capture.output(print(tab, row.names = FALSE)), collapse = "\n")
}

# One comparison of two sets of values (paired or Welch) as the simple-effects rows of a two-way analysis have it: the difference second minus first, its interval, the statistic and the raw p.
compare_means <- function(a, b, x, y, paired, level) {
  if (length(x) < 2L || length(y) < 2L) return(list(a = a, b = b, unavailable = "needs 2 subjects or more in each of the two"))
  if (paired && stats::sd(y - x) == 0) return(list(a = a, b = b, unavailable = "every subject changes by the same amount, so the t test is not defined"))
  res <- catching(stats::t.test(y, x, paired = paired, conf.level = level))
  if (is.null(res$value)) return(list(a = a, b = b, unavailable = res$error))
  list(a = a, b = b, difference = num(unname(mean(y) - mean(x))), interval = interval(as.numeric(res$value$conf.int)), level = level, statistic = num(unname(res$value$statistic)), df = num(unname(res$value$parameter)), p = list(raw = num(res$value$p.value)))
}


# ---- The two-way ANOVA of a grouped table: the rows (categories) and the columns (series) are the two factors and the replicates of each cell are the values. The model is
# y ~ row * column with sum-to-zero contrasts. Type III sums of squares are drop1(fit, ~ ., test = "F") (what car::Anova(type = 3) gives); type II are the differences of the residual sums of
# squares of y ~ column, y ~ row, y ~ row + column and the full model (car::Anova(type = 2)); the two are equal for a balanced design. Each term has F on its df and the error df, the partial eta
# squared SS / (SS + SS_error), and the eta squared SS / SS_total (of the type's sums). The assumptions: Levene's test of the cells (about the median) and the Shapiro-Wilk test of the residuals.
# postHoc tukey: stats::TukeyHSD of each main effect (the Tukey-Kramer form when unbalanced); series: the columns compared in each row, categories: the rows compared in each column, by t tests with the
# pooled error of the model (MSE, its df), Holm-adjusted over all the comparisons made.
# Nested replicates (contract 89): wells in plates (the cells) in experiments (the rows), the groups (the columns) fixed.
run_nested <- function(r, started) {
  ids <- r$ids
  n_each <- lengths(r$values[ids])
  d <- data.frame(y = unlist(r$values[ids], use.names = FALSE),
                  experiment = factor(rep(r$cell_row, n_each), levels = r$rows),
                  group = factor(rep(r$cell_col, n_each), levels = r$cols),
                  plate = factor(rep(ids, n_each), levels = ids))
  k <- length(r$cols)
  cells <- lapply(seq_along(ids), function(i) { v <- r$values[[ids[[i]]]]; list(id = ids[[i]], row = r$cell_row[[i]], column = r$cell_col[[i]], n = length(v), mean = num(mean(v)), sd = num(if (length(v) > 1L) stats::sd(v) else NA, "needs 2 values")) })
  groups <- lapply(r$cols, function(cl) {
    v <- d$y[d$group == cl]
    list(id = cl, n = length(v), plates = sum(r$cell_col == cl), mean = num(mean(v)), sd = num(if (length(v) > 1L) stats::sd(v) else NA, "needs 2 values"), naiveSe = num(if (length(v) > 1L) stats::sd(v) / sqrt(length(v)) else NA, "needs 2 values"))
  })
  entry <- list(id = "nested", n = nrow(d), experiments = length(r$rows), plates = length(ids), rows = as.list(r$rows), columns = as.list(r$cols), cells = cells, groups = groups)
  opts <- list(level = r$level)
  fail <- function(why) { entry$test <<- list(unavailable = why); entry$warnings <<- list(); entry$output <<- ""; reply("failed", "nested", opts, list(entry), started) }
  if (!has_mixed) return(fail("the R packages lme4 and pbkrtest are not installed on the server"))
  if (all(n_each < 2L)) return(fail("no plate has two wells, so the variation between plates cannot be told from the variation between wells"))
  if (nrow(d) <= k + 2L) return(fail(sprintf("the model needs more values than its %d group means and 3 variances", k)))
  ctl <- lme4::lmerControl(optimizer = "bobyqa", optCtrl = list(rhoend = 1e-10))
  fit <- catching(suppressMessages(lme4::lmer(y ~ 0 + group + (1 | experiment) + (1 | plate), data = d, REML = TRUE, control = ctl)))
  if (is.null(fit$value)) return(fail(fit$error))
  m <- fit$value
  warnings <- fit$warnings
  vc <- as.data.frame(lme4::VarCorr(m))
  vv <- function(g) vc$vcov[vc$grp == g]
  v_exp <- vv("experiment"); v_plate <- vv("plate"); v_well <- vv("Residual")
  if (!(sqrt(v_well) > 1e-10 * max(abs(d$y)))) return(fail("the values leave no variation between the wells of a plate, so the model is not defined"))
  total <- v_exp + v_plate + v_well
  comp <- function(level, v) list(level = level, sd = num(sqrt(v)), variance = num(v), share = num(v / total))
  entry$components <- list(comp("experiment", v_exp), comp("plate", v_plate), comp("well", v_well))
  singular <- lme4::isSingular(m)
  entry$singular <- singular
  red <- suppressMessages(lme4::lmer(y ~ 1 + (1 | experiment) + (1 | plate), data = d, REML = TRUE, control = ctl))
  kr <- catching(pbkrtest::KRmodcomp(m, red))
  warnings <- c(warnings, kr$warnings)
  if (is.null(kr$value)) return(fail(kr$error))
  ft <- kr$value$test["Ftest", ]
  entry$test <- list(name = "Nested mixed-effects model (REML), Kenward-Roger F test of the groups", method = "lme4::lmer with random intercepts for the experiments and the plates; pbkrtest::KRmodcomp",
                     statistic = list(name = "F", value = num(ft$stat), df = list(num(ft$ndf), num(ft$ddf))), p = num(ft$p.value), calculation = "F distribution (Kenward-Roger)")
  beta <- lme4::fixef(m)
  V <- as.matrix(pbkrtest::vcovAdj(m))
  contrast <- function(L) {
    est <- sum(L * beta); se <- sqrt(drop(L %*% V %*% L)); df <- pbkrtest::get_Lb_ddf(m, matrix(L, 1))
    h <- stats::qt(1 - (1 - r$level) / 2, df) * se
    list(estimate = est, se = se, df = df, t = est / se, interval = c(est - h, est + h))
  }
  for (j in seq_len(k)) {
    cj <- contrast(replace(numeric(k), j, 1))
    entry$groups[[j]]$modelMean <- list(value = num(cj$estimate), se = num(cj$se), df = num(cj$df), interval = interval(cj$interval))
  }
  pairs <- pairs_holm(r$cols, function(a, b) {
    cc <- contrast(replace(numeric(k), match(c(b, a), r$cols), c(1, -1)))
    list(statistic = num(cc$t), p = 2 * stats::pt(-abs(cc$t), cc$df), df = num(cc$df), estimate = num(cc$estimate), se = num(cc$se), interval = interval(cc$interval))
  })
  entry$pairwise <- pairs$rows
  if (singular) warnings <- c(warnings, "a variance was estimated as 0 (a singular fit): that level adds no variation of its own")
  entry$warnings <- unique(c(warnings, pairs$warnings))
  means <- data.frame(group = r$cols, wells = vapply(groups, function(x) x$n, numeric(1)), plates = vapply(groups, function(x) x$plates, numeric(1)), model.mean = beta, se.model = sqrt(diag(V)),
                      se.naive = vapply(groups, function(x) if (is.list(x$naiveSe)) NA_real_ else x$naiveSe, numeric(1)))
  entry$output <- paste(c(
    paste(utils::capture.output(print(summary(m), correlation = FALSE)), collapse = "\n"),
    paste(utils::capture.output(print(kr$value)), collapse = "\n"),
    paste(c("Group means (se.model: Kenward-Roger; se.naive: SD / sqrt(wells), as if every well were independent):", utils::capture.output(print(means, row.names = FALSE))), collapse = "\n"),
    paste(c("Pairs of groups, Kenward-Roger t tests of the model means (Holm adjustment):", utils::capture.output(print(pairs$printed, row.names = FALSE))), collapse = "\n")), collapse = "\n\n")
  reply("ok", "nested", opts, list(entry), started)
}

run_twoway <- function(r, started) {
  if (isTRUE(r$repeated) && isTRUE(r$mixed_model)) return(run_mixed_model(r, started))
  if (isTRUE(r$repeated)) return(run_mixed(r, started))
  ids <- r$ids
  d <- data.frame(y = unlist(r$values[ids], use.names = FALSE),
                  row = factor(rep(r$cell_row, lengths(r$values[ids])), levels = r$rows),
                  col = factor(rep(r$cell_col, lengths(r$values[ids])), levels = r$cols))
  nn <- vapply(r$values[ids], length, numeric(1))
  cells <- lapply(seq_along(ids), function(k) { v <- r$values[[ids[[k]]]]; list(id = ids[[k]], row = r$cell_row[[k]], column = r$cell_col[[k]], n = length(v), mean = num(mean(v)), sd = num(if (length(v) > 1L) stats::sd(v) else NA, "needs 2 values")) })
  entry <- list(id = "twoway", n = nrow(d), rows = as.list(r$rows), columns = as.list(r$cols), balanced = length(unique(nn)) == 1L, cells = cells)
  df_res <- nrow(d) - length(ids)
  fit_status <- function(entry, why) reply("failed", "twoway", list(level = r$level, ssType = r$ss_type, postHoc = r$post_hoc), list(c(entry, list(anova = list(unavailable = why), warnings = list(), output = ""))), started)
  if (df_res < 1L) return(fit_status(entry, "needs more values than cells: at least one cell needs 2 or more values (replicates) to estimate the error"))
  if (diff(range(d$y)) == 0) return(fit_status(entry, "every value is the same"))
  old <- options(contrasts = c("contr.sum", "contr.poly")); on.exit(options(old), add = TRUE)
  fit <- stats::lm(y ~ row * col, data = d)
  rss <- function(f) sum(stats::resid(stats::lm(f, data = d))^2)
  rss_full <- sum(stats::resid(fit)^2)
  if (r$ss_type == "III") {
    t3 <- stats::drop1(fit, scope = ~ ., test = "F")
    ss <- c(row = t3["row", "Sum of Sq"], column = t3["col", "Sum of Sq"], interaction = t3["row:col", "Sum of Sq"])
  } else {
    ss <- c(row = rss(y ~ col) - rss(y ~ row + col), column = rss(y ~ row) - rss(y ~ row + col), interaction = rss(y ~ row + col) - rss_full)
  }
  dfs <- c(row = length(r$rows) - 1L, column = length(r$cols) - 1L, interaction = (length(r$rows) - 1L) * (length(r$cols) - 1L))
  mse <- rss_full / df_res
  total_ss <- sum(ss) + rss_full
  term <- function(name) {
    f <- (ss[[name]] / dfs[[name]]) / mse
    list(term = name, ss = num(ss[[name]]), df = num(dfs[[name]]), dfError = num(df_res), ms = num(ss[[name]] / dfs[[name]]), f = num(f), p = num(stats::pf(f, dfs[[name]], df_res, lower.tail = FALSE)),
         partialEtaSquared = num(ss[[name]] / (ss[[name]] + rss_full)), etaSquared = num(ss[[name]] / total_ss))
  }
  entry$anova <- list(terms = lapply(c("row", "column", "interaction"), term), residuals = list(ss = num(rss_full), df = num(df_res), ms = num(mse)), ssType = r$ss_type)
  warnings <- character()
  # The assumptions: Levene's test of the cells (about the median), the Shapiro-Wilk test of the residuals.
  lev <- catching(levene_of(r$values[ids], "median"))
  warnings <- c(warnings, lev$warnings)
  entry$levene <- if (is.null(lev$value)) list(unavailable = lev$error) else list(name = "Levene's test of the cells (about the median)", method = "analysis of variance of the absolute deviations", statistic = list(name = "F", value = num(lev$value$statistic), df = list(num(lev$value$df[[1]]), num(lev$value$df[[2]]))), p = num(lev$value$p), calculation = "F distribution")
  sw <- shapiro_of(stats::resid(fit), "Shapiro-Wilk (residuals)")
  entry$residualNormality <- sw$result
  printed <- c(paste(utils::capture.output(print(data.frame(term = c("row", "column", "interaction", "residuals"), ss = c(ss, rss_full), df = c(dfs, df_res), F = c(vapply(c("row", "column", "interaction"), function(n) (ss[[n]] / dfs[[n]]) / mse, numeric(1)), NA), p = c(vapply(c("row", "column", "interaction"), function(n) stats::pf((ss[[n]] / dfs[[n]]) / mse, dfs[[n]], df_res, lower.tail = FALSE), numeric(1)), NA)), row.names = FALSE, digits = 7)), collapse = "\n"), if (sw$output != "") sw$output)
  # The comparisons after the ANOVA.
  if (r$post_hoc == "tukey") {
    aov_fit <- stats::aov(y ~ row * col, data = d)
    tk <- catching(stats::TukeyHSD(aov_fit, which = c("row", "col"), conf.level = r$level))
    warnings <- c(warnings, tk$warnings)
    if (!is.null(tk$value)) {
      entry$tukey <- lapply(c("row", "col"), function(w) {
        m <- tk$value[[w]]
        lv <- strsplit(rownames(m), "-", fixed = TRUE)
        list(factor = if (w == "row") "row" else "column", comparisons = lapply(seq_len(nrow(m)), function(k) {
          nm <- rownames(m)[[k]]
          levels_ <- if (w == "row") r$rows else r$cols
          hit <- NULL
          for (a in levels_) for (b in levels_) if (identical(paste0(b, "-", a), nm)) hit <- c(a, b)
          list(a = hit[[1]], b = hit[[2]], difference = num(m[k, "diff"]), interval = interval(c(m[k, "lwr"], m[k, "upr"])), level = r$level, p = num(m[k, "p adj"]))
        }))
      })
      printed <- c(printed, paste(utils::capture.output(print(tk$value)), collapse = "\n"))
    } else entry$tukey <- list(unavailable = tk$error)
  } else if (r$post_hoc %in% c("series", "categories")) {
    by_row <- r$post_hoc == "series"
    cell_of <- function(rw, cl) ids[r$cell_row == rw & r$cell_col == cl]
    mean_of <- function(id) mean(r$values[[id]])
    outer_levels <- if (by_row) r$rows else r$cols
    inner_levels <- if (by_row) r$cols else r$rows
    rows <- list()
    for (o in outer_levels) {
      pr <- utils::combn(inner_levels, 2L)
      for (k in seq_len(ncol(pr))) {
        a <- if (by_row) cell_of(o, pr[1, k]) else cell_of(pr[1, k], o)
        b <- if (by_row) cell_of(o, pr[2, k]) else cell_of(pr[2, k], o)
        diff <- mean_of(b) - mean_of(a)
        se <- sqrt(mse * (1 / length(r$values[[a]]) + 1 / length(r$values[[b]])))
        t <- diff / se
        crit <- stats::qt(1 - (1 - r$level) / 2, df_res)
        rows[[length(rows) + 1L]] <- list(a = a, b = b, difference = num(diff), interval = interval(c(diff - crit * se, diff + crit * se)), level = r$level, statistic = num(t), df = num(df_res), p = list(raw = num(2 * stats::pt(-abs(t), df_res))))
      }
    }
    h <- holm_rows(rows)
    entry$simple <- list(by = if (by_row) "series within each category" else "categories within each series", comparisons = h$rows)
    printed <- c(printed, simple_printed(rows, h$raw, h$adjusted))
  }
  entry$warnings <- unique(warnings)
  entry$output <- paste(printed, collapse = "\n\n")
  reply("ok", "twoway",
        list(level = r$level, ssType = r$ss_type, postHoc = r$post_hoc),
        list(entry), started)
}

# ---- The log-rank test of survival data (survival::survdiff): the groups' survival curves are compared through the events: at each event time the
# events observed in each group are compared with the number expected if the groups had the same hazard; the chi-squared statistic has one degree of
# freedom fewer than the number of groups. weights "peto" is the Peto-Peto (Fleming-Harrington, rho = 1) version, which weights early events more. The
# median survival of each group is read from the Kaplan-Meier curve (survfit, log-log interval); two groups also have the hazard ratio of the second over
# the first from a Cox model with one covariate (the Wald interval); three or more have every pair of groups tested, with a Holm adjustment.
# The chi-squared of a test of k groups whose event times are weighted by weight(N), N the number at risk: weight 1 is the log-rank test and weight N the Gehan-Breslow-Wilcoxon test.
# group is 1 ... k. A NULL when the variance is singular (a group with no subject at risk anywhere, or none that differ).
weighted_logrank_chisq <- function(time, event, group, k, weight) {
  Z <- numeric(k); V <- matrix(0, k, k)
  for (x in sort(unique(time[event == 1]))) {
    n <- tabulate(group[time >= x], k); dd <- tabulate(group[time == x & event == 1], k)
    N <- sum(n); D <- sum(dd); w <- weight(N)
    Z <- Z + w * (dd - n * D / N)
    if (N > 1) V <- V + w^2 * D * (N - D) / (N - 1) * (diag(n / N, k) - outer(n / N, n / N))
  }
  m <- k - 1L
  out <- tryCatch(drop(Z[seq_len(m)] %*% solve(V[seq_len(m), seq_len(m), drop = FALSE], Z[seq_len(m)])), error = function(e) NULL)
  if (is.null(out) || !is.finite(out)) NULL else out
}

# The parametric survival model of a survival analysis (contract 90): survreg with the group as a factor (d$group has its levels in the order of lev, the reference first).
parametric_survival <- function(d, lev, dist, level) {
  k <- length(lev); z <- stats::qnorm(1 - (1 - level) / 2)
  if (any(vapply(lev, function(g) sum(d$event[d$group == g]) == 0, logical(1)))) return(list(distribution = dist, unavailable = "a group has no event, so its survival time cannot be estimated", warnings = character()))
  fit_of <- function(dd) catching(survival::survreg(survival::Surv(time, event) ~ group, data = d, dist = dd))
  fits <- lapply(stats::setNames(SURVREG_DISTS, SURVREG_DISTS), fit_of)
  main <- fits[[dist]]
  if (is.null(main$value)) return(list(distribution = dist, unavailable = main$error, warnings = main$warnings))
  m <- main$value
  est_scale <- !(dist == "exponential")
  npar <- length(stats::coef(m)) + (if (est_scale) 1L else 0L)
  ll <- as.numeric(m$loglik[2]); ll0 <- as.numeric(m$loglik[1])
  V <- stats::vcov(m)
  if (anyNA(V) || any(!is.finite(diag(V)))) return(list(distribution = dist, unavailable = "the covariance of the estimates could not be calculated (a group with no event, or a time of 0, can cause this)", warnings = main$warnings))
  b <- stats::coef(m); sigma <- m$scale
  ls_i <- if (est_scale) nrow(V) else NA_integer_
  q0 <- if (dist %in% c("weibull", "exponential")) log(log(2)) else 0
  # Row names of the coefficients: (Intercept), then each group after the reference.
  groups <- lapply(seq_len(k), function(i) {
    L <- numeric(length(b)); L[1L] <- 1; if (i > 1L) L[i] <- 1
    g <- if (est_scale) c(L, sigma * q0) else L
    lmed <- sum(L * b) + sigma * q0; se_l <- sqrt(drop(g %*% V %*% g))
    out <- list(id = lev[[i]], median = list(value = num(exp(lmed)), interval = interval(exp(lmed + c(-1, 1) * z * se_l))))
    if (i > 1L) {
      se <- sqrt(V[i, i]); zv <- b[[i]] / se
      out$timeRatio <- list(value = num(exp(b[[i]])), interval = interval(exp(b[[i]] + c(-1, 1) * z * se)), z = num(zv), p = num(2 * stats::pnorm(-abs(zv))))
      if (dist %in% c("weibull", "exponential")) {
        if (est_scale) {
          gr <- numeric(nrow(V)); gr[i] <- -1 / sigma; gr[ls_i] <- b[[i]] / sigma
          lh <- -b[[i]] / sigma; seh <- sqrt(drop(gr %*% V %*% gr))
        } else { lh <- -b[[i]]; seh <- se }
        out$hazardRatio <- list(value = num(exp(lh)), interval = interval(exp(lh + c(-1, 1) * z * seh)))
      }
    }
    out
  })
  res <- list(distribution = dist, groups = groups, logLik = num(ll), parameters = npar, aic = num(-2 * ll + 2 * npar), bic = num(-2 * ll + log(nrow(d)) * npar),
              lrTest = list(chiSquare = num(max(0, 2 * (ll - ll0))), df = k - 1L, p = num(stats::pchisq(max(0, 2 * (ll - ll0)), k - 1L, lower.tail = FALSE))))
  if (est_scale) {
    se_ls <- sqrt(V[ls_i, ls_i]); ls <- log(sigma)
    res$scale <- list(value = num(sigma), interval = interval(exp(ls + c(-1, 1) * z * se_ls)))
    if (dist == "weibull") res$shape <- list(value = num(1 / sigma), interval = interval(rev(1 / exp(ls + c(-1, 1) * z * se_ls))))
  }
  all <- Filter(Negate(is.null), lapply(SURVREG_DISTS, function(dd) { f <- fits[[dd]]$value; if (is.null(f)) return(NULL)
    p <- length(stats::coef(f)) + (if (dd == "exponential") 0L else 1L); l <- as.numeric(f$loglik[2]); list(name = dd, logLik = l, parameters = p, aic = -2 * l + 2 * p) }))
  best <- min(vapply(all, function(x) x$aic, numeric(1)))
  res$distributions <- lapply(all, function(x) list(name = x$name, logLik = num(x$logLik), parameters = x$parameters, aic = num(x$aic), deltaAic = num(x$aic - best)))
  res$warnings <- main$warnings
  res$printed <- paste(c(paste(utils::capture.output(print(summary(m))), collapse = "\n"),
                         paste(c("Distributions compared (AIC):", utils::capture.output(print(data.frame(distribution = vapply(all, function(x) x$name, character(1)), logLik = vapply(all, function(x) x$logLik, numeric(1)), AIC = vapply(all, function(x) x$aic, numeric(1))), row.names = FALSE))), collapse = "\n")), collapse = "\n\n")
  res
}

run_logrank <- function(r, started) {
  ids <- r$ids
  d <- data.frame(time = unlist(r$times[ids], use.names = FALSE), event = unlist(r$events[ids], use.names = FALSE), group = factor(rep(ids, lengths(r$times[ids])), levels = ids))
  wt <- r$weights
  rho <- if (identical(wt, "peto")) 1 else 0
  n <- as.integer(table(d$group)); events <- as.integer(tapply(d$event, d$group, sum))
  # The reference group (the Cox model, the hazard ratios and the RMST differences are against it): d2 has its levels in that order.
  ref <- if (!is.null(r$reference) && r$reference %in% ids) r$reference else ids[[1L]]
  lev <- c(ref, setdiff(ids, ref))
  d2 <- d; d2$group <- factor(as.character(d$group), levels = lev)
  warnings <- character()
  # The omnibus test.
  run <- if (sum(d$event) == 0) list(value = NULL, error = "no subject had the event (every time is censored)", warnings = character()) else catching(survival::survdiff(survival::Surv(time, event) ~ group, data = d, rho = rho))
  warnings <- c(warnings, run$warnings)
  df <- length(ids) - 1L
  tst <- if (is.null(run$value)) list(unavailable = run$error) else if (identical(wt, "trend") && length(ids) < 3L) list(unavailable = "the test for trend needs 3 or more groups") else {
    if (identical(wt, "gehan")) {
      chisq <- weighted_logrank_chisq(d$time, d$event, as.integer(d$group), length(ids), function(N) N); tdf <- df
      name <- "Gehan-Breslow-Wilcoxon test"; method <- "each event time weighted by the number at risk (weighted log-rank statistic)"
    } else if (identical(wt, "trend")) {
      x <- seq_along(ids); v <- run$value$var
      chisq <- sum(x * (run$value$obs - run$value$exp))^2 / drop(x %*% v %*% x); tdf <- 1L
      name <- "Log-rank test for trend"; method <- "survival::survdiff, observed minus expected events weighted by the place of the group (1, 2, 3, ...)"
    } else {
      chisq <- unname(run$value$chisq); tdf <- df
      name <- if (rho == 0) "Log-rank test (Mantel-Cox)" else "Peto-Peto test (Fleming-Harrington, rho = 1)"; method <- "survival::survdiff"
    }
    if (is.null(chisq)) list(unavailable = "the variance of the statistic is singular (too few events to tell the groups apart)") else
      list(name = name, method = method, statistic = list(name = "chi-squared", value = num(chisq), df = list(num(tdf))), p = num(stats::pchisq(chisq, tdf, lower.tail = FALSE)),
           calculation = "chi-squared distribution")
  }
  # Median survival of each group, from the Kaplan-Meier curve.
  fit <- catching(survival::survfit(survival::Surv(time, event) ~ group, data = d, conf.int = r$level, conf.type = "log-log"))
  warnings <- c(warnings, fit$warnings)
  tab <- if (is.null(fit$value)) NULL else summary(fit$value)$table
  groups <- lapply(seq_along(ids), function(i) {
    med <- if (is.null(tab)) list(value = num(NA, "not calculated"), interval = interval(NULL)) else {
      m <- unname(tab[i, "median"]); lo <- unname(tab[i, ncol(tab) - 1L]); hi <- unname(tab[i, ncol(tab)])
      list(value = num(m, "the curve does not fall to 0.5"), interval = list(num(lo, "not reached"), num(hi, "not reached")))
    }
    list(id = ids[[i]], n = n[[i]], events = events[[i]], censored = n[[i]] - events[[i]],
         expected = if (is.null(run$value) || rho != 0 || identical(wt, "gehan")) num(NA, if (rho != 0 || identical(wt, "gehan")) "the weighted test has no plain expected number" else "no test") else num(unname(run$value$exp[[i]])),
         median = med)
  })
  # The Cox model with the group as a factor (groups in the order of d2, the reference first), fitted once for the hazard ratio of two groups and the model of all of them.
  cf <- NULL
  if (sum(d$event) > 0) {
    cf <- catching(survival::coxph(survival::Surv(time, event) ~ group, data = d2))
    warnings <- c(warnings, cf$warnings)
  }
  # Two groups: the hazard ratio of the second over the first.
  hr <- NULL
  if (length(ids) == 2L && !is.null(cf)) {
    hr <- if (is.null(cf$value)) list(unavailable = cf$error) else {
      ci <- summary(cf$value, conf.int = r$level)$conf.int
      list(name = "hazard ratio", definition = "hazard of the other group over the hazard of the reference group (Cox model)", value = num(unname(ci[1, "exp(coef)"])),
           interval = interval(c(unname(ci[1, 3]), unname(ci[1, 4]))), level = r$level, method = "Cox proportional hazards model, Wald interval")
    }
  }
  # Two groups: the log-rank (Mantel-Haenszel) hazard ratio exp(-(O - E) / V) of the other group over the reference group, with an interval from the variance V of O - E.
  mh <- NULL
  if (length(ids) == 2L && sum(d$event) > 0) {
    sd0 <- catching(survival::survdiff(survival::Surv(time, event) ~ group, data = d2, rho = 0))
    mh <- if (is.null(sd0$value)) list(unavailable = sd0$error) else {
      v <- sd0$value$var[1, 1]; L <- (sd0$value$obs[1] - sd0$value$exp[1]) / v; zc <- stats::qnorm(1 - (1 - r$level) / 2)
      list(name = "hazard ratio (Mantel-Haenszel)", definition = "hazard of the other group over the hazard of the reference group, exp(-(O - E) / V) from the log-rank statistics", value = num(exp(-L)),
           interval = interval(c(exp(-L - zc / sqrt(v)), exp(-L + zc / sqrt(v)))), level = r$level, method = "log-rank statistics (survdiff, rho = 0), interval from the variance of O - E")
    }
  }
  # Three or more groups: every pair of groups.
  pairwise <- NULL
  if (length(ids) >= 3L && sum(d$event) > 0) {
    pairwise <- pairs_holm(ids, function(a, b) {
      sub <- d[d$group %in% c(a, b), ]; sub$group <- factor(as.character(sub$group), levels = c(a, b))
      if (sum(sub$event) == 0) return(list(unavailable = "no subject of the two groups had the event"))
      chisq <- if (identical(wt, "gehan")) weighted_logrank_chisq(sub$time, sub$event, as.integer(sub$group), 2L, function(N) N)
               else unname(survival::survdiff(survival::Surv(time, event) ~ group, data = sub, rho = rho)$chisq)
      if (is.null(chisq)) return(list(unavailable = "the variance of the statistic is singular"))
      list(statistic = num(chisq), p = stats::pchisq(chisq, 1L, lower.tail = FALSE))
    })$rows
  }
  # The Cox model with the group as a factor: the hazard ratio of each group over the first, and the tests of the whole model.
  cox <- NULL
  if (!is.null(cf)) {
    cox <- if (is.null(cf$value)) list(unavailable = cf$error) else {
      sm <- summary(cf$value, conf.int = r$level)
      co <- sm$coefficients; ci <- sm$conf.int
      test <- function(name, v) list(name = name, statistic = num(unname(v["test"])), df = num(unname(v["df"])), p = num(unname(v["pvalue"])))
      zph <- catching(survival::cox.zph(cf$value))
      warnings <- c(warnings, zph$warnings)
      ph <- if (is.null(zph$value)) list(unavailable = zph$error) else {
        g <- zph$value$table[nrow(zph$value$table), ]
        list(statistic = num(unname(g[["chisq"]])), df = num(unname(g[["df"]])), p = num(unname(g[["p"]])))
      }
      list(level = r$level, ties = "efron",
           groups = lapply(seq_len(nrow(co)), function(i) list(id = lev[[i + 1L]], coefficient = num(unname(co[i, "coef"])), se = num(unname(co[i, "se(coef)"])),
                  hazardRatio = num(unname(ci[i, "exp(coef)"])), interval = interval(c(unname(ci[i, 3]), unname(ci[i, 4]))), z = num(unname(co[i, ncol(co) - 1L])), p = num(unname(co[i, ncol(co)])))),
           tests = list(test("Likelihood ratio test", sm$logtest), test("Wald test", sm$waldtest), test("Score (log-rank) test", sm$sctest)),
           concordance = num(unname(sm$concordance[1])), proportionalHazards = ph,
           printed = paste(c(utils::capture.output(print(sm)), "", if (!is.null(zph$value)) utils::capture.output(print(zph$value))), collapse = "\n"))
    }
  }
  # The restricted mean survival time up to tau: the area under each group's Kaplan-Meier curve (survfit's rmean, with its standard error).
  rmst <- NULL
  if (!is.null(fit$value)) {
    longest <- vapply(lev, function(i) max(d$time[d$group == i]), numeric(1))
    auto <- is.null(r$tau)
    tau <- if (auto) min(longest) else r$tau
    if (!(tau > 0)) {
      rmst <- list(unavailable = "the restriction time is 0 (the shortest follow-up of the groups is 0)")
    } else {
      sr <- catching(summary(survival::survfit(survival::Surv(time, event) ~ group, data = d2), rmean = tau)$table)
      warnings <- c(warnings, sr$warnings)
      if (is.null(sr$value)) rmst <- list(unavailable = sr$error) else {
        tb <- sr$value
        if (is.null(dim(tb))) tb <- matrix(tb, nrow = 1L, dimnames = list(NULL, names(tb)))
        est <- unname(tb[, "rmean"]); se <- unname(tb[, grep("^se\\(rmean\\)", colnames(tb))[1L]])
        zc <- stats::qnorm(1 - (1 - r$level) / 2)
        rows <- lapply(seq_along(lev), function(i) list(id = lev[[i]], value = num(est[[i]]), se = num(se[[i]]), interval = interval(c(est[[i]] - zc * se[[i]], est[[i]] + zc * se[[i]])),
                                                       longest = num(longest[[i]]), beyond = tau > longest[[i]]))
        diffs <- lapply(seq_along(lev)[-1L], function(i) {
          dv <- est[[i]] - est[[1L]]; ds <- sqrt(se[[i]]^2 + se[[1L]]^2)
          list(id = lev[[i]], value = num(dv), se = num(ds), interval = interval(c(dv - zc * ds, dv + zc * ds)), z = num(dv / ds), p = num(2 * stats::pnorm(-abs(dv / ds))))
        })
        rmst <- list(tau = num(tau), automatic = auto, level = r$level, groups = rows, differences = diffs,
                     printed = paste(utils::capture.output(print(tb)), collapse = "\n"))
      }
    }
  }
  printed <- c(if (!is.null(run$value)) paste(utils::capture.output(print(run$value)), collapse = "\n"),
               if (!is.null(tst$name) && wt %in% c("gehan", "trend")) sprintf("%s: Chisq = %s on %s df, p = %s", tst$name, format(tst$statistic$value), format(tst$statistic$df[[1]]), format(tst$p)),
               if (!is.null(tab)) paste(utils::capture.output(print(tab)), collapse = "\n"),
               if (!is.null(hr) && is.null(hr$unavailable)) paste(utils::capture.output(print(summary(cf$value, conf.int = r$level))), collapse = "\n"))
  if (!is.null(cox) && is.null(cox$unavailable)) printed <- c(printed, cox$printed)
  if (!is.null(rmst) && is.null(rmst$unavailable)) printed <- c(printed, paste0("Restricted mean survival time up to tau = ", format(rmst$tau), ":\n", rmst$printed))
  par <- NULL
  if (!is.null(r$parametric)) {
    par <- parametric_survival(d2, lev, r$parametric, r$level)
    warnings <- c(warnings, par$warnings); par$warnings <- NULL
    if (is.null(par$unavailable)) { printed <- c(printed, par$printed) }
    par$printed <- NULL
  }
  entry <- list(id = "logrank", n = nrow(d), events = sum(events), groups = groups, test = tst, warnings = unique(warnings), output = paste(printed, collapse = "\n\n"))
  if (!is.null(par)) entry$parametric <- par
  if (!is.null(hr)) entry$hazardRatio <- hr
  if (!is.null(mh)) entry$mantelHaenszel <- mh
  if (!is.null(cox)) { cox$printed <- NULL; entry$cox <- cox }
  if (!is.null(rmst)) { rmst$printed <- NULL; entry$rmst <- rmst }
  if (!is.null(pairwise)) entry$pairwise <- pairwise
  reply(if (is.null(tst$unavailable)) "ok" else "failed", "logrank",
        c(list(level = r$level, weights = r$weights, tau = if (is.null(r$tau)) NULL else r$tau, reference = ref), if (!is.null(r$parametric)) list(parametric = r$parametric)),
        list(entry), started)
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

# The means of B resamples of x, made a batch at a time: the draws are those of one sample(x, n * B, replace = TRUE) (the same numbers in the same
# order for the same seed), but the matrix of resamples is never larger than about a million values, where 5,000 resamples of 10,000 values would be 400 MB.
boot_means <- function(x, B, batch_values = 1e6) {
  n <- length(x)
  per <- max(1L, as.integer(batch_values %/% n))
  out <- numeric(B)
  done <- 0L
  while (done < B) {
    b <- min(per, B - done)
    out[done + seq_len(b)] <- colMeans(matrix(sample(x, n * b, replace = TRUE), nrow = n))
    done <- done + b
  }
  out
}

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
  boot <- boot_means(treated, B) - (if (one) mu else boot_means(control, B))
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
# `rank` is NULL for the values themselves, or "pooled" / "signed" when `control` and `treated` already are ranks (the rank tests): the numbers are
# the same calculation, named for what they are, and each side sends its ranks for the plot to draw.
estimation_entry <- function(control_id, control, id, treated, level, mu = NULL, paired = FALSE, seed_value = ESTIMATION_SEED, rank = NULL) {
  side <- function(id, v) c(list(id = id, n = length(v), mean = num(if (length(v) > 0L) mean(v) else NA, "no values"), sd = num(if (length(v) > 1L) stats::sd(v) else NA, "needs 2 values")), if (!is.null(rank)) list(ranks = as.numeric(v)))
  # One sample: the reference is the test value, with no values of its own.
  one <- !is.null(mu)
  entry <- list(id = paste0(control_id, "~", id), a = if (one) list(id = control_id, n = 0L, mean = mu, sd = num(NA, "a test value")) else side(control_id, control), b = side(id, treated))
  if (paired) entry$paired <- TRUE
  if (!is.null(rank)) entry$ranked <- rank
  too_few <- if (paired && length(treated) < 2L) "the paired comparison needs at least 2 pairs" else if (!one && !paired && length(control) < 2L) "the control has fewer than 2 values" else if (length(treated) < 2L) "this group has fewer than 2 values" else NULL
  if (!is.null(too_few)) return(c(entry, list(unavailable = too_few, warnings = character(), output = "")))
  run <- catching(if (one) bca_mean_difference(NULL, treated, level, mu, seed_value) else if (paired) bca_mean_difference(NULL, treated - control, level, 0, seed_value) else bca_mean_difference(control, treated, level, 0, seed_value))
  if (is.null(run$value)) return(c(entry, list(unavailable = run$error, warnings = run$warnings, output = "")))
  v <- run$value
  printed <- data.frame(`mean difference` = v$estimate, lower = v$ci[1], upper = v$ci[2], `bias z0` = v$z0, acceleration = v$acceleration, check.names = FALSE)
  if (identical(rank, "signed")) names(printed)[1] <- "mean signed rank" else if (!is.null(rank)) names(printed)[1] <- "mean rank difference"
  c(entry, list(
    estimate = list(name = if (identical(rank, "signed")) "mean signed rank" else if (!is.null(rank)) "mean rank difference" else "mean difference",
                    definition = if (identical(rank, "signed")) "mean of the signed ranks, sign(x - mu) * rank(|x - mu|)" else if (!is.null(rank)) (if (paired) "mean of the differences of the ranks of the pairs (group minus control), the values of both columns ranked together" else "mean rank of the group minus mean rank of the control, the values of the groups compared ranked together") else if (one) "mean of the sample minus the test value" else if (paired) "mean of the differences of the pairs (group minus control)" else "mean of the group minus mean of the control", value = num(v$estimate), interval = interval(v$ci), level = level,
                    method = sprintf("BCa bootstrap, %d resamples of %s, seed %d", ESTIMATION_RESAMPLES, if (paired) "the pairs" else "each group", seed_value)),
    bootstrap = list(resamples = ESTIMATION_RESAMPLES, seed = seed_value, bias = num(v$z0), acceleration = num(v$acceleration), mean = num(v$boot_mean), sd = num(v$boot_sd), density = v$density),
    warnings = run$warnings,
    output = paste(utils::capture.output(print(printed, digits = 7, row.names = FALSE)), collapse = "
")))
}

run_response_rate <- function(r, started) {
  results <- lapply(r$ids, function(id) response_rate_group(id, r$events[[id]], r$sizes[[id]], r$interval, r$level))
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  reply(status_of(done), "response_rate",
        list(level = r$level, interval = r$interval),
        results, started)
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

# ---- Checks of a linear fit (contract 36): the linear regression (the line, through the origin, the polynomial) and the multiple regression send `diagnostics`.
# Each point: the fitted value, the residual, the standardised and studentised residuals, the leverage, Cook's distance, DFFITS, the covariance ratio and the DFBETAS of
# each coefficient (stats::influence.measures), and the measures that flag it as influential by the rules of stats::influence.measures (|DFBETAS| > 1, |DFFITS| > 3 sqrt(k / (n - k)),
# |1 - covariance ratio| > 3k / (n - k), Cook's distance above the median of F(k, n - k), leverage above 3k / n; k coefficients, n points). Then the tests of the residuals: Shapiro-Wilk
# (normality), the studentised Breusch-Pagan test of Koenker (constant variance: n R squared of the squared residuals regressed on the predictors with an intercept, chi-squared on
# the number of predictors), the Durbin-Watson test (lmtest::dwtest, two-sided; the residuals in the order of x, or of the rows for a multiple regression), the runs test of the signs
# in the same order (too few runs: the exact probability of so few, Swed and Eisenhart 1943; zero residuals left out), the lack-of-fit F test against the means of the points that share
# their x (pure error; only when some x is repeated and there are more distinct x than coefficients), and the Bonferroni test of the largest studentised residual (t on n - k - 1 df,
# its p times n, at most 1). A fit that goes through every point (residuals within 1e-12 of the largest |y|) has no scatter: its tests are not calculated and
# only the leverage flags its points. Above DIAGNOSTIC_POINTS points only the influential points are sent (allPoints false): about 200 bytes a point, and the reply is kept in the file.
# Contract 37: the plots of the residuals. Each point has `normalQuantile`, the quantile of the normal distribution at its place among the standardised residuals
# (stats::qqnorm: qnorm(ppoints(n)) in the order of the standardised residuals; NA for a point whose standardised residual is not a number). Above DIAGNOSTIC_POINTS
# points and up to PLOT_POINTS, `plot` has the fitted value, the standardised residual and the normal quantile of every point, in the order sent, for the plots
# (about 60 bytes a point); above PLOT_POINTS there is no plot. `scatter` is false for a fit that goes through every point (nothing to plot).
DIAGNOSTIC_POINTS <- 1000L
PLOT_POINTS <- 5000L

# The runs of the signs of e, in its order: too few runs means long stretches above or below the fit.
runs_of <- function(e) {
  s <- sign(e)
  s <- s[s != 0]
  a <- sum(s > 0); b <- sum(s < 0); n <- a + b
  if (a == 0L || b == 0L) return(list(unavailable = "every residual that is not 0 has the same sign", above = a, below = b))
  runs <- 1L + sum(s[-1] != s[-n])
  lt <- lchoose(n, a)
  prob <- function(r) {
    k <- r %/% 2
    if (r %% 2 == 0) 2 * exp(lchoose(a - 1, k - 1) + lchoose(b - 1, k - 1) - lt)
    else exp(lchoose(a - 1, k - 1) + lchoose(b - 1, k) - lt) + exp(lchoose(a - 1, k) + lchoose(b - 1, k - 1) - lt)
  }
  list(runs = runs, expected = num(1 + 2 * a * b / n), above = a, below = b, p = num(min(1, sum(vapply(2:runs, prob, numeric(1))))))
}

# The quantile of the normal distribution at the place of each standardised residual among the finite ones (as qqnorm places them); none for a fit with no scatter.
normal_quantiles <- function(rs, tiny) {
  quantile <- rep(NA_real_, length(rs))
  finite <- which(is.finite(rs))
  if (!tiny && length(finite) > 0L) quantile[finite[order(rs[finite])]] <- stats::qnorm(stats::ppoints(length(finite)))
  quantile
}

# The studentised Breusch-Pagan test of Koenker: n times the R squared of the squared residuals regressed on Z (with an intercept), chi-squared on the columns of Z.
koenker_bp <- function(e, Z, test) {
  aux <- stats::lm(e^2 ~ Z)
  df <- aux$rank - 1L
  stat <- length(e) * summary(aux)$r.squared
  list(test = test, statistic = num(stat), df = df, p = num(stats::pchisq(stat, df, lower.tail = FALSE)))
}

# The tests of the residuals that a linear and a nonlinear fit share: their normality, the runs of their signs in the order `ord`, and the lack of fit
# against the scatter among the points with the same `same` (`df_res` the residual degrees of freedom of the fit).
residual_tests <- function(e, y, df_res, same, ord, tiny, no_scatter, w = NULL) {
  n <- length(e)
  if (is.null(w)) w <- rep(1, n)
  lack <- (function() {
    if (tiny) return(no_scatter)
    g <- as.integer(factor(same))
    ng <- max(g)
    if (ng == n) return(list(unavailable = "no point repeats the predictors of another, so there is no pure error to compare with"))
    sspe <- sum(w * (y - stats::ave(w * y, g) / stats::ave(w, g))^2)   # weighted about the weighted mean of the replicates (all weights 1: the plain pure error)
    dfpe <- n - ng
    dflof <- df_res - dfpe
    if (dflof < 1L) return(list(unavailable = "there are no more distinct x values than coefficients, so the shape of the fit cannot be tested"))
    if (sspe <= 0) return(list(unavailable = "the replicates have no scatter (pure error 0)"))
    sslof <- sum(e^2) - sspe
    f <- (sslof / dflof) / (sspe / dfpe)
    list(statistic = num(f), df1 = as.integer(dflof), df2 = as.integer(dfpe), lackOfFitSS = num(sslof), pureErrorSS = num(sspe), groups = ng, p = num(stats::pf(f, dflof, dfpe, lower.tail = FALSE)))
  })()
  list(lack = lack,
       runs = if (tiny) no_scatter else runs_of(e[ord]),
       normality = if (tiny) list(result = c(list(test = "Shapiro-Wilk (residuals)"), no_scatter), output = "") else shapiro_of(e, "Shapiro-Wilk (residuals)"))
}

shown <- function(v) if (is.null(v)) "NA" else if (is.list(v)) "NA" else format(v, digits = 6)
test_line <- function(name, t, text) if (!is.null(t$unavailable)) sprintf("%s: not calculated (%s)", name, t$unavailable) else sprintf("%s: %s", name, text)

# The printed lines of the tests that a linear and a nonlinear fit share.
checks_lines <- function(checks, bp_name, dw_name, dw_kind) {
  sw <- checks$normality; v <- checks$variance; dw <- checks$durbinWatson; runs <- checks$runs; lack <- checks$lackOfFit
  c(test_line("Shapiro-Wilk of the residuals", sw, sprintf("W = %s, p = %s", shown(sw$W), shown(sw$p))),
    test_line(bp_name, v, sprintf("BP = %s, df = %s, p = %s", shown(v$statistic), v$df, shown(v$p))),
    test_line(dw_name, dw, sprintf("DW = %s, p = %s (%s)", shown(dw$statistic), shown(dw$p), dw_kind)),
    test_line("Runs test of the signs", runs, sprintf("%s runs (%s expected), %s above and %s below, p = %s (too few runs)", runs$runs, shown(runs$expected), runs$above, runs$below, shown(runs$p))),
    test_line("Lack of fit", lack, sprintf("F = %s on %s and %s df, p = %s (%s distinct x)", shown(lack$statistic), lack$df1, lack$df2, shown(lack$p), lack$groups)))
}

# ---- Box-Cox (contract 39): the power of Y that the linear fit (the line, the polynomial, the multiple regression; not through the origin) would fit best, by the profile likelihood of
# Box and Cox (1964): for each power λ, z = (y^λ - 1) / λ (log y at λ = 0, computed as expm1(λ log y) / λ) is fitted with the same predictors (the QR of the fit), and the log-likelihood
# is -n/2 log(RSS(λ) / n) + (λ - 1) Σ log y (the Jacobian of the power). The same as MASS::boxcox up to a constant, but maximised and not read off a grid: the best of a grid of λ from -5 to 5
# by 0.05, then stats::optimize around it. The interval is where the log-likelihood is within qchisq(level, 1) / 2 of its maximum (the likelihood-ratio interval; uniroot), an end beyond
# ±5 is NA. Two likelihood-ratio tests on 1 df: λ = 1 (Y as it is) and λ = 0 (log Y). `suggested`: 1 when it is in the interval, otherwise the power of the usual ladder (-2, -1, -0.5, 0,
# 0.5, 1, 2) in the interval nearest the estimate; absent when none is. Every Y must be above 0. Since contract 40 `profile` has the log-likelihood less its
# maximum on 81 values of λ around the interval (from its lower end less its width to its upper end plus its width, within ±5, at least ±0.5 about the estimate)
# and `cut`, the level the interval is cut at (-qchisq(level, 1) / 2), for a plot; and a line through the origin has no `boxCox` (it was unavailable in 39).
BOXCOX_RANGE <- 5
BOXCOX_POWERS <- c(-2, -1, -0.5, 0, 0.5, 1, 2)
box_cox <- function(m, level, tiny) {
  if (tiny) return(list(unavailable = "the fit goes through every point, so there is no scatter to transform"))
  y <- unname(stats::model.response(stats::model.frame(m)))
  if (!all(is.finite(y) & y > 0)) return(list(unavailable = "a power of Y needs every Y above 0"))
  n <- length(y); ly <- log(y); sl <- sum(ly)
  ll <- function(la) {
    z <- if (la == 0) ly else expm1(la * ly) / la
    -n / 2 * log(sum(qr.resid(m$qr, z)^2) / n) + (la - 1) * sl
  }
  grid <- seq(-BOXCOX_RANGE, BOXCOX_RANGE, by = 0.05)
  lls <- vapply(grid, ll, numeric(1))
  if (!all(is.finite(lls))) return(list(unavailable = "some power of Y fits every point exactly, so the likelihood has no maximum"))
  g <- which.max(lls)
  if (g == 1L || g == length(grid)) return(list(unavailable = sprintf("the likelihood rises to the end of the range searched (λ from %d to %d), so no power of Y is found", -BOXCOX_RANGE, BOXCOX_RANGE)))
  best <- stats::optimize(ll, c(grid[g - 1L], grid[g + 1L]), maximum = TRUE, tol = 1e-10)
  lhat <- best$maximum; top <- best$objective
  cut <- top - stats::qchisq(level, 1) / 2
  end <- function(edge) {
    if (ll(edge) >= cut) return(NA_real_)
    stats::uniroot(function(la) ll(la) - cut, sort(c(edge, lhat)), tol = 1e-10)$root
  }
  lo <- end(-BOXCOX_RANGE); hi <- end(BOXCOX_RANGE)
  lr <- function(la) {
    s <- max(0, 2 * (top - ll(la)))
    list(statistic = num(s), p = num(stats::pchisq(s, 1, lower.tail = FALSE)))
  }
  inside <- BOXCOX_POWERS[BOXCOX_POWERS >= (if (is.na(lo)) -Inf else lo) & BOXCOX_POWERS <= (if (is.na(hi)) Inf else hi)]
  suggested <- if (1 %in% inside) 1 else if (length(inside) > 0L) inside[which.min(abs(inside - lhat))] else NULL
  beyond <- sprintf("beyond the range searched (λ from %d to %d)", -BOXCOX_RANGE, BOXCOX_RANGE)
  a <- if (is.na(lo)) -BOXCOX_RANGE else lo; b <- if (is.na(hi)) BOXCOX_RANGE else hi
  from <- max(-BOXCOX_RANGE, min(a - (b - a), lhat - 0.5)); to <- min(BOXCOX_RANGE, max(b + (b - a), lhat + 0.5))
  along <- seq(from, to, length.out = 81L)
  profile <- list(lambda = lapply(along, num), logLik = lapply(vapply(along, ll, numeric(1)) - top, num), cut = num(cut - top))
  c(list(lambda = num(lhat), interval = list(num(lo, beyond), num(hi, beyond)), level = level, none = lr(1), log = lr(0)),
    if (is.null(suggested)) list() else list(suggested = suggested), list(profile = profile))
}
box_cox_line <- function(bc) {
  if (is.null(bc)) return(NULL)
  if (!is.null(bc$unavailable)) return(sprintf("Box-Cox power of Y: not calculated (%s)", bc$unavailable))
  sprintf("Box-Cox power of Y: lambda = %s, %s%% CI %s to %s; lambda = 1 (Y as it is): LR = %s, p = %s; lambda = 0 (log Y): LR = %s, p = %s; suggested power: %s",
          shown(bc$lambda), format(100 * bc$level), shown(bc$interval[[1]]), shown(bc$interval[[2]]), shown(bc$none$statistic), shown(bc$none$p), shown(bc$log$statistic), shown(bc$log$p),
          if (is.null(bc$suggested)) "none of -2, -1, -0.5, 0, 0.5, 1, 2 is in the interval" else format(bc$suggested))
}

# ---- Fixed weights (contract 45, options.weighting): weighted least squares with weights from the data, for the line, the polynomial and the nonlinear curves. "1/y" and "1/y2" weight a point
# by 1/Y or 1/Y^2 (every Y above 0), "1/x" and "1/x2" by 1/X or 1/X^2 (every X above 0); the weights are those of the observed values, not refitted. They are scaled to a mean of 1 over the points
# fitted, so the weighted sum of squares and sigma stay on the scale of Y (the estimates and their standard errors do not depend on the scale). A band of a prediction at a new X has the
# variance sigma^2 / w(x): w is that of the X asked (1/x, 1/x2) or that of the curve at the X asked (1/y, 1/y2), NA where it is not above 0. The residuals of the checks are the weighted ones, sqrt(w) (y - fit).
WEIGHTINGS <- c("1/y", "1/y2", "1/x", "1/x2", "power")
weight_text <- function(kind) switch(kind, "1/y" = "1/y", "1/y2" = "1/y^2", "1/x" = "1/x", "1/x2" = "1/x^2", "power" = "|fit|^(-2 theta)")
weight_raw <- function(kind, x, y) switch(kind, "1/y" = 1 / y, "1/y2" = 1 / y^2, "1/x" = 1 / x, "1/x2" = 1 / x^2)
# Contract 68 (options.weighting "power"): the variance power theta of sigma^2 |f|^(2 theta) estimated with the fit. `fitter(w)` returns the fitted values of the fit with the weights w (NULL: none), or NULL when
# the fit fails. The pseudo-likelihood is -2 log L / 1 up to a constant: n log(mean(r^2 |f|^(-2 theta))) + 2 theta sum(log|f|), r = y - f.
POWER_LIMIT <- 5
power_deviance <- function(theta, r, lf) length(r) * log(mean(r^2 * exp(-2 * theta * lf))) + 2 * theta * sum(lf)
power_weights <- function(y, fitter) {
  n <- length(y)
  f <- fitter(NULL)
  if (is.null(f)) return(list(error = "the unweighted fit that starts the estimate of the weights failed", code = "error"))
  unusable <- function(f) !all(is.finite(f)) || any(abs(f) <= 1e-10 * max(abs(f)))
  if (unusable(f)) return(list(error = "a fitted value is 0, so the weights |fit|^(-2 theta) are not defined", code = "nonpositive_weight"))
  r0 <- y - f
  if (sum(r0^2) <= 0) return(list(error = "the fit is exact, so the variance cannot be estimated", code = "error"))
  dev0 <- n * (log(2 * pi) + 1 + log(mean(r0^2)))
  theta <- 0; rounds <- 0L; converged <- FALSE; w <- NULL
  repeat {
    rounds <- rounds + 1L
    r <- y - f; lf <- log(abs(f))
    new <- stats::optimize(power_deviance, c(-POWER_LIMIT, POWER_LIMIT), r = r, lf = lf, tol = 1e-10)$minimum
    w <- exp(-2 * new * lf)
    moved <- abs(new - theta); theta <- new
    f <- fitter(w / mean(w))
    if (is.null(f)) return(list(error = "the weighted fit did not converge while the weights were estimated", code = "no_convergence"))
    if (unusable(f)) return(list(error = "a fitted value is 0, so the weights |fit|^(-2 theta) are not defined", code = "nonpositive_weight"))
    if (moved < 1e-6) { converged <- TRUE; break }
    if (rounds >= 60L) break
  }
  r <- y - f; lf <- log(abs(f))
  dev <- n * (log(2 * pi) + 1) + power_deviance(theta, r, lf)
  lr <- max(0, dev0 - dev)
  at_bound <- abs(theta) > POWER_LIMIT - 1e-4
  list(kind = "power", theta = theta, rounds = rounds, converged = converged, atBound = at_bound, lr = lr, lrP = stats::pchisq(lr, 1, lower.tail = FALSE), r = r, lf = lf, f = f, y = y, fitter = fitter)
}
# The profile interval of theta (level): where 2 (deviance(theta) - deviance(theta_hat)) = qchisq(level, 1), the deviance at a theta being that of the fit with the weights |f|^(-2 theta) repeated until
# they agree with their own fitted values (the profile of nlme's gls with varPower on the fitted values); NA at an end the fit does not reach (no fit, or theta beyond -5 or 5).
power_profile <- function(p, theta) {
  f <- p$f
  for (i in 1:40) {
    w <- abs(f)^(-2 * theta)
    if (!all(is.finite(w)) || any(w <= 0)) return(NA_real_)
    new <- p$fitter(w / mean(w))
    if (is.null(new) || !all(is.finite(new)) || any(new == 0)) return(NA_real_)
    done <- max(abs(new - f)) <= 1e-9 * max(abs(f))
    f <- new
    if (done) break
  }
  power_deviance(theta, p$y - f, log(abs(f)))
}
power_interval <- function(p, level) {
  crit <- stats::qchisq(level, 1)
  d0 <- power_deviance(p$theta, p$r, p$lf)
  g <- function(t) { v <- power_profile(p, t); if (is.na(v)) NA_real_ else v - d0 - crit }
  end <- function(lo, hi) {
    a <- g(lo); b <- g(hi)
    if (!is.finite(a) || !is.finite(b) || a * b >= 0) return(NA_real_)
    tryCatch(stats::uniroot(g, c(lo, hi), tol = 1e-6)$root, error = function(e) NA_real_)
  }
  c(end(max(-POWER_LIMIT, p$theta - 6), p$theta), end(p$theta, min(POWER_LIMIT, p$theta + 6)))
}
weights_of <- function(kind, x, y, fitter = NULL) {
  if (is.null(kind)) return(NULL)
  if (is.list(kind)) return(list(kind = "given", w = kind$w, scale = 1))
  if (kind == "power") {
    p <- power_weights(y, fitter)
    if (!is.null(p$error)) return(list(error = p$error, code = p$code))
    raw <- exp(-2 * p$theta * p$lf)
    return(c(list(kind = "power", w = raw / mean(raw), scale = mean(raw)), p[c("theta", "rounds", "converged", "atBound", "lr", "lrP", "r", "lf", "f", "y", "fitter")]))
  }
  basis <- if (kind %in% c("1/y", "1/y2")) y else x
  if (!all(is.finite(basis) & basis > 0)) return(list(error = sprintf("the weights %s need every %s above 0", weight_text(kind), if (kind %in% c("1/y", "1/y2")) "y" else "x")))
  raw <- weight_raw(kind, x, y)
  list(kind = kind, w = raw / mean(raw), scale = mean(raw))
}
weights_at <- function(wt, x, fit) {
  if (identical(wt$kind, "given")) return(rep(1, length(x)))
  if (identical(wt$kind, "power")) {
    raw <- abs(fit)^(-2 * wt$theta)
    raw[!(is.finite(fit) & fit != 0)] <- NA_real_
    return(raw / wt$scale)
  }
  basis <- if (wt$kind %in% c("1/y", "1/y2")) fit else x
  raw <- weight_raw(wt$kind, x, fit)
  raw[!(is.finite(basis) & basis > 0)] <- NA_real_
  raw / wt$scale
}
# The variance power of an estimated weighting, for the reply: theta, its interval, the likelihood-ratio test against theta = 0.
variance_power <- function(wt, level) {
  if (is.null(wt) || !identical(wt$kind, "power")) return(NULL)
  list(theta = num(wt$theta), interval = interval(power_interval(wt, level)), statistic = num(wt$lr), df = 1L, p = num(wt$lrP), rounds = wt$rounds, converged = wt$converged, atBound = wt$atBound)
}
variance_part <- function(wt, level) if (is.null(wt) || !identical(wt$kind, "power")) list() else list(variancePower = variance_power(wt, level))
power_line <- function(wt, level) {
  if (is.null(wt) || !identical(wt$kind, "power")) return(NULL)
  iv <- power_interval(wt, level)
  sprintf("Estimated weights: variance proportional to |fitted|^(2 theta), theta = %s (%s%% profile interval %s to %s); likelihood-ratio test of theta = 0: chi-squared = %s on 1 df, p = %s; %d rounds%s.",
          shown(wt$theta), format(100 * level), shown(iv[1]), shown(iv[2]), shown(wt$lr), shown(wt$lrP), wt$rounds, if (wt$converged) "" else ", not converged")
}
weighted_line <- function(wt) if (is.null(wt) || identical(wt$kind, "given")) NULL else if (identical(wt$kind, "power")) "Weighted least squares, weights |fitted|^(-2 theta) with theta estimated from the data (scaled to a mean of 1): the sums of squares, sigma and the checks are weighted." else sprintf("Weighted least squares, weights %s (every point weighted by its observed value, scaled to a mean of 1): the sums of squares, sigma and the checks are weighted.", weight_text(wt$kind))
# nls and lm with the weights of the data frame (the column w), when it has one.
nls_w <- function(formula, data, ...) if (is.null(data$w)) stats::nls(formula, data = data, ...) else stats::nls(formula, data = data, weights = w, ...)
lm_w <- function(formula, data) if (is.null(data$w)) stats::lm(formula, data = data) else stats::lm(formula, data = data, weights = w)

# `m` the lm fit; `position` of each point in the values sent (from 0); `along` the values that order the residuals (NULL: the order of the points); `same` a key equal for the
# points with the same predictors (lack of fit); `Z` the predictors as a matrix (Breusch-Pagan); `names` of the coefficients reported; `tm` the map from the coefficients of the
# fit to those reported (the polynomial), so that the DFBETAS are of the coefficients the user sees.
lm_diagnostics <- function(m, position, along, same, Z, names, tm = NULL, level = 0.95, with_box_cox = TRUE, w = NULL) {
  raw <- unname(stats::residuals(m))
  y <- unname(stats::fitted(m)) + raw
  e <- if (is.null(w)) raw else sqrt(w) * raw   # the weighted residuals of a weighted fit (contract 45)
  n <- length(e); k <- length(stats::coef(m))
  # No scatter: the residuals are rounding errors, and no test of them means anything.
  tiny <- !(sqrt(sum(e^2) / max(1, m$df.residual)) > 1e-12 * max(abs(y)))
  no_scatter <- list(unavailable = "the fit goes through every point, so there is no scatter to test")
  im <- stats::influence.measures(m)
  inf <- im$infmat
  flags <- im$is.inf[, -seq_len(k), drop = FALSE]
  if (tiny) flags[, colnames(flags) != "hat"] <- FALSE
  dfb <- inf[, seq_len(k), drop = FALSE]
  if (!is.null(tm)) {
    xxi <- tm %*% chol2inv(qr.R(m$qr)) %*% t(tm)
    dfb <- (stats::dfbeta(m) %*% t(tm)) / outer(stats::influence(m)$sigma, sqrt(diag(xxi)))
  }
  dfb_flag <- abs(dfb) > 1 & !tiny
  flag_names <- c(dffit = "DFFITS", cov.r = "covariance ratio", cook.d = "Cook's distance", hat = "leverage")
  point_flags <- lapply(seq_len(n), function(i) as.list(c(if (any(dfb_flag[i, ], na.rm = TRUE)) "DFBETAS", unname(flag_names[colnames(flags)[flags[i, ] %in% TRUE]]))))
  influential <- lengths(point_flags) > 0L
  rs <- unname(stats::rstandard(m))
  quantile <- normal_quantiles(rs, tiny)
  keep <- if (n <= DIAGNOSTIC_POINTS) seq_len(n) else which(influential)
  column <- function(v) lapply(unname(v)[keep], num)
  points <- list(position = as.list(as.integer(position[keep])), fitted = column(stats::fitted(m)), residual = column(e),
                 standardized = column(stats::rstandard(m)), studentized = column(stats::rstudent(m)), leverage = column(inf[, "hat"]),
                 cooks = column(inf[, "cook.d"]), dffits = column(inf[, "dffit"]), covRatio = column(inf[, "cov.r"]),
                 dfbetas = lapply(seq_len(k), function(j) list(name = names[j], values = column(dfb[, j]))),
                 normalQuantile = column(quantile),
                 flags = point_flags[keep])
  ord <- if (is.null(along)) seq_len(n) else order(along)
  variance <- if (tiny) no_scatter else koenker_bp(e, Z, "Breusch-Pagan (Koenker, studentised)")
  dw <- (function() {
    if (tiny) return(no_scatter)
    if (!has_lmtest) return(list(unavailable = "the lmtest package is not installed on the server"))
    # dwtest refuses a weighted lm: the same test on the weighted data, sqrt(w) y on sqrt(w) X, whose residuals are the weighted ones.
    target <- if (is.null(w)) m else { yw <- sqrt(w) * y; Xw <- sqrt(w) * stats::model.matrix(m); stats::lm(yw ~ 0 + Xw) }
    dwr <- catching(lmtest::dwtest(target, order.by = if (is.null(along)) NULL else along, alternative = "two.sided"))
    if (is.null(dwr$value)) return(list(unavailable = dwr$error))
    list(statistic = num(unname(dwr$value$statistic)), p = num(dwr$value$p.value), alternative = "two-sided")
  })()
  common <- residual_tests(e, y, m$df.residual, same, ord, tiny, no_scatter, w)
  lack <- common$lack; runs <- common$runs; normality <- common$normality
  outlier <- (function() {
    if (tiny) return(no_scatter)
    t <- stats::rstudent(m)
    df <- m$df.residual - 1L
    if (df < 1L || all(!is.finite(t))) return(list(unavailable = "too few points to test the largest residual"))
    i <- which.max(abs(replace(t, !is.finite(t), 0)))
    p <- 2 * stats::pt(-abs(t[i]), df)
    list(position = as.integer(position[i]), studentized = num(t[i]), df = df, p = num(p), bonferroni = num(min(1, n * p)))
  })()
  checks <- list(order = if (is.null(along)) "rows" else "x", influential = sum(influential), allPoints = n <= DIAGNOSTIC_POINTS, points = points,
                 normality = normality$result, variance = variance, durbinWatson = dw, runs = runs, lackOfFit = lack, outlier = outlier)
  # No Box-Cox for a fit through the origin (a power of Y moves the point it is forced through) or for a fit to a power of Y (the power is chosen).
  if (with_box_cox) checks$boxCox <- box_cox(m, level, tiny)
  checks$scatter <- !tiny
  if (n > DIAGNOSTIC_POINTS && n <= PLOT_POINTS && !tiny) {
    every <- function(v) lapply(unname(v), num)
    checks$plot <- list(position = as.list(as.integer(position)), fitted = every(stats::fitted(m)), standardized = every(rs), normalQuantile = every(quantile))
  }
  output <- paste(c(
    "Checks of the fit (residuals and influence):",
    checks_lines(checks, "Breusch-Pagan (Koenker)", sprintf("Durbin-Watson (in the order of %s)", if (is.null(along)) "the rows" else "x"), "two-sided"),
    test_line("Largest studentised residual", outlier, sprintf("t = %s on %s df at position %s, p = %s, Bonferroni p = %s", shown(outlier$studentized), outlier$df, outlier$position, shown(outlier$p), shown(outlier$bonferroni))),
    box_cox_line(checks$boxCox),
    sprintf("Influential points (rules of influence.measures): %d of %d", sum(influential), n),
    if (any(influential)) paste(utils::capture.output(print(data.frame(position = position[influential], round(inf[influential, , drop = FALSE], 4), check.names = FALSE), row.names = FALSE)), collapse = "\n")
  ), collapse = "\n")
  list(diagnostics = checks, output = output)
}

# The checks of a nonlinear fit (contract 38), in the shape of those of a linear fit with what a nonlinear fit has: the residuals standardised by the
# leverage of the tangent plane (the hat matrix of J, the gradient of the curve at the estimates: Bates and Watts 1988), the normal quantiles, and the
# tests of the residuals in the order of x. The variance test regresses the squared residuals on the fitted value; Durbin-Watson takes its statistic
# from the residuals and its P value from lmtest on the tangent plane (the residuals regressed on J), an approximation. Until contract 39 a point was
# flagged by its leverage only. Since contract 40 the influence measures of the tangent plane are sent too, the formulas of a linear fit with the leverage
# of the tangent plane (Cook 1986; St. Laurent and Cook 1993), so approximations: the studentised residual t = r sqrt((n - k - 1) / (n - k - r^2)) (r the
# standardised residual), Cook's distance r^2 h / (k (1 - h)), DFFITS t sqrt(h / (1 - h)), and the Bonferroni test of the largest studentised residual. A
# point is flagged by the rules of influence.measures for these three: leverage above 3k/n, Cook's distance above the median of F(k, n - k), |DFFITS|
# above 3 sqrt(k / (n - k)). Since contract 41 also the covariance ratio (s_(i) / s)^(2k) / (1 - h) and the DFBETAS (J'J)^-1 J_i' e_i / (1 - h_i), each scaled by
# s_(i) sqrt(diag((J'J)^-1)) (s_(i)^2 = s^2 (n - k - r^2) / (n - k - 1), the scatter without the point): the formulas of stats::influence.measures with J for the
# model matrix; the points are flagged by all five rules (also |DFBETAS| above 1 and |1 - covariance ratio| above 3k/(n - k)). `position` of each point in the values sent (from 0).
nl_diagnostics <- function(m, x, y, position, w = NULL) {
  e <- as.numeric(m$m$resid()); fit <- as.numeric(stats::fitted(m))   # the weighted residuals of a weighted fit (contract 45); residuals(m) is not weighted
  n <- length(e); k <- length(stats::coef(m)); df <- n - k
  sigma <- sqrt(sum(e^2) / max(1, df))
  tiny <- !(sigma > 1e-12 * max(abs(y)))
  no_scatter <- list(unavailable = "the curve goes through every point, so there is no scatter to test")
  J <- m$m$gradient()
  qj <- qr(J)
  h <- rowSums(qr.Q(qj)[, seq_len(qj$rank), drop = FALSE]^2)
  rs <- e / (sigma * sqrt(1 - h))
  rs[h > 1 - 1e-10] <- NaN
  quantile <- normal_quantiles(rs, tiny)
  ts <- if (df > 1L) rs * sqrt((df - 1) / pmax(df - rs^2, 1e-300)) else rep(NaN, n)
  cooks <- rs^2 * h / (k * (1 - h))
  dffits <- ts * sqrt(h / (1 - h))
  # The scatter without each point, the covariance ratio and the DFBETAS (contract 41), as influence.measures has them with J for the model matrix.
  s_i <- if (df > 1L) sigma * sqrt(pmax(df - rs^2, 0) / (df - 1)) else rep(NaN, n)
  cov_ratio <- (s_i / sigma)^(2 * k) / (1 - h)
  jtji <- tryCatch(solve(crossprod(J)), error = function(e) matrix(NaN, k, k))
  dfb <- ((J %*% jtji) * (e / (1 - h))) / outer(s_i, sqrt(diag(jtji)))
  dfb[!is.finite(dfb)] <- NaN
  coef_names <- unname(NL_NAMES[names(stats::coef(m))])
  # In the order a linear fit names them.
  flag <- cbind(DFBETAS = !tiny & apply(abs(dfb) > 1, 1, function(v) any(v, na.rm = TRUE)),
                DFFITS = !tiny & is.finite(dffits) & df > 0 & abs(dffits) > 3 * sqrt(k / max(1, df)),
                "covariance ratio" = !tiny & is.finite(cov_ratio) & df > 0 & abs(1 - cov_ratio) > 3 * k / max(1, df),
                "Cook's distance" = !tiny & is.finite(cooks) & df > 0 & cooks > stats::qf(0.5, k, max(1, df)),
                leverage = h > 3 * k / n)
  point_flags <- lapply(seq_len(n), function(i) as.list(colnames(flag)[flag[i, ]]))
  high <- rowSums(flag) > 0
  keep <- if (n <= DIAGNOSTIC_POINTS) seq_len(n) else which(high)
  column <- function(v) lapply(unname(v)[keep], num)
  points <- list(position = as.list(as.integer(position[keep])), fitted = column(fit), residual = column(e), standardized = column(rs),
                 studentized = column(ts), leverage = column(h), cooks = column(cooks), dffits = column(dffits), covRatio = column(cov_ratio),
                 dfbetas = lapply(seq_len(k), function(j) list(name = coef_names[j], values = column(dfb[, j]))),
                 normalQuantile = column(quantile), flags = point_flags[keep])
  outlier <- (function() {
    if (tiny) return(no_scatter)
    if (df < 2L || all(!is.finite(ts))) return(list(unavailable = "too few points to test the largest residual"))
    i <- which.max(abs(replace(ts, !is.finite(ts), 0)))
    p <- 2 * stats::pt(-abs(ts[i]), df - 1L)
    list(position = as.integer(position[i]), studentized = num(ts[i]), df = as.integer(df - 1L), p = num(p), bonferroni = num(min(1, n * p)))
  })()
  ord <- order(x)
  variance <- if (tiny) no_scatter else koenker_bp(e, cbind(fitted = fit), "Breusch-Pagan (Koenker, studentised, on the fitted value)")
  dw <- (function() {
    if (tiny) return(no_scatter)
    if (!has_lmtest) return(list(unavailable = "the lmtest package is not installed on the server"))
    w <- catching(lmtest::dwtest(stats::lm(e ~ 0 + J), order.by = x, alternative = "two.sided"))
    if (is.null(w$value)) return(list(unavailable = w$error))
    eo <- e[ord]
    list(statistic = num(sum(diff(eo)^2) / sum(eo^2)), p = num(w$value$p.value), alternative = "two-sided")
  })()
  common <- residual_tests(e, y, df, x, ord, tiny, no_scatter, w)
  checks <- list(fit = "nls", order = "x", influential = sum(high), allPoints = n <= DIAGNOSTIC_POINTS, points = points,
                 normality = common$normality$result, variance = variance, durbinWatson = dw, runs = common$runs, lackOfFit = common$lack, outlier = outlier)
  checks$scatter <- !tiny
  if (n > DIAGNOSTIC_POINTS && n <= PLOT_POINTS && !tiny) {
    every <- function(v) lapply(unname(v), num)
    checks$plot <- list(position = as.list(as.integer(position)), fitted = every(fit), standardized = every(rs), normalQuantile = every(quantile))
  }
  output <- paste(c(
    "Checks of the fit (residuals):",
    checks_lines(checks, "Breusch-Pagan (Koenker, on the fitted value)", "Durbin-Watson (in the order of x)", "two-sided, on the tangent plane"),
    test_line("Largest studentised residual (tangent plane)", outlier, sprintf("t = %s on %s df at position %s, p = %s, Bonferroni p = %s", shown(outlier$studentized), outlier$df, outlier$position, shown(outlier$p), shown(outlier$bonferroni))),
    sprintf("Influential points (tangent plane, the rules of influence.measures: |DFBETAS| above 1, |DFFITS| above 3 sqrt(k / (n - k)), |1 - covariance ratio| above 3k/(n - k), Cook's distance above the median of F(k, n - k), leverage above 3k/n): %d of %d", sum(high), n),
    if (any(high)) paste(utils::capture.output(print(data.frame(position = position[high], x = x[high], y = y[high], stats::setNames(as.data.frame(round(dfb[high, , drop = FALSE], 4)), paste0("dfb.", names(stats::coef(m)))),
                                                                 dffit = round(dffits[high], 4), cov.r = round(cov_ratio[high], 4), cook.d = round(cooks[high], 4), hat = round(h[high], 4), check.names = FALSE), row.names = FALSE)), collapse = "\n")
  ), collapse = "\n")
  list(diagnostics = checks, output = output)
}

# ---- Linear regression of y on x (stats::lm), for one series: the coefficients with their t tests and intervals, the analysis of
# variance table, R squared and the residual standard error, and the fitted line with the confidence and prediction limits on a grid
# of x that runs over the data and half of its range beyond each end (the graph draws what it needs of it).
# The prediction limits of an lm fit: predict.lm for an unweighted fit; for a weighted one (contract 45) fit +- t sqrt(se_fit^2 + sigma^2 / w(x)), NA where the weight is not defined.
weighted_prediction <- function(m, nd, conf, wt, x, level) {
  if (is.null(wt)) return(suppressWarnings(stats::predict(m, nd, interval = "prediction", level = level)))
  se <- stats::predict(m, nd, se.fit = TRUE)$se.fit
  half <- stats::qt(1 - (1 - level) / 2, m$df.residual) * sqrt(se^2 + summary(m)$sigma^2 / weights_at(wt, x, conf[, "fit"]))
  cbind(fit = conf[, "fit"], lwr = conf[, "fit"] - half, upr = conf[, "fit"] + half)
}

# A power of Y (contract 40, options.power): log Y at 0, otherwise Y^power; and back from it. Every Y must be above 0.
POWERS <- c(-2, -1, -0.5, 0, 0.5, 2)
power_label <- function(power) if (power == 0) "log(y)" else sprintf("y^%s", format(power))
power_of <- function(y, power) if (power == 0) log(y) else y^power
power_back <- function(v, power) {
  v <- suppressWarnings(as.numeric(v))
  if (power == 0) return(exp(v))
  out <- rep(NaN, length(v))
  ok <- is.finite(v) & v > 0
  out[ok] <- v[ok]^(1 / power)
  out
}
# The curve of a fit to a power of Y, taken back to the scale of Y (the median of Y when the errors of the power are symmetric): the fitted values and
# the ends of the bands are transformed back (for a negative power, which reverses the order, the lower and upper ends change places).
curve_back <- function(curve, power) {
  values <- function(v) vapply(v, function(e) if (is.list(e)) NA_real_ else as.numeric(e), numeric(1))
  back <- function(v) lapply(power_back(values(v), power), num, reason = "not on the scale of Y (the power has no inverse there)")
  swap <- power < 0
  c(curve[c("x", "from", "to")], list(fit = back(curve$fit),
    confLower = back(if (swap) curve$confUpper else curve$confLower), confUpper = back(if (swap) curve$confLower else curve$confUpper),
    predLower = back(if (swap) curve$predUpper else curve$predLower), predUpper = back(if (swap) curve$predLower else curve$predUpper)))
}

lm_series <- function(id, x, y, level, origin = FALSE, degree = 1L, power = 1, with_box_cox = TRUE, weighting = NULL) {
  if (power != 1) {
    if (!all(y > 0)) return(list(id = id, n = length(x), unavailable = "a power of Y needs every Y above 0", unavailableCode = "nonpositive_y"))
    out <- lm_series(id, x, power_of(y, power), level, origin, degree, with_box_cox = FALSE)
    if (!is.null(out$curve)) out$curve <- curve_back(out$curve, power)
    if (!is.null(out$output)) out$output <- paste(sprintf("Fitted to %s in place of y (every y above 0); the curve and its bands are taken back to the scale of y.", power_label(power)), out$output, sep = "\n\n")
    return(out)
  }
  if (!origin && length(y) >= 3L && all(y == y[1])) return(list(id = id, n = length(x), unavailable = "every y value is the same", unavailableCode = "constant_y"))
  if (degree > 1L) return(lm_poly(id, x, y, level, degree, origin, with_box_cox, weighting))
  n <- length(x)
  base <- list(id = id, n = n)
  if (origin) {
    if (n < 2L) return(c(base, list(unavailable = "a line through the origin needs at least 2 points", unavailableCode = "too_few_points")))
    if (all(x == 0)) return(c(base, list(unavailable = "every x value is 0, so a line through the origin has no slope", unavailableCode = "constant_x")))
  } else {
    if (n < 3L) return(c(base, list(unavailable = "a line needs at least 3 points", unavailableCode = "too_few_points")))
    if (all(x == x[1])) return(c(base, list(unavailable = "every x value is the same", unavailableCode = "constant_x")))
  }
  data <- data.frame(x = x, y = y)
  wt <- weights_of(weighting, x, y, function(w) { d <- data; if (!is.null(w)) d$w <- w; ff <- catching(if (origin) lm_w(y ~ 0 + x, d) else lm_w(y ~ x, d)); if (is.null(ff$value)) NULL else as.numeric(stats::fitted(ff$value)) })
  if (!is.null(wt$error)) return(c(base, list(unavailable = wt$error, unavailableCode = wt$code %||% "nonpositive_weight")))
  if (!is.null(wt)) data$w <- wt$w
  fit <- catching(if (origin) lm_w(y ~ 0 + x, data) else lm_w(y ~ x, data))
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
  # Through the origin the line is drawn from 0: the range of the data is taken together with 0.
  from <- if (origin) min(x, 0) else min(x)
  to <- if (origin) max(x, 0) else max(x)
  grid <- seq(from - span / 2, to + span / 2, length.out = LM_GRID)
  nd <- data.frame(x = grid)
  conf <- stats::predict(m, nd, interval = "confidence", level = level)
  pred <- weighted_prediction(m, nd, conf, wt, grid, level)
  column <- function(v) lapply(unname(v), num)
  checks <- lm_diagnostics(m, seq_along(x) - 1L, x, x, cbind(x = x), if (origin) "Slope" else c("Intercept", "Slope"), level = level, with_box_cox = with_box_cox && !origin && is.null(wt), w = wt$w)
  out <- list(
    df = as.integer(m$df.residual),
    coefficients = if (origin) list(coefficient(1L, "Slope")) else list(coefficient(1L, "Intercept"), coefficient(2L, "Slope")),
    anova = list(anova_row(1L, "x"), anova_row(2L, "Residuals")),
    rSquared = num(s$r.squared), adjustedRSquared = num(s$adj.r.squared), sigma = num(s$sigma),
    curve = list(x = column(grid), fit = column(conf[, "fit"]), confLower = column(conf[, "lwr"]), confUpper = column(conf[, "upr"]),
                 predLower = column(pred[, "lwr"]), predUpper = column(pred[, "upr"]), from = num(from), to = num(to)),
    diagnostics = checks$diagnostics,
    warnings = fit$warnings,
    output = paste(c(weighted_line(wt), power_line(wt, level), paste(utils::capture.output(print(s)), collapse = "\n"), paste(utils::capture.output(print(av)), collapse = "\n"), checks$output), collapse = "\n\n")
  )
  c(base, out, variance_part(wt, level))
}

# A polynomial in x of the given degree (2 or more). x is centred and scaled before the powers are taken, so lm does not see them as collinear; the coefficients of z = (x - c) / s are
# converted back to those of x by the binomial expansion: y = sum_k g_k ((x - c) / s)^k = sum_j beta_j x^j with beta_j = sum_{k >= j} g_k choose(k, j) (-c)^(k - j) / s^k, a linear map T,
# so the covariance of beta is T V T'. R squared, sigma and the analysis of variance do not change with the centring.
# Through the origin (contract 40) x is scaled but not centred, z = x / sqrt(mean(x^2)), so that the curve still passes through 0: lm(y ~ 0 + poly(z, degree, raw = TRUE)),
# the coefficients x, x^2, ... with no intercept, n - degree residual df, R squared about 0, and the curve drawn from the range of the data together with 0.
lm_poly <- function(id, x, y, level, degree, origin = FALSE, with_box_cox = TRUE, weighting = NULL) {
  n <- length(x)
  base <- list(id = id, n = n)
  k <- degree + if (origin) 0L else 1L
  if (n < k + 1L) return(c(base, list(unavailable = sprintf("a polynomial of degree %d%s needs at least %d points", degree, if (origin) " through the origin" else "", k + 1L), unavailableCode = "too_few_points")))
  distinct <- length(unique(if (origin) x[x != 0] else x))
  if (distinct < degree + (!origin)) return(c(base, list(unavailable = sprintf("a polynomial of degree %d%s needs at least %d different x values%s", degree, if (origin) " through the origin" else "", degree + (!origin), if (origin) " other than 0" else ""), unavailableCode = "too_few_points")))
  c0 <- if (origin) 0 else mean(x)
  s0 <- if (origin) sqrt(mean(x^2)) else stats::sd(x)
  data <- data.frame(y = y, z = (x - c0) / s0)
  wt <- weights_of(weighting, x, y, function(w) { d <- data; if (!is.null(w)) d$w <- w; ff <- catching(if (origin) lm_w(y ~ 0 + stats::poly(z, degree, raw = TRUE), d) else lm_w(y ~ stats::poly(z, degree, raw = TRUE), d)); if (is.null(ff$value)) NULL else as.numeric(stats::fitted(ff$value)) })
  if (!is.null(wt$error)) return(c(base, list(unavailable = wt$error, unavailableCode = wt$code %||% "nonpositive_weight")))
  if (!is.null(wt)) data$w <- wt$w
  fit <- catching(if (origin) lm_w(y ~ 0 + stats::poly(z, degree, raw = TRUE), data) else lm_w(y ~ stats::poly(z, degree, raw = TRUE), data))
  if (is.null(fit$value)) return(c(base, list(unavailable = fit$error, unavailableCode = "error", warnings = fit$warnings)))
  m <- fit$value
  g <- stats::coef(m)
  if (anyNA(g)) return(c(base, list(unavailable = "the powers of x are collinear even after centring and scaling x, so a coefficient cannot be estimated", unavailableCode = "error", warnings = fit$warnings)))
  tm <- matrix(0, degree + 1L, degree + 1L)
  for (k in 0:degree) for (j in 0:k) tm[j + 1L, k + 1L] <- choose(k, j) * (-c0)^(k - j) / s0^k
  # Through the origin there is no intercept: the map is that of the powers 1 to degree (z^k = x^k / s0^k).
  if (origin) tm <- tm[-1L, -1L, drop = FALSE]
  beta <- drop(tm %*% g)
  se <- sqrt(pmax(diag(tm %*% stats::vcov(m) %*% t(tm)), 0))
  df <- as.integer(m$df.residual)
  tq <- stats::qt(1 - (1 - level) / 2, df)
  tval <- beta / se
  p <- 2 * stats::pt(-abs(tval), df)
  names <- c(if (!origin) "Intercept", "x", if (degree > 1L) paste0("x^", 2:degree))
  coefficients <- lapply(seq_along(beta), function(i) list(name = names[i], estimate = num(beta[i]), se = num(se[i]), statistic = num(tval[i]), p = num(p[i]),
                                                          interval = interval(c(beta[i] - tq * se[i], beta[i] + tq * se[i]))))
  s <- summary(m)
  av <- stats::anova(m)
  rownames(av)[1] <- "polynomial in x"
  anova_row <- function(i, name) list(source = name, df = as.integer(av[i, "Df"]), sumSq = num(av[i, "Sum Sq"]), meanSq = num(av[i, "Mean Sq"]),
                                      statistic = num(av[i, "F value"]), p = num(av[i, "Pr(>F)"]))
  from <- if (origin) min(x, 0) else min(x)
  to <- if (origin) max(x, 0) else max(x)
  span <- to - from
  grid <- seq(from - span / 2, to + span / 2, length.out = LM_GRID)
  nd <- data.frame(z = (grid - c0) / s0)
  conf <- stats::predict(m, nd, interval = "confidence", level = level)
  pred <- weighted_prediction(m, nd, conf, wt, grid, level)
  column <- function(v) lapply(unname(v), num)
  table <- cbind(Estimate = beta, `Std. Error` = se, `t value` = tval, `Pr(>|t|)` = p)
  rownames(table) <- if (origin) names else c("(Intercept)", names[-1])
  f <- s$fstatistic
  output <- paste(c(
    weighted_line(wt),
    power_line(wt, level),
    if (origin) sprintf("Polynomial of degree %d in x through the origin, fitted as lm(y ~ 0 + poly(z, %d, raw = TRUE)) with z = x / %s (x scaled by the root of its mean square, not centred); the coefficients are those of the powers of x; R squared is about 0.",
            degree, degree, format(s0, digits = 15))
    else sprintf("Polynomial of degree %d in x, fitted as lm(y ~ poly(z, %d, raw = TRUE)) with z = (x - %s) / %s (x centred on its mean and scaled by its SD); the coefficients are those of the powers of x.",
            degree, degree, format(c0, digits = 15), format(s0, digits = 15)),
    paste(utils::capture.output(stats::printCoefmat(table)), collapse = "\n"),
    sprintf("Residual standard error: %s on %d degrees of freedom\nMultiple R-squared: %s,\tAdjusted R-squared: %s\nF-statistic: %s on %d and %d DF,  p-value: %s",
            format(s$sigma, digits = 6), df, format(s$r.squared, digits = 6), format(s$adj.r.squared, digits = 6), format(f[1], digits = 6), as.integer(f[2]), as.integer(f[3]),
            format.pval(stats::pf(f[1], f[2], f[3], lower.tail = FALSE))),
    paste(utils::capture.output(print(av)), collapse = "\n")), collapse = "\n\n")
  checks <- lm_diagnostics(m, seq_along(x) - 1L, x, x, if (origin) stats::model.matrix(m) else stats::model.matrix(m)[, -1L, drop = FALSE], names, tm, level = level, with_box_cox = with_box_cox && !origin && is.null(wt), w = wt$w)
  output <- paste(c(output, checks$output), collapse = "\n\n")
  c(base, list(
    df = df,
    coefficients = coefficients,
    anova = list(anova_row(1L, "Polynomial"), anova_row(2L, "Residuals")),
    rSquared = num(s$r.squared), adjustedRSquared = num(s$adj.r.squared), sigma = num(s$sigma),
    curve = list(x = column(grid), fit = column(conf[, "fit"]), confLower = column(conf[, "lwr"]), confUpper = column(conf[, "upr"]),
                 predLower = column(pred[, "lwr"]), predUpper = column(pred[, "upr"]), from = num(from), to = num(to)),
    diagnostics = checks$diagnostics,
    warnings = fit$warnings,
    output = output
  ), variance_part(wt, level))
}

# ---- Two models of the same data compared (contract 41; plan items 2.3 and 3.1). Each model is a least-squares fit of the same n points (the same Y, or the same power
# of Y): `label`, `p` parameters fitted, `df` residual degrees of freedom, `rss` the residual sum of squares. The information criteria are those of stats::logLik for lm and nls
# (normal errors, sigma estimated by maximum likelihood, so K = p + 1 parameters): logLik = -n/2 (log(2 pi) + log(rss/n) + 1), AIC = -2 logLik + 2K,
# AICc = AIC + 2K(K + 1)/(n - K - 1) (Hurvich and Tsai 1989), BIC = -2 logLik + K log n. The Akaike weights are from AICc (from AIC when n - K - 1 is not above 0 for a model):
# w = exp(-delta/2) / sum exp(-delta/2), delta the difference from the smaller criterion; the evidence ratio is the weight of the better model over the other.
# When one model is a special case of the other (`simpler`, 1 or 2: which model is nested) the extra sum-of-squares F test, F = ((rss_s - rss_c) / (df_s - df_c)) / (rss_c / df_c),
# decides at 5%: the larger model is preferred when P is at or below 0.05. Otherwise the smaller AICc decides (a tie: the first model).
COMPARE_ALPHA <- 0.05
info_criteria <- function(n, p, rss) {
  ll <- -n / 2 * (log(2 * pi) + log(rss / n) + 1)
  K <- p + 1
  aic <- -2 * ll + 2 * K
  list(logLik = ll, aic = aic, aicc = if (n - K - 1 > 0) aic + 2 * K * (K + 1) / (n - K - 1) else NA_real_, bic = -2 * ll + K * log(n))
}

model_comparison <- function(models, simpler, n, scale) {
  if (!all(vapply(models, function(m) is.numeric(m$rss) && is.finite(m$rss), logical(1)))) return(list(result = list(unavailable = "a model has no residual sum of squares"), output = NULL))
  # A model through every point: its log-likelihood is infinite, and no criterion can compare it.
  if (any(vapply(models, function(m) !(sqrt(m$rss / max(1, m$df)) > 1e-12 * scale), logical(1))))
    return(list(result = list(unavailable = "a model goes through every point (no scatter), so the criteria cannot compare the models"), output = NULL))
  ic <- lapply(models, function(m) info_criteria(n, m$p, m$rss))
  criterion <- if (all(vapply(ic, function(i) is.finite(i$aicc), logical(1)))) "AICc" else "AIC"
  score <- vapply(ic, function(i) if (criterion == "AICc") i$aicc else i$aic, numeric(1))
  rel <- exp(-(score - min(score)) / 2)
  w <- rel / sum(rel)
  best <- if (score[2] < score[1]) 2L else 1L
  ftest <- NULL
  if (!is.null(simpler)) {
    s <- models[[simpler]]; cx <- models[[3L - simpler]]
    d1 <- s$df - cx$df; d2 <- cx$df
    ftest <- if (!(d1 > 0) || !(d2 > 0)) list(unavailable = "no degrees of freedom to test with")
      else if (cx$rss > s$rss * (1 + 1e-9) + 1e-300) list(unavailable = sprintf("%s fits worse than %s, which is a special case of it, so its fit did not reach its least sum of squares", cx$label, s$label))
      else {
        f <- (max(0, s$rss - cx$rss) / d1) / (cx$rss / d2)
        list(df1 = as.integer(d1), df2 = as.integer(d2), statistic = num(f), p = num(stats::pf(f, d1, d2, lower.tail = FALSE)))
      }
  }
  by_f <- !is.null(ftest) && is.null(ftest$unavailable)
  preferred <- if (by_f) (if (ftest$p <= COMPARE_ALPHA) 3L - simpler else simpler) else best
  result <- list(
    models = lapply(seq_along(models), function(i) list(label = models[[i]]$label, parameters = as.integer(models[[i]]$p), df = as.integer(models[[i]]$df), sumSq = num(models[[i]]$rss),
                                                         logLik = num(ic[[i]]$logLik), aic = num(ic[[i]]$aic), aicc = num(ic[[i]]$aicc, "n - K - 1 is not above 0"), bic = num(ic[[i]]$bic), weight = num(w[i]))),
    criterion = criterion, evidenceRatio = num(w[best] / w[3L - best]), better = best - 1L,
    preferred = preferred - 1L, by = if (by_f) "F test" else criterion, alpha = COMPARE_ALPHA)
  if (!is.null(simpler)) { result$simpler <- simpler - 1L; result$fTest <- ftest }
  table <- data.frame(model = vapply(models, function(m) m$label, character(1)), parameters = vapply(models, function(m) m$p, numeric(1)), df = vapply(models, function(m) m$df, numeric(1)),
                      SS = vapply(models, function(m) m$rss, numeric(1)), AIC = vapply(ic, function(i) i$aic, numeric(1)), AICc = vapply(ic, function(i) i$aicc, numeric(1)),
                      BIC = vapply(ic, function(i) i$bic, numeric(1)), weight = w)
  output <- paste(c(
    sprintf("Comparison of models (n = %d; K = parameters + 1, sigma counted; Akaike weights from %s):", n, criterion),
    paste(utils::capture.output(print(format(table, digits = 7), row.names = FALSE)), collapse = "\n"),
    if (!is.null(ftest)) test_line(sprintf("Extra sum-of-squares F test (%s within %s)", models[[simpler]]$label, models[[3L - simpler]]$label), ftest,
                                   sprintf("F = %s on %s and %s df, p = %s", shown(ftest$statistic), ftest$df1, ftest$df2, shown(ftest$p))),
    sprintf("Preferred: %s (%s); evidence ratio by %s %s", models[[preferred]]$label, if (by_f) sprintf("F test at %s", format(COMPARE_ALPHA)) else paste("smaller", criterion), criterion, format(w[best] / w[3L - best], digits = 6))
  ), collapse = "\n")
  list(result = result, output = output)
}

# The label of a linear model in words.
lm_label <- function(origin, degree) paste0(if (degree == 1L) "a straight line" else sprintf("a polynomial of degree %d", degree), if (origin) " through the origin" else "")
# A fitted linear result as a model of the comparison.
lm_model_of <- function(g, label) list(label = label, p = length(g$coefficients), df = g$df, rss = suppressWarnings(as.numeric(g$anova[[length(g$anova)]]$sumSq)))

# The linear model of the request compared with the one of options.compareWith, on the same points and the same power of Y. One is a special case of the other
# when its degree is not higher and it goes through the origin whenever the other does.
lm_compared <- function(g, x, y, r) {
  cw <- r$compare
  main_label <- lm_label(r$origin, r$degree); other_label <- lm_label(cw$origin, cw$degree)
  o <- lm_series(g$id, x, y, r$level, cw$origin, cw$degree, r$power, with_box_cox = FALSE, weighting = r$weighting)
  if (!is.null(o$unavailable)) return(list(result = list(unavailable = sprintf("%s could not be fitted (%s)", other_label, o$unavailable)), output = NULL))
  within <- function(a_origin, a_degree, b_origin, b_degree) a_degree <= b_degree && (a_origin || !b_origin)
  simpler <- if (within(r$origin, r$degree, cw$origin, cw$degree)) 1L else if (within(cw$origin, cw$degree, r$origin, r$degree)) 2L else NULL
  model_comparison(list(lm_model_of(g, main_label), lm_model_of(o, other_label)), simpler, g$n, max(abs(power_of(y, r$power))))
}

with_comparison <- function(g, cmp) {
  g$modelComparison <- cmp$result
  if (!is.null(cmp$output)) g$output <- paste(g$output, cmp$output, sep = "\n\n")
  else g$output <- paste(g$output, sprintf("Comparison of models: not made (%s).", cmp$result$unavailable), sep = "\n\n")
  g
}

# ---- Unknowns read off a standard curve (contract 49; plan items 4.1 and 4.2). For each measured Y (an unknown) the X at which the fitted curve gives it. A Y outside the range of the curve over the X of the standards
# is "below" or "above" and has no X (nothing is extrapolated). A straight line (lm, with or without the origin): x0 = (y0 - a) / b, and the interval is the set of X whose prediction interval holds y0, i.e. the X with
# (y0 - a - b x)^2 <= t^2 s^2 (1 + v(x)), v(x) = (1, x) (X'X)^-1 (1, x)': a quadratic in x with A = b^2 - t^2 s^2 c11; with A <= 0 (the slope is not different from 0 at the level) the interval is unbounded: the line is too
# flat to give one. A nonlinear curve: x0 solves f(x0; p) = y0 within the range of the standards (uniroot) and the interval is the delta method of x0(p, y0) by implicit differentiation, the variance of p and sigma^2 for the
# measured y0, t at the residual df. On a log10 X the concentration 10^x0 and its interval are added.
UNKNOWNS_MAX <- 1000L
unknowns_refused <- function(why) list(unavailable = why)
unknown_row <- function(y0, lo, hi) {
  st <- if (y0 < lo) "below" else if (y0 > hi) "above" else "within"
  list(base = list(y = num(y0), status = st), within = st == "within")
}
unknowns_text <- function(u, level) {
  if (!is.null(u$unavailable)) return(sprintf("Unknowns: none, %s", u$unavailable))
  f <- function(v) if (is.list(v)) "NA" else format(v, digits = 6)
  c("Unknowns read off the curve:", vapply(u$values, function(v) {
    if (v$status != "within") return(sprintf("  y = %s: %s the range of the standards", f(v$y), v$status))
    ci <- if (is.list(v$interval[[1]]) || is.list(v$interval[[2]])) "no limit" else sprintf("%s%% CI %s to %s", format(100 * level), f(v$interval[[1]]), f(v$interval[[2]]))
    sprintf("  y = %s: x = %s (%s)%s", f(v$y), f(v$x), ci, if (!is.null(v$concentration)) sprintf(", concentration %s", f(v$concentration)) else "")
  }, character(1)))
}

lm_unknowns <- function(x, y, origin, level, y0s) {
  data <- data.frame(x = x, y = y)
  m <- if (origin) stats::lm(y ~ 0 + x, data = data) else stats::lm(y ~ x, data = data)
  s <- summary(m); df <- m$df.residual
  if (df < 1L) return(unknowns_refused("the line has no residual degrees of freedom, so there is no prediction interval"))
  b <- stats::coef(m)[["x"]]; a <- if (origin) 0 else stats::coef(m)[["(Intercept)"]]
  if (!is.finite(b) || b == 0) return(unknowns_refused("the slope of the line is 0, so a Y does not give an X"))
  cu <- s$cov.unscaled
  c00 <- if (origin) 0 else cu[1, 1]; c01 <- if (origin) 0 else cu[1, 2]; c11 <- if (origin) cu[1, 1] else cu[2, 2]
  k <- stats::qt(1 - (1 - level) / 2, df)^2 * s$sigma^2
  yr <- sort(a + b * range(x))
  values <- lapply(y0s, function(y0) {
    r <- unknown_row(y0, yr[1], yr[2])
    if (!r$within) return(c(r$base, list(x = num(NA, "outside the range of the standards"), interval = interval(NULL, "outside the range of the standards"))))
    x0 <- (y0 - a) / b
    A <- b^2 - k * c11; B <- -2 * b * (y0 - a) - 2 * k * c01; C <- (y0 - a)^2 - k * (1 + c00)
    if (A <= 0) return(c(r$base, list(x = num(x0), interval = interval(NULL, "the line is too flat to give an interval"), flat = TRUE)))
    roots <- sort((-B + c(-1, 1) * sqrt(max(B^2 - 4 * A * C, 0))) / (2 * A))
    c(r$base, list(x = num(x0), interval = interval(roots)))
  })
  list(values = values, df = as.integer(df))
}

nl_unknowns <- function(f, y0s, level, xscale) {
  expr <- parse(text = f$rhs)[[1]]
  fx <- function(p, xv) eval(expr, c(as.list(p), list(x = xv)))
  est <- f$est; xr <- range(f$x); width <- diff(xr)
  grid <- seq(xr[1], xr[2], length.out = 201L)
  curve <- fx(est, grid)
  steps <- diff(curve)
  if (!all(is.finite(curve)) || !(all(steps >= 0) || all(steps <= 0))) return(unknowns_refused("the curve is not monotone over the range of the standards, so a Y may give more than one X"))
  yr <- sort(range(curve))
  tq <- stats::qt(1 - (1 - level) / 2, f$df)
  values <- lapply(y0s, function(y0) {
    r <- unknown_row(y0, yr[1], yr[2])
    if (!r$within) return(c(r$base, list(x = num(NA, "outside the range of the standards"), interval = interval(NULL, "outside the range of the standards"))))
    root <- tryCatch(stats::uniroot(function(xv) fx(est, xv) - y0, xr, tol = 1e-12 * max(width, 1e-300))$root, error = function(e) NA_real_)
    if (!is.finite(root)) return(c(r$base, list(x = num(NA, "no solution was found"), interval = interval(NULL, "no solution was found"))))
    h <- 1e-6 * width
    dfdx <- (fx(est, root + h) - fx(est, root - h)) / (2 * h)
    if (!is.finite(dfdx) || dfdx == 0) return(c(r$base, list(x = num(root), interval = interval(NULL, "the curve is flat there, so the delta method gives no interval"))))
    grad <- vapply(seq_along(est), function(i) {
      hi <- 1e-6 * max(abs(est[[i]]), 1e-3); up <- est; dn <- est; up[[i]] <- est[[i]] + hi; dn[[i]] <- est[[i]] - hi
      -(fx(up, root) - fx(dn, root)) / (2 * hi) / dfdx
    }, numeric(1))
    v <- drop(t(grad) %*% f$vc %*% grad) + f$sigma^2 / dfdx^2
    se <- if (is.finite(v) && v >= 0) sqrt(v) else NA_real_
    out <- c(r$base, list(x = num(root), se = num(se), interval = if (is.finite(se)) interval(root + c(-1, 1) * tq * se) else interval(NULL, "no standard error")))
    if (xscale == "log10") {
      out$concentration <- num(10^root)
      out$concentrationInterval <- if (is.finite(se)) interval(10^(root + c(-1, 1) * tq * se)) else interval(NULL, "no standard error")
    }
    out
  })
  list(values = values, df = as.integer(f$df))
}

# ---- Y at chosen X of a nonlinear fit (contract 52; plan item 4.5): the fitted value with its delta-method confidence interval and the prediction interval of a new measurement.
nl_predict <- function(f, xs, level, xscale) {
  expr <- parse(text = f$rhs)[[1]]
  fx <- function(p, xv) eval(expr, c(as.list(p), list(x = xv)))
  tq <- stats::qt(1 - (1 - level) / 2, f$df)
  values <- lapply(xs, function(x0) {
    d <- tryCatch(nl_delta(function(p) fx(p, x0), f$est, f$vc, f$df, level), error = function(e) NULL)
    if (is.null(d) || !is.finite(d$value)) return(list(x = num(x0), unavailable = "the curve is not defined at this X"))
    pv <- if (is.null(f$wt)) f$sigma^2 else f$sigma^2 / weights_at(f$wt, x0, d$value)
    pse <- if (is.finite(d$se) && is.finite(pv) && pv >= 0) sqrt(d$se^2 + pv) else NA_real_
    list(x = num(x0), y = num(d$value), se = num(d$se),
         interval = if (is.finite(d$se)) interval(c(d$lo, d$hi)) else interval(NULL, "no standard error"),
         predictionInterval = if (is.finite(pse)) interval(d$value + c(-1, 1) * tq * pse) else interval(NULL, if (is.null(f$wt)) "no standard error" else "the weight is not defined at this X"),
         outside = x0 < min(f$x) || x0 > max(f$x))
  })
  list(values = values, df = as.integer(f$df), xScale = xscale)
}

predict_text <- function(p, level) {
  f <- function(v) if (is.list(v)) "NA" else format(v, digits = 6)
  c("Fitted Y at the chosen X:", vapply(p$values, function(v) {
    if (!is.null(v$unavailable)) return(sprintf("  x = %s: none, %s", f(v$x), v$unavailable))
    sprintf("  x = %s: y = %s (SE %s; %s%% CI %s to %s; prediction %s to %s)%s", f(v$x), f(v$y), f(v$se), format(100 * level),
            if (is.list(v$interval[[1]])) "NA" else f(v$interval[[1]]), if (is.list(v$interval[[2]])) "NA" else f(v$interval[[2]]),
            if (is.list(v$predictionInterval[[1]])) "NA" else f(v$predictionInterval[[1]]), if (is.list(v$predictionInterval[[2]])) "NA" else f(v$predictionInterval[[2]]),
            if (isTRUE(v$outside)) "; beyond the X of the data" else "")
  }, character(1)))
}

# ---- Area under the fitted curve (contract 51; plan item 4.4). The integral of the fitted curve between two values of X, and its delta-method interval from the gradient of the integral in the free parameters.
nl_area <- function(f, from, to, level, xscale) {
  expr <- parse(text = f$rhs)[[1]]
  fx <- function(p, xv) eval(expr, c(as.list(p), list(x = xv)))
  est <- f$est
  integ <- function(p) {
    r <- tryCatch(stats::integrate(function(xv) { v <- fx(p, xv); if (length(v) == 1L) rep(v, length(xv)) else v }, from, to, rel.tol = 1e-10, subdivisions = 1000L), error = function(e) NULL)
    if (is.null(r)) NA_real_ else r$value
  }
  value <- integ(est)
  if (!is.finite(value)) return(list(unavailable = "the curve cannot be integrated over this range (it is not defined or not finite there)"))
  grad <- vapply(seq_along(est), function(i) {
    hi <- 1e-5 * max(abs(est[[i]]), 1e-3); up <- est; dn <- est; up[[i]] <- est[[i]] + hi; dn[[i]] <- est[[i]] - hi
    (integ(up) - integ(dn)) / (2 * hi)
  }, numeric(1))
  v <- drop(t(grad) %*% f$vc %*% grad)
  se <- if (is.finite(v) && v >= 0) sqrt(v) else NA_real_
  tq <- stats::qt(1 - (1 - level) / 2, f$df)
  list(from = from, to = to, value = num(value), se = num(se), interval = if (is.finite(se)) interval(value + c(-1, 1) * tq * se) else interval(NULL, "no standard error"),
       df = as.integer(f$df), xScale = xscale, outside = from < min(f$x) || to > max(f$x))
}

area_text <- function(a, level) {
  if (!is.null(a$unavailable)) return(sprintf("Area under the curve: none, %s", a$unavailable))
  f <- function(v) if (is.list(v)) "NA" else format(v, digits = 6)
  ci <- if (is.list(a$interval[[1]])) "no interval" else sprintf("%s%% CI %s to %s", format(100 * level), f(a$interval[[1]]), f(a$interval[[2]]))
  sprintf("Area under the curve from %s to %s: %s (SE %s, %s)%s", f(a$from), f(a$to), f(a$value), f(a$se), ci, if (isTRUE(a$outside)) "; the range reaches beyond the X of the data" else "")
}

# ---- Own quantities of a nonlinear fit (contract 81; plan item 2.1): any formula in the parameters, with its delta-method interval.
QUANTITIES_MAX <- 5L
QUANTITY_FUNCTIONS <- c("+", "-", "*", "/", "^", "(", "exp", "log", "log10", "log2", "sqrt", "abs")
# What in a formula is not allowed: the first function that is not in the list, a name that is not a parameter, or a value that is not a number; NULL when all is well.
quantity_bad <- function(e, keys) {
  if (is.numeric(e)) return(NULL)
  if (is.name(e)) return(if (as.character(e) %in% c(keys, "pi")) NULL else sprintf("%s is not a parameter of the curve (its parameters are: %s)", as.character(e), paste(keys, collapse = ", ")))
  if (is.call(e)) {
    f <- e[[1L]]
    if (!is.name(f) || !(as.character(f) %in% QUANTITY_FUNCTIONS)) return(sprintf("%s is not allowed in a formula (allowed: %s)", paste(deparse(f), collapse = ""), paste(QUANTITY_FUNCTIONS[-(1:6)], collapse = ", ")))
    for (a in as.list(e)[-1L]) { r <- quantity_bad(a, keys); if (!is.null(r)) return(r) }
    return(NULL)
  }
  "only numbers, the parameters and the functions listed are allowed"
}
# The quantities of a request, parsed; a problem when one is not acceptable.
read_quantities <- function(v, keys) {
  at <- "options.quantities"
  if (is.null(v)) return(list(values = NULL))
  if (!is.list(v) || length(v) < 1L || length(v) > QUANTITIES_MAX) return(request_problem(at, sprintf("quantities must be 1 to %d objects with a name and a formula", QUANTITIES_MAX)))
  out <- list()
  for (i in seq_along(v)) {
    q <- v[[i]]; ati <- sprintf("%s[%d]", at, i - 1L)
    ok <- is.list(q) && is.character(q$name) && length(q$name) == 1L && !is.na(q$name) && nzchar(trimws(q$name)) && nchar(q$name) <= 60L && is.character(q$formula) && length(q$formula) == 1L && !is.na(q$formula) && nzchar(trimws(q$formula)) && nchar(q$formula) <= 200L
    if (!ok) return(request_problem(ati, "a quantity has a name (1 to 60 characters) and a formula (1 to 200 characters)"))
    e <- tryCatch(parse(text = q$formula, keep.source = FALSE), error = function(err) NULL)
    if (is.null(e) || length(e) != 1L) return(request_problem(ati, "the formula is not one expression R can read"))
    bad <- quantity_bad(e[[1L]], keys)
    if (!is.null(bad)) return(request_problem(ati, bad))
    out[[i]] <- list(name = trimws(q$name), formula = q$formula, expr = e[[1L]])
  }
  list(values = out)
}
# Each quantity at the fitted parameters of f (nl_series's .fit), with its delta-method standard error and interval.
nl_quantities <- function(qs, f, level) {
  lapply(qs, function(q) {
    g <- function(p) {
      v <- tryCatch(eval(q$expr, c(as.list(p), f$fixed)), error = function(e) NA_real_)
      if (is.numeric(v) && length(v) == 1L) as.numeric(v) else NA_real_
    }
    base <- list(name = q$name, formula = q$formula)
    value <- g(f$est)
    if (!is.finite(value)) return(c(base, list(unavailable = "the formula is not a finite number at the estimates")))
    d <- nl_delta(g, f$est, f$vc, f$df, level)
    c(base, list(value = num(value), se = num(d$se), interval = if (is.finite(d$se)) interval(c(d$lo, d$hi)) else interval(NULL, "no standard error"), df = as.integer(f$df)))
  })
}
quantities_text <- function(items, level) {
  f <- function(v) if (is.list(v)) "NA" else format(v, digits = 6)
  vapply(items, function(q) {
    if (!is.null(q$unavailable)) return(sprintf("%s = %s: none, %s", q$name, q$formula, q$unavailable))
    ci <- if (is.list(q$interval[[1]])) "no interval" else sprintf("%s%% CI %s to %s", format(100 * level), f(q$interval[[1]]), f(q$interval[[2]]))
    sprintf("%s = %s: %s (SE %s, %s)", q$name, q$formula, f(q$value), f(q$se), ci)
  }, character(1))
}

# ---- Bootstrap intervals of a nonlinear fit (contract 82; plan item 2.2): pairs resampled, the curve refitted, percentile and BCa intervals of the parameters and the own quantities.
BOOTSTRAP_NL_MAX <- 5000L

# The value of a quantile of the resamples between order statistics, on the normal scale as boot::norm.inter does: position (R + 1) alpha; below the first or from the last order statistic, that one.
boot_norm_inter <- function(t, alpha) {
  t <- sort(t[is.finite(t)]); R <- length(t)
  vapply(alpha, function(a) {
    rk <- (R + 1) * a; k <- trunc(rk)
    if (k < 1) return(t[1L])
    if (k >= R) return(t[R])
    if (k == rk) return(t[k])
    t[k] + (stats::qnorm(a) - stats::qnorm(k / (R + 1))) / (stats::qnorm((k + 1) / (R + 1)) - stats::qnorm(k / (R + 1))) * (t[k + 1] - t[k])
  }, numeric(1))
}

# The percentile and BCa intervals of one statistic: t0 at the data, t over the resamples, jk over the n leave-one-out fits (NULL when one failed).
boot_intervals <- function(t0, t, jk, n, level) {
  t <- t[is.finite(t)]
  alpha <- c((1 - level) / 2, 1 - (1 - level) / 2)
  out <- list(estimate = num(t0), bias = num(mean(t) - t0), se = num(stats::sd(t)), percentile = interval(boot_norm_inter(t, alpha)))
  why <- if (length(t) < 100L) "fewer than 100 resamples gave a value of it"
    else if (is.null(jk) || !all(is.finite(jk))) "a leave-one-out fit did not converge, so the acceleration cannot be worked out"
    else if (!(mean(t < t0) > 0 && mean(t < t0) < 1)) "the estimate is at the edge of the resamples (all of them on one side), so the bias correction is not finite"
    else NULL
  if (is.null(why)) {
    L <- (n - 1) * (mean(jk) - jk)
    den <- 6 * sum(L^2)^1.5
    if (!(den > 0)) why <- "the statistic does not vary over the leave-one-out fits"
    else {
      a <- sum(L^3) / den
      w <- stats::qnorm(mean(t < t0))
      za <- stats::qnorm(alpha)
      adj <- stats::pnorm(w + (w + za) / (1 - a * (w + za)))
      if (!all(is.finite(adj))) why <- "the adjusted percentiles are not finite"
      else return(c(out, list(bca = interval(boot_norm_inter(t, adj)), bcaExtreme = any((length(t) + 1) * adj < 1 | (length(t) + 1) * adj >= length(t)), acceleration = num(a), biasCorrection = num(w))))
    }
  }
  c(out, list(bcaUnavailable = why))
}

# The free parameters of the curve refitted to the points k, or NULL when no fit (weights recomputed for the points).
nl_boot_fit <- function(f, k) {
  d <- data.frame(x = f$x[k], y = f$y[k])
  if (!is.null(f$weighting)) { w <- weights_of(f$weighting, d$x, d$y); if (!is.null(w$error)) return(NULL); d$w <- w$w }
  ft <- tryCatch(suppressWarnings(nl_fit(f$rhs, d, f$start, NULL, f$bounds)), error = function(e) NULL)
  if (is.null(ft) || is.null(ft$fit)) return(NULL)
  e <- stats::coef(ft$fit)
  if (all(is.finite(e))) e else NULL
}
# The parameters, then each own quantity at them.
nl_boot_stats <- function(e, f, qs) {
  c(e, vapply(qs, function(q) {
    v <- tryCatch(eval(q$expr, c(as.list(e), f$fixed)), error = function(err) NA_real_)
    if (is.numeric(v) && length(v) == 1L) as.numeric(v) else NA_real_
  }, numeric(1)))
}

nl_bootstrap <- function(f, qs, level, B) {
  n <- length(f$x)
  kept <- if (exists(".Random.seed", envir = globalenv(), inherits = FALSE)) get(".Random.seed", envir = globalenv()) else NULL
  on.exit(if (is.null(kept)) { if (exists(".Random.seed", envir = globalenv(), inherits = FALSE)) rm(".Random.seed", envir = globalenv()) } else assign(".Random.seed", kept, envir = globalenv()))
  set.seed(BOOTSTRAP_SEED)
  idx <- matrix(sample.int(n, n * B, replace = TRUE), nrow = B, ncol = n)
  t0 <- nl_boot_stats(f$est, f, qs)
  reps <- lapply(seq_len(B), function(i) { e <- nl_boot_fit(f, idx[i, ]); if (is.null(e)) NULL else nl_boot_stats(e, f, qs) })
  ok <- !vapply(reps, is.null, logical(1))
  used <- sum(ok)
  head <- list(resamples = as.integer(B), used = as.integer(used), failed = as.integer(B - used), seed = BOOTSTRAP_SEED)
  if (used < B / 2) return(c(head, list(unavailable = "fewer than half of the resamples gave a fit")))
  tm <- do.call(rbind, reps[ok])
  jack <- lapply(seq_len(n), function(i) { e <- nl_boot_fit(f, seq_len(n)[-i]); if (is.null(e)) NULL else nl_boot_stats(e, f, qs) })
  jm <- if (all(!vapply(jack, is.null, logical(1)))) do.call(rbind, jack) else NULL
  keys <- names(f$est)
  rows <- lapply(seq_along(t0), function(j) {
    isq <- j > length(keys)
    c(list(name = if (isq) qs[[j - length(keys)]]$name else unname(NL_NAMES[keys[[j]]]), kind = if (isq) "quantity" else "parameter"), if (!isq) list(key = keys[[j]]) else list(formula = qs[[j - length(keys)]]$formula),
      boot_intervals(unname(t0[[j]]), tm[, j], if (is.null(jm)) NULL else jm[, j], n, level))
  })
  c(head, list(jackknife = !is.null(jm), rows = rows))
}
boot_text <- function(b, level) {
  if (!is.null(b$unavailable)) return(sprintf("Bootstrap: none, %s (%d of %d resamples gave a fit)", b$unavailable, b$used, b$resamples))
  f <- function(v) if (is.list(v)) "NA" else format(v, digits = 6)
  iv <- function(x) if (is.list(x[[1]])) "none" else sprintf("%s to %s", f(x[[1]]), f(x[[2]]))
  c(sprintf("Bootstrap: %d resamples of the points, %d gave a fit; %s%% intervals", b$resamples, b$used, format(100 * level)),
    vapply(b$rows, function(r) sprintf("%s: estimate %s, bias %s, SE %s; percentile %s; BCa %s", r$name, f(r$estimate), f(r$bias), f(r$se), iv(r$percentile), if (!is.null(r$bca)) iv(r$bca) else paste0("none (", r$bcaUnavailable, ")")), character(1)))
}

# The unknowns of a request: NULL values when absent, or the numbers, or a problem.
read_unknowns <- function(v) {
  if (is.null(v)) return(list(values = NULL))
  u <- as_values(v)
  if (is.null(u) || length(u) < 1L || length(u) > UNKNOWNS_MAX) return(request_problem("options.unknowns", sprintf("unknowns must be 1 to %d finite numbers", UNKNOWNS_MAX)))
  list(values = u)
}

# Attaches the unknowns of the request (options.unknowns) to a fitted result g: `unknowns` and its lines in the printed output.
with_unknowns <- function(g, u, level, xscale) {
  g$unknowns <- c(u, if (is.null(u$unavailable)) list(xScale = xscale))
  g$output <- paste(g$output, paste(unknowns_text(u, level), collapse = "\n"), sep = "\n\n")
  g
}

# ---- Robust regression (contract 53; plan item 5.1): the straight line by M-estimation with MASS::rlm, beside the least-squares fit.
has_mass <- requireNamespace("MASS", quietly = TRUE)
ROBUST_PSI <- c("huber", "bisquare")
ROBUST_DOWNWEIGHTED <- 0.5

lm_robust <- function(x, y, origin, level, psi) {
  if (!has_mass) return(list(unavailable = "the MASS package is not installed on the server"))
  data <- data.frame(x = x, y = y)
  fun <- if (psi == "huber") MASS::psi.huber else MASS::psi.bisquare
  fit <- catching(if (origin) MASS::rlm(y ~ 0 + x, data = data, psi = fun, maxit = 100L) else MASS::rlm(y ~ x, data = data, psi = fun, maxit = 100L))
  if (is.null(fit$value)) return(list(unavailable = fit$error))
  m <- fit$value
  s <- summary(m)
  co <- s$coefficients
  df <- as.numeric(s$df[2L])
  if (!is.finite(df) || df < 1) return(list(unavailable = "the line has no residual degrees of freedom"))
  tq <- stats::qt(1 - (1 - level) / 2, df)
  names_ <- if (origin) "Slope" else c("Intercept", "Slope")
  coefficients <- lapply(seq_len(nrow(co)), function(i) {
    est <- co[i, 1L]; se <- co[i, 2L]; tv <- co[i, 3L]
    list(name = names_[[i]], estimate = num(est), se = num(se), statistic = num(tv), p = num(2 * stats::pt(-abs(tv), df)),
         interval = if (is.finite(se)) interval(est + c(-1, 1) * tq * se) else interval(NULL, "no standard error"))
  })
  w <- as.numeric(m$w); fitted_ <- as.numeric(stats::fitted(m)); res <- as.numeric(stats::resid(m))
  points <- lapply(seq_along(x), function(i) list(x = num(x[[i]]), y = num(y[[i]]), fitted = num(fitted_[[i]]), residual = num(res[[i]]), weight = num(w[[i]]), downweighted = w[[i]] < ROBUST_DOWNWEIGHTED))
  list(psi = psi, tuning = if (psi == "huber") 1.345 else 4.685, coefficients = coefficients, scale = num(m$s), df = as.integer(df), converged = isTRUE(m$converged),
       downweighted = sum(w < ROBUST_DOWNWEIGHTED), points = points, warnings = fit$warnings,
       output = paste(utils::capture.output(print(s)), collapse = "\n"))
}

robust_refused <- function(why) list(unavailable = why)

# ---- Quantile regression (contract 54; plan item 5.2): the straight line at chosen quantiles with quantreg::rq, beside the least-squares fit.
has_quantreg <- requireNamespace("quantreg", quietly = TRUE)
QUANTILES_MAX <- 9L

# Estimates and rank-inversion intervals (+-1.797693e+308 marks an unbounded end) are read from summary.rq; the warnings it raises are kept, not printed.
rq_summary <- function(m, ...) {
  w <- character()
  s <- withCallingHandlers(tryCatch(summary(m, ...), error = function(e) list(error = conditionMessage(e))), warning = function(e) { w <<- c(w, conditionMessage(e)); invokeRestart("muffleWarning") })
  list(s = s, warnings = w)
}

lm_quantile <- function(x, y, origin, level, taus) {
  if (!has_quantreg) return(list(unavailable = "the quantreg package is not installed on the server"))
  data <- data.frame(x = x, y = y)
  n <- length(x)
  names_ <- if (origin) "Slope" else c("Intercept", "Slope")
  rows <- lapply(taus, function(tau) {
    fit <- catching(if (origin) quantreg::rq(y ~ 0 + x, tau = tau, data = data) else quantreg::rq(y ~ x, tau = tau, data = data))
    if (is.null(fit$value)) return(list(tau = tau, unavailable = fit$error))
    m <- fit$value
    est <- as.numeric(stats::coef(m))
    nid <- rq_summary(m, se = "nid")
    se_tab <- if (is.null(nid$s$error)) matrix(nid$s$coefficients, nrow = length(est)) else NULL   # a line through the origin has one row, which R drops to a vector
    ranked <- if (n <= 1000L) rq_summary(m, se = "rank", alpha = 1 - level) else NULL
    rk <- if (!is.null(ranked) && is.null(ranked$s$error) && length(ranked$s$coefficients) == 3L * length(est)) matrix(ranked$s$coefficients, nrow = length(est)) else NULL   # the rank intervals need an intercept: a line through the origin has none
    df <- as.numeric(n - length(est))
    tq <- stats::qt(1 - (1 - level) / 2, df)
    big <- function(v) if (!is.finite(v) || abs(v) > 1e300) sign(v) * Inf else v
    coefficients <- lapply(seq_along(est), function(i) {
      se <- if (!is.null(se_tab) && is.finite(se_tab[i, 2L])) se_tab[i, 2L] else NA_real_
      tv <- if (is.finite(se) && se > 0) est[[i]] / se else NA_real_
      ci <- if (!is.null(rk)) c(big(rk[i, 2L]), big(rk[i, 3L])) else if (is.finite(se)) est[[i]] + c(-1, 1) * tq * se else NULL
      list(name = names_[[i]], estimate = num(est[[i]]), se = num(se), statistic = num(tv), p = num(if (is.finite(tv)) 2 * stats::pt(-abs(tv), df) else NA_real_),
           interval = if (is.null(ci)) interval(NULL, "no interval") else interval(ci))
    })
    list(tau = tau, coefficients = coefficients, objective = num(as.numeric(m$rho)), intervalMethod = if (!is.null(rk)) "rank" else "nid",
         warnings = unique(c(fit$warnings, nid$warnings, if (!is.null(ranked)) ranked$warnings)))
  })
  list(rows = rows, df = as.integer(n - length(names_)), points = list(x = lapply(unname(x), num), y = lapply(unname(y), num)))
}

# ---- Smooth trend with a band (contract 55; plan item 5.3): mgcv::gam(y ~ s(x)) with the smoothing chosen by REML, beside the least-squares fit.
has_mgcv <- requireNamespace("mgcv", quietly = TRUE)
SMOOTH_K <- 10L

# The smooth trend by loess (contract 70): a local quadratic fit with the span given, the band fit +- t SE with t on the look-up df of predict.loess.
lm_loess <- function(x, y, level, span) {
  data <- data.frame(x = x, y = y)
  fit <- catching(stats::loess(y ~ x, data = data, span = span, degree = 2, family = "gaussian"))
  if (is.null(fit$value)) return(list(unavailable = fit$error))
  m <- fit$value
  grid <- seq(min(x), max(x), length.out = LM_GRID)
  p <- catching(stats::predict(m, data.frame(x = grid), se = TRUE))
  if (is.null(p$value) || !all(is.finite(p$value$fit))) return(list(unavailable = if (is.null(p$error)) "loess could not be evaluated over the range of x" else p$error))
  df <- as.numeric(p$value$df)
  tq <- stats::qt(1 - (1 - level) / 2, df)
  fit_v <- as.numeric(p$value$fit); se_v <- as.numeric(p$value$se.fit)
  rss <- sum(stats::resid(m)^2)
  column <- function(v) lapply(unname(v), num)
  list(method = "loess", span = span, edf = num(m$trace.hat), enp = num(m$enp), sigma = num(m$s), df = num(df), rSquared = num(1 - rss / sum((y - mean(y))^2)), converged = TRUE,
       curve = list(x = column(grid), fit = column(fit_v), confLower = column(fit_v - tq * se_v), confUpper = column(fit_v + tq * se_v)),
       points = list(x = column(x), y = column(y)), warnings = fit$warnings,
       output = paste(utils::capture.output(print(summary(m))), collapse = "\n"))
}

lm_smooth <- function(x, y, level, method = "gam", k_wanted = SMOOTH_K, span = 0.75) {
  if (identical(method, "loess")) {
    if (length(unique(x)) < 4L) return(list(unavailable = "a smooth trend needs at least 4 different x values"))
    return(lm_loess(x, y, level, span))
  }
  if (!has_mgcv) return(list(unavailable = "the mgcv package is not installed on the server"))
  distinct <- length(unique(x))
  if (distinct < 4L) return(list(unavailable = "a smooth trend needs at least 4 different x values"))
  k <- min(k_wanted, distinct)
  data <- data.frame(x = x, y = y)
  fit <- catching(mgcv::gam(y ~ s(x, k = k), data = data, method = "REML"))
  if (is.null(fit$value)) return(list(unavailable = fit$error))
  m <- fit$value
  s <- summary(m)
  tab <- s$s.table
  grid <- seq(min(x), max(x), length.out = LM_GRID)
  p <- stats::predict(m, data.frame(x = grid), se.fit = TRUE)
  df <- as.numeric(m$df.residual)
  tq <- stats::qt(1 - (1 - level) / 2, df)
  fit_v <- as.numeric(p$fit); se_v <- as.numeric(p$se.fit)
  column <- function(v) lapply(unname(v), num)
  # The approximate F test of the smooth against a straight line (contract 70): anova.gam of gam(y ~ x) against the smooth.
  lin <- catching(stats::anova(mgcv::gam(y ~ x, data = data, method = "REML"), m, test = "F"))
  line_test <- if (tab[1L, "edf"] < 1.05) list(unavailable = "the smooth is already a straight line (effective degrees of freedom about 1), so there is no bend to test") else if (is.null(lin$value) || nrow(lin$value) < 2L) NULL else {
    a <- lin$value
    list(statistic = num(a[2L, "F"]), df1 = num(a[2L, "Df"]), df2 = num(a[2L, "Resid. Df"]), p = num(a[2L, "Pr(>F)"]), sumSqLine = num(a[1L, "Resid. Dev"]), sumSqSmooth = num(a[2L, "Resid. Dev"]))
  }
  limited <- tab[1L, "edf"] > 0.9 * (k - 1L)
  warnings <- c(fit$warnings, if (k < k_wanted) sprintf("k was cut from %d to %d, the number of different x", k_wanted, k), if (limited) sprintf("the effective degrees of freedom (%s) are close to the most the basis allows (%d): a larger k may be needed", format(tab[1L, "edf"], digits = 3), k - 1L))
  c(list(method = "gam", kLimited = limited, k = as.integer(k), edf = num(tab[1L, "edf"]), refDf = num(tab[1L, "Ref.df"]), statistic = num(tab[1L, "F"]), p = num(tab[1L, "p-value"]),
       rSquaredAdjusted = num(s$r.sq), devianceExplained = num(s$dev.expl), sigma = num(sqrt(s$scale)), df = as.integer(round(df)), converged = isTRUE(m$converged),
       curve = list(x = column(grid), fit = column(fit_v), confLower = column(fit_v - tq * se_v), confUpper = column(fit_v + tq * se_v)),
       points = list(x = column(x), y = column(y)), warnings = warnings,
       output = paste(utils::capture.output(print(s)), collapse = "\n")),
    if (!is.null(line_test)) list(linearTest = line_test))
}

# ---- Segmented regression (contract 56; plan item 5.4): two lines joined at a breakpoint, by profiling the breakpoint and refitting with nls; base R only.
lm_segmented <- function(x, y, level) {
  n <- length(x)
  u <- sort(unique(x)); m <- length(u)
  if (n < 6L || m < 4L) return(list(unavailable = "a segmented regression needs at least 6 points and 4 different x values"))
  data <- data.frame(x = x, y = y)
  sse_at <- function(psi) { fit <- stats::lm.fit(cbind(1, x, pmax(0, x - psi)), y); sum(fit$residuals^2) }
  lo <- u[2L]; hi <- u[m - 1L]
  grid <- sort(unique(c(seq(lo, hi, length.out = 401L), u[u >= lo & u <= hi])))
  sse <- vapply(grid, sse_at, numeric(1))
  i <- which.min(sse)
  op <- stats::optimize(sse_at, c(grid[max(1L, i - 1L)], grid[min(length(grid), i + 1L)]))
  psi <- if (op$objective <= sse[[i]]) op$minimum else grid[[i]]
  smin <- sse_at(psi)
  df <- n - 4L
  if (!is.finite(smin) || smin <= 0) return(list(unavailable = "the points lie exactly on two lines, so there is no scatter to measure the breakpoint against"))
  design <- cbind(1, x, pmax(0, x - psi))
  lmfit <- stats::lm.fit(design, y)
  est <- as.numeric(lmfit$coefficients)
  vc <- NULL; se_psi <- NA_real_; seMethod <- "conditional"
  nl <- catching(stats::nls(y ~ b0 + b1 * x + b2 * pmax(0, x - psi), data = data, start = list(b0 = est[[1L]], b1 = est[[2L]], b2 = est[[3L]], psi = psi),
                            control = stats::nls.control(maxiter = 100L, warnOnly = FALSE)))
  if (!is.null(nl$value)) {
    cn <- stats::coef(nl$value)
    if (is.finite(cn[["psi"]]) && cn[["psi"]] >= lo && cn[["psi"]] <= hi && sum(stats::resid(nl$value)^2) <= smin * (1 + 1e-6)) {
      est <- as.numeric(cn[c("b0", "b1", "b2")]); psi <- cn[["psi"]]; smin <- sum(stats::resid(nl$value)^2)
      vc <- stats::vcov(nl$value); se_psi <- sqrt(vc["psi", "psi"]); seMethod <- "nls"
    }
  }
  if (is.null(vc)) {
    s2 <- smin / df
    v3 <- tryCatch(s2 * solve(crossprod(design)), error = function(e) NULL)
    if (is.null(v3)) return(list(unavailable = "the design of the two lines is singular"))
    vc <- matrix(0, 4L, 4L, dimnames = list(c("b0", "b1", "b2", "psi"), c("b0", "b1", "b2", "psi"))); vc[1:3, 1:3] <- v3
  }
  tq <- stats::qt(1 - (1 - level) / 2, df)
  cof <- function(name, value, v) {
    se <- if (is.finite(v) && v >= 0) sqrt(v) else NA_real_
    tv <- if (is.finite(se) && se > 0) value / se else NA_real_
    list(name = name, estimate = num(value), se = num(se), statistic = num(tv), p = num(if (is.finite(tv)) 2 * stats::pt(-abs(tv), df) else NA_real_),
         interval = if (is.finite(se)) interval(value + c(-1, 1) * tq * se) else interval(NULL, "no standard error"))
  }
  after_var <- vc["b1", "b1"] + vc["b2", "b2"] + 2 * vc["b1", "b2"]
  coefficients <- list(cof("Intercept", est[[1L]], vc["b0", "b0"]), cof("Slope before", est[[2L]], vc["b1", "b1"]), cof("Slope change", est[[3L]], vc["b2", "b2"]), cof("Slope after", est[[2L]] + est[[3L]], after_var))
  # The profile interval of the breakpoint.
  cut <- smin * (1 + stats::qf(level, 1, df) / df)
  inside <- sse <= cut
  a <- b <- which.min(abs(grid - psi))
  while (a > 1L && inside[[a - 1L]]) a <- a - 1L
  while (b < length(grid) && inside[[b + 1L]]) b <- b + 1L
  cross <- function(g1, s1, g2, s2) if (s2 == s1) g1 else g1 + (cut - s1) * (g2 - g1) / (s2 - s1)
  lower_edge <- a == 1L; upper_edge <- b == length(grid)
  ci_lo <- if (lower_edge) grid[[1L]] else cross(grid[[a - 1L]], sse[[a - 1L]], grid[[a]], sse[[a]])
  ci_hi <- if (upper_edge) grid[[length(grid)]] else cross(grid[[b + 1L]], sse[[b + 1L]], grid[[b]], sse[[b]])
  ci_lo <- min(ci_lo, psi); ci_hi <- max(ci_hi, psi)
  # One straight line against the segmented fit.
  ssl <- sum(stats::resid(stats::lm(y ~ x))^2)
  fstat <- ((ssl - smin) / 2) / (smin / df)
  sst <- sum((y - mean(y))^2)
  gx <- seq(min(x), max(x), length.out = LM_GRID)
  gfit <- est[[1L]] + est[[2L]] * gx + est[[3L]] * pmax(0, gx - psi)
  column <- function(v) lapply(unname(v), num)
  text <- c(sprintf("Segmented regression: y = %s + %s x + %s max(0, x - psi), psi = %s (%s)", format(est[[1L]], digits = 6), format(est[[2L]], digits = 6), format(est[[3L]], digits = 6), format(psi, digits = 6), seMethod),
            sprintf("Breakpoint %s, SE %s, %s%% profile interval %s to %s%s", format(psi, digits = 6), format(se_psi, digits = 6), format(100 * level), format(ci_lo, digits = 6), format(ci_hi, digits = 6),
                    if (lower_edge || upper_edge) " (reaches the edge of the allowed range)" else ""),
            sprintf("Slope before %s, after %s; sigma %s on %d df; R squared %s", format(est[[2L]], digits = 6), format(est[[2L]] + est[[3L]], digits = 6), format(sqrt(smin / df), digits = 6), df, format(1 - smin / sst, digits = 6)),
            sprintf("One straight line against two: F = %s on 2 and %d df, P = %s (approximate)", format(fstat, digits = 6), df, format(stats::pf(fstat, 2, df, lower.tail = FALSE), digits = 6)))
  list(breakpoint = list(estimate = num(psi), se = num(se_psi), interval = interval(c(ci_lo, ci_hi)), intervalMethod = "profile", lowerAtEdge = lower_edge, upperAtEdge = upper_edge, seMethod = seMethod),
       coefficients = coefficients, df = as.integer(df), sumSq = num(smin), sigma = num(sqrt(smin / df)), rSquared = num(1 - smin / sst),
       comparison = list(sumSqLine = num(ssl), statistic = num(fstat), df1 = 2L, df2 = as.integer(df), p = num(stats::pf(fstat, 2, df, lower.tail = FALSE))),
       curve = list(x = column(gx), fit = column(gfit)), points = list(x = column(x), y = column(y)),
       warnings = nl$warnings, output = paste(text, collapse = "\n"))
}

# The segmented regression with a given breakpoint, a jump, or both (contract 71).
lm_segmented_variant <- function(x, y, level, at = NULL, jump = FALSE) {
  n <- length(x)
  u <- sort(unique(x)); m <- length(u)
  free <- is.null(at)
  ncol_ <- if (jump) 4L else 3L
  df <- n - ncol_ - if (free) 1L else 0L
  need_x <- if (free && jump) 5L else 4L
  if (m < need_x || df < 1L) return(list(unavailable = sprintf("a segmented regression %s needs at least %d different x values and more points than parameters", if (jump) "with a jump" else "with a given breakpoint", need_x)))
  design_at <- function(psi) cbind(1, x, pmax(0, x - psi), if (jump) as.numeric(x > psi))
  sse_at <- function(psi) { fit <- stats::lm.fit(design_at(psi), y); sum(fit$residuals^2) }
  grid <- NULL; sse <- NULL
  if (free) {
    lo <- u[2L]; hi <- u[m - 1L]
    grid <- sort(unique(c(seq(lo, hi, length.out = 401L), u[u >= lo & u <= hi])))
    if (jump) grid <- grid[grid < hi]
    sse <- vapply(grid, sse_at, numeric(1))
    if (!any(is.finite(sse))) return(list(unavailable = "no breakpoint could be fitted"))
    psi <- grid[[which.min(sse)]]
  } else {
    if (!(is.numeric(at) && is.finite(at) && at > min(x) && at < max(x))) return(list(unavailable = "the given breakpoint is not inside the range of x"))
    if (length(unique(x[x <= at])) < 2L || length(unique(x[x > at])) < 2L) return(list(unavailable = "the given breakpoint leaves fewer than 2 different x values on one side"))
    psi <- at
  }
  design <- design_at(psi)
  lmfit <- stats::lm.fit(design, y)
  if (lmfit$rank < ncol_) return(list(unavailable = "the design of the lines is singular at the breakpoint"))
  smin <- sum(lmfit$residuals^2)
  if (!is.finite(smin) || smin <= 0) return(list(unavailable = "the points lie exactly on the lines, so there is no scatter to measure against"))
  est <- as.numeric(lmfit$coefficients)
  v <- tryCatch(smin / df * solve(crossprod(design)), error = function(e) NULL)
  if (is.null(v)) return(list(unavailable = "the design of the lines is singular"))
  tq <- stats::qt(1 - (1 - level) / 2, df)
  cof <- function(name, value, variance) {
    se <- if (is.finite(variance) && variance >= 0) sqrt(variance) else NA_real_
    tv <- if (is.finite(se) && se > 0) value / se else NA_real_
    list(name = name, estimate = num(value), se = num(se), statistic = num(tv), p = num(if (is.finite(tv)) 2 * stats::pt(-abs(tv), df) else NA_real_),
         interval = if (is.finite(se)) interval(value + c(-1, 1) * tq * se) else interval(NULL, "no standard error"))
  }
  after_var <- v[2L, 2L] + v[3L, 3L] + 2 * v[2L, 3L]
  coefficients <- c(list(cof("Intercept", est[[1L]], v[1L, 1L]), cof("Slope before", est[[2L]], v[2L, 2L]), cof("Slope change", est[[3L]], v[3L, 3L]), cof("Slope after", est[[2L]] + est[[3L]], after_var)),
                    if (jump) list(cof("Jump", est[[4L]], v[4L, 4L])))
  lower_edge <- FALSE; upper_edge <- FALSE; ci_lo <- NA_real_; ci_hi <- NA_real_
  if (free) {
    cut <- smin * (1 + stats::qf(level, 1, df) / df)
    inside <- is.finite(sse) & sse <= cut
    a <- b <- which.min(abs(grid - psi))
    while (a > 1L && inside[[a - 1L]]) a <- a - 1L
    while (b < length(grid) && inside[[b + 1L]]) b <- b + 1L
    cross <- function(g1, s1, g2, s2) if (s2 == s1) g1 else g1 + (cut - s1) * (g2 - g1) / (s2 - s1)
    lower_edge <- a == 1L; upper_edge <- b == length(grid)
    ci_lo <- if (lower_edge) grid[[1L]] else cross(grid[[a - 1L]], sse[[a - 1L]], grid[[a]], sse[[a]])
    ci_hi <- if (upper_edge) grid[[length(grid)]] else cross(grid[[b + 1L]], sse[[b + 1L]], grid[[b]], sse[[b]])
    ci_lo <- min(ci_lo, psi); ci_hi <- max(ci_hi, psi)
  }
  warns <- character()
  if (free && jump) {
    # With a jump the fit is the same for every breakpoint between two neighbouring x values: the search finds a plateau, not a point.
    tol <- 1e-9 * max(smin, 1e-300)
    a <- b <- which.min(sse)
    while (a > 1L && abs(sse[[a - 1L]] - smin) <= tol) a <- a - 1L
    while (b < length(grid) && abs(sse[[b + 1L]] - smin) <= tol) b <- b + 1L
    warns <- sprintf("With a jump the breakpoint is only located between two neighbouring x values: every breakpoint from %s to %s fits equally well, and the one shown is the first of them", format(max(u[u <= grid[[a]]]), digits = 6), format(min(u[u > grid[[b]]]), digits = 6))
  }
  ssl <- sum(stats::resid(stats::lm(y ~ x))^2)
  df1 <- ncol_ + (if (free) 1L else 0L) - 2L
  fstat <- ((ssl - smin) / df1) / (smin / df)
  sst <- sum((y - mean(y))^2)
  gx <- seq(min(x), max(x), length.out = LM_GRID)
  gfit <- est[[1L]] + est[[2L]] * gx + est[[3L]] * pmax(0, gx - psi) + if (jump) est[[4L]] * as.numeric(gx > psi) else 0
  column <- function(w) lapply(unname(w), num)
  fp <- stats::pf(fstat, df1, df, lower.tail = FALSE)
  text <- c(sprintf("Segmented regression%s: y = %s + %s x + %s max(0, x - psi)%s, psi = %s (%s)", if (jump) " with a jump" else "", format(est[[1L]], digits = 6), format(est[[2L]], digits = 6), format(est[[3L]], digits = 6),
                    if (jump) sprintf(" + %s [x > psi]", format(est[[4L]], digits = 6)) else "", format(psi, digits = 6), if (free) "searched" else "given"),
            if (free) sprintf("Breakpoint %s, %s%% profile interval %s to %s%s (the standard errors below are conditional on it)", format(psi, digits = 6), format(100 * level), format(ci_lo, digits = 6), format(ci_hi, digits = 6),
                              if (lower_edge || upper_edge) " (reaches the edge of the allowed range)" else "") else sprintf("Breakpoint %s, given", format(psi, digits = 6)),
            sprintf("Slope before %s, after %s%s; sigma %s on %d df; R squared %s", format(est[[2L]], digits = 6), format(est[[2L]] + est[[3L]], digits = 6), if (jump) sprintf("; jump %s", format(est[[4L]], digits = 6)) else "",
                    format(sqrt(smin / df), digits = 6), df, format(1 - smin / sst, digits = 6)),
            sprintf("One straight line against the segmented fit: F = %s on %d and %d df, P = %s%s", format(fstat, digits = 6), df1, df, format(fp, digits = 6), if (free) " (approximate)" else ""))
  list(breakpoint = c(list(estimate = num(psi), se = num(NA_real_, if (free) "the breakpoint was searched: its standard error is not available" else "the breakpoint was given"),
                           interval = if (free) interval(c(ci_lo, ci_hi)) else interval(NULL, "the breakpoint was given"), intervalMethod = if (free) "profile" else "given", lowerAtEdge = lower_edge, upperAtEdge = upper_edge, seMethod = "conditional"),
                      if (!free) list(fixed = TRUE)),
       coefficients = coefficients, df = as.integer(df), sumSq = num(smin), sigma = num(sqrt(smin / df)), rSquared = num(1 - smin / sst), jump = jump,
       comparison = list(sumSqLine = num(ssl), statistic = num(fstat), df1 = as.integer(df1), df2 = as.integer(df), p = num(fp)),
       curve = list(x = column(gx), fit = column(gfit)), points = list(x = column(x), y = column(y)),
       warnings = as.list(warns), output = paste(text, collapse = "\n"))
}

# The comparison of the lines of several series (contract 80, plan item 3.2): F tests of equal slopes, of equal heights given a common slope and of coincident lines, the common slope and the vertical gaps.
lm_compare_lines <- function(ids, pairs, results, level) {
  done <- which(vapply(results, function(g) is.null(g$unavailable), logical(1)))
  if (length(done) < 2L) return(list(unavailable = "comparing lines needs 2 or more series with a fit"))
  d <- do.call(rbind, lapply(done, function(i) data.frame(x = pairs[[ids[i]]]$x, y = pairs[[ids[i]]]$y, g = factor(ids[i], levels = ids[done]))))
  k <- length(done); N <- nrow(d)
  if (N - 2L * k < 1L) return(list(unavailable = sprintf("%d points in %d series leave no degree of freedom for the test of the slopes (at least %d are needed)", N, k, 2L * k + 1L)))
  sep <- stats::lm(y ~ x * g, d); par <- stats::lm(y ~ x + g, d); one <- stats::lm(y ~ x, d)
  if (anyNA(stats::coef(sep))) return(list(unavailable = "a series has no spread in X, or the series cannot be told apart, so the lines cannot be compared"))
  ftest <- function(small, big) {
    a <- stats::anova(small, big)
    f <- a$F[2L]
    if (!is.finite(f)) return(list(unavailable = "the larger model fits exactly, so the F test has no denominator"))
    list(statistic = num(f), df1 = as.integer(a$Df[2L]), df2 = as.integer(a$Res.Df[2L]), p = num(a$`Pr(>F)`[2L]))
  }
  sp <- summary(par)$coefficients
  tc <- stats::qt(1 - (1 - level) / 2, par$df.residual)
  row <- function(nm) list(estimate = num(sp[nm, 1L]), se = num(sp[nm, 2L]), statistic = num(sp[nm, 3L]), p = num(sp[nm, 4L]), interval = interval(sp[nm, 1L] + c(-1, 1) * tc * sp[nm, 2L]))
  gaps <- lapply(seq_len(k)[-1L], function(j) c(list(series = ids[done][j]), row(paste0("g", levels(d$g)[j]))))
  slopes <- ftest(par, sep); heights <- ftest(one, par); coincident <- ftest(one, sep)
  list(series = as.list(ids[done]), reference = ids[done][1L], n = N, groups = k, slopes = slopes, heights = heights, coincident = coincident,
       commonSlope = c(row("x"), list(df = as.integer(par$df.residual))), gaps = gaps,
       output = paste(c("Equal slopes (parallel lines against separate lines):", utils::capture.output(print(stats::anova(par, sep))), "", "Equal heights given a common slope (one line against parallel lines):", utils::capture.output(print(stats::anova(one, par))),
                        "", "Coincident lines (one line against separate lines):", utils::capture.output(print(stats::anova(one, sep))), "", "Parallel lines, y ~ x + series:", utils::capture.output(print(summary(par)$coefficients))), collapse = "\n"))
}

run_lm <- function(r, started) {
  found <- rout_pairs(r, function(id, x, y) rout_line(x, y, r$origin, r$degree, r$rout / 100))
  for (id in names(found)) r$pairs[[id]] <- found[[id]]$pair
  if (isTRUE(r$irls)) {
    results <- lapply(r$ids, function(id) irls_line(id, r$pairs[[id]]$x, r$pairs[[id]]$y, r))
    return(reply(status_of(vapply(results, function(g) is.null(g$unavailable), logical(1))), "lm",
                 c(list(level = r$level, irls = TRUE, irlsMax = r$irls_max), if (r$origin) list(origin = TRUE), if (r$degree > 1L) list(degree = r$degree)), results, started))
  }
  results <- lapply(r$ids, function(id) {
    p <- r$pairs[[id]]
    # A series that stops R with an error (values near the largest a double holds) says so; the others go on.
    run <- catching(lm_series(id, p$x, p$y, r$level, r$origin, r$degree, r$power, weighting = r$weighting))
    g <- run$value %||% list(id = id, n = length(p$x), unavailable = run$error, unavailableCode = "error")
    if (!is.null(r$unknowns) && is.null(g$unavailable)) {
      why <- if (r$degree > 1L) "a polynomial is not monotone, so a Y may give more than one X" else if (r$power != 1) "the line is fitted to a power of Y" else if (!is.null(r$weighting)) "a weighted fit has no prediction variance at an unmeasured X"
      g <- with_unknowns(g, if (is.null(why)) lm_unknowns(p$x, p$y, r$origin, r$level, r$unknowns) else unknowns_refused(why), r$level, "conc")
    }
    if (!is.null(r$robust) && is.null(g$unavailable)) {
      why <- if (r$degree > 1L) "a polynomial is not offered with a robust fit" else if (r$power != 1) "the line is fitted to a power of Y" else if (!is.null(r$weighting)) "a weighted fit is not offered with a robust fit" else NULL
      g$robust <- if (is.null(why)) lm_robust(p$x, p$y, r$origin, r$level, r$robust) else robust_refused(why)
      if (is.null(g$robust$unavailable)) g$output <- paste(g$output, sprintf("Robust fit (MASS::rlm, psi %s):\n%s", r$robust, g$robust$output), sep = "\n\n")
    }
    if (isTRUE(r$segmented) && is.null(g$unavailable)) {
      g$segmented <- if (!is.null(r$weighting)) list(unavailable = "a weighted fit is not offered with a segmented regression") else if (!is.null(r$segmented_at) || isTRUE(r$segmented_jump)) lm_segmented_variant(p$x, p$y, r$level, r$segmented_at, isTRUE(r$segmented_jump)) else lm_segmented(p$x, p$y, r$level)
      if (is.null(g$segmented$unavailable)) g$output <- paste(g$output, g$segmented$output, sep = "\n\n")
    }
    if (isTRUE(r$smooth) && is.null(g$unavailable)) {
      g$smooth <- if (!is.null(r$weighting)) list(unavailable = "a weighted fit is not offered with a smooth trend") else lm_smooth(p$x, p$y, r$level, r$smooth_method, r$smooth_k, r$smooth_span)
      if (is.null(g$smooth$unavailable)) g$output <- paste(g$output, if (identical(g$smooth$method, "loess")) sprintf("Smooth trend (stats::loess, local quadratic, span %s):\n%s", format(g$smooth$span), g$smooth$output) else sprintf("Smooth trend (mgcv::gam, y ~ s(x, k = %d), REML):\n%s", g$smooth$k, g$smooth$output), sep = "\n\n")
    }
    if (!is.null(r$quantiles) && is.null(g$unavailable)) {
      why <- if (r$degree > 1L) "a polynomial is not offered with a quantile regression" else if (r$power != 1) "the line is fitted to a power of Y" else if (!is.null(r$weighting)) "a weighted fit is not offered with a quantile regression" else NULL
      g$quantile <- if (is.null(why)) lm_quantile(p$x, p$y, r$origin, r$level, r$quantiles) else list(unavailable = why)
    }
    if (!is.null(r$compare) && is.null(g$unavailable)) g <- with_comparison(g, lm_compared(g, p$x, p$y, r))
    if (!is.null(found)) g <- with_rout(g, found[[id]])
    g
  })
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  lc <- if (isTRUE(r$compare_lines)) { why <- if (r$origin) "a line through the origin" else if (r$degree > 1L) "a polynomial" else if (r$power != 1) "a power of Y" else if (!is.null(r$weighting)) "weights" else NULL; if (is.null(why)) lm_compare_lines(r$ids, r$pairs, results, r$level) else list(unavailable = sprintf("comparing lines is offered for a straight line with an intercept, Y as it is and no weights, not for %s", why)) } else NULL
  out <- reply(status_of(done), "lm",
        c(list(level = r$level), if (r$origin) list(origin = TRUE), if (r$degree > 1L) list(degree = r$degree), if (r$power != 1) list(power = r$power), if (!is.null(r$weighting)) list(weighting = r$weighting), if (!is.null(r$rout)) list(rout = r$rout),
          if (!is.null(r$compare)) list(compareWith = list(origin = r$compare$origin, degree = r$compare$degree)), if (!is.null(r$unknowns)) list(unknowns = as.list(r$unknowns)), if (!is.null(r$robust)) list(robust = r$robust), if (!is.null(r$quantiles)) list(quantiles = as.list(r$quantiles)), if (isTRUE(r$smooth)) c(list(smooth = TRUE), if (r$smooth_method != "gam") list(smoothMethod = r$smooth_method), if (r$smooth_k != SMOOTH_K) list(smoothK = r$smooth_k), if (r$smooth_method == "loess") list(smoothSpan = r$smooth_span)), if (isTRUE(r$segmented)) c(list(segmented = TRUE), if (!is.null(r$segmented_at)) list(segmentedAt = r$segmented_at), if (isTRUE(r$segmented_jump)) list(segmentedJump = TRUE)), if (isTRUE(r$compare_lines)) list(compareLines = TRUE)),
        results, started)
  if (!is.null(lc)) out$lineComparison <- lc
  out
}

# ---- Nonlinear regression (stats::nls) of each Y series of an XY table on its X: dose-response curves (four parameters, or three with the Hill slope fixed at 1 or -1), the hyperbola (one-site binding,
# Michaelis-Menten) and the exponential decay and growth. Each series is fitted on its own, with its coefficients (asymptotic standard errors, t tests, intervals), the quantities derived from them
# (EC50 from LogEC50, the span, the ECx asked for, the half-life or doubling time; their intervals from the delta method or by transforming the interval of a coefficient), R squared (1 - SSres / SStot),
# the residual standard error, and the curve on a grid of x with its confidence and prediction limits (the delta method). With two or more series each parameter is tested for being the same in all (and
# all of them together), by the extra sum-of-squares F test of a fit that shares it against the separate fits.
NL_PARAMS <- list(
  dr4 = c("bottom", "top", "ec50", "hill"), dr3 = c("bottom", "top", "ec50"), dr5 = c("bottom", "top", "ec50", "hill", "sym"),
  hyperbola = c("bmax", "kd"), expDecay = c("y0", "plateau", "k"), expGrowth = c("y0", "k"),
  logistic = c("asym", "xmid", "scal"), gompertz = c("asym", "k", "xi"), gaussian = c("amp", "mu", "sdev"), substrate = c("vmax", "km", "ki"), weibull = c("asym", "drop", "lrc", "pwr"),
  twoPhase = c("plateau", "afast", "aslow", "kslow", "dk"), twoSite = c("bmax1", "kd1", "bmax2", "dkd")
)
NL_NAMES <- c(bottom = "Bottom", top = "Top", ec50 = "EC50", logec50 = "LogEC50", hill = "HillSlope", sym = "Asymmetry (S)", bmax = "Bmax (Vmax)", kd = "Kd (Km)", y0 = "Y0", plateau = "Plateau", k = "K",
             asym = "Asymptote", xmid = "Xmid", scal = "Scale", xi = "Xi (inflection X)", amp = "Amplitude", mu = "Mean", sdev = "SD", vmax = "Vmax", km = "Km", ki = "Ki (inhibition)", drop = "Drop", lrc = "Lrc (log rate)", pwr = "Pwr",
             afast = "Span fast", aslow = "Span slow", kslow = "K slow", dk = "K fast - K slow", bmax1 = "Bmax1 (high affinity)", kd1 = "Kd1 (high affinity)", bmax2 = "Bmax2", dkd = "Kd2 - Kd1")

nl_params <- function(model, xscale) {
  p <- NL_PARAMS[[model]]
  if (xscale == "log10") p[p == "ec50"] <- "logec50"
  p
}

# The model as the right-hand side of a formula in text; `hill` fixed (-1 or 1) is written into the formula for the three-parameter curve.
nl_rhs <- function(model, xscale, fixed_hill = NULL) {
  h <- if (is.null(fixed_hill)) "hill" else sprintf("(%s)", format(fixed_hill))
  switch(model,
    dr4 = , dr3 = if (xscale == "log10") sprintf("bottom + (top - bottom) / (1 + 10^((logec50 - x) * %s))", h) else sprintf("bottom + (top - bottom) / (1 + (ec50 / x)^%s)", h),
    # Five parameters (Richards): the factor 2^(1/S) - 1 keeps EC50 the X halfway between Bottom and Top, whatever the asymmetry S; S = 1 is the four-parameter curve.
    dr5 = if (xscale == "log10") sprintf("bottom + (top - bottom) / (1 + (2^(1 / sym) - 1) * 10^((logec50 - x) * %s))^sym", h) else sprintf("bottom + (top - bottom) / (1 + (2^(1 / sym) - 1) * (ec50 / x)^%s)^sym", h),
    hyperbola = "bmax * x / (kd + x)",
    expDecay = "plateau + (y0 - plateau) * exp(-k * x)",
    expGrowth = "y0 * exp(k * x)",
    logistic = "asym / (1 + exp((xmid - x) / scal))",
    gompertz = "asym * exp(-exp(-k * (x - xi)))",
    gaussian = "amp * exp(-(x - mu)^2 / (2 * sdev^2))",
    substrate = "vmax * x / (km + x * (1 + x / ki))",
    weibull = "asym - drop * exp(-exp(lrc) * x^pwr)",
    twoPhase = "plateau + afast * exp(-(kslow + dk) * x) + aslow * exp(-kslow * x)",
    twoSite = "bmax1 * x / (kd1 + x) + bmax2 * x / (kd1 + dkd + x)")
}

nl_start <- function(model, xscale, x, y) {
  lo <- min(y); hi <- max(y)
  xs <- if (xscale == "log10") x else log(x[x > 0])
  up <- length(xs) > 1L && stats::sd(if (xscale == "log10") x else log(pmax(x, 1e-300))) > 0 && stats::sd(y) > 0 && suppressWarnings(stats::cor(if (xscale == "log10") x else log(pmax(x, 1e-300)), y)) >= 0
  switch(model,
    dr5 = , dr4 = , dr3 = {
      xm <- x[which.min(abs(y - (lo + hi) / 2))]
      s <- list(bottom = lo, top = hi)
      if (xscale == "log10") s$logec50 <- xm else s$ec50 <- xm
      if (model != "dr3") s$hill <- if (up) 1 else -1
      if (model == "dr5") s$sym <- 1
      s
    },
    hyperbola = list(bmax = hi * 1.2, kd = stats::median(x[x > 0])),
    expDecay = list(y0 = y[which.min(x)], plateau = y[which.max(x)], k = 3 / max(diff(range(x)), 1e-8)),
    expGrowth = {
      ok <- y > 0
      if (sum(ok) < 2L) return(NULL)
      cf <- stats::coef(stats::lm(log(y[ok]) ~ x[ok]))
      list(y0 = exp(cf[[1]]), k = cf[[2]])
    },
    logistic = {
      sgn <- if (isTRUE(up)) 1 else -1
      a <- hi + 0.05 * (hi - lo)
      list(asym = a, xmid = x[which.min(abs(y - a / 2))], scal = sgn * max(diff(range(x)), 1e-8) / 8)
    },
    gompertz = {
      sgn <- if (isTRUE(up)) 1 else -1
      a <- hi + 0.05 * (hi - lo)
      list(asym = a, k = sgn * 5 / max(diff(range(x)), 1e-8), xi = x[which.min(abs(y - a / exp(1)))])
    },
    gaussian = {
      i <- which.max(abs(y))
      list(amp = y[[i]], mu = x[[i]], sdev = max(diff(range(x)), 1e-8) / 6)
    },
    substrate = {
      xp <- x[which.max(y)]
      if (!(xp > 0)) xp <- stats::median(x[x > 0])
      list(vmax = 2 * hi, km = xp / 2, ki = 2 * xp)
    },
    weibull = {
      a <- hi + 0.05 * (hi - lo); dr <- a - lo
      ok <- x > 0 & (a - y) / dr > 0 & (a - y) / dr < 1
      cf <- if (sum(ok) >= 2L) tryCatch(stats::coef(stats::lm(log(-log((a - y[ok]) / dr)) ~ log(x[ok]))), error = function(e) NULL) else NULL
      if (is.null(cf) || !all(is.finite(cf)) || cf[[2]] <= 0) cf <- c(-log(max(stats::median(x[x > 0]), 1e-8)), 1)
      list(asym = a, drop = dr, lrc = cf[[1]], pwr = cf[[2]])
    },
    twoPhase = {
      pl <- y[which.max(x)]; tot <- y[which.min(x)] - pl; ks <- 1 / max(diff(range(x)), 1e-8)
      list(plateau = pl, afast = 0.6 * tot, aslow = 0.4 * tot, kslow = ks, dk = 9 * ks)
    },
    twoSite = {
      mx <- stats::median(x[x > 0]); if (!is.finite(mx)) mx <- 1
      list(bmax1 = 0.6 * hi, kd1 = mx / 4, bmax2 = 0.6 * hi, dkd = 8 * mx)
    })
}

# One fit by nls: the default algorithm from a few starting values, then the port algorithm with bounds on the parameters that must be positive.
# The control of every nls fit: at most 500 iterations, and (contract 40) a scale offset of 1e-6 times the largest |y| in the relative-offset convergence criterion
# (stats::nls.control: its denominator gets (n - p) scaleOffset^2 added to the residual sum of squares), so that a curve that fits the data almost exactly
# (the NIST Lanczos sets, residuals near 1e-13) is seen to converge; with any real scatter the offset is far below it and changes nothing.
nl_control <- function(y, warn_only = FALSE) {
  offset <- 1e-6 * max(abs(y), 0, na.rm = TRUE)
  stats::nls.control(maxiter = 500, warnOnly = warn_only, scaleOffset = if (is.finite(offset)) offset else 0)
}

# `first`: a start tried before the others (the estimates of a curve this one contains, contract 41). The exponential decay is also tried, last, from the line of log y
# (Plateau 0), the start of a curve that rises ever faster (K below 0).
# `bounds` (contract 42): list(lower, upper), named numerics over the parameters, when the user bounded any: every try is then by the port algorithm inside them.
nl_fit <- function(rhs, data, start, first = NULL, bounds = NULL) {
  formula <- stats::as.formula(paste("y ~", rhs))
  variants <- c(if (!is.null(first)) list(first), list(start))
  if (!is.null(start$hill)) variants <- c(variants, list(modifyList(start, list(hill = start$hill * 3)), modifyList(start, list(hill = start$hill / 3)), modifyList(start, list(hill = -start$hill))))
  if (!is.null(start$k)) variants <- c(variants, list(modifyList(start, list(k = start$k / 5)), modifyList(start, list(k = start$k * 5))))
  for (q in intersect(c("kslow", "dk", "kd1", "dkd"), names(start))) variants <- c(variants, list(modifyList(start, setNames(list(start[[q]] * 5), q)), modifyList(start, setNames(list(start[[q]] / 5), q))))
  for (q in intersect(c("scal", "sdev", "pwr", "sym"), names(start))) variants <- c(variants, list(modifyList(start, setNames(list(start[[q]] * 3), q)), modifyList(start, setNames(list(start[[q]] / 3), q))))
  if (!is.null(start$scal)) variants <- c(variants, list(modifyList(start, list(scal = -start$scal))))
  if (all(c("y0", "plateau", "k") %in% names(start)) && sum(data$y > 0) >= 2L) {
    ok <- data$y > 0
    cf <- stats::coef(stats::lm(log(data$y[ok]) ~ data$x[ok]))
    if (all(is.finite(cf))) variants <- c(variants, list(list(y0 = exp(cf[[1]]), plateau = 0, k = -cf[[2]])))
  }
  warn <- character(); last <- "the fit did not converge"
  for (v in variants) {
    if (!is.null(bounds)) {
      for (q in names(v)) v[[q]] <- min(max(v[[q]], bounds$lower[[q]]), bounds$upper[[q]])
      r <- catching(nls_w(formula, data, start = v, algorithm = "port", lower = bounds$lower[names(v)], upper = bounds$upper[names(v)], control = nl_control(data$y)))
      if (!is.null(r$value)) return(list(fit = r$value, warnings = r$warnings))
      last <- r$error
      next
    }
    r <- catching(nls_w(formula, data, start = v, control = nl_control(data$y)))
    # A fit with the phases (or sites) the other way round has dk or dkd below 0: it is refitted with that parameter above 0.
    swapped <- !is.null(r$value) && any(stats::coef(r$value)[intersect(c("dk", "dkd", "sym"), names(stats::coef(r$value)))] < 0)
    if (!is.null(r$value) && !swapped) return(list(fit = r$value, warnings = r$warnings))
    last <- if (swapped) "the fit has a parameter below 0 that must be above it" else r$error
    lower <- vapply(names(v), function(n) if (n %in% c("ec50", "kd", "km", "ki", "kslow", "kd1", "dk", "dkd")) 1e-300 else if (n == "sym") 1e-3 else -Inf, numeric(1))
    r <- catching(nls_w(formula, data, start = v, algorithm = "port", lower = lower, control = nl_control(data$y)))
    if (!is.null(r$value)) return(list(fit = r$value, warnings = c(r$warnings, "the port algorithm with bounds was needed")))
    last <- r$error
  }
  # Last resort (contract 44): data given to few digits cannot meet nls's convergence tolerance (1e-5) at the minimum, and the iteration stops there with "step factor reduced below
  # minFactor" (NIST Lanczos2 and Lanczos3 from start 2). The last iterate of warnOnly is taken when its convergence criterion is within 100 times the tolerance, and the reply says so.
  if (is.null(bounds)) {
    for (v in variants) {
      r <- catching(nls_w(formula, data, start = v, control = nl_control(data$y, warn_only = TRUE)))
      m <- r$value
      if (is.null(m) || isTRUE(m$convInfo$isConv)) next
      tol <- m$convInfo$finTol
      if (is.finite(tol) && tol <= 1e-3 && all(is.finite(stats::coef(m))) && is.finite(tryCatch(sum(stats::vcov(m)), error = function(e) NA_real_))) {
        return(list(fit = m, warnings = c(r$warnings, sprintf("the iteration stopped before meeting the convergence tolerance of nls (1e-5): its criterion is %s, so the estimates are at the minimum to about that accuracy", format(tol, digits = 2)))))
      }
    }
  }
  list(fit = NULL, error = last)
}

# The standard error and the interval of g(est) for the parameter estimates and their covariance (the delta method; the gradient by central differences), t at `df`.
nl_delta <- function(g, est, vc, df, level) {
  grad <- vapply(seq_along(est), function(i) {
    h <- 1e-6 * max(abs(est[[i]]), 1e-3); up <- est; dn <- est; up[[i]] <- est[[i]] + h; dn[[i]] <- est[[i]] - h
    (g(up) - g(dn)) / (2 * h)
  }, numeric(1))
  v <- drop(t(grad) %*% vc %*% grad)
  value <- g(est); se <- if (is.finite(v) && v >= 0) sqrt(v) else NA_real_
  tq <- stats::qt(1 - (1 - level) / 2, df)
  list(value = value, se = se, lo = value - tq * se, hi = value + tq * se)
}

# Fixed and bounded parameters (contract 42). `constraints` is a named list of list(fixed), or list(lower, upper), by the key of the parameter; the keys the curve has are used, the others
# ignored. Returns the parameters fixed (key -> value), the free ones, `given` (the bounds the user gave, by key) and `bounds` (lower and upper over the free parameters, or NULL when none is
# given): ec50 and kd, which must be above 0, get a lower bound of 1e-300 when any bound is in use (as the fallback of nl_fit does).
nl_constraints <- function(constraints, params) {
  cs <- constraints[intersect(names(constraints), params)]
  fixed <- list()
  for (q in names(cs)) if (!is.null(cs[[q]]$fixed)) fixed[[q]] <- cs[[q]]$fixed
  free <- setdiff(params, names(fixed))
  lower <- stats::setNames(rep(-Inf, length(free)), free); upper <- stats::setNames(rep(Inf, length(free)), free)
  given <- list()
  for (q in intersect(names(cs), free)) {
    g <- cs[[q]][c("lower", "upper")]; g <- g[!vapply(g, is.null, logical(1))]
    if (length(g) == 0L) next
    given[[q]] <- g
    if (!is.null(g$lower)) lower[[q]] <- g$lower
    if (!is.null(g$upper)) upper[[q]] <- g$upper
  }
  if (length(given) > 0L) {
    for (q in intersect(c("ec50", "kd", "km", "ki"), free)) lower[[q]] <- max(lower[[q]], 1e-300)
    if ("sym" %in% free) lower[["sym"]] <- max(lower[["sym"]], 1e-3)
  }
  list(fixed = fixed, free = free, given = given, bounds = if (length(given) > 0L) list(lower = lower, upper = upper) else NULL)
}
# A parameter fixed at a value is written into the formula, in brackets.
nl_fix_rhs <- function(rhs, fixed) {
  for (q in names(fixed)) rhs <- gsub(sprintf("\\b%s\\b", q), sprintf("(%s)", format(fixed[[q]], digits = 17)), rhs)
  rhs
}

# The profile-likelihood intervals (contract 43): stats::confint of the nls fit (profile.nls), at `level`. An end the profile did not reach is NA: it is the bound of a bounded
# parameter when the fit was bounded there (`cut`), otherwise it has no limit in the range profiled.
nl_profile <- function(m, level, cs, xscale) {
  got <- catching(suppressMessages(stats::confint(m, level = level)))
  ci <- got$value
  if (!is.null(got$error) || !is.matrix(ci)) return(list(method = "profile", unavailable = paste0("the profile could not be made (", if (is.null(got$error)) "no result" else got$error, ")")))
  est <- stats::coef(m)
  rows <- lapply(names(est), function(q) {
    lo <- unname(ci[q, 1]); hi <- unname(ci[q, 2]); cut <- character()
    b <- cs$given[[q]]
    if (is.na(lo) && !is.null(b$lower)) { lo <- b$lower; cut <- c(cut, "lower") }
    if (is.na(hi) && !is.null(b$upper)) { hi <- b$upper; cut <- c(cut, "upper") }
    c(list(name = unname(NL_NAMES[q]), key = q, interval = list(num(lo, "the profile did not reach this limit"), num(hi, "the profile did not reach this limit"))),
      if (length(cut) > 0L) list(cut = as.list(cut)))
  })
  out <- list(method = "profile", coefficients = rows, warnings = as.list(got$warnings))
  if (xscale == "log10" && "logec50" %in% names(est)) {
    lo <- unname(ci["logec50", 1]); hi <- unname(ci["logec50", 2])
    out$ec50 <- list(value = num(10^est[["logec50"]]), interval = list(num(10^lo, "the profile did not reach this limit"), num(10^hi, "the profile did not reach this limit")))
  }
  out
}

nl_series <- function(id, x, y, level, model, xscale, ecx, first = NULL, constraints = NULL, profile = FALSE, weighting = NULL) {
  base <- list(id = id, n = length(x))
  fail <- function(reason, code) c(base, list(unavailable = reason, unavailableCode = code))
  dropped <- 0L
  position <- seq_along(x) - 1L
  if (model %in% c("dr4", "dr3", "dr5") && xscale == "conc") { keep <- x > 0; dropped <- sum(!keep); x <- x[keep]; y <- y[keep]; position <- position[keep] }
  if (model %in% c("hyperbola", "substrate", "weibull", "twoSite")) { keep <- x >= 0; dropped <- dropped + sum(!keep); x <- x[keep]; y <- y[keep]; position <- position[keep] }
  base$n <- length(x); base$dropped <- dropped
  params <- nl_params(model, xscale)
  cs <- nl_constraints(constraints, params)
  if (length(x) <= length(cs$free)) return(fail(sprintf("the curve has %d %sparameters and needs more than that many points (%d)", length(cs$free), if (length(cs$fixed) > 0L) "free " else "", length(x)), "too_few_points"))
  if (all(x == x[1])) return(fail("every x value is the same", "constant_x"))
  if (all(y == y[1])) return(fail("every y value is the same", "constant_y"))
  start <- nl_start(model, xscale, x, y)
  if (!is.null(start)) start <- start[names(start) %in% cs$free]
  if (is.null(start)) return(fail("an exponential growth curve needs at least 2 values of y above 0 to start from", "error"))
  up <- length(x) > 1L && suppressWarnings(stats::cor(if (xscale == "log10") x else log(pmax(x, 1e-300)), y)) >= 0
  fixed_hill <- if (model == "dr3") (if (isTRUE(up)) 1 else -1) else NULL
  rhs <- nl_fix_rhs(nl_rhs(model, xscale, fixed_hill), cs$fixed)
  data <- data.frame(x = x, y = y)
  # The five-parameter curve starts from the four-parameter fit of the same points (S = 1), when that one converges.
  if (model == "dr5" && is.null(first)) {
    four <- nl_fit(nl_fix_rhs(nl_rhs("dr4", xscale), cs$fixed), data, start[names(start) != "sym"], NULL, cs$bounds)
    if (!is.null(four$fit)) first <- c(as.list(stats::coef(four$fit)), if ("sym" %in% cs$free) list(sym = 1))
  }
  wt <- weights_of(weighting, x, y, function(w) { d <- data; if (!is.null(w)) d$w <- w; ft0 <- nl_fit(rhs, d, start, first, cs$bounds); if (is.null(ft0$fit)) NULL else as.numeric(stats::fitted(ft0$fit)) })
  if (!is.null(wt$error)) return(fail(wt$error, wt$code %||% "nonpositive_weight"))
  if (!is.null(wt)) data$w <- wt$w
  ft <- nl_fit(rhs, data, start, first, cs$bounds)
  if (is.null(ft$fit)) return(c(base, list(unavailable = paste0("the fit did not converge (", ft$error, ")"), unavailableCode = "no_convergence")))
  m <- ft$fit
  s <- summary(m)
  co <- stats::coef(s)
  df <- s$df[2]
  tq <- stats::qt(1 - (1 - level) / 2, df)
  est <- stats::coef(m); vc <- stats::vcov(m)
  coefficients <- lapply(seq_along(est), function(i) list(name = unname(NL_NAMES[names(est)[i]]), key = names(est)[i], estimate = num(est[[i]]), se = num(co[i, 2]), statistic = num(co[i, 3]), p = num(co[i, 4]),
                                                            interval = interval(c(est[[i]] - tq * co[i, 2], est[[i]] + tq * co[i, 2]))))
  # The weighted residuals of a weighted fit (residuals(m) is not weighted); the total sum of squares about the weighted mean.
  ssr <- sum(as.numeric(m$m$resid())^2)
  sst <- if (is.null(wt)) sum((y - mean(y))^2) else sum(wt$w * (y - sum(wt$w * y) / sum(wt$w))^2)
  # Which bounds the fit reached: its standard errors then assume the parameter was free.
  bounds <- list(); warnings <- ft$warnings
  for (q in names(cs$given)) {
    g <- cs$given[[q]]; at <- NULL
    if (!is.null(g$lower) && abs(est[[q]] - g$lower) <= 1e-6 * max(1, abs(g$lower))) at <- "lower"
    if (!is.null(g$upper) && abs(est[[q]] - g$upper) <= 1e-6 * max(1, abs(g$upper))) at <- "upper"
    bounds[[length(bounds) + 1L]] <- c(list(name = unname(NL_NAMES[q]), key = q), if (!is.null(g$lower)) list(lower = num(g$lower)), if (!is.null(g$upper)) list(upper = num(g$upper)), if (!is.null(at)) list(reached = at))
    if (!is.null(at)) warnings <- c(warnings, sprintf("%s reached its %s bound (%s): its standard error and interval assume it was free, so they are approximate", unname(NL_NAMES[q]), at, format(g[[at]], digits = 10)))
  }
  # The quantities derived from the coefficients: the free parameters with the fixed ones (pall) in one list.
  derived <- list()
  pall <- function(p) c(as.list(p), cs$fixed)
  names_all <- c(names(est), names(cs$fixed))
  add <- function(name, d, how) derived[[length(derived) + 1L]] <<- list(name = name, value = num(d$value), interval = interval(c(d$lo, d$hi)), method = how)
  idx <- function(n) match(n, names(est))
  if (xscale == "log10" && "logec50" %in% names(est)) {
    i <- idx("logec50"); ci <- c(est[[i]] - tq * co[i, 2], est[[i]] + tq * co[i, 2])
    add("EC50", list(value = 10^est[[i]], lo = 10^ci[1], hi = 10^ci[2]), "10 to the power of LogEC50 and of the ends of its interval")
  }
  if (all(c("top", "bottom") %in% names_all) && any(c("top", "bottom") %in% names(est))) add("Span (Top - Bottom)", nl_delta(function(p) { a <- pall(p); a[["top"]] - a[["bottom"]] }, est, vc, df, level), "delta method")
  if (!is.null(ecx) && model %in% c("dr4", "dr3", "dr5") && any(c("hill", "ec50", "logec50") %in% names(est))) {
    h <- if (is.null(fixed_hill)) NULL else fixed_hill
    logf <- function(p) {
      a <- pall(p)
      hh <- if (is.null(h)) a[["hill"]] else h
      s <- if (model == "dr5") a[["sym"]] else 1
      lg <- log10((2^(1 / s) - 1) / ((ecx / 100)^(-1 / s) - 1)) / hh
      if (xscale == "log10") a[["logec50"]] + lg else log10(a[["ec50"]]) + lg
    }
    d <- nl_delta(logf, est, vc, df, level)
    add(sprintf("EC%s", format(ecx)), list(value = 10^d$value, lo = 10^d$lo, hi = 10^d$hi), "delta method on the log scale, then 10 to the power")
  }
  if (model %in% c("expDecay", "expGrowth") && "k" %in% names(est)) {
    i <- idx("k"); lo <- est[[i]] - tq * co[i, 2]; hi <- est[[i]] + tq * co[i, 2]
    nm <- if (model == "expDecay") "Half-life (ln 2 / K)" else "Doubling time (ln 2 / K)"
    if (est[[i]] > 0 && lo > 0) add(nm, list(value = log(2) / est[[i]], lo = log(2) / hi, hi = log(2) / lo), "ln 2 divided by K and by the ends of its interval")
    else if (est[[i]] > 0) add(nm, list(value = log(2) / est[[i]], lo = NA_real_, hi = NA_real_), "the interval of K includes 0: no limit")
  }
  if (model == "twoPhase" && any(c("kslow", "dk", "afast", "aslow") %in% names(est))) {
    add("K fast (K slow + dK)", nl_delta(function(p) { a <- pall(p); a[["kslow"]] + a[["dk"]] }, est, vc, df, level), "delta method")
    add("Half-life fast (ln 2 / K fast)", nl_delta(function(p) { a <- pall(p); log(2) / (a[["kslow"]] + a[["dk"]]) }, est, vc, df, level), "delta method")
    add("Half-life slow (ln 2 / K slow)", nl_delta(function(p) log(2) / pall(p)[["kslow"]], est, vc, df, level), "delta method")
    add("Percent fast (100 fast / (fast + slow))", nl_delta(function(p) { a <- pall(p); 100 * a[["afast"]] / (a[["afast"]] + a[["aslow"]]) }, est, vc, df, level), "delta method")
  }
  if (model == "twoSite" && any(c("kd1", "dkd", "bmax1", "bmax2") %in% names(est))) {
    add("Kd2 (Kd1 + dKd)", nl_delta(function(p) { a <- pall(p); a[["kd1"]] + a[["dkd"]] }, est, vc, df, level), "delta method")
    add("Total Bmax (Bmax1 + Bmax2)", nl_delta(function(p) { a <- pall(p); a[["bmax1"]] + a[["bmax2"]] }, est, vc, df, level), "delta method")
  }
  if (model == "gaussian" && "sdev" %in% names(est)) add("FWHM (2 sqrt(2 ln 2) |SD|)", nl_delta(function(p) 2 * sqrt(2 * log(2)) * abs(pall(p)[["sdev"]]), est, vc, df, level), "delta method")
  if (model == "substrate" && all(c("km", "ki") %in% names_all) && any(c("km", "ki") %in% names(est))) add("Optimum X (sqrt(Km Ki))", nl_delta(function(p) { a <- pall(p); sqrt(a[["km"]] * a[["ki"]]) }, est, vc, df, level), "delta method")
  # The curve.
  geo <- xscale == "conc" && min(x) > 0 && max(x) / min(x) > 100
  grid <- if (geo) exp(seq(log(min(x)), log(max(x)), length.out = LM_GRID)) else seq(min(x), max(x), length.out = LM_GRID)
  expr <- parse(text = rhs)[[1]]
  curve_at <- function(p, xv) eval(expr, c(as.list(p), list(x = xv)))
  fit_v <- curve_at(est, grid)
  se_fit <- vapply(seq_along(grid), function(j) { r <- nl_delta(function(p) curve_at(p, grid[[j]]), est, vc, df, level); r$se }, numeric(1))
  sigma <- s$sigma
  column <- function(v) lapply(unname(v), num)
  checked <- nl_diagnostics(m, x, y, position, wt$w)
  pvar <- if (is.null(wt)) sigma^2 else sigma^2 / weights_at(wt, grid, fit_v)   # the variance of a new observation: sigma^2, or sigma^2 / w(x) of a weighted fit
  c(base, list(
    df = as.integer(df), model = model, formula = paste("y ~", rhs),
    fixed = c(if (is.null(fixed_hill)) list() else list(list(name = "HillSlope", value = num(fixed_hill), reason = "fixed by the three-parameter curve, with the sign of the trend of the data")),
              lapply(names(cs$fixed), function(q) list(name = unname(NL_NAMES[q]), key = q, value = num(cs$fixed[[q]]), reason = "fixed in the Options", byUser = TRUE))),
    coefficients = coefficients, derived = derived,
    sumSq = num(ssr), rSquared = num(1 - ssr / sst), adjustedRSquared = num(1 - (ssr / df) / (sst / (length(x) - 1L))), sigma = num(sigma),
    curve = list(x = column(grid), fit = column(fit_v), confLower = column(fit_v - tq * se_fit), confUpper = column(fit_v + tq * se_fit),
                 predLower = column(fit_v - tq * sqrt(se_fit^2 + pvar)), predUpper = column(fit_v + tq * sqrt(se_fit^2 + pvar)), from = num(min(x)), to = num(max(x))),
    warnings = warnings,
    diagnostics = checked$diagnostics,
    output = paste(c(weighted_line(wt), power_line(wt, level), if (length(cs$fixed) > 0L) paste("Fixed:", paste(sprintf("%s = %s", names(cs$fixed), format(unlist(cs$fixed), digits = 10)), collapse = ", ")),
                     paste(utils::capture.output(print(s)), collapse = "\n"), checked$output), collapse = "\n\n"),
    .fit = list(x = x, y = y, ssr = ssr, df = df, est = est, rhs = rhs, start = as.list(est), hill = fixed_hill, position = position, free = cs$free, fixed = cs$fixed, bounds = cs$bounds, w = wt$w, weighting = weighting, vc = vc, sigma = sigma, wt = wt)
  ), if (length(bounds) > 0L) list(bounds = bounds), variance_part(wt, level), if (isTRUE(profile)) list(profile = nl_profile(m, level, cs, xscale)))
}

# The extra sum-of-squares F test: the series fitted with a parameter shared (the others separate) against each on its own; and with every parameter shared.
nl_compare <- function(done, model, xscale, level = 0.95) {
  k <- length(done)
  params <- done[[1]]$.fit$free   # the parameters not fixed by the user (contract 42)
  fixed <- done[[1]]$.fit$fixed
  bnd <- done[[1]]$.fit$bounds
  hill_fixed <- model == "dr3"
  # The three-parameter curve fixes the Hill slope of each series at 1 or -1 by that series' own trend: the shared fits keep each series' sign
  # (the column hillsign of the data), not the sign of the first series, which would turn a falling curve into a rising one.
  rhs0 <- if (hill_fixed) nl_fix_rhs(gsub("\\bhill\\b", "hillsign", nl_rhs(model, xscale)), fixed) else done[[1]]$.fit$rhs
  d <- do.call(rbind, lapply(seq_len(k), function(i) data.frame(x = done[[i]]$.fit$x, y = done[[i]]$.fit$y, g = i,
    hillsign = if (hill_fixed) done[[i]]$.fit$hill else 1)))
  d$g <- as.integer(d$g)
  if (!is.null(done[[1]]$.fit$w)) d$w <- unlist(lapply(done, function(g) g$.fit$w))   # the weights of the separate fits (contract 45)
  est <- lapply(done, function(g) as.list(g$.fit$est))
  ss_sep <- sum(vapply(done, function(g) g$.fit$ssr, numeric(1))); df_sep <- sum(vapply(done, function(g) as.numeric(g$.fit$df), numeric(1)))
  shared_fit <- function(share) {
    text <- rhs0
    start <- list()
    for (p in params) {
      vals <- vapply(est, function(e) e[[p]], numeric(1))
      if (p %in% share) start[[p]] <- mean(vals) else { text <- gsub(sprintf("\\b%s\\b", p), sprintf("%s[g]", p), text); start[[p]] <- vals }
    }
    # With bounds the shared fits keep them (port), one value of the bound for each value of the parameter.
    spread <- function(b) unlist(lapply(names(start), function(q) rep(b[[q]], length(start[[q]]))))
    r <- catching(if (is.null(bnd)) nls_w(stats::as.formula(paste("y ~", text)), d, start = start, control = nl_control(d$y, warn_only = FALSE))
                  else nls_w(stats::as.formula(paste("y ~", text)), d, start = start, algorithm = "port", lower = spread(bnd$lower), upper = spread(bnd$upper), control = nl_control(d$y, warn_only = FALSE)))
    # The five-parameter curve: the default algorithm can step to an asymmetry below 0, so a failed shared fit is tried inside bounds.
    if (is.null(r$value) && is.null(bnd) && "sym" %in% params) {
      low <- unlist(lapply(names(start), function(q) rep(if (q == "sym") 1e-3 else if (q == "ec50") 1e-300 else -Inf, length(start[[q]]))))
      r <- catching(nls_w(stats::as.formula(paste("y ~", text)), d, start = start, algorithm = "port", lower = low, control = nl_control(d$y, warn_only = FALSE)))
    }
    if (is.null(r$value)) return(list(error = r$error))
    list(ss = sum(as.numeric(r$value$m$resid())^2), df = nrow(d) - sum(lengths(start)), fit = r$value, share = share)
  }
  # The fit with its parameters (contract 69): the shared ones once, the others for each series (the order of nls: the parameters in turn, a separate one for each series).
  shared_result <- function(r) {
    s <- catching(stats::coef(summary(r$fit)))
    if (is.null(s$value)) return(NULL)
    tab <- s$value
    keys <- unlist(lapply(params, function(p) if (p %in% r$share) p else rep(p, k)))
    ids <- unlist(lapply(params, function(p) if (p %in% r$share) NA_character_ else vapply(done, function(g) as.character(g$id), character(1))))
    if (nrow(tab) != length(keys)) return(NULL)
    tq <- stats::qt(1 - (1 - level) / 2, r$df)
    list(df = as.integer(r$df), sumSq = num(r$ss), sigma = num(sqrt(r$ss / r$df)),
         parameters = lapply(seq_along(keys), function(i) c(list(key = keys[i], name = unname(NL_NAMES[keys[i]])), if (!is.na(ids[i])) list(series = ids[i]),
           list(estimate = num(tab[i, 1]), se = num(tab[i, 2]), statistic = num(tab[i, 3]), p = num(tab[i, 4]), interval = interval(c(tab[i, 1] - tq * tab[i, 2], tab[i, 1] + tq * tab[i, 2]))))))
  }
  test <- function(share, label) {
    r <- shared_fit(share)
    if (!is.null(r$error)) return(list(parameter = label, unavailable = r$error))
    ddf <- r$df - df_sep
    if (!(ddf > 0) || !(df_sep > 0)) return(list(parameter = label, unavailable = "no degrees of freedom to test with"))
    f <- ((r$ss - ss_sep) / ddf) / (ss_sep / df_sep)
    c(list(parameter = label, sumSqShared = num(r$ss), sumSqSeparate = num(ss_sep), df1 = ddf, df2 = df_sep, statistic = num(f), p = num(stats::pf(f, ddf, df_sep, lower.tail = FALSE))),
      if (!is.null(shared_result(r))) list(shared = shared_result(r)))
  }
  rows <- lapply(params, function(p) test(p, unname(NL_NAMES[p])))
  rows[[length(rows) + 1L]] <- test(params, "All parameters (one curve for all the series)")
  list(rows = rows)
}

# The curves in words, for the comparison of two of them.
NL_LABELS <- c(dr5 = "the five-parameter dose-response curve", dr4 = "the four-parameter dose-response curve", dr3 = "the three-parameter dose-response curve", hyperbola = "the hyperbola",
               expDecay = "the exponential decay", expGrowth = "the exponential growth",
               logistic = "the logistic curve", gompertz = "the Gompertz curve", gaussian = "the Gaussian peak", substrate = "the substrate-inhibition curve", weibull = "the Weibull growth curve", twoPhase = "the two-phase decay", twoSite = "the two-site binding curve")

# Whether curve a is a special case of curve b (contract 41): the three-parameter dose-response curve of the four (the Hill slope fixed); the hyperbola of a
# dose-response curve on the concentration scale (Bottom 0 and the Hill slope 1; of the three-parameter curve only when its slope is fixed at 1, a rising curve);
# exponential growth of the decay (Plateau 0, K of the opposite sign).
nl_within <- function(a, b, xscale, hill_b) {
  (a == "dr3" && b %in% c("dr4", "dr5")) || (a == "dr4" && b == "dr5") ||
    (a == "hyperbola" && xscale == "conc" && (b %in% c("dr4", "dr5") || (b == "dr3" && identical(hill_b, 1)))) ||
    (a == "expGrowth" && b == "expDecay")
}

# The curve of the request compared with options.compareWith on the same points.
# The start of curve `to` at the estimates of curve `from` when `to` contains it: the larger curve then starts where the smaller one ended, which is at
# least as good a fit (NULL otherwise).
nl_nested_start <- function(from, to, xscale, est, hill) {
  e <- as.list(est)
  if (from == "dr3" && to == "dr4") return(c(e, list(hill = hill)))
  if (from == "dr3" && to == "dr5") return(c(e, list(hill = hill, sym = 1)))
  if (from == "dr4" && to == "dr5") return(c(e, list(sym = 1)))
  if (from == "hyperbola" && to %in% c("dr4", "dr3", "dr5") && xscale == "conc") return(c(list(bottom = 0, top = e$bmax, ec50 = e$kd), if (to != "dr3") list(hill = 1), if (to == "dr5") list(sym = 1)))
  if (from == "expGrowth" && to == "expDecay") return(list(y0 = e$y0, plateau = 0, k = -e$k))
  NULL
}

nl_compared <- function(g, x, y, r) {
  other <- r$compare$model
  # With fixed or bounded parameters (contract 42) the curves are not taken as nested, and the other curve is fitted with the same constraints on the parameters it has: AICc decides.
  constrained <- length(r$constraints) > 0L
  o <- nl_series(g$id, x, y, r$level, other, r$xscale, NULL, if (constrained) NULL else nl_nested_start(r$model, other, r$xscale, g$.fit$est, g$.fit$hill), r$constraints, FALSE, r$weighting)
  if (!is.null(o$unavailable)) return(list(result = list(unavailable = sprintf("%s could not be fitted (%s)", NL_LABELS[[other]], o$unavailable)), output = NULL))
  if (!identical(as.integer(g$.fit$position), as.integer(o$.fit$position)))
    return(list(result = list(unavailable = sprintf("%s is fitted to %d points and %s to %d (a curve leaves out an X it cannot take), so they are not fitted to the same data", NL_LABELS[[r$model]], length(g$.fit$position), NL_LABELS[[other]], length(o$.fit$position))), output = NULL))
  model_of <- function(f, label) list(label = label, p = length(f$est), df = f$df, rss = f$ssr)
  simpler <- if (constrained) NULL else if (nl_within(r$model, other, r$xscale, o$.fit$hill)) 1L else if (nl_within(other, r$model, r$xscale, g$.fit$hill)) 2L else NULL
  model_comparison(list(model_of(g$.fit, NL_LABELS[[r$model]]), model_of(o$.fit, NL_LABELS[[other]])), simpler, length(g$.fit$x), max(abs(g$.fit$y)))
}

# ---- Relative potency (contract 50; plan item 4.3). The test curve and the reference are fitted together, y = Bottom + (Top - Bottom) / (1 + 10^((LogEC50[g] - x) hill)) with x the log10 of the concentration: Bottom, Top and Hill
# (dr4; dr3 keeps the Hill of each series at its own 1 or -1) shared, one LogEC50 for each. The relative potency is EC50(reference) / EC50(test) = 10^(LogEC50[1] - LogEC50[2]), above 1 when the test curve
# is the more potent (it reaches the same effect at a lower concentration); its standard error is that of the difference of the two LogEC50 from the covariance of the shared fit, and the interval is 10 to the power of
# the difference +- t(df) SE. Parallelism: the F test of the shared fit against the two separate fits, ((SS shared - SS separate) / (df shared - df separate)) / (SS separate / df separate).
nl_potency_one <- function(ref, g, model, xscale, level) {
  fr <- ref$.fit; ft <- g$.fit
  lx <- function(f) if (xscale == "log10") f$x else log10(f$x)
  lec_of <- function(f) if (xscale == "log10") f$est[["logec50"]] else log10(f$est[["ec50"]])
  nr <- length(fr$y); nt <- length(ft$y)
  d <- data.frame(x = c(lx(fr), lx(ft)), y = c(fr$y, ft$y), g = rep(1:2, c(nr, nt)))
  d$hs <- if (model == "dr3") rep(c(fr$hill, ft$hill), c(nr, nt)) else 1
  rhs <- if (model == "dr3") "bottom + (top - bottom) / (1 + 10^((lec[g] - x) * hs))" else "bottom + (top - bottom) / (1 + 10^((lec[g] - x) * hill))"
  mean2 <- function(k) mean(c(fr$est[[k]], ft$est[[k]]))
  start <- list(bottom = mean2("bottom"), top = mean2("top"), lec = c(lec_of(fr), lec_of(ft)))
  if (model == "dr4") start$hill <- mean2("hill")
  r <- catching(stats::nls(stats::as.formula(paste("y ~", rhs)), data = d, start = start, control = nl_control(d$y, warn_only = FALSE)))
  if (is.null(r$value)) return(list(id = g$id, unavailable = paste0("the shared fit did not converge (", r$error, ")")))
  m <- r$value
  cf <- stats::coef(m); V <- stats::vcov(m); df <- stats::df.residual(m)
  ss <- sum(as.numeric(m$m$resid())^2)
  ss_sep <- fr$ssr + ft$ssr; df_sep <- as.numeric(fr$df) + as.numeric(ft$df)
  ddf <- df - df_sep
  parallel <- if (ddf > 0 && df_sep > 0) {
    fs <- ((ss - ss_sep) / ddf) / (ss_sep / df_sep)
    list(sumSqShared = num(ss), sumSqSeparate = num(ss_sep), df1 = ddf, df2 = df_sep, statistic = num(fs), p = num(stats::pf(fs, ddf, df_sep, lower.tail = FALSE)))
  } else list(unavailable = "no degrees of freedom to test with")
  delta <- cf[["lec1"]] - cf[["lec2"]]
  v <- V["lec1", "lec1"] + V["lec2", "lec2"] - 2 * V["lec1", "lec2"]
  se <- if (is.finite(v) && v >= 0) sqrt(v) else NA_real_
  tq <- stats::qt(1 - (1 - level) / 2, df)
  list(id = g$id, df = as.integer(df), ratio = num(10^delta), ratioInterval = if (is.finite(se)) interval(10^(delta + c(-1, 1) * tq * se)) else interval(NULL, "no standard error"),
       log10Ratio = num(delta), log10Se = num(se), ec50Reference = num(10^cf[["lec1"]]), ec50Test = num(10^cf[["lec2"]]), parallel = parallel)
}

nl_potency <- function(results, reference, model, xscale, level) {
  ids <- vapply(results, function(g) g$id, character(1))
  ref <- results[[match(reference, ids)]]
  tests <- results[ids != reference]
  rows <- lapply(tests, function(g) {
    if (!is.null(ref$unavailable)) return(list(id = g$id, unavailable = "the reference series could not be fitted"))
    if (!is.null(g$unavailable)) return(list(id = g$id, unavailable = "the series could not be fitted"))
    nl_potency_one(ref, g, model, xscale, level)
  })
  f <- function(v) if (is.list(v)) "NA" else format(v, digits = 6)
  text <- vapply(rows, function(x) {
    if (!is.null(x$unavailable)) return(sprintf("%s: no relative potency, %s", x$id, x$unavailable))
    ci <- if (is.list(x$ratioInterval[[1]])) "no interval" else sprintf("%s%% CI %s to %s", format(100 * level), f(x$ratioInterval[[1]]), f(x$ratioInterval[[2]]))
    pl <- if (is.null(x$parallel$unavailable)) sprintf("parallelism F(%d, %d) = %s, p = %s", x$parallel$df1, x$parallel$df2, f(x$parallel$statistic), f(x$parallel$p)) else "parallelism not tested"
    sprintf("%s against the reference: relative potency %s (%s); EC50 %s (reference), %s (test); %s", x$id, f(x$ratio), ci, f(x$ec50Reference), f(x$ec50Test), pl)
  }, character(1))
  list(reference = reference, rows = rows, output = paste(c("Relative potency, EC50 of the reference / EC50 of the test:", text), collapse = "\n"))
}

run_nonlinear <- function(r, started) {
  if (isTRUE(r$irls)) {
    results <- lapply(r$ids, function(id) { g <- irls_curve(id, r$pairs[[id]]$x, r$pairs[[id]]$y, r); g$.fit <- NULL; g })
    return(reply(status_of(vapply(results, function(g) is.null(g$unavailable), logical(1))), "nonlinear",
                 c(list(level = r$level, model = r$model, xScale = r$xscale, ecx = if (is.null(r$ecx)) NULL else r$ecx, irls = TRUE, irlsMax = r$irls_max), if (length(r$constraints) > 0L) list(constraints = r$constraints)), results, started))
  }
  found <- rout_pairs(r, function(id, x, y) rout_curve(id, x, y, r))
  for (id in names(found)) r$pairs[[id]] <- found[[id]]$pair
  results <- lapply(r$ids, function(id) {
    g <- nl_series(id, r$pairs[[id]]$x, r$pairs[[id]]$y, r$level, r$model, r$xscale, r$ecx, NULL, r$constraints, r$profile, r$weighting)
    if (!is.null(r$compare) && is.null(g$unavailable)) g <- with_comparison(g, nl_compared(g, r$pairs[[id]]$x, r$pairs[[id]]$y, r))
    if (!is.null(r$unknowns) && is.null(g$unavailable)) g <- with_unknowns(g, if (!is.null(r$weighting)) unknowns_refused("a weighted fit has no prediction variance at an unmeasured X") else nl_unknowns(g$.fit, r$unknowns, r$level, r$xscale), r$level, r$xscale)
    if (!is.null(r$predict) && is.null(g$unavailable)) {
      pr <- nl_predict(g$.fit, r$predict, r$level, r$xscale)
      g$predicted <- pr
      g$output <- paste(g$output, paste(predict_text(pr, r$level), collapse = "\n"), sep = "\n\n")
    }
    if (!is.null(r$quantities) && is.null(g$unavailable)) {
      qs <- nl_quantities(r$quantities, g$.fit, r$level)
      g$quantities <- qs
      g$output <- paste(g$output, paste(c("Own quantities (delta method):", quantities_text(qs, r$level)), collapse = "\n"), sep = "\n\n")
    }
    if (!is.null(r$bootstrap) && is.null(g$unavailable)) {
      bt <- nl_bootstrap(g$.fit, if (is.null(r$quantities)) list() else r$quantities, r$level, r$bootstrap)
      g$bootstrap <- bt
      g$output <- paste(g$output, paste(boot_text(bt, r$level), collapse = "\n"), sep = "\n\n")
    }
    if (!is.null(r$area) && is.null(g$unavailable)) {
      a <- nl_area(g$.fit, r$area$from, r$area$to, r$level, r$xscale)
      g$area <- a
      g$output <- paste(g$output, area_text(a, r$level), sep = "\n\n")
    }
    if (!is.null(found)) g <- with_rout(g, found[[id]])
    g
  })
  done <- Filter(function(g) is.null(g$unavailable), results)
  comparison <- if (length(done) >= 2L) nl_compare(done, r$model, r$xscale, r$level) else NULL
  potency <- if (!is.null(r$potency)) nl_potency(results, r$potency$reference, r$model, r$xscale, r$level) else NULL
  results <- lapply(results, function(g) { g$.fit <- NULL; g })
  out <- reply(if (length(done) == length(results)) "ok" else if (length(done) > 0L) "partial" else "failed", "nonlinear",
        c(list(level = r$level, model = r$model, xScale = r$xscale, ecx = if (is.null(r$ecx)) NULL else r$ecx), if (!is.null(r$compare)) list(compareWith = list(model = r$compare$model)), if (length(r$constraints) > 0L) list(constraints = r$constraints), if (isTRUE(r$profile)) list(profile = TRUE), if (!is.null(r$weighting)) list(weighting = r$weighting), if (!is.null(r$rout)) list(rout = r$rout), if (!is.null(r$unknowns)) list(unknowns = as.list(r$unknowns)), if (!is.null(r$potency)) list(potency = list(reference = r$potency$reference)), if (!is.null(r$area)) list(area = list(from = r$area$from, to = r$area$to)), if (!is.null(r$quantities)) list(quantities = lapply(r$quantities, function(q) list(name = q$name, formula = q$formula))), if (!is.null(r$bootstrap)) list(bootstrap = r$bootstrap), if (!is.null(r$predict)) list(predict = as.list(r$predict))),
        results, started)
  if (!is.null(potency)) out$potency <- potency
  if (!is.null(comparison)) out$comparison <- comparison
  out
}

# ---- Nonlinear mixed-effects model (contract 93, plan item 7.10): the procedure nonlinear_mixed, input.design "xy" (each series is one subject: one experiment, animal or curve) and options.model, options.xScale (as
# nonlinear), options.random (the keys of the parameters that vary between the subjects, each once, 1 or more) and options.level. The same curve for every subject, y = f(x, beta + b[subject]) + e: nlme::nlme by maximum
# likelihood, the parameters in `random` with a normal random effect for each subject (independent: pdDiag), the others the same for every subject; the start is the nls fit to all the points together. At least 3
# subjects. One result `nlmixed`: n, subjects, dropped (points an X the curve cannot take), `fixed` [{name, key, estimate, se, df, statistic, p, interval (t)}], `random` [{name, key, sd, interval}] (the SD of each random
# effect, an approximate interval from nlme::intervals or an unavailable reason), `sigma` (the SD of the residual), `logLik`, `aic`, `bic`, `pooled` {logLik, aic, test {statistic, df, p}}: the nls fit to all the points with
# no subject effect and the likelihood-ratio test that the random effects are needed (chi-squared on the number of random effects; conservative: the SDs are 0 on the boundary under the null), `subjects` [{id, n, estimates
# {key: value}}] (each subject's own parameters: the fixed effects plus its predicted random effects), the `output` and `warnings`. Refused: too_few_subjects, too_few_points, constant_x, bad_random, no_start, error.
run_nonlinear_mixed <- function(r, started) {
  params <- nl_params(r$model, r$xscale)
  ids <- r$ids
  d <- do.call(rbind, lapply(ids, function(id) data.frame(subject = id, x = r$pairs[[id]]$x, y = r$pairs[[id]]$y)))
  dropped <- 0L
  if (r$model %in% c("dr4", "dr3", "dr5") && r$xscale == "conc") { keep <- d$x > 0; dropped <- sum(!keep); d <- d[keep, , drop = FALSE] }
  if (r$model %in% c("hyperbola", "substrate", "weibull", "twoSite")) { keep <- d$x >= 0; dropped <- dropped + sum(!keep); d <- d[keep, , drop = FALSE] }
  d$subject <- factor(d$subject, levels = unique(d$subject))
  subjects <- nlevels(d$subject)
  base <- list(id = "nlmixed", n = nrow(d), subjects = subjects, dropped = dropped)
  rand <- r$random
  result <- (function() {
    fail <- function(why, code, ...) c(base, list(unavailable = why, unavailableCode = code), list(...))
    if (!requireNamespace("nlme", quietly = TRUE)) return(fail("the R package nlme is not installed on the server", "error"))
    if (subjects < 3L) return(fail(sprintf("the model needs at least 3 series (subjects) with points; there %s %d", if (subjects == 1L) "is" else "are", subjects), "too_few_subjects"))
    p <- length(params)
    if (nrow(d) <= p + length(rand) + 1L) return(fail(sprintf("%d points cannot fit %d parameters and %d random effects with a degree of freedom left", nrow(d), p, length(rand)), "too_few_points"))
    if (all(d$x == d$x[1])) return(fail("every x value is the same", "constant_x"))
    if (all(d$y == d$y[1])) return(fail("every y value is the same", "constant_y"))
    start <- nl_start(r$model, r$xscale, d$x, d$y)
    if (is.null(start)) return(fail("an exponential growth curve needs at least 2 values of y above 0 to start from", "no_start"))
    up <- suppressWarnings(stats::cor(if (r$xscale == "log10") d$x else log(pmax(d$x, 1e-300)), d$y)) >= 0
    fixed_hill <- if (r$model == "dr3") (if (isTRUE(up)) 1 else -1) else NULL
    rhs <- nl_rhs(r$model, r$xscale, fixed_hill)
    pooled <- nl_fit(rhs, data.frame(x = d$x, y = d$y), start)
    if (is.null(pooled$fit)) return(fail(paste0("the curve could not be fitted to all the points together, to start from (", pooled$error, ")"), "no_start"))
    est0 <- stats::coef(pooled$fit)
    fixedf <- lapply(params, function(q) stats::as.formula(paste(q, "~ 1")))
    ranf <- nlme::pdDiag(stats::as.formula(paste(paste(rand, collapse = " + "), "~ 1")))
    fit <- catching(nlme::nlme(stats::as.formula(paste("y ~", rhs)), data = d, fixed = fixedf, random = ranf, groups = ~ subject, start = est0[params], method = "ML",
                               control = nlme::nlmeControl(maxIter = 200, pnlsMaxIter = 50, msMaxIter = 200, returnObject = FALSE)))
    if (is.null(fit$value)) return(fail(paste0("the mixed model did not converge (", fit$error, ")"), "error", warnings = fit$warnings))
    m <- fit$value
    m$call$model <- stats::as.formula(paste("y ~", rhs)); m$call$fixed <- fixedf; m$call$random <- ranf
    tt <- summary(m)$tTable
    tq <- stats::qt(1 - (1 - r$level) / 2, tt[, "DF"])
    fixed <- lapply(seq_along(params), function(i) list(name = unname(NL_NAMES[params[i]]), key = params[i], estimate = num(tt[i, "Value"]), se = num(tt[i, "Std.Error"]), df = num(tt[i, "DF"]),
                    statistic = num(tt[i, "t-value"]), p = num(tt[i, "p-value"]), interval = interval(tt[i, "Value"] + c(-1, 1) * tq[i] * tt[i, "Std.Error"])))
    sd_re <- as.numeric(m$sigma) * exp(as.numeric(stats::coef(m$modelStruct$reStruct[[1]], unconstrained = TRUE)))
    iv <- catching(nlme::intervals(m, level = r$level))
    random <- lapply(seq_along(rand), function(i) {
      ci <- if (is.null(iv$value)) NULL else tryCatch(unname(as.matrix(iv$value$reStruct$subject)[i, c("lower", "upper")]), error = function(e) NULL)
      list(name = unname(NL_NAMES[rand[i]]), key = rand[i], sd = num(sd_re[i]), interval = interval(ci, "the interval of nlme could not be computed"))
    })
    ll <- as.numeric(stats::logLik(m)); ll0 <- as.numeric(stats::logLik(pooled$fit))
    chi <- max(0, 2 * (ll - ll0))
    co <- stats::coef(m)
    subj <- lapply(levels(d$subject), function(id) list(id = id, n = sum(d$subject == id), estimates = stats::setNames(lapply(params, function(q) num(co[id, q])), params)))
    sm <- paste(utils::capture.output(print(summary(m))), collapse = "\n")
    c(base, list(
      fixed = fixed, random = random, sigma = num(m$sigma), logLik = num(ll), aic = num(stats::AIC(m)), bic = num(stats::BIC(m)),
      pooled = list(logLik = num(ll0), aic = num(stats::AIC(pooled$fit)), test = list(statistic = num(chi), df = as.integer(length(rand)), p = num(stats::pchisq(chi, length(rand), lower.tail = FALSE)))),
      subjectEstimates = subj,
      warnings = unique(c(fit$warnings, pooled$warnings, iv$warnings)),
      output = paste(c(paste("# model: y ~", rhs, "; random:", paste(rand, collapse = ", ")), sm,
                       paste(c("Parameters of each subject (fixed effects plus its random effects):", utils::capture.output(print(co, digits = 6))), collapse = "\n"),
                       sprintf("Likelihood-ratio test of the random effects against the fit with none (nls on all the points): chi-squared = %s on %d df, P = %s (conservative)", format(chi, digits = 6), length(rand), format(stats::pchisq(chi, length(rand), lower.tail = FALSE), digits = 4))), collapse = "\n\n")))
  })()
  reply(if (is.null(result$unavailable)) "ok" else "failed", "nonlinear_mixed", list(level = r$level, model = r$model, xScale = r$xscale, random = as.list(rand)), list(result), started)
}

# ---- Contract 94: growth curves with random slopes (plan item 7.6). procedure growth, input.design "growth": groups [{id, subjects: [{x: time, y: value}]}] (every subject a series of its own, the visits may differ
# between subjects and some may be missing), options.random "slope" (a random intercept and slope for each subject, correlated: lme4::lmer(y ~ time * group + (time | subject)), REML) or "intercept" (a random intercept only),
# options.level. With one group the model is y ~ time + random. Time enters as given (the intercept is the value at time 0). Kenward and Roger's covariance and degrees of freedom (pbkrtest::vcovAdj, get_Lb_ddf) give the
# t intervals and tests of the linear combinations; the first group is the reference. One result `growth`: n, subjects, `groups` [{id, subjects, n}], `slopes` [{id, estimate, se, df, statistic, p, interval}] (the rate of
# change of each group: the time coefficient plus its interaction), `intercepts` (the value at time 0, the same fields), `differences` [{a, b, estimate (second minus first), se, df, statistic, p (Holm over the pairs when there are
# 3 or more groups), interval}] (of the slopes), `test` (the Kenward-Roger F test of the time x group interaction against y ~ time + group + random: statistic, df [num, den], p; absent with one group), `random` {sdIntercept, sdSlope,
# correlation, sdResidual, singular, reml, slopeTest {statistic, df, p} (the likelihood-ratio test of the random slope against a random intercept only, ML, conservative; absent for the intercept model)}, `subjectSlopes` [{group, id, n,
# intercept, slope}] (the subject's own line: the group's coefficients plus the subject's predicted deviations), `warnings`, `output`. Refused (unavailable, unavailableCode): too_few_subjects (fewer than 2 subjects with
# 2 points in a group, or 3 in all), too_few_points (the model needs more points than random effects), constant_time (every time alike), constant_y, error.
growth_result <- function(r) {
  gids <- r$ids
  k <- length(gids)
  rows <- list(); sub_n <- list()
  for (g in gids) for (j in seq_along(r$groups[[g]])) {
    s <- r$groups[[g]][[j]]
    if (length(s$x) == 0L) next
    id <- paste(g, j, sep = "/")
    rows[[length(rows) + 1L]] <- data.frame(y = s$y, time = s$x, group = g, subject = id, stringsAsFactors = FALSE)
  }
  base <- list(id = "growth")
  if (length(rows) == 0L) return(c(base, list(n = 0L, subjects = 0L, groups = list(), unavailable = "no subject has a pair of time and value", unavailableCode = "too_few_subjects")))
  d <- do.call(rbind, rows)
  d$group <- factor(d$group, levels = gids); d$subject <- factor(d$subject, levels = unique(d$subject))
  per <- table(d$subject)
  groups <- lapply(gids, function(g) list(id = g, subjects = length(unique(d$subject[d$group == g])), n = sum(d$group == g)))
  base <- c(base, list(n = nrow(d), subjects = nlevels(d$subject), groups = groups))
  fail <- function(why, code, ...) c(base, list(unavailable = why, unavailableCode = code), list(...))
  if (!has_mixed) return(fail("the R packages lme4 and pbkrtest are not installed on the server", "error"))
  slope <- identical(r$random, "slope")
  few <- vapply(groups, function(x) x$subjects < 2L, logical(1))
  if (any(few) || nlevels(d$subject) < 3L) return(fail(if (nlevels(d$subject) < 3L) "the model needs at least 3 subjects with points" else sprintf("a group needs at least 2 subjects with points; %s has fewer", paste(gids[few], collapse = ", ")), "too_few_subjects"))
  if (all(d$time == d$time[1])) return(fail("every time is the same", "constant_time"))
  if (all(d$y == d$y[1])) return(fail("every value is the same", "constant_y"))
  nre <- if (slope) 2L * nlevels(d$subject) else nlevels(d$subject)
  if (nrow(d) <= nre + k * 2L) return(fail(sprintf("%d values cannot fit %d fixed effects and %d random effects with a degree of freedom left", nrow(d), if (k > 1L) 2L * k else 2L, nre), "too_few_points"))
  fixed <- if (k > 1L) y ~ time * group else y ~ time
  form <- stats::update(fixed, if (slope) . ~ . + (time | subject) else . ~ . + (1 | subject))
  fit <- catching(suppressMessages(lme4::lmer(form, data = d, REML = TRUE, control = lme4::lmerControl(check.conv.singular = "ignore", optimizer = "bobyqa", optCtrl = list(maxfun = 1e5)))))
  if (is.null(fit$value)) return(fail(paste0("the mixed model failed (", fit$error, ")"), "error", warnings = fit$warnings))
  m <- fit$value
  warnings <- fit$warnings
  vc <- as.data.frame(lme4::VarCorr(m))
  sdc <- function(grp, v1 = NA, v2 = NA) { z <- vc[vc$grp == grp & (if (is.na(v1)) is.na(vc$var1) else vc$var1 %in% v1) & (if (is.na(v2)) is.na(vc$var2) else vc$var2 %in% v2), "sdcor"]; if (length(z)) z[[1]] else NA_real_ }
  sd_int <- sdc("subject", "(Intercept)", NA); sd_sl <- if (slope) sdc("subject", "time", NA) else NA_real_; cor_is <- if (slope) sdc("subject", "(Intercept)", "time") else NA_real_
  sd_e <- sdc("Residual")
  singular <- lme4::isSingular(m)
  random <- list(sdIntercept = num(sd_int), sdResidual = num(sd_e), singular = singular, reml = num(stats::deviance(m, REML = TRUE)))
  if (slope) random <- c(random, list(sdSlope = num(sd_sl), correlation = num(cor_is, "the correlation is not defined when a variance is 0")))
  if (slope) {
    lr <- catching({
      mf <- stats::update(m, REML = FALSE)
      m0 <- suppressMessages(lme4::lmer(stats::update(fixed, . ~ . + (1 | subject)), data = d, REML = FALSE))
      chi <- max(0, 2 * (as.numeric(stats::logLik(mf)) - as.numeric(stats::logLik(m0))))
      list(statistic = chi, p = stats::pchisq(chi, 2, lower.tail = FALSE))
    })
    warnings <- c(warnings, lr$warnings)
    random$slopeTest <- if (is.null(lr$value)) list(unavailable = paste("a refit failed:", lr$error)) else list(statistic = num(lr$value$statistic), df = 2L, p = num(lr$value$p))
  }
  beta <- lme4::fixef(m)
  V <- as.matrix(pbkrtest::vcovAdj(m))
  mm <- function(t, g) stats::model.matrix(fixed[-2], data.frame(time = t, group = factor(g, levels = gids)))[1, ]
  contrast <- function(L) {
    est <- sum(L * beta); se <- sqrt(drop(L %*% V %*% L)); df <- pbkrtest::get_Lb_ddf(m, matrix(L, 1))
    h <- stats::qt(1 - (1 - r$level) / 2, df) * se
    list(estimate = est, se = se, df = df, t = est / se, p = 2 * stats::pt(-abs(est / se), df), interval = c(est - h, est + h))
  }
  row_of <- function(g, L) { cc <- contrast(L); list(id = g, estimate = num(cc$estimate), se = num(cc$se), df = num(cc$df), statistic = num(cc$t), p = num(cc$p), interval = interval(cc$interval)) }
  slope_L <- function(g) mm(1, g) - mm(0, g)
  slopes <- lapply(gids, function(g) row_of(g, slope_L(g)))
  intercepts <- lapply(gids, function(g) row_of(g, mm(0, g)))
  out <- c(base, list(slopes = slopes, intercepts = intercepts, random = random))
  pairs <- NULL
  if (k >= 2L) {
    pairs <- pairs_holm(gids, function(a, b) {
      cc <- contrast(slope_L(b) - slope_L(a))
      list(statistic = num(cc$t), p = 2 * stats::pt(-abs(cc$t), cc$df), df = num(cc$df), estimate = num(cc$estimate), se = num(cc$se), interval = interval(cc$interval))
    })
    out$differences <- pairs$rows
    red <- suppressMessages(lme4::lmer(stats::update(y ~ time + group, if (slope) . ~ . + (time | subject) else . ~ . + (1 | subject)), data = d, REML = TRUE, control = lme4::lmerControl(check.conv.singular = "ignore", optimizer = "bobyqa", optCtrl = list(maxfun = 1e5))))
    kr <- catching(pbkrtest::KRmodcomp(m, red))
    warnings <- c(warnings, kr$warnings)
    if (!is.null(kr$value)) { ft <- kr$value$test["Ftest", ]; out$test <- list(name = "Time x group interaction (Kenward-Roger F test)", statistic = list(name = "F", value = num(ft$stat), df = list(num(ft$ndf), num(ft$ddf))), p = num(ft$p.value)) }
    else warnings <- c(warnings, paste("the test of the slopes failed:", kr$error))
  }
  co <- stats::coef(m)$subject
  subj <- lapply(levels(d$subject), function(s) {
    g <- as.character(d$group[match(s, d$subject)])
    int0 <- sum(mm(0, g) * beta); sl0 <- sum(slope_L(g) * beta)
    list(group = g, id = sub("^.*/", "", s), n = as.integer(per[[s]]), intercept = num(int0 + (co[s, "(Intercept)"] - beta[["(Intercept)"]])), slope = num(sl0 + if (slope) (co[s, "time"] - beta[["time"]]) else 0))
  })
  if (singular) warnings <- c(warnings, "the variance between subjects was estimated as 0 or the correlation as exactly 1 or -1 (a singular fit): the random effects are too much for these data")
  sm <- paste(utils::capture.output(print(summary(m), correlation = FALSE)), collapse = "\n")
  out$subjectSlopes <- subj
  out$warnings <- as.list(unique(c(warnings, pairs$warnings)))
  out$output <- paste(c(paste("# model:", paste(deparse(form), collapse = " ")), sm, if (!is.null(out$test)) paste(utils::capture.output(print(kr$value)), collapse = "\n"),
                        if (!is.null(pairs)) paste(c("Slope differences, Kenward-Roger t tests (Holm adjustment over the pairs):", utils::capture.output(print(pairs$printed, row.names = FALSE))), collapse = "\n")), collapse = "\n\n")
  out
}

run_growth <- function(r, started) {
  result <- growth_result(r)
  reply(if (is.null(result$unavailable)) "ok" else "failed", "growth", list(level = r$level, random = r$random), list(result), started)
}

# ---- Firth's penalised logistic regression (contract 67, plan item 6.7), written by hand (no package): the likelihood with Jeffreys' penalty, l*(b) = l(b) + 0.5 log|X'WX| (W = diag(p (1 - p))), maximised by the modified score
# U*(b) = X'(y - p + h (0.5 - p)) with h the leverages (Firth 1993; Heinze and Schemper 2002) by Newton steps with step-halving until the penalised likelihood rises. The estimates are finite when an X separates the 0s from the
# 1s. `free` are the coefficients that are estimated, the others stay at their start (the profile of one coefficient). The standard errors are those of the inverse information at the estimate; the confidence interval of each
# coefficient is the profile of the penalised likelihood (the values where twice its fall equals chi-squared on 1 df), and its P value the penalised likelihood-ratio test of leaving it out.
firth_fit <- function(X, y, free = seq_len(ncol(X)), start = NULL, maxit = 200L) {
  k <- ncol(X)
  b <- if (is.null(start)) numeric(k) else start
  pen_ll <- function(b) {
    eta <- drop(X %*% b)
    p <- stats::plogis(eta)
    w <- p * (1 - p)
    info <- crossprod(X, X * w)
    ld <- tryCatch(as.numeric(determinant(info, logarithm = TRUE)$modulus), error = function(e) NA_real_)
    sum(y * stats::plogis(eta, log.p = TRUE) + (1 - y) * stats::plogis(-eta, log.p = TRUE)) + 0.5 * ld
  }
  cur <- pen_ll(b)
  ok <- FALSE
  for (it in seq_len(maxit)) {
    eta <- drop(X %*% b); p <- stats::plogis(eta); w <- p * (1 - p)
    info <- crossprod(X, X * w)
    inv <- tryCatch(solve(info), error = function(e) NULL)
    if (is.null(inv)) break
    h <- w * rowSums((X %*% inv) * X)
    score <- drop(crossprod(X, y - p + h * (0.5 - p)))
    step <- numeric(k)
    step[free] <- tryCatch(solve(info[free, free, drop = FALSE], score[free]), error = function(e) rep(NA_real_, length(free)))
    if (anyNA(step)) break
    big <- max(abs(step))
    if (big > 5) step <- step * 5 / big
    s <- 1
    repeat {
      cand <- b + s * step
      val <- pen_ll(cand)
      if (is.finite(val) && val >= cur - 1e-12) break
      s <- s / 2
      if (s < 1e-10) break
    }
    if (s < 1e-10) { ok <- max(abs(score[free])) < 1e-6; break }
    b <- cand; cur <- val
    if (max(abs(s * step)) < 1e-9) { ok <- TRUE; break }
  }
  eta <- drop(X %*% b); p <- stats::plogis(eta); w <- p * (1 - p)
  list(b = b, pl = cur, info = crossprod(X, X * w), converged = ok, p = p)
}

firth_logistic_series <- function(id, x, y, level, xat) {
  n <- length(x)
  base <- list(id = id, n = n)
  if (n == 0L) return(c(base, list(unavailable = "the series has no pair of X and Y values", unavailableCode = "too_few_points")))
  if (any(y != 0 & y != 1)) return(c(base, list(unavailable = "every Y must be 0 (no event) or 1 (an event)", unavailableCode = "not_binary")))
  n1 <- sum(y == 1)
  base <- c(base, list(events = n1, nonEvents = n - n1, firth = TRUE))
  if (n1 == 0L || n1 == n) return(c(base, list(unavailable = if (n1 == 0L) "every Y is 0: there is no event to model" else "every Y is 1: there is no non-event to model", unavailableCode = "constant_y")))
  if (all(x == x[1])) return(c(base, list(unavailable = "every x value is the same", unavailableCode = "constant_x")))
  separated <- max(x[y == 0]) <= min(x[y == 1]) || max(x[y == 1]) <= min(x[y == 0])
  X <- cbind(1, x)
  # The X is centred for the iterations (the same fit, a better conditioned information), then the coefficients are moved back.
  xm <- mean(x); xs <- stats::sd(x)
  Z <- cbind(1, (x - xm) / xs)
  fz <- catching(firth_fit(Z, y))
  if (is.null(fz$value) || !isTRUE(fz$value$converged)) return(c(base, list(unavailable = fz$error %||% "the penalised fit did not converge", unavailableCode = "error", warnings = fz$warnings)))
  # Back to the original x: b1 = bz1 / xs, b0 = bz0 - bz1 xm / xs.
  back <- rbind(c(1, -xm / xs), c(0, 1 / xs))
  fit <- firth_fit(X, y, start = drop(back %*% fz$value$b))
  if (!isTRUE(fit$converged)) return(c(base, list(unavailable = "the penalised fit did not converge", unavailableCode = "error")))
  b <- fit$b; vc <- tryCatch(solve(fit$info), error = function(e) NULL)
  if (is.null(vc) || any(!is.finite(diag(vc)))) return(c(base, list(unavailable = "the information matrix of the penalised fit is singular", unavailableCode = "error")))
  se <- sqrt(diag(vc))
  zc <- stats::qnorm(1 - (1 - level) / 2)
  crit <- stats::qchisq(level, 1)
  gap <- function(j, v) { st <- b; st[j] <- v; 2 * (fit$pl - firth_fit(X, y, free = setdiff(1:2, j), start = st)$pl) }
  limit <- function(j, dir) {
    f <- function(v) gap(j, v) - crit
    lo <- 0; hi <- se[j] * 2
    for (i in 1:40) { if (isTRUE(f(b[j] + dir * hi) > 0)) break; lo <- hi; hi <- hi * 2 }
    if (!isTRUE(f(b[j] + dir * hi) > 0)) return(NA_real_)
    b[j] + dir * stats::uniroot(function(d) f(b[j] + dir * d), c(lo, hi), tol = 1e-10)$root
  }
  prof <- lapply(1:2, function(j) catching(c(limit(j, -1), limit(j, 1))))
  profiled <- all(vapply(prof, function(p) !is.null(p$value) && !anyNA(p$value), logical(1)))
  ci <- do.call(rbind, lapply(1:2, function(j) if (profiled) prof[[j]]$value else b[j] + c(-1, 1) * zc * se[j]))
  lrs <- vapply(1:2, function(j) gap(j, 0), numeric(1))
  coefficient <- function(j, name) list(name = name, estimate = num(b[j]), se = num(se[j]), statistic = num(lrs[j]), p = num(stats::pchisq(lrs[j], 1, lower.tail = FALSE)), interval = interval(ci[j, ]))
  x_at <- function(prob) {
    l <- stats::qlogis(prob)
    est <- (l - b[1]) / b[2]
    g <- c(-1 / b[2], -(l - b[1]) / b[2]^2)
    s <- sqrt(drop(t(g) %*% vc %*% g))
    list(probability = prob, value = num(est), se = num(s), interval = interval(est + c(-1, 1) * zc * s))
  }
  probs <- unique(c(0.5, if (is.null(xat)) NULL else xat / 100))
  p_fit <- fit$p
  out <- list(
    df = as.integer(n - 2L),
    separated = separated,
    coefficients = list(coefficient(1L, "Intercept"), coefficient(2L, "Slope")),
    intervalMethod = if (profiled) "profile" else "wald",
    oddsRatio = list(value = num(exp(b[2])), interval = interval(exp(ci[2, ]))),
    xAt = lapply(probs, x_at),
    likelihoodRatio = list(statistic = num(lrs[2]), df = 1L, p = num(stats::pchisq(lrs[2], 1, lower.tail = FALSE))),
    tjur = num(mean(p_fit[y == 1]) - mean(p_fit[y == 0])),
    penalisedLogLik = num(fit$pl),
    warnings = unique(c(if (!profiled) "the profile-likelihood intervals could not be made; the intervals are Wald intervals")),
    output = paste(c("Firth's penalised logistic regression (Jeffreys prior), written by hand",
                     paste(utils::capture.output(print(cbind(coef = b, se = se, `LR chi-squared` = lrs, P = stats::pchisq(lrs, 1, lower.tail = FALSE), lower = ci[, 1], upper = ci[, 2]), digits = 6)), collapse = "\n"),
                     sprintf("penalised log-likelihood %s; the data are %s", format(fit$pl, digits = 8), if (separated) "separated: the ordinary maximum-likelihood estimate does not exist" else "not separated")), collapse = "\n\n")
  )
  c(base, out)
}

# ---- Simple logistic regression (stats::glm, binomial family, logit link) of each Y series of an XY table, every Y 0 (no event) or 1 (an event), on its X: the chance of an event
# P = 1 / (1 + exp(-(B0 + B1 x))). The coefficients with Wald z tests and profile-likelihood intervals (Wald intervals when the profile fails), the odds ratio of one unit of X, the X at a
# probability (50%, and one more on request) with a delta-method interval, the likelihood-ratio test of the slope, Tjur's R squared (the mean fitted probability of the 1s minus that of the
# 0s) and the AIC. A series whose 0s and 1s are separated by an X (complete or quasi-complete separation) has no finite estimate and is refused.
logistic_series <- function(id, x, y, level, xat) {
  n <- length(x)
  base <- list(id = id, n = n)
  if (n == 0L) return(c(base, list(unavailable = "the series has no pair of X and Y values", unavailableCode = "too_few_points")))
  if (any(y != 0 & y != 1)) return(c(base, list(unavailable = "every Y must be 0 (no event) or 1 (an event)", unavailableCode = "not_binary")))
  n1 <- sum(y == 1)
  base <- c(base, list(events = n1, nonEvents = n - n1))
  if (n1 == 0L || n1 == n) return(c(base, list(unavailable = if (n1 == 0L) "every Y is 0: there is no event to model" else "every Y is 1: there is no non-event to model", unavailableCode = "constant_y")))
  if (all(x == x[1])) return(c(base, list(unavailable = "every x value is the same", unavailableCode = "constant_x")))
  if (max(x[y == 0]) <= min(x[y == 1]) || max(x[y == 1]) <= min(x[y == 0]))
    return(c(base, list(unavailable = "an X value separates the 0s from the 1s (perfect separation): the slope runs to infinity and cannot be estimated", unavailableCode = "separation")))
  fit <- catching(stats::glm(y ~ x, family = stats::binomial(), data = data.frame(x = x, y = y)))
  if (is.null(fit$value)) return(c(base, list(unavailable = fit$error, unavailableCode = "error", warnings = fit$warnings)))
  m <- fit$value
  s <- summary(m)
  co <- stats::coef(s)
  if (nrow(co) < 2L) return(c(base, list(unavailable = "R gave no slope", unavailableCode = "error", warnings = fit$warnings)))
  # Profile-likelihood intervals (stats::confint of a glm); the Wald intervals (estimate -/+ z SE) when the profile cannot be made.
  prof <- catching(suppressMessages(stats::confint(m, level = level)))
  profiled <- !is.null(prof$value) && is.matrix(prof$value) && !anyNA(prof$value)
  ci <- if (profiled) prof$value else stats::confint.default(m, level = level)
  zc <- stats::qnorm(1 - (1 - level) / 2)
  b0 <- co[1, 1]
  b1 <- co[2, 1]
  vc <- stats::vcov(m)
  coefficient <- function(i, name) list(name = name, estimate = num(co[i, 1]), se = num(co[i, 2]), statistic = num(co[i, 3]), p = num(co[i, 4]), interval = interval(ci[i, ]))
  # The X at which the probability is `prob`: (logit(prob) - B0) / B1, its standard error by the delta method.
  x_at <- function(prob) {
    l <- stats::qlogis(prob)
    est <- (l - b0) / b1
    g <- c(-1 / b1, -(l - b0) / b1^2)
    se <- sqrt(drop(t(g) %*% vc %*% g))
    list(probability = prob, value = num(est), se = num(se), interval = interval(est + c(-1, 1) * zc * se))
  }
  probs <- unique(c(0.5, if (is.null(xat)) NULL else xat / 100))
  p_fit <- stats::fitted(m)
  lr <- m$null.deviance - m$deviance
  lr_table <- stats::anova(m, test = "Chisq")
  out <- list(
    df = as.integer(m$df.residual),
    coefficients = list(coefficient(1L, "Intercept"), coefficient(2L, "Slope")),
    intervalMethod = if (profiled) "profile" else "wald",
    oddsRatio = list(value = num(exp(b1)), interval = interval(exp(ci[2, ]))),
    xAt = lapply(probs, x_at),
    likelihoodRatio = list(statistic = num(lr), df = 1L, p = num(stats::pchisq(lr, 1, lower.tail = FALSE))),
    tjur = num(mean(p_fit[y == 1]) - mean(p_fit[y == 0])),
    aic = num(m$aic),
    deviance = num(m$deviance),
    nullDeviance = num(m$null.deviance),
    warnings = unique(c(fit$warnings, if (!isTRUE(m$converged)) "the fit did not converge", if (!profiled) "the profile-likelihood intervals could not be made; the intervals are Wald intervals")),
    output = paste(c(paste(utils::capture.output(print(s)), collapse = "\n"),
                     paste(c(sprintf("%s confidence intervals (%s):", paste0(100 * level, "%"), if (profiled) "profile likelihood" else "Wald"), utils::capture.output(print(ci))), collapse = "\n"),
                     paste(utils::capture.output(print(lr_table)), collapse = "\n")), collapse = "\n\n")
  )
  c(base, out)
}

run_logistic <- function(r, started) {
  results <- lapply(r$ids, function(id) (if (isTRUE(r$firth)) firth_logistic_series else logistic_series)(id, r$pairs[[id]]$x, r$pairs[[id]]$y, r$level, r$xat))
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  reply(status_of(done), "logistic",
        c(list(level = r$level, xAt = if (is.null(r$xat)) NULL else r$xat), if (isTRUE(r$firth)) list(firth = TRUE)),
        results, started)
}

# ---- Multiple logistic regression (contract 59, plan items 6.1 and 6.5): stats::glm(v1 ~ ., binomial) of a 0/1 variable on one or more numeric predictors, on the rows where all have a value. The coefficients with Wald z
# tests and profile-likelihood intervals (Wald when the profile fails), the adjusted odds ratio of each predictor (exp of the coefficient and of its interval), the likelihood-ratio test of leaving each predictor out
# (drop1, chi-squared on 1 df) and of the whole model, the variance inflation factors, Tjur's and McFadden's R squared, the AIC, the deviances and the events per predictor. A fit that is separated (R warns that fitted
# probabilities are 0 or 1) or has a predictor that is constant or a combination of the others is refused.
# The Hosmer-Lemeshow test and the groups of a calibration plot (contract 60, plan item 6.4): the rows are ordered by fitted probability and cut at the deciles (ten groups; fewer, at the quantiles of the fitted probabilities that
# differ, when there are ties, and at most one group for each 5 rows); in each group the events observed, the events expected (the sum of the fitted probabilities), the mean fitted probability and the observed rate with its
# exact Clopper-Pearson interval. The statistic is the sum over groups of (observed - expected)^2 / (n pbar (1 - pbar)), compared with chi-squared on groups - 2 df (Hosmer and Lemeshow 1980; it is the same as the sum over events
# and non-events of (O - E)^2 / E). It needs at least 20 rows and 4 groups; an approximate test, whose result depends on the grouping.
calibration_of <- function(y, p, level, target = 10L) {
  n <- length(y)
  if (n < 20L) return(list(unavailable = sprintf("the Hosmer-Lemeshow test needs at least 20 rows (there are %d)", n)))
  g <- min(as.integer(target), n %/% 5L)
  breaks <- unique(stats::quantile(p, probs = seq(0, 1, length.out = g + 1L), names = FALSE))
  if (length(breaks) < 5L) return(list(unavailable = "the fitted probabilities take too few different values to make at least 4 groups"))
  grp <- cut(p, breaks = breaks, include.lowest = TRUE)
  ng <- nlevels(grp)
  raw <- lapply(seq_len(ng), function(k) {
    i <- which(as.integer(grp) == k)
    nk <- length(i); o <- sum(y[i]); e <- sum(p[i])
    list(n = nk, o = o, e = e, pb = e / nk)
  })
  rows <- lapply(raw, function(r) {
    ci <- stats::binom.test(r$o, r$n, conf.level = level)$conf.int
    list(n = r$n, observed = r$o, expected = num(r$e), meanPredicted = num(r$pb), observedRate = num(r$o / r$n), interval = interval(as.numeric(ci)))
  })
  stat <- sum(vapply(raw, function(r) (r$o - r$e)^2 / (r$n * r$pb * (1 - r$pb)), numeric(1)))
  df <- ng - 2L
  list(groups = ng, test = list(statistic = num(stat), df = as.integer(df), p = num(stats::pchisq(stat, df, lower.tail = FALSE))), table = rows,
       lowExpected = sum(vapply(raw, function(r) r$e < 5 || (r$n - r$e) < 5, logical(1))))
}

run_multiple_logistic <- function(r, started) {
  used <- c(r$dependent, r$predictors)
  d <- as.data.frame(stats::setNames(lapply(used, function(id) r$cells[[id]]), paste0("v", seq_along(used))))
  complete <- stats::complete.cases(d)
  d <- d[complete, , drop = FALSE]
  n <- nrow(d); p <- length(r$predictors)
  base <- list(id = r$dependent, n = n, incomplete = sum(!complete))
  result <- (function() {
    if (any(d$v1 != 0 & d$v1 != 1)) return(c(base, list(unavailable = "every value of the variable explained must be 0 (no event) or 1 (an event)", unavailableCode = "not_binary")))
    n1 <- sum(d$v1 == 1)
    base <- c(base, list(events = n1, nonEvents = n - n1))
    if (n1 == 0L || n1 == n) return(c(base, list(unavailable = if (n1 == 0L) "every value is 0: there is no event to model" else "every value is 1: there is no non-event to model", unavailableCode = "constant_y")))
    if (n < p + 2L) return(c(base, list(unavailable = sprintf("%d complete row%s cannot fit %d predictor%s and an intercept with a degree of freedom left", n, if (n == 1L) "" else "s", p, if (p == 1L) "" else "s"), unavailableCode = "too_few_points")))
    fit <- catching(stats::glm(v1 ~ ., family = stats::binomial(), data = d))
    if (is.null(fit$value)) return(c(base, list(unavailable = fit$error, unavailableCode = "error", warnings = fit$warnings)))
    m <- fit$value
    gone <- is.na(stats::coef(m)[-1])
    if (any(gone)) return(c(base, list(unavailable = "a predictor is constant on the complete rows, or a combination of the other predictors, so it has no coefficient of its own", unavailableCode = "collinear", aliased = as.list(r$predictors[gone]))))
    if (any(grepl("numerically 0 or 1", fit$warnings, fixed = TRUE)) || any(abs(stats::coef(summary(m))[, 2]) > 1e3))
      return(c(base, list(unavailable = "the predictors separate the 0s from the 1s (perfect or quasi-complete separation): a coefficient runs to infinity and cannot be estimated", unavailableCode = "separation", warnings = fit$warnings)))
    s <- summary(m)
    co <- stats::coef(s)
    prof <- catching(suppressMessages(stats::confint(m, level = r$level)))
    profiled <- !is.null(prof$value) && is.matrix(prof$value) && !anyNA(prof$value)
    ci <- if (profiled) prof$value else stats::confint.default(m, level = r$level)
    xs <- d[, -1, drop = FALSE]
    vif <- vapply(seq_len(p), function(j) {
      if (p == 1L) return(1)
      1 / (1 - summary(stats::lm(xs[[j]] ~ ., data = xs[, -j, drop = FALSE]))$r.squared)
    }, numeric(1))
    dr <- if (p > 1L) stats::drop1(m, test = "Chisq") else NULL
    lr <- m$null.deviance - m$deviance
    names <- c("Intercept", r$predictors)
    coefficients <- lapply(seq_along(names), function(i) {
      base_c <- list(name = names[i], estimate = num(co[i, 1]), se = num(co[i, 2]), statistic = num(co[i, 3]), p = num(co[i, 4]), interval = interval(ci[i, ]))
      if (i == 1L) return(base_c)
      j <- i - 1L
      lrj <- if (p == 1L) list(statistic = lr, p = stats::pchisq(lr, 1, lower.tail = FALSE)) else list(statistic = dr[j + 1L, "LRT"], p = dr[j + 1L, "Pr(>Chi)"])
      c(base_c, list(vif = num(vif[j]), oddsRatio = list(value = num(exp(co[i, 1])), interval = interval(exp(ci[i, ]))),
                     lrTest = list(statistic = num(lrj$statistic), df = 1L, p = num(lrj$p))))
    })
    p_fit <- stats::fitted(m)
    labels <- paste0(sprintf("v%d = %s", seq_along(used), used), collapse = "; ")
    c(base, list(
      df = as.integer(m$df.residual),
      coefficients = coefficients,
      intervalMethod = if (profiled) "profile" else "wald",
      likelihoodRatio = list(statistic = num(lr), df = as.integer(p), p = num(stats::pchisq(lr, p, lower.tail = FALSE))),
      tjur = num(mean(p_fit[d$v1 == 1]) - mean(p_fit[d$v1 == 0])),
      mcFadden = num(1 - m$deviance / m$null.deviance),
      aic = num(m$aic), deviance = num(m$deviance), nullDeviance = num(m$null.deviance),
      eventsPerPredictor = num(min(n1, n - n1) / p),
      calibration = calibration_of(d$v1, p_fit, r$level, r$calibration_groups),
      warnings = unique(c(fit$warnings, if (!isTRUE(m$converged)) "the fit did not converge", if (!profiled) "the profile-likelihood intervals could not be made; the intervals are Wald intervals")),
      output = paste(c(paste("#", labels), paste(utils::capture.output(print(s)), collapse = "\n"),
                       paste(c(sprintf("%s confidence intervals (%s):", paste0(100 * r$level, "%"), if (profiled) "profile likelihood" else "Wald"), utils::capture.output(print(ci))), collapse = "\n"),
                       paste(c("Odds ratios:", utils::capture.output(print(exp(cbind(OR = stats::coef(m), ci))))), collapse = "\n"),
                       if (!is.null(dr)) paste(c("Likelihood-ratio test of leaving each predictor out:", utils::capture.output(print(dr))), collapse = "\n"),
                       paste(c("Variance inflation factors:", utils::capture.output(print(stats::setNames(vif, paste0("v", seq_len(p) + 1L))))), collapse = "\n")), collapse = "\n\n")
    ))
  })()
  reply(if (is.null(result$unavailable)) "ok" else "failed", "multiple_logistic",
        c(list(level = r$level, dependent = r$dependent, predictors = as.list(r$predictors)), if (r$calibration_groups != 10L) list(calibrationGroups = r$calibration_groups)),
        list(result), started)
}

# ---- Poisson regression (contract 61, plan item 6.8): stats::glm(v1 ~ ., poisson) of a count (a non-negative whole number) on one or more numeric predictors, on the rows where all have a value; options.offset names a variable of
# exposure (time, area, volume: every value above 0) whose log is the offset, so that the model compares rates, not raw counts. The coefficients with Wald z tests and profile-likelihood intervals (Wald when the profile fails), the
# rate ratio of each predictor (exp of the coefficient and of its interval), the likelihood-ratio test of leaving each predictor out (drop1) and of the whole model, the variance inflation factors, McFadden's R squared, the AIC, the
# deviances, the goodness-of-fit test of the residual deviance, and the dispersion (Pearson chi-squared over the residual df: well above 1 means more variation than Poisson allows).
run_multiple_poisson <- function(r, started) {
  used <- c(r$dependent, r$predictors, r$offset)
  d <- as.data.frame(stats::setNames(lapply(used, function(id) r$cells[[id]]), paste0("v", seq_along(used))))
  complete <- stats::complete.cases(d)
  d <- d[complete, , drop = FALSE]
  n <- nrow(d); p <- length(r$predictors)
  base <- list(id = r$dependent, n = n, incomplete = sum(!complete))
  result <- (function() {
    if (any(d$v1 < 0) || any(abs(d$v1 - round(d$v1)) > 1e-8)) return(c(base, list(unavailable = "every value of the variable explained must be a count: a whole number, 0 or more", unavailableCode = "not_count")))
    off <- if (is.null(r$offset)) NULL else d[[length(used)]]
    if (!is.null(off) && any(!(off > 0))) return(c(base, list(unavailable = "every value of the exposure (the offset) must be above 0", unavailableCode = "bad_offset")))
    xs <- d[, seq_len(p) + 1L, drop = FALSE]
    dat <- cbind(d[, 1L, drop = FALSE], xs)
    total <- sum(d$v1)
    base <- c(base, list(total = total, meanCount = num(mean(d$v1))))
    if (total == 0) return(c(base, list(unavailable = "every count is 0: there is nothing to model", unavailableCode = "constant_y")))
    if (n < p + 2L) return(c(base, list(unavailable = sprintf("%d complete row%s cannot fit %d predictor%s and an intercept with a degree of freedom left", n, if (n == 1L) "" else "s", p, if (p == 1L) "" else "s"), unavailableCode = "too_few_points")))
    family <- r$family %||% "poisson"
    vs <- paste0("v", seq_len(p) + 1L)
    if (!is.null(off)) dat$lo <- log(off)
    rhs <- function(terms) stats::as.formula(paste("v1 ~", paste(c(terms, if (!is.null(off)) "offset(lo)"), collapse = " + ")))
    fitf <- function(terms, fam = family) {
      f <- rhs(terms)
      switch(fam, poisson = stats::glm(f, family = stats::poisson(), data = dat), quasipoisson = stats::glm(f, family = stats::quasipoisson(), data = dat), negbin = MASS::glm.nb(f, data = dat))
    }
    fit <- catching(fitf(vs))
    if (is.null(fit$value)) return(c(base, list(unavailable = fit$error, unavailableCode = "error", warnings = fit$warnings)))
    m <- fit$value
    quasi <- family == "quasipoisson"
    gone <- is.na(stats::coef(m)[-1])
    if (any(gone)) return(c(base, list(unavailable = "a predictor is constant on the complete rows, or a combination of the other predictors, so it has no coefficient of its own", unavailableCode = "collinear", aliased = as.list(r$predictors[gone]))))
    s <- summary(m)
    co <- stats::coef(s)
    prof <- catching(suppressMessages(stats::confint(m, level = r$level)))
    profiled <- !is.null(prof$value) && is.matrix(prof$value) && !anyNA(prof$value)
    ci <- if (profiled) prof$value else stats::confint.default(m, level = r$level)
    vif <- vapply(seq_len(p), function(j) {
      if (p == 1L) return(1)
      1 / (1 - summary(stats::lm(xs[[j]] ~ ., data = xs[, -j, drop = FALSE]))$r.squared)
    }, numeric(1))
    dr <- if (p > 1L) stats::drop1(m, test = if (quasi) "F" else "Chisq") else NULL
    # The test of the model: against the model with the intercept (and the offset) alone.
    m0 <- fitf("1")
    mp <- if (family == "poisson") m else stats::glm(rhs(vs), family = stats::poisson(), data = dat)
    disp <- sum(stats::residuals(m, type = "pearson")^2) / m$df.residual
    lr <- if (family == "negbin") 2 * (as.numeric(stats::logLik(m)) - as.numeric(stats::logLik(m0))) else if (quasi) (m0$deviance - m$deviance) / (p * disp) else m0$deviance - m$deviance
    lrp <- if (quasi) stats::pf(lr, p, m$df.residual, lower.tail = FALSE) else stats::pchisq(lr, p, lower.tail = FALSE)
    # The dispersion test (Cameron and Trivedi) from the Poisson fit.
    mu <- stats::fitted(mp)
    aux <- summary(stats::lm(I(((d$v1 - mu)^2 - d$v1) / mu) ~ 0 + mu))$coefficients
    dtest <- list(alpha = num(aux[1, 1]), se = num(aux[1, 2]), statistic = num(aux[1, 3]), df = as.integer(n - 1L), p = num(stats::pt(aux[1, 3], n - 1L, lower.tail = FALSE)))
    pvn <- if (family == "negbin") { st <- max(0, 2 * (as.numeric(stats::logLik(m)) - as.numeric(stats::logLik(mp)))); list(statistic = num(st), p = num(0.5 * stats::pchisq(st, 1, lower.tail = FALSE))) } else NULL
    names <- c("Intercept", r$predictors)
    coefficients <- lapply(seq_along(names), function(i) {
      base_c <- list(name = names[i], estimate = num(co[i, 1]), se = num(co[i, 2]), statistic = num(co[i, 3]), p = num(co[i, 4]), interval = interval(ci[i, ]))
      if (i == 1L) return(base_c)
      j <- i - 1L
      lrj <- if (p == 1L) list(statistic = lr, p = lrp) else if (quasi) list(statistic = dr[j + 1L, "F value"], p = dr[j + 1L, "Pr(>F)"]) else list(statistic = dr[j + 1L, "LRT"], p = dr[j + 1L, "Pr(>Chi)"])
      c(base_c, list(vif = num(vif[j]), rateRatio = list(value = num(exp(co[i, 1])), interval = interval(exp(ci[i, ]))),
                     lrTest = c(list(statistic = num(lrj$statistic), df = 1L, p = num(lrj$p), test = if (quasi) "F" else "chisq"), if (quasi) list(dfResidual = as.integer(m$df.residual)))))
    })
    labels <- paste0(c(sprintf("v%d = %s", seq_along(used), used), sprintf("family = %s", family), if (!is.null(off)) sprintf("offset = log(v%d)", length(used))), collapse = "; ")
    c(base, list(
      df = as.integer(m$df.residual),
      coefficients = coefficients,
      intervalMethod = if (profiled) "profile" else "wald",
      family = family, testKind = if (quasi) "t" else "z",
      likelihoodRatio = c(list(statistic = num(lr), df = as.integer(p), p = num(lrp), test = if (quasi) "F" else "chisq"), if (quasi) list(dfResidual = as.integer(m$df.residual))),
      deviance = num(m$deviance), nullDeviance = num(m0$deviance),
      dispersion = num(disp), dispersionTest = dtest),
      if (!quasi) list(aic = num(m$aic), mcFadden = num(if (family == "negbin") 1 - as.numeric(stats::logLik(m)) / as.numeric(stats::logLik(m0)) else 1 - m$deviance / m0$deviance),
                       goodnessOfFit = list(statistic = num(m$deviance), df = as.integer(m$df.residual), p = num(stats::pchisq(m$deviance, m$df.residual, lower.tail = FALSE)))),
      if (family == "negbin") list(theta = num(m$theta), thetaSe = num(m$SE.theta), poissonVsNegbin = pvn),
      list(
      warnings = unique(c(fit$warnings, if (!isTRUE(m$converged)) "the fit did not converge", if (!profiled) "the profile-likelihood intervals could not be made; the intervals are Wald intervals")),
      output = paste(c(paste("#", labels), paste(utils::capture.output(print(s)), collapse = "\n"),
                       paste(c(sprintf("%s confidence intervals (%s):", paste0(100 * r$level, "%"), if (profiled) "profile likelihood" else "Wald"), utils::capture.output(print(ci))), collapse = "\n"),
                       paste(c("Rate ratios:", utils::capture.output(print(exp(cbind(RR = stats::coef(m), ci))))), collapse = "\n"),
                       if (!is.null(dr)) paste(c("Likelihood-ratio test of leaving each predictor out:", utils::capture.output(print(dr))), collapse = "\n"),
                       sprintf("Dispersion (Pearson chi-squared / residual df): %s; residual deviance %s on %d df (goodness of fit P = %s)", format(disp, digits = 6), format(m$deviance, digits = 6), m$df.residual, format(stats::pchisq(m$deviance, m$df.residual, lower.tail = FALSE), digits = 4)),
                       sprintf("Dispersion test (Cameron and Trivedi, on the Poisson fit): alpha = %s (SE %s), t = %s on %d df, one-sided P = %s", format(aux[1, 1], digits = 6), format(aux[1, 2], digits = 6), format(aux[1, 3], digits = 6), n - 1L, format(stats::pt(aux[1, 3], n - 1L, lower.tail = FALSE), digits = 4)),
                       if (family == "negbin") sprintf("Negative binomial: theta = %s (SE %s); against Poisson: chi-squared = %s, P = %s", format(m$theta, digits = 6), format(m$SE.theta, digits = 4), format(pvn$statistic, digits = 6), format(pvn$p, digits = 4)),
                       paste(c("Variance inflation factors:", utils::capture.output(print(stats::setNames(vif, paste0("v", seq_len(p) + 1L))))), collapse = "\n")), collapse = "\n\n")
    ))
  })()
  reply(if (is.null(result$unavailable)) "ok" else "failed", "multiple_poisson",
        c(list(level = r$level, dependent = r$dependent, predictors = as.list(r$predictors), family = r$family %||% "poisson"), if (!is.null(r$offset)) list(offset = r$offset)),
        list(result), started)
}

# ---- Cox regression with several predictors (contract 91, plan item 8.2): the procedure multiple_cox, the request of multiple_lm (input.design "variables", options.level, options.dependent = the time, options.predictors) and
# options.event, the ID of the variable that holds the event (1) or the censoring (0), neither the time nor a predictor. survival::coxph(Surv(time, event) ~ predictors), Efron ties. One result: `n`, `events`, `censored`,
# `ties` "efron", `coefficients` (one for each predictor: `estimate` log hazard ratio, `se`, `statistic` z, `p`, `interval` of the log hazard ratio (Wald), `hazardRatio` {value, interval} = exp, `vif`, `lrTest` {statistic, df 1,
# p}: the likelihood-ratio test of leaving it out (the model is refitted; with one predictor the test of the model)), `tests` (Likelihood ratio, Wald and Score of the model: {name, statistic, df, p}), `logLik`, `nullLogLik`,
# `aic` (-2 logLik + 2 predictors), `concordance` {value, se}, `proportionalHazards` ({all {statistic, df, p}, byPredictor [{name, statistic, df, p}]} from cox.zph, or {unavailable}). Refused: bad_time (a negative time),
# bad_event (not 0 or 1), no_events, too_few_events (events not above the predictors), collinear (`aliased`), error.
run_multiple_cox <- function(r, started) {
  used <- c(r$dependent, r$predictors, r$event)
  d <- as.data.frame(stats::setNames(lapply(used, function(id) r$cells[[id]]), paste0("v", seq_along(used))))
  complete <- stats::complete.cases(d)
  d <- d[complete, , drop = FALSE]
  n <- nrow(d); p <- length(r$predictors); ev <- d[[length(used)]]
  base <- list(id = r$dependent, n = n, incomplete = sum(!complete))
  result <- (function() {
    if (any(d$v1 < 0)) return(c(base, list(unavailable = "every time must be 0 or more", unavailableCode = "bad_time")))
    if (!all(ev %in% c(0, 1))) return(c(base, list(unavailable = "every value of the event variable must be 1 (the event) or 0 (censored)", unavailableCode = "bad_event")))
    events <- sum(ev)
    base <- c(base, list(events = events, censored = n - events))
    if (events == 0) return(c(base, list(unavailable = "no subject had the event (every time is censored)", unavailableCode = "no_events")))
    if (events <= p) return(c(base, list(unavailable = sprintf("%d event%s cannot fit %d predictor%s", events, if (events == 1) "" else "s", p, if (p == 1L) "" else "s"), unavailableCode = "too_few_events")))
    vs <- paste0("v", seq_len(p) + 1L)
    xs <- d[, seq_len(p) + 1L, drop = FALSE]
    dat <- data.frame(time = d$v1, status = ev, xs)
    rhs <- function(terms) stats::as.formula(paste("survival::Surv(time, status) ~", paste(terms, collapse = " + ")))
    fit <- catching(survival::coxph(rhs(vs), data = dat, ties = "efron"))
    if (is.null(fit$value)) return(c(base, list(unavailable = fit$error, unavailableCode = "error", warnings = fit$warnings)))
    m <- fit$value
    m$call$formula <- rhs(vs)
    gone <- is.na(stats::coef(m))
    if (any(gone)) return(c(base, list(unavailable = "a predictor is constant on the complete rows, or a combination of the other predictors, so it has no coefficient of its own", unavailableCode = "collinear", aliased = as.list(r$predictors[gone]))))
    sm <- summary(m, conf.int = r$level)
    co <- sm$coefficients; ci <- sm$conf.int
    z <- stats::qnorm(1 - (1 - r$level) / 2)
    vif <- vapply(seq_len(p), function(j) {
      if (p == 1L) return(1)
      1 / (1 - summary(stats::lm(xs[[j]] ~ ., data = xs[, -j, drop = FALSE]))$r.squared)
    }, numeric(1))
    ll <- m$loglik[2]; ll0 <- m$loglik[1]
    lrj <- vapply(seq_len(p), function(j) {
      if (p == 1L) return(2 * (ll - ll0))
      f <- catching(survival::coxph(rhs(vs[-j]), data = dat, ties = "efron"))
      if (is.null(f$value)) NA_real_ else 2 * (ll - f$value$loglik[2])
    }, numeric(1))
    names <- r$predictors
    coefficients <- lapply(seq_len(p), function(j) list(
      name = names[j], estimate = num(co[j, "coef"]), se = num(co[j, "se(coef)"]), statistic = num(co[j, "z"]), p = num(co[j, ncol(co)]),
      interval = interval(co[j, "coef"] + c(-1, 1) * z * co[j, "se(coef)"]),
      hazardRatio = list(value = num(ci[j, "exp(coef)"]), interval = interval(c(ci[j, 3], ci[j, 4]))),
      vif = num(vif[j]), lrTest = list(statistic = num(lrj[j]), df = 1L, p = num(stats::pchisq(lrj[j], 1L, lower.tail = FALSE)))))
    test <- function(name, v) list(name = name, statistic = num(unname(v["test"])), df = num(unname(v["df"])), p = num(unname(v["pvalue"])))
    # summary() rounds its Wald statistic: b' V^-1 b is made here.
    wald <- drop(stats::coef(m) %*% solve(stats::vcov(m), stats::coef(m)))
    zph <- catching(survival::cox.zph(m))
    ph <- if (is.null(zph$value)) list(unavailable = zph$error) else {
      tb <- zph$value$table
      allrow <- tb[nrow(tb), ]
      list(all = list(statistic = num(unname(allrow[["chisq"]])), df = num(unname(allrow[["df"]])), p = num(unname(allrow[["p"]]))),
           byPredictor = lapply(seq_len(p), function(j) list(name = names[j], statistic = num(unname(tb[j, "chisq"])), df = num(unname(tb[j, "df"])), p = num(unname(tb[j, "p"])))))
    }
    labels <- paste0(c(sprintf("v%d = %s", seq_along(used), used), "ties = efron"), collapse = "; ")
    c(base, list(
      ties = "efron", coefficients = coefficients,
      tests = list(test("Likelihood ratio test", sm$logtest), list(name = "Wald test", statistic = num(wald), df = num(p), p = num(stats::pchisq(wald, p, lower.tail = FALSE))), test("Score (log-rank) test", sm$sctest)),
      logLik = num(ll), nullLogLik = num(ll0), aic = num(-2 * ll + 2 * p),
      concordance = list(value = num(unname(sm$concordance[1])), se = num(unname(sm$concordance[2]))),
      proportionalHazards = ph,
      warnings = unique(c(fit$warnings, zph$warnings)),
      output = paste(c(paste("#", labels), paste(utils::capture.output(print(sm)), collapse = "\n"),
                       if (!is.null(zph$value)) paste(c("Test of proportional hazards (cox.zph):", utils::capture.output(print(zph$value))), collapse = "\n"),
                       paste(c("Variance inflation factors:", utils::capture.output(print(stats::setNames(vif, vs)))), collapse = "\n")), collapse = "\n\n")
    ))
  })()
  reply(if (is.null(result$unavailable)) "ok" else "failed", "multiple_cox",
        list(level = r$level, dependent = r$dependent, predictors = as.list(r$predictors), event = r$event),
        list(result), started)
}

# ---- Dose-response of proportions (contract 66, plan item 6.6): stats::glm(cbind(r, n - r) ~ x, binomial(link)) of the responders r out of n at each dose x (one row for each dose group), with a logit, probit or complementary
# log-log link. input.design "variables" (the same rows in each variable) with options.dose, options.responders and options.total (IDs); options.link; options.xAt, an extra response in percent whose dose is given besides 50%.
# The coefficients with Wald z tests and profile-likelihood intervals (Wald when the profile fails), the odds ratio of one unit (logit link only), the likelihood-ratio test of the slope, the goodness of fit (residual deviance and Pearson
# chi-squared on the residual df: valid for grouped counts), the dispersion (Pearson over df), the deviance explained, the AIC, and the ED (the dose at a response p): (g(p) - B0) / B1 with the delta-method standard error (as
# MASS::dose.p) and Fieller's interval (the doses x where (B0 + B1 x - g(p))^2 <= z^2 Var(B0 + B1 x); it has no finite limits when the slope is too uncertain). The groups with their exact (Clopper-Pearson) intervals, and the
# fitted curve on a grid of 201 doses with a band from the standard error of the linear predictor.
run_dose_proportion <- function(r, started) {
  x0 <- r$cells[[r$dose]]; r0 <- r$cells[[r$responders]]; n0 <- r$cells[[r$total]]
  keep <- !is.na(x0) & !is.na(r0) & !is.na(n0)
  x <- x0[keep]; resp <- r0[keep]; tot <- n0[keep]
  k <- length(x)
  base <- list(id = r$responders, n = k, incomplete = sum(!keep), link = r$link)
  result <- (function() {
    if (k == 0L) return(c(base, list(unavailable = "no row has a dose, a number of responders and a group size", unavailableCode = "too_few_points")))
    if (any(resp < 0) || any(abs(resp - round(resp)) > 1e-8) || any(tot < 1) || any(abs(tot - round(tot)) > 1e-8) || any(resp > tot))
      return(c(base, list(unavailable = "the responders and the group sizes must be whole numbers, the group size at least 1 and the responders from 0 up to it", unavailableCode = "not_counts")))
    base <- c(base, list(responders = sum(resp), total = sum(tot)))
    if (k < 3L) return(c(base, list(unavailable = sprintf("%d dose group%s: a dose-response curve needs at least 3", k, if (k == 1L) "" else "s"), unavailableCode = "too_few_points")))
    if (all(x == x[1])) return(c(base, list(unavailable = "every dose is the same", unavailableCode = "constant_x")))
    if (sum(resp) == 0 || sum(resp) == sum(tot)) return(c(base, list(unavailable = if (sum(resp) == 0) "no one responded: there is nothing to model" else "everyone responded: there is nothing to model", unavailableCode = "constant_y")))
    if (!any(resp > 0 & resp < tot)) return(c(base, list(unavailable = "every group is all or none: the dose separates the responders completely, so the slope runs to infinity and cannot be estimated", unavailableCode = "separation")))
    lk <- stats::make.link(r$link)
    dat <- data.frame(x = x, r = resp, f = tot - resp)
    quasi <- isTRUE(r$quasi)
    fit <- catching(stats::glm(cbind(r, f) ~ x, family = if (quasi) stats::quasibinomial(link = r$link) else stats::binomial(link = r$link), data = dat))
    if (is.null(fit$value)) return(c(base, list(unavailable = fit$error, unavailableCode = "error", warnings = fit$warnings)))
    m <- fit$value
    s <- summary(m); co <- stats::coef(s)
    if (nrow(co) < 2L) return(c(base, list(unavailable = "R gave no slope", unavailableCode = "error", warnings = fit$warnings)))
    if (any(!is.finite(co[, 2L])) || any(co[, 2L] > 1000)) return(c(base, list(unavailable = "the dose separates the responders (the slope is unbounded), so the fit has no usable estimates", unavailableCode = "separation", warnings = fit$warnings)))
    prof <- if (quasi) list(value = NULL) else catching(suppressMessages(stats::confint(m, level = r$level)))
    profiled <- !is.null(prof$value) && is.matrix(prof$value) && !anyNA(prof$value)
    zc <- if (quasi) stats::qt(1 - (1 - r$level) / 2, m$df.residual) else stats::qnorm(1 - (1 - r$level) / 2)
    ci <- if (profiled) prof$value else if (quasi) cbind(co[, 1L] - zc * co[, 2L], co[, 1L] + zc * co[, 2L]) else stats::confint.default(m, level = r$level)
    b0 <- co[1L, 1L]; b1 <- co[2L, 1L]; vc <- stats::vcov(m)
    if (b1 == 0) return(c(base, list(unavailable = "the slope is exactly 0", unavailableCode = "error")))
    coefficient <- function(i, name) list(name = name, estimate = num(co[i, 1L]), se = num(co[i, 2L]), statistic = num(co[i, 3L]), p = num(co[i, 4L]), interval = interval(ci[i, ]))
    ed_at <- function(prob) {
      g <- lk$linkfun(prob)
      est <- (g - b0) / b1
      grad <- c(-1 / b1, -(g - b0) / b1^2)
      se <- sqrt(drop(t(grad) %*% vc %*% grad))
      A <- b1^2 - zc^2 * vc[2L, 2L]; B <- 2 * (b1 * (b0 - g) - zc^2 * vc[1L, 2L]); C <- (b0 - g)^2 - zc^2 * vc[1L, 1L]
      disc <- B^2 - 4 * A * C
      fieller <- if (A > 0 && disc >= 0) sort((-B + c(-1, 1) * sqrt(disc)) / (2 * A)) else NULL
      list(probability = prob, value = num(est), se = num(se), interval = interval(fieller, "unbounded: the slope is not determined well enough for a finite limit"), intervalDelta = interval(est + c(-1, 1) * zc * se))
    }
    probs <- unique(c(0.5, if (is.null(r$xat)) NULL else r$xat / 100))
    lr <- m$null.deviance - m$deviance
    pear <- sum(stats::residuals(m, type = "pearson")^2)
    dfr <- m$df.residual
    disp <- if (quasi) s$dispersion else pear / dfr
    rate <- resp / tot
    cp <- function(a, b) c(if (a == 0) 0 else stats::qbeta((1 - r$level) / 2, a, b - a + 1), if (a == b) 1 else stats::qbeta(1 - (1 - r$level) / 2, a + 1, b - a))
    groups <- lapply(seq_len(k), function(i) list(x = x[i], n = tot[i], responders = resp[i], rate = num(rate[i]), interval = interval(cp(resp[i], tot[i]))))
    gx <- seq(min(x), max(x), length.out = LM_GRID)
    eta <- b0 + b1 * gx
    seta <- sqrt(vc[1L, 1L] + 2 * gx * vc[1L, 2L] + gx^2 * vc[2L, 2L])
    curve <- list(x = as.list(gx), p = as.list(lk$linkinv(eta)), lower = as.list(lk$linkinv(eta - zc * seta)), upper = as.list(lk$linkinv(eta + zc * seta)))
    labels <- sprintf("responders = %s; group size = %s; dose = %s; link = %s", r$responders, r$total, r$dose, r$link)
    out <- list(
      df = as.integer(dfr),
      groups = groups,
      coefficients = list(coefficient(1L, "Intercept"), coefficient(2L, "Slope")),
      intervalMethod = if (profiled) "profile" else "wald",
      ed = lapply(probs, ed_at),
      likelihoodRatio = if (quasi) list(statistic = num(lr / disp), df = 1L, df2 = as.integer(dfr), p = num(stats::pf(lr / disp, 1L, dfr, lower.tail = FALSE)), kind = "F") else list(statistic = num(lr), df = 1L, p = num(stats::pchisq(lr, 1L, lower.tail = FALSE))),
      goodnessOfFit = if (dfr > 0L) list(statistic = num(m$deviance), df = as.integer(dfr), p = num(stats::pchisq(m$deviance, dfr, lower.tail = FALSE))) else NULL,
      pearson = if (dfr > 0L) list(statistic = num(pear), df = as.integer(dfr), p = num(stats::pchisq(pear, dfr, lower.tail = FALSE))) else NULL,
      dispersion = if (dfr > 0L) num(disp) else NULL,
      devianceExplained = num(1 - m$deviance / m$null.deviance), aic = if (quasi) num(NA, "a quasi-binomial fit has no likelihood, so no AIC") else num(m$aic),
      deviance = num(m$deviance), nullDeviance = num(m$null.deviance),
      curve = curve,
      warnings = unique(c(fit$warnings, if (!isTRUE(m$converged)) "the fit did not converge", if (!profiled && !quasi) "the profile-likelihood intervals could not be made; the intervals are Wald intervals")),
      output = paste(c(paste("#", labels), paste(utils::capture.output(print(s)), collapse = "\n"),
                       paste(c(sprintf("%s confidence intervals (%s):", paste0(100 * r$level, "%"), if (profiled) "profile likelihood" else "Wald"), utils::capture.output(print(ci))), collapse = "\n"),
                       paste(vapply(lapply(probs, ed_at), function(e) sprintf("ED%s: dose %s (SE %s, delta method); Fieller %s interval %s", format(100 * e$probability), format(e$value, digits = 6), format(e$se, digits = 4), paste0(100 * r$level, "%"), if (is.numeric(e$interval[[1L]])) paste0("[", format(e$interval[[1L]], digits = 6), ", ", format(e$interval[[2L]], digits = 6), "]") else "unbounded"), ""), collapse = "\n"),
                       if (quasi) sprintf("Quasi-binomial: dispersion %s (Pearson chi-squared / df), standard errors scaled by its square root; F test of the slope: F %s on 1 and %d df, P = %s; %s intervals use the t quantile %s", format(disp, digits = 6), format(lr / disp, digits = 6), dfr, format(stats::pf(lr / disp, 1, dfr, lower.tail = FALSE), digits = 4), paste0(100 * r$level, "%"), format(zc, digits = 6)),
                       sprintf("Likelihood-ratio test of the slope: chi-squared %s on 1 df, P = %s; goodness of fit: residual deviance %s and Pearson chi-squared %s on %d df, dispersion %s", format(lr, digits = 6), format(stats::pchisq(lr, 1, lower.tail = FALSE), digits = 4), format(m$deviance, digits = 6), format(pear, digits = 6), dfr, if (dfr > 0L) format(pear / dfr, digits = 6) else "not available")), collapse = "\n\n")
    )
    c(base, if (quasi) list(quasi = TRUE, testKind = "t"), Filter(Negate(is.null), out))
  })()
  reply(if (is.null(result$unavailable)) "ok" else "failed", "dose_proportion",
        c(list(level = r$level, dose = r$dose, responders = r$responders, total = r$total, link = r$link), if (!is.null(r$xat)) list(xAt = r$xat), if (isTRUE(r$quasi)) list(quasi = TRUE)),
        list(result), started)
}

# ---- Ordinal regression (contract 65, plan item 6.12): MASS::polr (the proportional-odds, cumulative-logit model) of a variable with 3 to 10 different values, ordered by value, on one or more numeric predictors, on the
# rows where all have a value. logit P(y <= j) = zeta_j - (B1 X1 + ...): one coefficient for each predictor, exp(B) the odds ratio of being in a higher category for one unit, the same at every cut; and one threshold for
# each cut between neighbouring categories. The coefficients have Wald z tests (polr gives t values and no P) and profile-likelihood intervals (Wald when the profile fails); the likelihood-ratio test of each predictor refits
# without it (1 df) and of the model is against the thresholds alone (df = predictors). The proportional-odds assumption is tested by Brant's Wald test, written here from the formula (Brant 1990): the k - 1 binary logistic
# regressions of y > cut, their joint covariance (X'W_j X)^-1 X'W_jl X (X'W_l X)^-1 with W_j = diag(p_j (1 - p_j)) and W_jl = diag(p_l (1 - p_j)) for j < l, and a Wald test that the slopes of neighbouring cuts are equal, for
# all predictors (df = predictors (k - 2)) and for each (df = k - 2). McFadden's R squared, the AIC and the classification table as for the multinomial regression.
run_multiple_ordinal <- function(r, started) {
  used <- c(r$dependent, r$predictors)
  d <- as.data.frame(stats::setNames(lapply(used, function(id) r$cells[[id]]), paste0("v", seq_along(used))))
  complete <- stats::complete.cases(d)
  d <- d[complete, , drop = FALSE]
  n <- nrow(d); p <- length(r$predictors)
  base <- list(id = r$dependent, n = n, incomplete = sum(!complete))
  result <- (function() {
    cats <- sort(unique(d$v1)); k <- length(cats)
    counts <- as.integer(table(factor(d$v1, levels = cats)))
    base <- c(base, list(categories = lapply(seq_len(k), function(i) list(value = cats[i], n = counts[i]))))
    if (k < 3L) return(c(base, list(unavailable = sprintf("the variable explained has %d different value%s: an ordinal regression needs 3 or more (the logistic regression is for 2)", k, if (k == 1L) "" else "s"), unavailableCode = "too_few_categories")))
    if (k > 10L) return(c(base, list(unavailable = sprintf("the variable explained has %d different values: an ordinal regression is for at most 10 categories (is it a measurement?)", k), unavailableCode = "too_many_categories")))
    if (n < p + k) return(c(base, list(unavailable = sprintf("%d complete rows cannot fit %d predictor%s and %d thresholds with a degree of freedom left: at least %d are needed", n, p, if (p == 1L) "" else "s", k - 1L, p + k), unavailableCode = "too_few_points")))
    xs <- d[, seq_len(p) + 1L, drop = FALSE]
    gone <- is.na(stats::coef(stats::lm(seq_len(n) ~ ., data = xs))[-1])
    if (any(gone)) return(c(base, list(unavailable = "a predictor is constant on the complete rows, or a combination of the other predictors, so it has no coefficient of its own", unavailableCode = "collinear", aliased = as.list(r$predictors[gone]))))
    dat <- data.frame(y = factor(d$v1, levels = cats, ordered = TRUE), xs)
    vs <- paste0("v", seq_len(p) + 1L)
    fitf <- function(rhs) MASS::polr(stats::as.formula(paste("y ~", rhs)), data = dat, Hess = TRUE, method = "logistic")
    fit <- catching(fitf(paste(vs, collapse = " + ")))
    if (is.null(fit$value)) return(c(base, list(unavailable = fit$error, unavailableCode = "error", warnings = fit$warnings)))
    m <- fit$value
    sm <- catching(summary(m))
    if (is.null(sm$value)) return(c(base, list(unavailable = sm$error, unavailableCode = "error", warnings = fit$warnings)))
    co <- sm$value$coefficients
    if (any(!is.finite(co[, 2L])) || any(co[, 2L] > 1000)) return(c(base, list(unavailable = "the predictors separate the categories (a coefficient is unbounded), so the fit has no usable estimates", unavailableCode = "separation", warnings = fit$warnings)))
    prof <- catching(suppressMessages(stats::confint(m, level = r$level)))
    profiled <- !is.null(prof$value) && !anyNA(prof$value)
    ci <- if (profiled) { x <- prof$value; if (!is.matrix(x)) x <- matrix(x, nrow = 1L, dimnames = list(vs, NULL)); x } else cbind(co[vs, 1L] - stats::qnorm((1 + r$level) / 2) * co[vs, 2L], co[vs, 1L] + stats::qnorm((1 + r$level) / 2) * co[vs, 2L])
    m0 <- fitf("1")
    lr <- m0$deviance - m$deviance
    ll <- -m$deviance / 2; ll0 <- -m0$deviance / 2
    vif <- vapply(seq_len(p), function(j) { if (p == 1L) return(1); 1 / (1 - summary(stats::lm(xs[[j]] ~ ., data = xs[, -j, drop = FALSE]))$r.squared) }, numeric(1))
    coefficients <- lapply(seq_len(p), function(j) {
      red <- if (p == 1L) m0 else fitf(paste(vs[-j], collapse = " + "))
      st <- max(0, red$deviance - m$deviance)
      est <- co[j, 1L]; se <- co[j, 2L]; zv <- est / se
      list(name = r$predictors[j], estimate = num(est), se = num(se), statistic = num(zv), p = num(2 * stats::pnorm(-abs(zv))), interval = interval(ci[j, ]),
           oddsRatio = list(value = num(exp(est)), interval = interval(exp(ci[j, ]))), vif = num(vif[j]),
           lrTest = list(statistic = num(st), df = 1L, p = num(stats::pchisq(st, 1L, lower.tail = FALSE))))
    })
    th <- co[seq_len(k - 1L) + p, , drop = FALSE]
    thresholds <- lapply(seq_len(k - 1L), function(j) list(name = sprintf("%s|%s", format(cats[j]), format(cats[j + 1L])), estimate = num(th[j, 1L]), se = num(th[j, 2L])))
    pred <- stats::predict(m)
    tab <- table(factor(dat$y, levels = cats), factor(pred, levels = cats))
    classification <- list(categories = as.list(cats), counts = lapply(seq_len(k), function(i) as.list(as.integer(tab[i, ]))), accuracy = num(mean(as.character(pred) == as.character(dat$y))), commonest = num(max(counts) / n))
    # Brant's test of the proportional-odds assumption.
    brant <- (function() {
      X <- cbind(1, as.matrix(xs)); q <- p + 1L; mc <- k - 1L
      fits <- lapply(cats[-k], function(cj) catching(stats::glm(as.numeric(d$v1 > cj) ~ ., family = stats::binomial(), data = xs)))
      if (any(vapply(fits, function(f) is.null(f$value) || length(f$warnings) > 0L || !isTRUE(f$value$converged), TRUE))) return(list(unavailable = "a binary logistic regression for one of the cuts did not fit cleanly (the cut leaves too few rows on one side, or the predictors separate it)"))
      pis <- vapply(fits, function(f) stats::fitted(f$value), numeric(n))
      bs <- lapply(fits, function(f) stats::coef(f$value))
      Ainv <- lapply(seq_len(mc), function(j) solve(crossprod(X, X * (pis[, j] * (1 - pis[, j])))))
      V <- matrix(0, mc * q, mc * q)
      blk <- function(j) ((j - 1L) * q + 1L):(j * q)
      for (j in seq_len(mc)) for (l in j:mc) {
        Vjl <- if (j == l) Ainv[[j]] else Ainv[[j]] %*% crossprod(X, X * (pis[, l] * (1 - pis[, j]))) %*% Ainv[[l]]
        V[blk(j), blk(l)] <- Vjl; V[blk(l), blk(j)] <- t(Vjl)
      }
      b <- unlist(bs)
      wald <- function(preds) {
        rows <- do.call(rbind, lapply(preds, function(t) do.call(rbind, lapply(seq_len(mc - 1L), function(j) { e <- numeric(mc * q); e[(j - 1L) * q + t + 1L] <- 1; e[j * q + t + 1L] <- -1; e }))))
        db <- rows %*% b; dv <- rows %*% V %*% t(rows)
        st <- as.numeric(t(db) %*% solve(dv, db))
        list(statistic = num(st), df = as.integer(nrow(rows)), p = num(stats::pchisq(st, nrow(rows), lower.tail = FALSE)))
      }
      tr <- catching(list(all = wald(seq_len(p)), byPredictor = lapply(seq_len(p), function(t) c(list(name = r$predictors[t]), wald(t)))))
      if (is.null(tr$value)) return(list(unavailable = "the covariance of the binary regressions could not be inverted"))
      tr$value
    })()
    labels <- paste0(c(sprintf("v%d = %s", seq_along(used), used), "categories in the order of their values"), collapse = "; ")
    c(base, list(
      df = as.integer(n - length(m$coefficients) - length(m$zeta)),
      coefficients = coefficients, thresholds = thresholds,
      intervalMethod = if (profiled) "profile" else "wald",
      likelihoodRatio = list(statistic = num(lr), df = as.integer(p), p = num(stats::pchisq(lr, p, lower.tail = FALSE))),
      mcFadden = num(1 - ll / ll0), aic = num(stats::AIC(m)), deviance = num(m$deviance), nullDeviance = num(m0$deviance),
      classification = classification, proportionalOdds = brant,
      warnings = unique(c(fit$warnings, if (!profiled) "the profile-likelihood intervals could not be made; the intervals are Wald intervals")),
      output = paste(c(paste("#", labels), paste(utils::capture.output(print(sm$value)), collapse = "\n"),
                       paste(c(sprintf("%s confidence intervals (%s):", paste0(100 * r$level, "%"), if (profiled) "profile likelihood" else "Wald"), utils::capture.output(print(ci))), collapse = "\n"),
                       paste(c("Odds ratios of a higher category:", utils::capture.output(print(exp(cbind(OR = stats::coef(m), ci))))), collapse = "\n"),
                       paste(c("Likelihood-ratio test of leaving each predictor out:", vapply(coefficients, function(c) sprintf("%s: chi-squared %s on 1 df, P = %s", c$name, format(c$lrTest$statistic, digits = 6), format(c$lrTest$p, digits = 4)), "")), collapse = "\n"),
                       sprintf("Likelihood-ratio test of the model: chi-squared %s on %d df, P = %s; McFadden R squared %s; AIC %s", format(lr, digits = 6), p, format(stats::pchisq(lr, p, lower.tail = FALSE), digits = 4), format(1 - ll / ll0, digits = 4), format(stats::AIC(m), digits = 6)),
                       if (is.null(brant$unavailable)) sprintf("Brant test of proportional odds: chi-squared %s on %d df, P = %s", format(brant$all$statistic, digits = 6), brant$all$df, format(brant$all$p, digits = 4)) else paste("Brant test of proportional odds not made:", brant$unavailable),
                       paste(c(sprintf("Classification (rows observed, columns predicted); accuracy %s, the commonest category alone %s:", format(mean(as.character(pred) == as.character(dat$y)), digits = 4), format(max(counts) / n, digits = 4)), utils::capture.output(print(tab))), collapse = "\n")), collapse = "\n\n")
    ))
  })()
  reply(if (is.null(result$unavailable)) "ok" else "failed", "multiple_ordinal",
        list(level = r$level, dependent = r$dependent, predictors = as.list(r$predictors)),
        list(result), started)
}

# ---- Multinomial regression (contract 64, plan item 6.11): nnet::multinom of a variable with 3 to 10 different values (unordered categories, coded by numbers) on one or more numeric predictors, on the rows where all have a
# value. One category is the reference (options.reference, a value of the variable; default the smallest); each other category has its own coefficients, the log of the odds of that category against the reference. Wald z tests
# and intervals (multinom has no profile likelihood); exp(B) is the relative risk ratio. The likelihood-ratio test of each predictor refits the model without it (df = categories - 1), and of the model against the intercepts alone
# (df = (categories - 1) predictors). McFadden's R squared, the AIC, and the classification table of the predicted (most probable) category against the observed with its accuracy and that of always guessing the commonest one.
run_multiple_multinomial <- function(r, started) {
  used <- c(r$dependent, r$predictors)
  d <- as.data.frame(stats::setNames(lapply(used, function(id) r$cells[[id]]), paste0("v", seq_along(used))))
  complete <- stats::complete.cases(d)
  d <- d[complete, , drop = FALSE]
  n <- nrow(d); p <- length(r$predictors)
  base <- list(id = r$dependent, n = n, incomplete = sum(!complete))
  result <- (function() {
    cats <- sort(unique(d$v1)); k <- length(cats)
    counts <- as.integer(table(factor(d$v1, levels = cats)))
    base <- c(base, list(categories = lapply(seq_len(k), function(i) list(value = cats[i], n = counts[i]))))
    if (k < 3L) return(c(base, list(unavailable = sprintf("the variable explained has %d different value%s: a multinomial regression needs 3 or more (the logistic regression is for 2)", k, if (k == 1L) "" else "s"), unavailableCode = "too_few_categories")))
    if (k > 10L) return(c(base, list(unavailable = sprintf("the variable explained has %d different values: a multinomial regression is for at most 10 categories (is it a measurement?)", k), unavailableCode = "too_many_categories")))
    ref <- r$reference %||% cats[1L]
    if (!any(cats == ref)) return(c(base, list(unavailable = "the reference category is not a value of the variable explained", unavailableCode = "bad_reference")))
    lv <- c(ref, cats[cats != ref])
    base <- c(base, list(reference = ref))
    if (n < (k - 1L) * (p + 1L) + 1L) return(c(base, list(unavailable = sprintf("%d complete rows cannot fit %d categories against the reference with %d predictor%s and an intercept each: at least %d are needed", n, k - 1L, p, if (p == 1L) "" else "s", (k - 1L) * (p + 1L) + 1L), unavailableCode = "too_few_points")))
    xs <- d[, seq_len(p) + 1L, drop = FALSE]
    gone <- is.na(stats::coef(stats::lm(seq_len(n) ~ ., data = xs))[-1])
    if (any(gone)) return(c(base, list(unavailable = "a predictor is constant on the complete rows, or a combination of the other predictors, so it has no coefficient of its own", unavailableCode = "collinear", aliased = as.list(r$predictors[gone]))))
    dat <- data.frame(y = factor(d$v1, levels = lv), xs)
    fitf <- function(rhs) nnet::multinom(stats::as.formula(paste("y ~", rhs)), data = dat, trace = FALSE, maxit = 1000L, Hess = TRUE)
    vs <- paste0("v", seq_len(p) + 1L)
    fit <- catching(fitf(paste(vs, collapse = " + ")))
    if (is.null(fit$value)) return(c(base, list(unavailable = fit$error, unavailableCode = "error", warnings = fit$warnings)))
    m <- fit$value
    sm <- catching(summary(m))
    if (is.null(sm$value) || is.null(sm$value$standard.errors)) return(c(base, list(unavailable = sm$error %||% "R could not find the standard errors", unavailableCode = "error", warnings = fit$warnings)))
    cf <- sm$value$coefficients; se <- sm$value$standard.errors
    if (!is.matrix(cf)) { cf <- t(cf); se <- t(se); rownames(cf) <- rownames(se) <- lv[2L] }
    if (any(!is.finite(se)) || any(se > 1000)) return(c(base, list(unavailable = "the predictors separate the categories (a coefficient is unbounded), so the fit has no usable estimates", unavailableCode = "separation", warnings = fit$warnings)))
    z <- stats::qnorm((1 + r$level) / 2)
    tz <- cf / se; tp <- 2 * stats::pnorm(-abs(tz))
    tn <- c("Intercept", r$predictors)
    models <- lapply(seq_len(k - 1L), function(i) list(value = lv[i + 1L], coefficients = lapply(seq_along(tn), function(j) {
      b <- list(name = tn[j], estimate = num(cf[i, j]), se = num(se[i, j]), statistic = num(tz[i, j]), p = num(tp[i, j]), interval = interval(c(cf[i, j] - z * se[i, j], cf[i, j] + z * se[i, j])))
      if (j == 1L) b else c(b, list(relativeRisk = list(value = num(exp(cf[i, j])), interval = interval(exp(c(cf[i, j] - z * se[i, j], cf[i, j] + z * se[i, j]))))))
    })))
    m0 <- fitf("1")
    ll <- -m$deviance / 2; ll0 <- -m0$deviance / 2
    lr <- m0$deviance - m$deviance
    vif <- vapply(seq_len(p), function(j) { if (p == 1L) return(1); 1 / (1 - summary(stats::lm(xs[[j]] ~ ., data = xs[, -j, drop = FALSE]))$r.squared) }, numeric(1))
    tests <- lapply(seq_len(p), function(j) {
      red <- if (p == 1L) m0 else fitf(paste(vs[-j], collapse = " + "))
      st <- max(0, red$deviance - m$deviance)
      list(name = r$predictors[j], vif = num(vif[j]), lrTest = list(statistic = num(st), df = as.integer(k - 1L), p = num(stats::pchisq(st, k - 1L, lower.tail = FALSE))))
    })
    pred <- stats::predict(m)
    tab <- table(factor(dat$y, levels = lv), factor(pred, levels = lv))
    classification <- list(categories = as.list(lv), counts = lapply(seq_len(k), function(i) as.list(as.integer(tab[i, ]))), accuracy = num(mean(pred == dat$y)), commonest = num(max(counts) / n))
    labels <- paste0(c(sprintf("v%d = %s", seq_along(used), used), sprintf("reference category = %s", format(ref))), collapse = "; ")
    c(base, list(
      df = as.integer(m$edf), coefficientsBy = "category",
      models = models, predictors = tests, intervalMethod = "wald",
      likelihoodRatio = list(statistic = num(lr), df = as.integer((k - 1L) * p), p = num(stats::pchisq(lr, (k - 1L) * p, lower.tail = FALSE))),
      mcFadden = num(1 - ll / ll0), aic = num(m$AIC), deviance = num(m$deviance), nullDeviance = num(m0$deviance),
      classification = classification,
      warnings = unique(c(fit$warnings, if (isTRUE(m$convergence == 1L)) "the fit did not converge in 1000 iterations")),
      output = paste(c(paste("#", labels), paste(utils::capture.output(print(sm$value)), collapse = "\n"),
                       paste(c("Relative risk ratios:", utils::capture.output(print(exp(cf)))), collapse = "\n"),
                       paste(c("Likelihood-ratio test of leaving each predictor out (all categories together):", vapply(tests, function(t) sprintf("%s: chi-squared %s on %d df, P = %s", t$name, format(t$lrTest$statistic, digits = 6), k - 1L, format(t$lrTest$p, digits = 4)), "")), collapse = "\n"),
                       sprintf("Likelihood-ratio test of the model: chi-squared %s on %d df, P = %s; McFadden R squared %s; AIC %s", format(lr, digits = 6), (k - 1L) * p, format(stats::pchisq(lr, (k - 1L) * p, lower.tail = FALSE), digits = 4), format(1 - ll / ll0, digits = 4), format(m$AIC, digits = 6)),
                       paste(c(sprintf("Classification (rows observed, columns predicted); accuracy %s, the commonest category alone %s:", format(mean(pred == dat$y), digits = 4), format(max(counts) / n, digits = 4)), utils::capture.output(print(tab))), collapse = "\n")), collapse = "\n\n")
    ))
  })()
  reply(if (is.null(result$unavailable)) "ok" else "failed", "multiple_multinomial",
        c(list(level = r$level, dependent = r$dependent, predictors = as.list(r$predictors)), if (!is.null(r$reference)) list(reference = r$reference)),
        list(result), started)
}

# ---- Gamma regression (contract 63, plan item 6.10): stats::glm(v1 ~ ., Gamma("log")) of a positive, right-skewed variable (concentration, time, size) on one or more numeric predictors, on the rows where all have
# a value. The model is on the original scale: the mean of Y is exp(B0 + B1 X1 + ...), so exp(B) is the factor by which one unit of a predictor multiplies the mean of Y (`rateRatio`, the ratio of means). The dispersion
# (Pearson chi-squared over the residual df, as summary.glm) is estimated, so the coefficients have t tests and the likelihood-free F tests of drop1 and of the model; the intervals are by profile likelihood (Wald t when
# it fails). The variance of Y is the dispersion times the square of its mean (a constant coefficient of variation, sqrt(dispersion)). `devianceExplained` is 1 - deviance / null deviance.
run_multiple_gamma <- function(r, started) {
  used <- c(r$dependent, r$predictors)
  d <- as.data.frame(stats::setNames(lapply(used, function(id) r$cells[[id]]), paste0("v", seq_along(used))))
  complete <- stats::complete.cases(d)
  d <- d[complete, , drop = FALSE]
  n <- nrow(d); p <- length(r$predictors)
  base <- list(id = r$dependent, n = n, incomplete = sum(!complete))
  result <- (function() {
    if (any(!(d$v1 > 0))) return(c(base, list(unavailable = "every value of the variable explained must be above 0", unavailableCode = "nonpositive_y")))
    base <- c(base, list(meanCount = num(mean(d$v1))))
    if (n < p + 2L) return(c(base, list(unavailable = sprintf("%d complete row%s cannot fit %d predictor%s and an intercept with a degree of freedom left", n, if (n == 1L) "" else "s", p, if (p == 1L) "" else "s"), unavailableCode = "too_few_points")))
    if (all(d$v1 == d$v1[1])) return(c(base, list(unavailable = "the variable explained has the same value in every complete row", unavailableCode = "constant_y")))
    xs <- d[, seq_len(p) + 1L, drop = FALSE]
    fit <- catching(stats::glm(v1 ~ ., family = stats::Gamma(link = "log"), data = d))
    if (is.null(fit$value)) return(c(base, list(unavailable = fit$error, unavailableCode = "error", warnings = fit$warnings)))
    m <- fit$value
    gone <- is.na(stats::coef(m)[-1])
    if (any(gone)) return(c(base, list(unavailable = "a predictor is constant on the complete rows, or a combination of the other predictors, so it has no coefficient of its own", unavailableCode = "collinear", aliased = as.list(r$predictors[gone]))))
    s <- summary(m)
    co <- stats::coef(s)
    prof <- catching(suppressMessages(stats::confint(m, level = r$level)))
    profiled <- !is.null(prof$value) && is.matrix(prof$value) && !anyNA(prof$value)
    ci <- if (profiled) prof$value else stats::confint.default(m, level = r$level)
    vif <- vapply(seq_len(p), function(j) {
      if (p == 1L) return(1)
      1 / (1 - summary(stats::lm(xs[[j]] ~ ., data = xs[, -j, drop = FALSE]))$r.squared)
    }, numeric(1))
    dr <- if (p > 1L) stats::drop1(m, test = "F") else NULL
    m0 <- stats::glm(v1 ~ 1, family = stats::Gamma(link = "log"), data = d)
    disp <- sum(stats::residuals(m, type = "pearson")^2) / m$df.residual
    fm <- ((m0$deviance - m$deviance) / p) / disp
    fp <- stats::pf(fm, p, m$df.residual, lower.tail = FALSE)
    names <- c("Intercept", r$predictors)
    coefficients <- lapply(seq_along(names), function(i) {
      base_c <- list(name = names[i], estimate = num(co[i, 1]), se = num(co[i, 2]), statistic = num(co[i, 3]), p = num(co[i, 4]), interval = interval(ci[i, ]))
      if (i == 1L) return(base_c)
      j <- i - 1L
      lrj <- if (p == 1L) list(statistic = fm, p = fp) else list(statistic = dr[j + 1L, "F value"], p = dr[j + 1L, "Pr(>F)"])
      c(base_c, list(vif = num(vif[j]), rateRatio = list(value = num(exp(co[i, 1])), interval = interval(exp(ci[i, ]))),
                     lrTest = list(statistic = num(lrj$statistic), df = 1L, p = num(lrj$p), test = "F", dfResidual = as.integer(m$df.residual))))
    })
    labels <- paste0(c(sprintf("v%d = %s", seq_along(used), used), "family = Gamma(link = \"log\")"), collapse = "; ")
    c(base, list(
      df = as.integer(m$df.residual),
      coefficients = coefficients,
      intervalMethod = if (profiled) "profile" else "wald",
      family = "gamma", testKind = "t",
      likelihoodRatio = list(statistic = num(fm), df = as.integer(p), p = num(fp), test = "F", dfResidual = as.integer(m$df.residual)),
      deviance = num(m$deviance), nullDeviance = num(m0$deviance), devianceExplained = num(1 - m$deviance / m0$deviance),
      dispersion = num(disp), aic = num(m$aic),
      warnings = unique(c(fit$warnings, if (!isTRUE(m$converged)) "the fit did not converge", if (!profiled) "the profile-likelihood intervals could not be made; the intervals are Wald intervals")),
      output = paste(c(paste("#", labels), paste(utils::capture.output(print(s)), collapse = "\n"),
                       paste(c(sprintf("%s confidence intervals (%s):", paste0(100 * r$level, "%"), if (profiled) "profile likelihood" else "Wald"), utils::capture.output(print(ci))), collapse = "\n"),
                       paste(c("Ratios of means:", utils::capture.output(print(exp(cbind(Ratio = stats::coef(m), ci))))), collapse = "\n"),
                       if (!is.null(dr)) paste(c("F test of leaving each predictor out:", utils::capture.output(print(dr))), collapse = "\n"),
                       sprintf("F test of the model: %s on %d and %d df, P = %s; deviance explained %s; dispersion (Pearson chi-squared / residual df) %s", format(fm, digits = 6), p, m$df.residual, format(fp, digits = 4), format(1 - m$deviance / m0$deviance, digits = 4), format(disp, digits = 6)),
                       paste(c("Variance inflation factors:", utils::capture.output(print(stats::setNames(vif, paste0("v", seq_len(p) + 1L))))), collapse = "\n")), collapse = "\n\n")
    ))
  })()
  reply(if (is.null(result$unavailable)) "ok" else "failed", "multiple_gamma",
        list(level = r$level, dependent = r$dependent, predictors = as.list(r$predictors), family = "gamma"),
        list(result), started)
}

# ---- Multiple linear regression (stats::lm) of one variable on one or more others, on the rows where all of them have a value: the coefficients with t tests and intervals, the variance
# inflation factor of each predictor (1 / (1 - R squared of it on the other predictors); 1 with a single predictor), R squared, adjusted R squared, the residual standard error and the
# F test of the whole model. A predictor that is constant on those rows, or a combination of the others, has no coefficient: the fit is refused and the predictors are named (`aliased`).
# Since contract 40: options.origin fits lm(v1 ~ 0 + .) (no intercept; R squared and the F test about 0, n - p residual df), and options.power fits a power of the
# dependent variable (every value of it in the complete rows above 0; no Box-Cox then).
run_multiple_lm <- function(r, started) {
  origin <- isTRUE(r$origin); power <- r$power %||% 1
  used <- c(r$dependent, r$predictors)
  d <- as.data.frame(stats::setNames(lapply(used, function(id) r$cells[[id]]), paste0("v", seq_along(used))))
  complete <- stats::complete.cases(d)
  d <- d[complete, , drop = FALSE]
  n <- nrow(d)
  p <- length(r$predictors)
  terms <- r$predictors
  if (isTRUE(r$interactions)) {
    # Contract 75: every pair of predictors as a product term, the predictors centred at their means on the complete rows first (so the coefficient of a predictor is its effect at the mean of the others).
    for (j in seq_len(p)) d[[j + 1L]] <- d[[j + 1L]] - mean(d[[j + 1L]])
    pr <- utils::combn(p, 2L)
    for (k in seq_len(ncol(pr))) {
      d[[paste0("v", p + 1L + k)]] <- d[[pr[1L, k] + 1L]] * d[[pr[2L, k] + 1L]]
      terms <- c(terms, paste(r$predictors[pr[1L, k]], r$predictors[pr[2L, k]], sep = " \u00d7 "))
    }
    p <- length(terms)
  }
  base <- list(id = r$dependent, n = n, incomplete = sum(!complete))
  result <- (function() {
    k <- p + if (origin) 0L else 1L
    if (n < k + 1L) return(c(base, list(unavailable = sprintf("%d complete row%s cannot fit %d predictor%s%s with a degree of freedom left: at least %d are needed", n, if (n == 1L) "" else "s", p, if (p == 1L) "" else "s", if (origin) "" else " and the intercept", k + 1L), unavailableCode = "too_few_points")))
    if (!origin && all(d$v1 == d$v1[1])) return(c(base, list(unavailable = "the dependent variable has the same value in every complete row", unavailableCode = "constant_y")))
    if (power != 1) {
      if (!all(d$v1 > 0)) return(c(base, list(unavailable = "a power of the dependent variable needs every value of it above 0", unavailableCode = "nonpositive_y")))
      d$v1 <- power_of(d$v1, power)
    }
    fit <- catching(if (origin) stats::lm(v1 ~ 0 + ., data = d) else stats::lm(v1 ~ ., data = d))
    if (is.null(fit$value)) return(c(base, list(unavailable = fit$error, unavailableCode = "error", warnings = fit$warnings)))
    m <- fit$value
    gone <- is.na(if (origin) stats::coef(m) else stats::coef(m)[-1])
    if (any(gone)) return(c(base, list(unavailable = "a predictor is constant on the complete rows, or a combination of the other predictors, so it has no coefficient of its own", unavailableCode = "collinear", aliased = as.list(terms[gone]))))
    s <- summary(m)
    co <- stats::coef(s)
    ci <- stats::confint(m, level = r$level)
    xs <- d[, -1, drop = FALSE]
    vif <- vapply(seq_len(p), function(j) {
      if (p == 1L) return(1)
      r2 <- summary(stats::lm(xs[[j]] ~ ., data = xs[, -j, drop = FALSE]))$r.squared
      1 / (1 - r2)
    }, numeric(1))
    names <- c(if (!origin) "Intercept", terms)
    first <- if (origin) 0L else 1L
    coefficients <- lapply(seq_along(names), function(i) {
      j <- i - first
      sc <- if (i > first && !origin) stats::sd(xs[[j]]) / stats::sd(d$v1) else NA_real_
      c(list(name = names[i], estimate = num(co[i, 1]), se = num(co[i, 2]), statistic = num(co[i, 3]), p = num(co[i, 4]), interval = interval(ci[i, ])),
        if (i > first) list(vif = num(vif[j])) else list(),
        if (is.finite(sc)) list(beta = num(co[i, 1] * sc), betaSe = num(co[i, 2] * sc), betaInterval = interval(ci[i, ] * sc),
                                partial = num(co[i, 3] / sqrt(co[i, 3]^2 + m$df.residual)), semipartial = num(co[i, 3] * sqrt((1 - s$r.squared) / m$df.residual))) else list())
    })
    f <- s$fstatistic
    labels <- paste0(c(sprintf("v%d = %s", seq_along(used), used), if (power != 1) sprintf("v1 fitted as %s", sub("y", "v1", power_label(power), fixed = TRUE)), if (origin) "no intercept (through the origin)", if (isTRUE(r$interactions)) "predictors centred at their means; every pair multiplied (interactions)"), collapse = "; ")
    checks <- lm_diagnostics(m, which(complete) - 1L, NULL, do.call(paste, c(unname(as.list(xs)), sep = "\r")), as.matrix(xs), names, level = r$level, with_box_cox = !origin && power == 1)
    beta_text <- if (origin) NULL else {
      sdx <- vapply(xs, stats::sd, numeric(1)); sdy <- stats::sd(d$v1)
      tt <- co[-1, 3]
      paste(c("Standardised coefficients (b sd(x) / sd(y)), partial and semipartial correlations:",
              utils::capture.output(print(data.frame(beta = co[-1, 1] * sdx / sdy, partial = tt / sqrt(tt^2 + m$df.residual), semipartial = tt * sqrt((1 - s$r.squared) / m$df.residual), row.names = paste0("v", seq_len(p) + 1L))))), collapse = "\n")
    }
    c(base, list(
      df = as.integer(m$df.residual),
      coefficients = coefficients,
      rSquared = num(s$r.squared), adjustedRSquared = num(s$adj.r.squared), sigma = num(s$sigma),
      fTest = list(statistic = num(f[1]), df1 = as.integer(f[2]), df2 = as.integer(f[3]), p = num(stats::pf(f[1], f[2], f[3], lower.tail = FALSE))),
      diagnostics = checks$diagnostics,
      warnings = fit$warnings,
      output = paste(c(paste("#", labels), paste(utils::capture.output(print(s)), collapse = "\n"), paste(utils::capture.output(print(ci)), collapse = "\n"),
                       paste(c("Variance inflation factors:", utils::capture.output(print(stats::setNames(vif, paste0("v", seq_len(p) + 1L))))), collapse = "\n"), beta_text, checks$output), collapse = "\n\n")
    ))
  })()
  reply(if (is.null(result$unavailable)) "ok" else "failed", "multiple_lm",
        c(list(level = r$level, dependent = r$dependent, predictors = as.list(r$predictors)), if (origin) list(origin = TRUE), if (power != 1) list(power = power), if (isTRUE(r$interactions)) list(interactions = TRUE)),
        list(result), started)
}

# ---- Area under the curve of each Y series of an XY table, by the trapezoidal rule on the mean Y at each distinct X (sorted by X), measured from a baseline Y: the net area (above minus below),
# the areas above and below the baseline (a segment that crosses it is split where it crosses), the highest and lowest points, and, when every X has two or more values, the standard error of the
# area (the area is a weighted sum of the means: SE = sqrt(sum(w^2 SD^2 / n))) with a t interval on Satterthwaite's degrees of freedom.
auc_series <- function(id, x, y, baseline, level) {
  xs <- sort(unique(x))
  base <- list(id = id, n = length(x), points = length(xs))
  if (length(xs) < 2L) return(c(base, list(unavailable = "an area needs at least 2 different X values", unavailableCode = "too_few_points")))
  at <- match(x, xs)
  k <- tabulate(at, length(xs))
  m <- vapply(seq_along(xs), function(i) mean(y[at == i]), numeric(1))
  v <- vapply(seq_along(xs), function(i) if (k[i] > 1L) stats::var(y[at == i]) else NA_real_, numeric(1))
  h <- m - baseline
  dx <- diff(xs)
  w <- c(dx, 0) / 2 + c(0, dx) / 2
  total <- sum(w * h)
  above <- 0
  below <- 0
  for (i in seq_along(dx)) {
    a <- h[i]
    b <- h[i + 1L]
    if (a >= 0 && b >= 0) above <- above + dx[i] * (a + b) / 2
    else if (a <= 0 && b <= 0) below <- below + dx[i] * (a + b) / 2
    else {
      t <- a / (a - b)
      first <- dx[i] * t * a / 2
      second <- dx[i] * (1 - t) * b / 2
      if (a > 0) { above <- above + first; below <- below + second } else { below <- below + first; above <- above + second }
    }
  }
  error <- if (all(k >= 2L)) {
    parts <- w^2 * v / k
    se <- sqrt(sum(parts))
    df <- if (se > 0) sum(parts)^2 / sum(parts^2 / (k - 1L)) else NA_real_
    list(se = num(se), df = num(df, "every X has the same values: the area has no spread"),
         interval = if (se > 0) interval(total + c(-1, 1) * stats::qt(1 - (1 - level) / 2, df) * se) else interval(c(total, total)))
  } else {
    reason <- "an X has a single value: the standard error of the area needs two or more values at every X"
    list(se = num(NA, reason), df = num(NA, reason), interval = interval(NULL, reason))
  }
  hi <- which.max(m)
  lo <- which.min(m)
  table <- data.frame(x = xs, n = k, mean = m, weight = w)
  c(base, list(
    area = num(total), above = num(above), below = num(below),
    se = error$se, df = error$df, interval = error$interval,
    highest = list(x = num(xs[hi]), y = num(m[hi])), lowest = list(x = num(xs[lo]), y = num(m[lo])),
    from = num(xs[1]), to = num(xs[length(xs)]),
    warnings = character(),
    output = paste(c(paste(utils::capture.output(print(table, row.names = FALSE)), collapse = "\n"),
                     sprintf("Baseline %s; area %s (above %s, below %s)%s", format(baseline, digits = 15), format(total, digits = 15), format(above, digits = 15), format(below, digits = 15),
                             if (all(k >= 2L)) sprintf("; SE %s", format(sqrt(sum(w^2 * v / k)), digits = 15)) else "")), collapse = "\n\n")
  ))
}

run_auc <- function(r, started) {
  results <- lapply(r$ids, function(id) auc_series(id, r$pairs[[id]]$x, r$pairs[[id]]$y, r$baseline, r$level))
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  reply(status_of(done), "auc",
        list(level = r$level, baseline = r$baseline),
        results, started)
}

# ---- ROC curve and AUC of a score against a yes/no outcome (contract 46; plan items 6.2 and 6.3). Procedure roc, input.design "xy" as lm: X is the score, each Y series is the outcome of its
# points, 1 (the event, the "positive") or 0. options.direction "higher" (the default: a higher score goes with the event) or "lower" (a lower score does: the score is negated); options.cutoff, a
# number, also gives the classification at that cutoff (a score at or beyond it, in the direction, is called positive). The AUC is the Mann-Whitney statistic U / (m n0) (m positives, n0 negatives; ties
# count half). Its standard error and interval are DeLong's (DeLong, DeLong and Clarke-Pearson 1988): the structural components V10 of each positive (the share of negatives it beats) and V01 of each
# negative (the share of positives that beat it), found from mid-ranks, Var(AUC) = var(V10) / m + var(V01) / n0; the interval is AUC +- z SE cut to [0, 1], and the z test of AUC = 0.5 uses that SE
# (so it needs 2 or more of each kind; with none of them left the standard error is NA with the reason). The curve has a point for each distinct score (the stricter the cutoff the closer to the
# origin), from (0, 0) to (1, 1). At a cutoff: sensitivity TP / m, specificity TN / n0, the positive predictive value TP / (TP + FP), the negative predictive value TN / (TN + FN) and the accuracy,
# each with a Clopper-Pearson interval (stats::binom.test) at the level, and the likelihood ratios sens / (1 - spec) and (1 - sens) / spec. The predictive values depend on the share of positives
# in the data, which is the study's, not the population's. `youden`: the observed score that maximises Youden's J = sensitivity + specificity - 1 (the first of equal ones, the stricter), with
# the same measures; `atCutoff` the same at the cutoff asked for.
ROC_DIRECTIONS <- c("higher", "lower")

roc_proportion <- function(x, n, level, empty) {
  if (n == 0L) return(list(x = as.integer(x), n = as.integer(n), value = num(NA, empty), interval = interval(NULL, empty)))
  ci <- as.numeric(stats::binom.test(x, n, conf.level = level)$conf.int)
  list(x = as.integer(x), n = as.integer(n), value = num(x / n), interval = interval(ci))
}

# The measures of a score `s` (higher = positive after the direction is applied) against the outcome `y` at the cutoff `cut` (s >= cut is positive).
roc_measures <- function(s, y, cut, level) {
  pos <- s >= cut
  tp <- sum(pos & y == 1); fp <- sum(pos & y == 0); fn <- sum(!pos & y == 1); tn <- sum(!pos & y == 0)
  m <- tp + fn; n0 <- fp + tn
  sens <- tp / m; spec <- tn / n0
  ratio <- function(a, b) if (is.finite(a / b)) num(a / b) else num(NA, "the denominator is 0")
  list(tp = as.integer(tp), fp = as.integer(fp), tn = as.integer(tn), fn = as.integer(fn),
       sensitivity = roc_proportion(tp, m, level, "no positive"), specificity = roc_proportion(tn, n0, level, "no negative"),
       ppv = roc_proportion(tp, tp + fp, level, "no subject is called positive at this cutoff"), npv = roc_proportion(tn, tn + fn, level, "every subject is called positive at this cutoff"),
       accuracy = roc_proportion(tp + tn, tp + fp + tn + fn, level, "no subject"),
       positiveLikelihoodRatio = ratio(sens, 1 - spec), negativeLikelihoodRatio = ratio(1 - sens, spec), youdenJ = num(sens + spec - 1))
}

roc_measures_text <- function(label, cutoff, direction, g) {
  f <- function(p) sprintf("%s (%s to %s; %d/%d)", format(p$value, digits = 6), format(p$interval[[1]], digits = 6), format(p$interval[[2]], digits = 6), p$x, p$n)
  g_num <- function(v) if (is.list(v)) "NA" else format(v, digits = 6)
  p <- function(v) if (is.list(v$value)) "NA" else f(list(value = v$value, interval = list(g_num(v$interval[[1]]), g_num(v$interval[[2]])), x = v$x, n = v$n))
  c(sprintf("%s: cutoff %s (%s scores are positive); TP %d, FP %d, TN %d, FN %d", label, format(cutoff, digits = 10), if (direction == "higher") "at or above" else "at or below", g$tp, g$fp, g$tn, g$fn),
    sprintf("  sensitivity %s", p(g$sensitivity)), sprintf("  specificity %s", p(g$specificity)), sprintf("  PPV %s", p(g$ppv)), sprintf("  NPV %s", p(g$npv)), sprintf("  accuracy %s", p(g$accuracy)),
    sprintf("  likelihood ratios: positive %s, negative %s; Youden J %s", g_num(g$positiveLikelihoodRatio), g_num(g$negativeLikelihoodRatio), g_num(g$youdenJ)))
}

# The points of the ROC curve of scores s (a higher score goes with the event) and outcomes y: false and true positive rates from (0, 0) to (1, 1), one point for each distinct score.
roc_points <- function(s, y) {
  o <- order(-s); ss <- s[o]; ys <- y[o]
  last <- c(which(diff(ss) != 0), length(ss))
  list(fpr = c(0, cumsum(ys == 0)[last] / sum(y == 0)), tpr = c(0, cumsum(ys == 1)[last] / sum(y == 1)))
}

# The area under the polyline of the curve between two false positive rates: each sloping piece clipped to the range (a vertical piece has no width).
roc_area_between <- function(fpr, tpr, from, to) {
  total <- 0
  for (i in seq_len(length(fpr) - 1L)) {
    x1 <- fpr[i]; x2 <- fpr[i + 1L]
    if (x2 <= x1) next
    lo <- max(x1, from); hi <- min(x2, to)
    if (lo >= hi) next
    f <- function(x) tpr[i] + (tpr[i + 1L] - tpr[i]) * (x - x1) / (x2 - x1)
    total <- total + (hi - lo) * (f(lo) + f(hi)) / 2
  }
  total
}

roc_partial <- function(s, y, from, to) {
  p <- roc_points(s, y)
  area <- roc_area_between(p$fpr, p$tpr, from, to)
  lo <- (to - from) * (from + to) / 2
  c(area = area, standardised = 0.5 * (1 + (area - lo) / ((to - from) - lo)))
}

roc_partial_auc <- function(s, y, from, to, level, B = 2000L) {
  est <- roc_partial(s, y, from, to)
  pos <- which(y == 1); neg <- which(y == 0)
  kept <- if (exists(".Random.seed", envir = globalenv(), inherits = FALSE)) get(".Random.seed", envir = globalenv()) else NULL
  on.exit(if (is.null(kept)) { if (exists(".Random.seed", envir = globalenv(), inherits = FALSE)) rm(".Random.seed", envir = globalenv()) } else assign(".Random.seed", kept, envir = globalenv()))
  set.seed(BOOTSTRAP_SEED)
  boot <- vapply(seq_len(B), function(i) { k <- c(pos[sample.int(length(pos), length(pos), replace = TRUE)], neg[sample.int(length(neg), length(neg), replace = TRUE)]); roc_partial(s[k], y[k], from, to) }, numeric(2))
  p <- c((1 - level) / 2, 1 - (1 - level) / 2)
  q <- function(v) as.numeric(stats::quantile(v, p, type = 7, names = FALSE))
  list(from = num(from), to = num(to), area = num(est[["area"]]), standardised = num(est[["standardised"]]), areaInterval = interval(q(boot[1, ])), standardisedInterval = interval(q(boot[2, ])),
       replicates = as.integer(B), seed = BOOTSTRAP_SEED)
}

roc_series <- function(id, x, y, level, direction, cutoff, pauc = NULL) {
  n <- length(x)
  base <- list(id = id, n = n)
  if (n == 0L) return(c(base, list(unavailable = "the series has no pair of score and outcome", unavailableCode = "too_few_points")))
  if (any(y != 0 & y != 1)) return(c(base, list(unavailable = "every Y must be 0 (no event) or 1 (an event)", unavailableCode = "not_binary")))
  m <- sum(y == 1); n0 <- n - m
  base <- c(base, list(positives = m, negatives = n0))
  if (m == 0L || n0 == 0L) return(c(base, list(unavailable = if (m == 0L) "every Y is 0: there is no event to detect" else "every Y is 1: there is no non-event to tell apart", unavailableCode = "constant_y")))
  s <- if (direction == "higher") x else -x
  # AUC and its DeLong components from mid-ranks.
  rk <- rank(s)
  pos <- s[y == 1]; neg <- s[y == 0]
  v10 <- (rk[y == 1] - rank(pos)) / n0
  v01 <- 1 - (rk[y == 0] - rank(neg)) / m
  auc <- mean(v10)
  u <- auc * m * n0
  warnings <- character()
  error <- if (m >= 2L && n0 >= 2L) {
    se <- sqrt(stats::var(v10) / m + stats::var(v01) / n0)
    z <- stats::qnorm(1 - (1 - level) / 2)
    ci <- pmin(1, pmax(0, auc + c(-1, 1) * z * se))
    list(se = num(se), interval = interval(ci), z = if (se > 0) num((auc - 0.5) / se) else num(NA, "the AUC has no spread (the scores separate the outcomes completely)"),
         p = if (se > 0) num(2 * stats::pnorm(-abs((auc - 0.5) / se))) else num(NA, "the AUC has no spread (the scores separate the outcomes completely)"))
  } else {
    reason <- "DeLong's standard error needs 2 or more events and 2 or more non-events"
    list(se = num(NA, reason), interval = interval(NULL, reason), z = num(NA, reason), p = num(NA, reason))
  }
  if (auc < 0.5) warnings <- c(warnings, sprintf("the AUC is below 0.5: the score is %s in the events, so the direction \"%s\" would give %s", if (direction == "higher") "lower" else "higher", if (direction == "higher") "lower" else "higher", format(1 - auc, digits = 6)))
  # The curve: a point for each distinct score, from the strictest cutoff to the loosest.
  cuts <- sort(unique(s), decreasing = TRUE)
  tpr <- vapply(cuts, function(k) sum(s >= k & y == 1) / m, numeric(1))
  fpr <- vapply(cuts, function(k) sum(s >= k & y == 0) / n0, numeric(1))
  back <- function(v) if (direction == "higher") v else -v
  youden <- which.max(tpr - fpr)
  best <- roc_measures(s, y, cuts[youden], level)
  at_cut <- if (is.null(cutoff)) NULL else roc_measures(s, y, if (direction == "higher") cutoff else -cutoff, level)
  curve <- list(fpr = lapply(c(0, fpr), num), tpr = lapply(c(0, tpr), num), threshold = lapply(c(Inf, back(cuts)), num, reason = "no score is called positive"))
  table <- data.frame(cutoff = back(cuts), sensitivity = tpr, specificity = 1 - fpr, youdenJ = tpr - fpr)
  out <- c(base, list(
    direction = direction, auc = num(auc), u = num(u), se = error$se, interval = error$interval, z = error$z, p = error$p, curve = curve,
    youden = c(list(cutoff = num(back(cuts[youden]))), best),
    warnings = warnings,
    output = paste(c(sprintf("ROC curve of the score: %d events, %d non-events; a %s score goes with the event.", m, n0, direction),
                     sprintf("AUC = %s (Mann-Whitney U = %s); DeLong SE %s, %s%% CI %s to %s; z test of AUC = 0.5: z %s, p %s", format(auc, digits = 8), format(u, digits = 8), format(error$se, digits = 6), format(100 * level),
                             format(error$interval[[1]], digits = 6), format(error$interval[[2]], digits = 6), format(error$z, digits = 6), format(error$p, digits = 6)),
                     paste(utils::capture.output(print(format(table, digits = 6), row.names = FALSE)), collapse = "\n"),
                     paste(roc_measures_text("Best cutoff by Youden's J", back(cuts[youden]), direction, best), collapse = "\n"),
                     if (!is.null(at_cut)) paste(roc_measures_text("At the cutoff asked for", cutoff, direction, at_cut), collapse = "\n")), collapse = "\n\n")
  ))
  if (!is.null(at_cut)) out$atCutoff <- c(list(cutoff = num(cutoff)), at_cut)
  if (!is.null(pauc)) {
    pa <- roc_partial_auc(s, y, pauc$from, pauc$to, level)
    out$partialAuc <- pa
    out$output <- paste0(out$output, sprintf("\n\nPartial AUC, false positive rate %s to %s: area %s (%s%% bootstrap CI %s to %s); standardised (McClish) %s (%s to %s); %d resamples",
      format(pauc$from), format(pauc$to), format(pa$area, digits = 6), format(100 * level), format(pa$areaInterval[[1]], digits = 6), format(pa$areaInterval[[2]], digits = 6),
      format(pa$standardised, digits = 6), format(pa$standardisedInterval[[1]], digits = 6), format(pa$standardisedInterval[[2]], digits = 6), pa$replicates))
  }
  out
}

run_roc <- function(r, started) {
  results <- lapply(r$ids, function(id) roc_series(id, r$pairs[[id]]$x, r$pairs[[id]]$y, r$level, r$direction, r$cutoff, r$pauc))
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  reply(status_of(done), "roc", c(list(level = r$level, direction = r$direction), if (!is.null(r$cutoff)) list(cutoff = r$cutoff), if (!is.null(r$pauc)) list(partialAuc = r$pauc)), results, started)
}

# ---- Bland-Altman agreement of two methods (contract 47; plan item 5.9). Procedure bland, input.design "xy" as lm: X is the first method (A), each Y series a second method (B) measuring the same samples,
# the pairs in rows. options.scale "difference" (the default: d = B - A, the mean of the pair (A + B) / 2) or "ratio" (every value above 0: the analysis is of the logarithms, d = log B - log A and the
# mean of the logs, and the bias and the limits are given back as ratios B / A by exp). The bias is mean(d), with the interval mean +- t(n - 1) SD / sqrt(n) and the t test of 0 (stats::t.test); the
# limits of agreement are bias +- 1.96 SD, each with the interval limit +- t(n - 1) SE and SE = SD sqrt(1 / n + 1.96^2 / (2 (n - 1))) (Bland and Altman 1999, the approximate method). A proportional bias,
# the difference growing with the size of the measurement, is `lm(d ~ mean)`: its slope with the t interval and P. Normality of d by Shapiro-Wilk (3 to 5000 pairs). Fewer than 3 pairs: unavailable.
# `points` gives the mean and the difference of each pair on the scale analysed (the logarithms for the ratio) for the plot; SD and the SEs are on that scale too.
BLAND_SCALES <- c("difference", "ratio")

# Limits of agreement from a regression on the mean (Bland and Altman 1999): d = a + b m by least squares, then |residual| = c + e m by least squares; the limits are a + b m +- k (c + e m) with
# k = qnorm(0.975) sqrt(pi / 2) (the mean absolute value of a normal variable is sd sqrt(2 / pi)). Needs 4 or more pairs, a spread of the means and of the differences.
regression_limits <- function(m, d, ratio, level) {
  n <- length(m)
  if (n < 4L) return(list(unavailable = "limits from a regression need 4 or more pairs"))
  if (!(stats::var(m) > 0)) return(list(unavailable = "every pair has the same mean"))
  fit <- stats::lm(d ~ m)
  r <- stats::resid(fit)
  if (!any(abs(r) > 1e-12 * max(1, max(abs(d))))) return(list(unavailable = "the differences lie exactly on a line of the mean, so there is no spread to estimate"))
  sp <- stats::lm(abs(r) ~ m)
  a <- stats::coef(fit); cc <- stats::coef(sp)
  k <- stats::qnorm(0.975) * sqrt(pi / 2)
  back <- function(v) if (ratio) exp(v) else v
  at <- c(min(m), (min(m) + max(m)) / 2, max(m))
  bias_at <- a[[1]] + a[[2]] * at; sd_at <- cc[[1]] + cc[[2]] * at
  warn <- if (any(sd_at <= 0)) "the estimated spread is not above 0 over the whole range of the mean, so the limits cross or touch there: the regression of the spread is not reliable for these data" else NULL
  list(biasLine = list(intercept = num(a[[1]]), slope = num(a[[2]])), spreadLine = list(intercept = num(cc[[1]]), slope = num(cc[[2]])), multiplier = num(k),
       at = lapply(seq_along(at), function(i) list(mean = num(if (ratio) exp(at[[i]]) else at[[i]]), bias = num(back(bias_at[[i]])), lower = num(back(bias_at[[i]] - k * sd_at[[i]])), upper = num(back(bias_at[[i]] + k * sd_at[[i]])))),
       warnings = as.list(warn))
}

bland_series <- function(id, x, y, level, scale, reg = FALSE) {
  n <- length(x)
  base <- list(id = id, n = n)
  if (n < 3L) return(c(base, list(unavailable = "agreement needs 3 or more pairs of values", unavailableCode = "too_few_points")))
  ratio <- scale == "ratio"
  if (ratio && (any(x <= 0) || any(y <= 0))) return(c(base, list(unavailable = "a ratio needs every value above 0", unavailableCode = "nonpositive")))
  d <- if (ratio) log(y) - log(x) else y - x
  m <- if (ratio) (log(x) + log(y)) / 2 else (x + y) / 2
  back <- function(v) if (ratio) exp(v) else v
  tq <- stats::qt(1 - (1 - level) / 2, n - 1)
  bias <- mean(d); s <- stats::sd(d); se_b <- s / sqrt(n)
  k <- stats::qnorm(0.975)                                   # 1.96, written out: the limits are the central 95% of the differences whatever the level
  se_l <- s * sqrt(1 / n + k^2 / (2 * (n - 1)))
  lower <- bias - k * s; upper <- bias + k * s
  warnings <- character()
  test <- if (s > 0) {
    tt <- bias / se_b
    list(t = num(tt), p = num(2 * stats::pt(-abs(tt), n - 1)))
  } else {
    why <- "every difference is the same, so the test has no spread"
    list(t = num(NA, why), p = num(NA, why))
  }
  prop <- if (s > 0 && stats::var(m) > 0) {
    fit <- stats::lm(d ~ m); cf <- summary(fit)$coefficients
    ci <- stats::confint(fit, level = level)["m", ]
    list(slope = num(cf["m", 1]), slopeSe = num(cf["m", 2]), slopeInterval = interval(ci), slopeP = num(cf["m", 4]), intercept = num(cf["(Intercept)", 1]))
  } else {
    why <- if (s > 0) "every pair has the same mean" else "every difference is the same"
    list(slope = num(NA, why), slopeSe = num(NA, why), slopeInterval = interval(NULL, why), slopeP = num(NA, why), intercept = num(NA, why))
  }
  sw <- if (s > 0) shapiro_of(d, "Shapiro-Wilk") else NULL
  normality <- if (!is.null(sw)) sw$result else list(test = "Shapiro-Wilk", unavailable = "every difference is the same")
  if (!is.null(normality$p) && is.numeric(normality$p) && normality$p < 0.05) warnings <- c(warnings, "the differences are not normal (Shapiro-Wilk P below 0.05): the limits of agreement assume they are")
  if (is.numeric(prop$slopeP) && prop$slopeP < 0.05) warnings <- c(warnings, "the difference changes with the size of the measurement (proportional bias): one bias and one pair of limits do not describe the agreement everywhere")
  ci_b <- bias + c(-1, 1) * tq * se_b
  ci_lo <- lower + c(-1, 1) * tq * se_l
  ci_up <- upper + c(-1, 1) * tq * se_l
  f <- function(v) format(v, digits = 6)
  lines <- c(
    sprintf("Bland-Altman agreement of B against A: %d pairs; %s.", n, if (ratio) "ratio B / A (the analysis is of the logarithms)" else "difference B - A"),
    sprintf("%s: %s, %s%% CI %s to %s; SD of the differences %s%s; t test of 0: t %s, df %d, p %s", if (ratio) "Bias (ratio)" else "Bias", f(back(bias)), format(100 * level), f(back(ci_b[1])), f(back(ci_b[2])), f(s), if (ratio) " (log scale)" else "", f(test$t), n - 1L, f(test$p)),
    sprintf("Limits of agreement (bias +- %s SD): %s (%s%% CI %s to %s) to %s (%s%% CI %s to %s)", f(k), f(back(lower)), format(100 * level), f(back(ci_lo[1])), f(back(ci_lo[2])), f(back(upper)), format(100 * level), f(back(ci_up[1])), f(back(ci_up[2]))),
    sprintf("Proportional bias, lm(difference ~ mean): slope %s (SE %s, %s%% CI %s to %s), p %s", f(prop$slope), f(prop$slopeSe), format(100 * level), f(prop$slopeInterval[[1]]), f(prop$slopeInterval[[2]]), f(prop$slopeP)),
    if (!is.null(sw) && nzchar(sw$output)) sw$output)
  rlim <- if (isTRUE(reg)) regression_limits(m, d, ratio, level) else NULL
  if (!is.null(rlim) && is.null(rlim$unavailable)) {
    warnings <- c(warnings, unlist(rlim$warnings))
    lines <- c(lines, sprintf("Limits of agreement from a regression on the mean (Bland and Altman 1999): bias = %s + %s m, spread (mean absolute residual) = %s + %s m, limits = bias +- %s spread%s", f(rlim$biasLine$intercept), f(rlim$biasLine$slope), f(rlim$spreadLine$intercept), f(rlim$spreadLine$slope), f(rlim$multiplier), if (ratio) " (of the logarithms)" else ""),
               vapply(rlim$at, function(z) sprintf("  at mean %s: bias %s, limits %s to %s", f(z$mean), f(z$bias), f(z$lower), f(z$upper)), character(1)))
  } else if (!is.null(rlim)) lines <- c(lines, sprintf("Limits from a regression on the mean: no result, %s", rlim$unavailable))
  c(base, list(
    scale = scale, bias = num(back(bias)), biasSe = num(se_b), biasInterval = interval(back(ci_b)), t = test$t, df = n - 1L, p = test$p, sd = num(s),
    lower = num(back(lower)), lowerInterval = interval(back(ci_lo)), upper = num(back(upper)), upperInterval = interval(back(ci_up)), limitSe = num(se_l), multiplier = num(k),
    slope = prop$slope, slopeSe = prop$slopeSe, slopeInterval = prop$slopeInterval, slopeP = prop$slopeP, intercept = prop$intercept,
    normality = normality, points = list(mean = lapply(m, num), difference = lapply(d, num)),
    warnings = warnings, output = paste(lines, collapse = "\n")), if (isTRUE(reg)) list(regressionLimits = rlim))
}

# ---- Lines for the comparison of two methods (contract 48; plan items 5.5 and 5.6), asked for beside the agreement analysis. Both are of the values as they are (never the logarithms of the ratio scale).
# Deming regression (options.deming, the error ratio delta = variance of the error of B / variance of the error of A, above 0; 1 is orthogonal regression): with the sample variances and covariance
# sxx, syy, sxy the slope is (syy - delta sxx + sqrt((syy - delta sxx)^2 + 4 delta sxy^2)) / (2 sxy) and the intercept mean(y) - slope mean(x); the standard errors and the interval (t, n - 2 df)
# are by the leave-one-out jackknife, SE = sqrt((n - 1) / n sum((b_i - mean(b))^2)). It needs 3 or more pairs, a spread in both methods and sxy not 0.
# Passing-Bablok regression (options.passingBablok, Passing and Bablok 1983): the slope is the median of the slopes of all pairs of points, those equal to -1 left out and the median shifted by K, the number
# of slopes below -1 (S[(N + 1) / 2 + K], or the mean of S[N / 2 + K] and S[N / 2 + K + 1]); the intercept is the median of y - slope x; the interval of the slope is S[M1 + K] to S[M2 + K] with
# C = z sqrt(n (n - 1) (2 n + 5) / 18), M1 = round((N - C) / 2) and M2 = N - M1 + 1, and that of the intercept the medians of y - (upper slope) x and y - (lower slope) x. A pair of points with the same X has
# no slope and is left out (counted in `excluded`). The test of linearity (Cusum) is not given.
DEMING_MIN_PAIRS <- 3L
BOOTSTRAP_MIN <- 200L; BOOTSTRAP_MAX <- 10000L; BOOTSTRAP_SEED <- 20261222L; BOOTSTRAP_PB_MAX_PAIRS <- 300L

# The line of the Passing-Bablok regression without its intervals (the resamples of the bootstrap); NA when there is none.
pb_coef <- function(x, y) {
  n <- length(x)
  if (n < 3L) return(c(NA_real_, NA_real_))
  ij <- which(upper.tri(matrix(0, n, n)), arr.ind = TRUE)
  dx <- x[ij[, 2]] - x[ij[, 1]]; dy <- y[ij[, 2]] - y[ij[, 1]]
  s <- dy[dx != 0] / dx[dx != 0]
  s <- sort(s[s != -1])
  N <- length(s)
  if (N < 1L) return(c(NA_real_, NA_real_))
  K <- sum(s < -1)
  at <- function(i) if (i >= 1 && i <= N) s[i] else NA_real_
  slope <- if (N %% 2L == 1L) at((N + 1L) / 2L + K) else mean(c(at(N / 2L + K), at(N / 2L + K + 1L)))
  if (!is.finite(slope)) return(c(NA_real_, NA_real_))
  c(stats::median(y - slope * x), slope)
}

# Percentile bootstrap of a line: B resamples of the pairs of points (a fixed seed, the random stream of the session restored), the 2.5 and 97.5 percentiles (type 7) of the slopes and intercepts that could be fitted.
bootstrap_line <- function(x, y, coef_fn, level, B) {
  n <- length(x)
  kept <- if (exists(".Random.seed", envir = globalenv(), inherits = FALSE)) get(".Random.seed", envir = globalenv()) else NULL
  on.exit(if (is.null(kept)) { if (exists(".Random.seed", envir = globalenv(), inherits = FALSE)) rm(".Random.seed", envir = globalenv()) } else assign(".Random.seed", kept, envir = globalenv()))
  set.seed(BOOTSTRAP_SEED)
  est <- vapply(seq_len(B), function(i) { k <- sample.int(n, n, replace = TRUE); coef_fn(x[k], y[k]) }, numeric(2))
  ok <- colSums(is.na(est)) == 0L
  used <- sum(ok)
  if (used < B / 2) return(list(replicates = as.integer(B), used = as.integer(used), unavailable = "fewer than half of the resamples gave a line"))
  p <- c((1 - level) / 2, 1 - (1 - level) / 2)
  q <- function(v) as.numeric(stats::quantile(v, p, type = 7, names = FALSE))
  list(replicates = as.integer(B), used = as.integer(used), seed = BOOTSTRAP_SEED, slopeInterval = interval(q(est[2, ok])), interceptInterval = interval(q(est[1, ok])))
}

deming_coef <- function(x, y, delta) {
  n <- length(x)
  if (n < 3L) return(c(NA_real_, NA_real_))
  sxx <- stats::var(x); syy <- stats::var(y); sxy <- stats::cov(x, y)
  if (!is.finite(sxx) || !is.finite(syy) || !is.finite(sxy) || sxx <= 0 || syy <= 0 || sxy == 0) return(c(NA_real_, NA_real_))
  d <- syy - delta * sxx
  slope <- (d + sqrt(d^2 + 4 * delta * sxy^2)) / (2 * sxy)
  c(mean(y) - slope * mean(x), slope)
}

deming_fit <- function(x, y, delta, level) {
  n <- length(x)
  base <- list(errorRatio = num(delta))
  if (n < DEMING_MIN_PAIRS) return(c(base, list(unavailable = "Deming regression needs 3 or more pairs of values")))
  est <- deming_coef(x, y, delta)
  if (anyNA(est)) return(c(base, list(unavailable = "the methods have no spread, or the two are not correlated at all (their covariance is 0), so there is no slope")))
  loo <- t(vapply(seq_len(n), function(i) deming_coef(x[-i], y[-i], delta), numeric(2)))
  if (anyNA(loo)) {
    why <- "a fit without one pair has no slope, so the jackknife has no standard error"
    return(c(base, list(intercept = num(est[1]), slope = num(est[2]), interceptSe = num(NA, why), slopeSe = num(NA, why), interceptInterval = interval(NULL, why), slopeInterval = interval(NULL, why), df = n - 2L)))
  }
  se <- sqrt((n - 1) / n * colSums(sweep(loo, 2, colMeans(loo))^2))
  tq <- stats::qt(1 - (1 - level) / 2, n - 2)
  c(base, list(intercept = num(est[1]), slope = num(est[2]), interceptSe = num(se[1]), slopeSe = num(se[2]),
               interceptInterval = interval(est[1] + c(-1, 1) * tq * se[1]), slopeInterval = interval(est[2] + c(-1, 1) * tq * se[2]), df = n - 2L))
}

# The Cusum statistic of linearity (Passing and Bablok 1983; the scores as in the mcr package): a point above the line scores sqrt(below / above), one below it -sqrt(above / below), one on it 0; the points are ordered by their
# distance along the line, (y + x / slope - intercept) / sqrt(1 + 1 / slope^2); the statistic is the largest absolute cumulative sum, and H divides it by the square root of the number of points scored.
pb_cusum <- function(x, y, intercept, slope) {
  res <- y - intercept - slope * x
  above <- sum(res > 0); below <- sum(res < 0)
  if (!is.finite(slope) || slope == 0) return(list(unavailable = "the slope is 0"))
  if (above == 0L || below == 0L) return(list(above = as.integer(above), below = as.integer(below), unavailable = "the points are all on the line or all on one side of it"))
  score <- ifelse(res > 0, sqrt(below / above), ifelse(res < 0, -sqrt(above / below), 0))
  along <- (y + x / slope - intercept) / sqrt(1 + 1 / slope^2)
  mx <- max(abs(cumsum(score[order(along)])))
  list(above = as.integer(above), below = as.integer(below), max = num(mx), h = num(mx / sqrt(above + below)))
}

passing_bablok_fit <- function(x, y, level) {
  n <- length(x)
  if (n < 3L) return(list(unavailable = "Passing-Bablok regression needs 3 or more pairs of values"))
  ij <- which(upper.tri(matrix(0, n, n)), arr.ind = TRUE)
  dx <- x[ij[, 2]] - x[ij[, 1]]; dy <- y[ij[, 2]] - y[ij[, 1]]
  excluded <- sum(dx == 0)
  s <- dy[dx != 0] / dx[dx != 0]
  s <- sort(s[s != -1])
  N <- length(s)
  if (N < 1L) return(list(unavailable = "no two pairs of values give a slope", excluded = excluded))
  K <- sum(s < -1)
  at <- function(i) if (i >= 1 && i <= N) s[i] else NA_real_
  slope <- if (N %% 2L == 1L) at((N + 1L) / 2L + K) else mean(c(at(N / 2L + K), at(N / 2L + K + 1L)))
  if (!is.finite(slope)) return(list(unavailable = "most of the slopes are below -1: the methods do not rise together, which the method needs", excluded = excluded, slopes = N, shifted = K))
  intercept <- stats::median(y - slope * x)
  C <- stats::qnorm(1 - (1 - level) / 2) * sqrt(n * (n - 1) * (2 * n + 5) / 18)
  m1 <- round((N - C) / 2); m2 <- N - m1 + 1
  lo <- if (m1 >= 1) at(m1 + K) else NA_real_; hi <- at(m2 + K)
  out <- list(intercept = num(intercept), slope = num(slope), slopes = N, excluded = excluded, shifted = K, cusum = pb_cusum(x, y, intercept, slope))
  if (is.finite(lo) && is.finite(hi)) {
    c(out, list(slopeInterval = interval(c(lo, hi)), interceptInterval = interval(c(stats::median(y - hi * x), stats::median(y - lo * x)))))
  } else {
    why <- "too few pairs of values for an interval of the slope"
    c(out, list(slopeInterval = interval(NULL, why), interceptInterval = interval(NULL, why)))
  }
}

comparison_text <- function(g, level) {
  f <- function(v) format(v, digits = 6)
  one <- function(label, r) {
    if (!is.null(r$unavailable)) return(sprintf("%s: no result, %s", label, r$unavailable))
    ci <- function(iv) if (is.null(iv$special) && is.numeric(iv[[1]]) && is.numeric(iv[[2]])) sprintf("%s%% CI %s to %s", format(100 * level), f(iv[[1]]), f(iv[[2]])) else "no interval"
    c(sprintf("%s: slope %s (%s), intercept %s (%s)", label, f(r$slope), ci(r$slopeInterval), f(r$intercept), ci(r$interceptInterval)),
      if (!is.null(r$cusum) && is.null(r$cusum$unavailable)) sprintf("  Cusum test of linearity: %d points above the line, %d below, largest cumulative sum %s, H %s (no P value)", r$cusum$above, r$cusum$below, f(r$cusum$max), f(r$cusum$h)),
      if (!is.null(r$bootstrap) && is.null(r$bootstrap$unavailable)) sprintf("  bootstrap, %d of %d resamples (percentile): slope %s, intercept %s", r$bootstrap$used, r$bootstrap$replicates, ci(r$bootstrap$slopeInterval), ci(r$bootstrap$interceptInterval))
      else if (!is.null(r$bootstrap)) sprintf("  bootstrap: no result, %s", r$bootstrap$unavailable))
  }
  c(if (!is.null(g$deming)) one(sprintf("Deming regression, error ratio %s, jackknife", f(g$deming$errorRatio)), g$deming),
    if (!is.null(g$passingBablok)) one(sprintf("Passing-Bablok regression (%d slopes, %d pairs of the same X left out, shifted by %d)", g$passingBablok$slopes %||% 0L, g$passingBablok$excluded %||% 0L, g$passingBablok$shifted %||% 0L), g$passingBablok))
}

run_bland <- function(r, started) {
  results <- lapply(r$ids, function(id) {
    x <- r$pairs[[id]]$x; y <- r$pairs[[id]]$y
    g <- bland_series(id, x, y, r$level, r$scale, isTRUE(r$regression_limits))
    if (is.null(r$deming) && !isTRUE(r$passing_bablok)) return(g)
    if (!is.null(r$deming)) g$deming <- deming_fit(x, y, r$deming, r$level)
    if (isTRUE(r$passing_bablok)) g$passingBablok <- passing_bablok_fit(x, y, r$level)
    if (!is.null(r$bootstrap)) {
      if (!is.null(g$deming) && is.null(g$deming$unavailable)) g$deming$bootstrap <- bootstrap_line(x, y, function(a, b) deming_coef(a, b, r$deming), r$level, r$bootstrap)
      if (!is.null(g$passingBablok) && is.null(g$passingBablok$unavailable)) {
        g$passingBablok$bootstrap <- if (length(x) > BOOTSTRAP_PB_MAX_PAIRS) list(replicates = as.integer(r$bootstrap), unavailable = sprintf("the bootstrap of the Passing-Bablok regression is limited to %d pairs of points (it fits all the slopes of each resample)", BOOTSTRAP_PB_MAX_PAIRS))
                                     else bootstrap_line(x, y, pb_coef, r$level, r$bootstrap)
      }
    }
    g$pairs <- list(a = lapply(x, num), b = lapply(y, num))
    warnings <- character()
    if (!is.null(g$passingBablok$excluded) && g$passingBablok$excluded > 0) warnings <- sprintf("%d pairs of points share their A value, so their slope is undefined and the Passing-Bablok regression leaves them out", g$passingBablok$excluded)
    g$warnings <- c(g$warnings, warnings)
    g$output <- paste(c(g$output, comparison_text(g, r$level)), collapse = "\n")
    g
  })
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  reply(status_of(done), "bland", c(list(level = r$level, scale = r$scale), if (!is.null(r$deming)) list(deming = r$deming), if (isTRUE(r$passing_bablok)) list(passingBablok = TRUE), if (!is.null(r$bootstrap)) list(bootstrap = r$bootstrap), if (isTRUE(r$regression_limits)) list(regressionLimits = TRUE)), results, started)
}

# ---- Descriptive statistics of each column, in base R (stats only). Percentiles are of type 6 (the (n + 1) p kind);
# the interval of the mean is t-based; the geometric mean, its SD factor and interval come from the logarithms (all values
# must be above 0); skewness and kurtosis are the sample-adjusted G1 and G2 (the bias-corrected sample estimates). A statistic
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

# A problem found in a request: the reply's errors.
request_problem <- function(code, message) list(errors = list(list(code = code, message = message)))

# The groups of a request (each {id, values}) at `at` ("input", or "input.families[0]"): list(ids, values), or the problem found.
read_groups <- function(groups, at = "input") {
  ids <- character(); values <- list()
  for (i in seq_along(groups)) {
    g <- groups[[i]]
    id <- g$id
    if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(request_problem(sprintf("%s.groups[%d].id", at, i - 1L), "each group needs an ID of its own"))
    v <- as_values(g$values %||% list())
    if (is.null(v)) return(request_problem(sprintf("%s.groups[%d].values", at, i - 1L), "values must be finite numbers (leave missing values out)"))
    ids <- c(ids, id); values[[id]] <- v
  }
  list(ids = ids, values = values)
}

# The XY series of a request (input.series, each {id, x, y}): list(ids, pairs), or the problem found.
read_series <- function(series) {
  if (!is.list(series) || length(series) == 0L) return(request_problem("input.series", "there must be at least one series"))
  ids <- character(); pairs <- list()
  for (i in seq_along(series)) {
    g <- series[[i]]
    id <- g$id
    if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(request_problem(sprintf("input.series[%d].id", i - 1L), "each series needs an ID of its own"))
    x <- as_values(g$x %||% list()); y <- as_values(g$y %||% list())
    if (is.null(x) || is.null(y)) return(request_problem(sprintf("input.series[%d]", i - 1L), "x and y must be finite numbers (leave missing values out)"))
    if (length(x) != length(y)) return(request_problem(sprintf("input.series[%d]", i - 1L), "x and y must have the same number of values"))
    ids <- c(ids, id); pairs[[id]] <- list(x = x, y = y)
  }
  list(ids = ids, pairs = pairs)
}

# The variables of a matrix (input.variables, each {id, values} with null for an empty cell): list(ids, cells), or the problem found.
read_variables <- function(variables) {
  if (!is.list(variables) || length(variables) < 2L) return(request_problem("input.variables", "there must be at least 2 variables"))
  if (length(variables) > MAX_MATRIX_VARIABLES) return(request_problem("input.variables", sprintf("at most %d variables", MAX_MATRIX_VARIABLES)))
  ids <- character(); cells <- list()
  for (i in seq_along(variables)) {
    v <- variables[[i]]
    id <- v$id
    if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(request_problem(sprintf("input.variables[%d].id", i - 1L), "each variable needs an ID of its own"))
    x <- as_cells(v$values %||% list())
    if (is.null(x)) return(request_problem(sprintf("input.variables[%d].values", i - 1L), "values must be numbers or null for an empty cell"))
    if (length(cells) > 0L && length(x) != length(cells[[1]])) return(request_problem(sprintf("input.variables[%d].values", i - 1L), "every variable must have the same number of rows"))
    ids <- c(ids, id); cells[[id]] <- x
  }
  list(ids = ids, cells = cells)
}

# Reads and checks a request (parsed with simplifyVector = FALSE). The problems found, or the request as R values.
# options.irls: the robust fit alone. Nothing that needs a standard error goes with it.
irls_problem <- function(o) {
  if (is.null(o$irls)) return(if (is.null(o$irlsMax)) NULL else request_problem("options.irlsMax", "irlsMax goes with a robust (IRLS) fit only"))
  m <- o$irlsMax
  if (!is.null(m) && !(is.numeric(m) && length(m) == 1L && is.finite(m) && m == round(m) && m >= 1 && m <= 1000)) return(request_problem("options.irlsMax", "irlsMax must be a whole number from 1 to 1000"))
  if (!identical(o$irls, TRUE)) return(request_problem("options.irls", "irls must be true"))
  extra <- intersect(names(o), c("rout", "weighting", "power", "compareWith", "unknowns", "robust", "quantiles", "smooth", "segmented", "compareLines", "profile", "potency", "area", "quantities", "bootstrap", "predict"))
  if (length(extra) > 0L) return(request_problem("options.irls", paste("a robust (IRLS) fit does not take:", paste(extra, collapse = ", "))))
  NULL
}
is_rout_q <- function(q) is.numeric(q) && length(q) == 1L && is.finite(q) && q > 0 && q <= 10
read_request <- function(b) {
  problem <- request_problem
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
  if (!is.character(adjust) || length(adjust) != 1L || !(adjust %in% names(ADJUST_METHODS))) return(problem("options.adjust", paste("adjust must be one of:", paste(names(ADJUST_METHODS), collapse = ", "))))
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
      got <- read_groups(groups, at)
      if (!is.null(got$errors)) return(got)
      family_ids <- c(family_ids, fid)
      families[[length(families) + 1L]] <- list(id = fid, ids = got$ids, values = got$values)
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
  if (b$procedure %in% c("twoway", "nested")) {
    nested <- identical(b$procedure, "nested")
    if (nested && (!is.null(o$repeated) || !is.null(o$mixedModel) || !is.null(o$ssType) || !is.null(o$postHoc))) return(problem("options", "nested takes no option but level"))
    ss_type <- o$ssType %||% "III"
    if (!is.character(ss_type) || length(ss_type) != 1L || !(ss_type %in% c("II", "III"))) return(problem("options.ssType", "ssType must be II or III"))
    post_hoc <- o$postHoc %||% "none"
    if (!is.character(post_hoc) || length(post_hoc) != 1L || !(post_hoc %in% c("none", "tukey", "series", "categories"))) return(problem("options.postHoc", "postHoc must be none, tukey, series or categories"))
    repeated <- o$repeated %||% FALSE
    if (!is.logical(repeated) || length(repeated) != 1L || is.na(repeated)) return(problem("options.repeated", "repeated must be true or false"))
    mixed_model <- o$mixedModel %||% FALSE
    if (!is.logical(mixed_model) || length(mixed_model) != 1L || is.na(mixed_model)) return(problem("options.mixedModel", "mixedModel must be true or false"))
    if (mixed_model && !repeated) return(problem("options.mixedModel", "mixedModel needs repeated measures"))
    if (mixed_model && !identical(post_hoc, "none")) return(problem("options.postHoc", "the comparisons are not offered with the mixed-effects model"))
    if (repeated) {
      if (identical(post_hoc, "tukey")) return(problem("options.postHoc", "Tukey's test is not offered with repeated measures"))
      if (!is.list(input) || !identical(input$design, "mixed")) return(problem("input.design", "the design must be mixed"))
      rows <- vapply(input$rows %||% list(), function(x) if (is.character(x) && length(x) == 1L && nzchar(x)) x else NA_character_, character(1))
      cols <- vapply(input$columns %||% list(), function(x) if (is.character(x) && length(x) == 1L && nzchar(x)) x else NA_character_, character(1))
      if (length(rows) < 2L || length(rows) > MAX_TABLE_SIDE || anyNA(rows) || anyDuplicated(rows)) return(problem("input.rows", sprintf("there must be 2 to %d rows, each with an ID of its own", MAX_TABLE_SIDE)))
      if (length(cols) < 2L || length(cols) > MAX_TABLE_SIDE || anyNA(cols) || anyDuplicated(cols)) return(problem("input.columns", sprintf("there must be 2 to %d columns, each with an ID of its own", MAX_TABLE_SIDE)))
      subjects <- input$subjects
      if (!is.list(subjects) || length(subjects) < 3L) return(problem("input.subjects", "there must be at least 3 subjects"))
      sids <- character(); svals <- list(); scol <- character()
      for (i in seq_along(subjects)) {
        sj <- subjects[[i]]
        id <- sj$id
        if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% sids) return(problem(sprintf("input.subjects[%d].id", i - 1L), "each subject needs an ID of its own"))
        if (!is.character(sj$column) || length(sj$column) != 1L || !(sj$column %in% cols)) return(problem(sprintf("input.subjects[%d].column", i - 1L), "the column must be one of input.columns"))
        v <- if (mixed_model) as_cells(sj$values %||% list()) else as_values(sj$values %||% list())
        if (is.null(v) || length(v) != length(rows) || (mixed_model && all(is.na(v)))) return(problem(sprintf("input.subjects[%d].values", i - 1L), if (mixed_model) "each subject needs one entry for each row (a finite number or null) and at least one number" else "each subject needs one finite number for each row"))
        sids <- c(sids, id); svals[[id]] <- v; scol[[id]] <- sj$column
      }
      if (!all(cols %in% scol)) return(problem("input.subjects", "every column needs at least one subject"))
      return(list(procedure = "twoway", level = as.numeric(level), repeated = TRUE, mixed_model = mixed_model, post_hoc = post_hoc, rows = rows, cols = cols, subject_ids = sids, subject_values = svals, subject_col = scol[sids]))
    }
    if (!is.list(input) || !identical(input$design, "twoway")) return(problem("input.design", "the design must be twoway"))
    cells <- input$cells
    if (!is.list(cells) || length(cells) < 4L || length(cells) > MAX_TABLE_SIDE * MAX_TABLE_SIDE) return(problem("input.cells", "there must be at least 4 cells (2 rows by 2 columns)"))
    ids <- character(); rows <- character(); cols <- character(); values <- list(); cell_row <- character(); cell_col <- character()
    for (i in seq_along(cells)) {
      g <- cells[[i]]
      id <- g$id; rw <- g$row; cl <- g$column
      if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(problem(sprintf("input.cells[%d].id", i - 1L), "each cell needs an ID of its own"))
      if (!is.character(rw) || length(rw) != 1L || !nzchar(rw) || !is.character(cl) || length(cl) != 1L || !nzchar(cl)) return(problem(sprintf("input.cells[%d]", i - 1L), "each cell needs a row and a column"))
      v <- as_values(g$values %||% list())
      if (is.null(v) || length(v) < 1L) return(problem(sprintf("input.cells[%d].values", i - 1L), "values must be finite numbers, at least one for each cell"))
      ids <- c(ids, id); values[[id]] <- v; cell_row[[id]] <- rw; cell_col[[id]] <- cl
      if (!(rw %in% rows)) rows <- c(rows, rw)
      if (!(cl %in% cols)) cols <- c(cols, cl)
    }
    if (length(rows) < 2L || length(cols) < 2L) return(problem("input.cells", "there must be at least 2 row levels and 2 column levels"))
    key <- paste(cell_row[ids], cell_col[ids])
    if (anyDuplicated(key) || length(ids) != length(rows) * length(cols)) return(problem("input.cells", "every row level needs one cell in every column level"))
    return(list(procedure = if (nested) "nested" else "twoway", level = as.numeric(level), ss_type = ss_type, post_hoc = post_hoc, ids = ids, rows = rows, cols = cols, cell_row = cell_row[ids], cell_col = cell_col[ids], values = values))
  }
  if (identical(b$procedure, "outliers")) {
    method <- o$method %||% "rout"
    alpha <- o$alpha %||% 0.05
    q <- o$q %||% 1
    iterate <- o$iterate %||% TRUE
    if (!is.character(method) || length(method) != 1L || !(method %in% c("grubbs", "rout"))) return(problem("options.method", "method must be grubbs or rout"))
    if (!is.numeric(alpha) || length(alpha) != 1L || !is.finite(alpha) || alpha <= 0 || alpha > 0.5) return(problem("options.alpha", "alpha must be above 0 and at most 0.5"))
    if (!is.numeric(q) || length(q) != 1L || !is.finite(q) || q <= 0 || q > 50) return(problem("options.q", "q must be a percent above 0 and at most 50"))
    if (!is.logical(iterate) || length(iterate) != 1L || is.na(iterate)) return(problem("options.iterate", "iterate must be true or false"))
    if (!is.list(input) || !identical(input$design, "columns")) return(problem("input.design", "the design must be columns"))
    groups <- input$groups
    if (!is.list(groups) || length(groups) == 0L || length(groups) > MAX_TABLE_SIDE) return(problem("input.groups", sprintf("there must be 1 to %d groups", MAX_TABLE_SIDE)))
    got <- read_groups(groups)
    if (!is.null(got$errors)) return(got)
    return(list(procedure = "outliers", level = as.numeric(level), method = method, alpha = as.numeric(alpha), q = as.numeric(q), iterate = iterate, ids = got$ids, values = got$values))
  }
  if (identical(b$procedure, "assumptions")) {
    center <- o$center %||% "median"
    if (!is.character(center) || length(center) != 1L || !(center %in% c("median", "mean"))) return(problem("options.center", "center must be median or mean"))
    if (!is.list(input) || !identical(input$design, "columns")) return(problem("input.design", "the design must be columns"))
    groups <- input$groups
    if (!is.list(groups) || length(groups) == 0L || length(groups) > MAX_TABLE_SIDE) return(problem("input.groups", sprintf("there must be 1 to %d groups", MAX_TABLE_SIDE)))
    got <- read_groups(groups)
    if (!is.null(got$errors)) return(got)
    return(list(procedure = "assumptions", level = as.numeric(level), center = center, ids = got$ids, values = got$values))
  }
  if (b$procedure %in% c("rm_anova", "friedman", "rm_mixed")) {
    mixed <- identical(b$procedure, "rm_mixed")
    post_hoc <- o$postHoc %||% "pairwise"
    if (!is.character(post_hoc) || length(post_hoc) != 1L || !(post_hoc %in% c("pairwise", "none"))) return(problem("options.postHoc", "postHoc must be pairwise or none"))
    correlation <- o$correlation %||% "compound"
    if (!is.character(correlation) || length(correlation) != 1L || !(correlation %in% c("compound", "ar1"))) return(problem("options.correlation", "correlation must be compound or ar1"))
    if (!identical(correlation, "compound") && !mixed) return(problem("options.correlation", "correlation needs the mixed-effects model"))
    family <- o$family
    if (!is.null(family)) {
      if (!is.character(family) || length(family) != 1L || !(family %in% c("binomial", "poisson"))) return(problem("options.family", "family must be binomial or poisson"))
      if (!mixed) return(problem("options.family", "family needs the mixed-effects model"))
      if (!identical(correlation, "compound")) return(problem("options.family", "family cannot be combined with options.correlation"))
    }
    if (!is.list(input) || !identical(input$design, "repeated")) return(problem("input.design", "the design must be repeated"))
    conditions <- input$conditions
    if (!is.list(conditions) || length(conditions) < 2L || length(conditions) > MAX_TABLE_SIDE) return(problem("input.conditions", sprintf("there must be 2 to %d conditions", MAX_TABLE_SIDE)))
    ids <- character(); values <- list()
    for (i in seq_along(conditions)) {
      g <- conditions[[i]]
      id <- g$id
      if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(problem(sprintf("input.conditions[%d].id", i - 1L), "each condition needs an ID of its own"))
      v <- g$values
      # The mixed-effects model takes a missing value (null) of a subject; the others need every value.
      ok <- is.list(v) && length(v) >= 2L && all(vapply(v, function(x) (mixed && is.null(x)) || (is.numeric(x) && length(x) == 1L && is.finite(x)), logical(1)))
      if (!ok) return(problem(sprintf("input.conditions[%d].values", i - 1L), if (mixed) "values must be finite numbers or null, one for each subject (at least 2 subjects)" else "values must be finite numbers, one for each subject (at least 2 subjects)"))
      ids <- c(ids, id); values[[id]] <- vapply(v, function(x) if (is.null(x)) NA_real_ else as.numeric(x), numeric(1))
    }
    if (length(unique(lengths(values))) != 1L) return(problem("input.conditions", "every condition needs one value for each subject"))
    return(list(procedure = b$procedure, level = as.numeric(level), post_hoc = post_hoc, correlation = correlation, family = family, ids = ids, values = values))
  }
  if (identical(b$procedure, "logrank")) {
    weights <- o$weights %||% "logrank"
    if (!is.character(weights) || length(weights) != 1L || !(weights %in% LOGRANK_WEIGHTS)) return(problem("options.weights", paste("weights must be one of:", paste(LOGRANK_WEIGHTS, collapse = ", "))))
    if (!is.list(input) || !identical(input$design, "survival")) return(problem("input.design", "the design must be survival"))
    groups <- input$groups
    if (!is.list(groups) || length(groups) < 2L || length(groups) > MAX_TABLE_SIDE) return(problem("input.groups", sprintf("there must be 2 to %d groups", MAX_TABLE_SIDE)))
    ids <- character(); times <- list(); events <- list()
    for (i in seq_along(groups)) {
      g <- groups[[i]]
      id <- g$id
      if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(problem(sprintf("input.groups[%d].id", i - 1L), "each group needs an ID of its own"))
      tm <- g$times; ev <- g$events
      ok_t <- is.list(tm) && length(tm) >= 1L && all(vapply(tm, function(x) is.numeric(x) && length(x) == 1L && is.finite(x) && x >= 0, logical(1)))
      if (!ok_t) return(problem(sprintf("input.groups[%d].times", i - 1L), "times must be finite numbers of 0 or more, one for each subject"))
      ok_e <- is.list(ev) && length(ev) == length(tm) && all(vapply(ev, function(x) is.numeric(x) && length(x) == 1L && (x == 0 || x == 1), logical(1)))
      if (!ok_e) return(problem(sprintf("input.groups[%d].events", i - 1L), "events must be 0 (censored) or 1 (event), one for each time"))
      ids <- c(ids, id)
      times[[id]] <- as.numeric(unlist(tm)); events[[id]] <- as.numeric(unlist(ev))
    }
    reference <- o$reference
    if (!is.null(reference) && !(is.character(reference) && length(reference) == 1L && reference %in% ids)) return(problem("options.reference", "the reference must be the ID of one of the groups"))
    tau <- o$tau
    if (!is.null(tau) && !(is.numeric(tau) && length(tau) == 1L && is.finite(tau) && tau > 0)) return(problem("options.tau", "tau must be a number above 0"))
    parametric <- o$parametric
    if (!is.null(parametric) && !(is.character(parametric) && length(parametric) == 1L && parametric %in% SURVREG_DISTS)) return(problem("options.parametric", paste("parametric must be one of:", paste(SURVREG_DISTS, collapse = ", "))))
    return(list(procedure = "logrank", level = as.numeric(level), weights = weights, reference = reference, parametric = parametric, tau = if (is.null(tau)) NULL else as.numeric(tau), ids = ids, times = times, events = events))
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
    got <- read_series(input$series)
    if (!is.null(got$errors)) return(got)
    origin <- o$origin %||% FALSE
    if (!is.logical(origin) || length(origin) != 1L || is.na(origin)) return(problem("options.origin", "origin must be true or false"))
    degree <- o$degree %||% 1
    if (!is.numeric(degree) || length(degree) != 1L || is.na(degree) || degree != round(degree) || degree < 1 || degree > 10) return(problem("options.degree", "degree must be a whole number from 1 to 10"))
    power <- o$power %||% 1
    if (!is.numeric(power) || length(power) != 1L || !(power %in% c(POWERS, 1))) return(problem("options.power", "power must be one of -2, -1, -0.5, 0 (log), 0.5, 1 or 2"))
    if (origin && power != 1) return(problem("options.power", "a power of Y is not offered through the origin"))
    weighting <- o$weighting
    if (!is.null(weighting) && !(is.character(weighting) && length(weighting) == 1L && weighting %in% WEIGHTINGS)) return(problem("options.weighting", paste("weighting must be one of:", paste(WEIGHTINGS, collapse = ", "))))
    if (!is.null(weighting) && power != 1) return(problem("options.weighting", "weights are not offered with a power of Y"))
    # The model to compare with (contract 41): its origin and degree; the power of Y is that of the fit.
    compare <- NULL
    if (!is.null(o$compareWith)) {
      if (identical(weighting, "power")) return(problem("options.compareWith", "a comparison of models is not offered with weights estimated from the data"))
      cw <- o$compareWith
      if (!is.list(cw)) return(problem("options.compareWith", "compareWith must be an object with origin and degree"))
      c_origin <- cw$origin %||% FALSE
      if (!is.logical(c_origin) || length(c_origin) != 1L || is.na(c_origin)) return(problem("options.compareWith.origin", "origin must be true or false"))
      c_degree <- cw$degree %||% 1
      if (!is.numeric(c_degree) || length(c_degree) != 1L || is.na(c_degree) || c_degree != round(c_degree) || c_degree < 1 || c_degree > 10) return(problem("options.compareWith.degree", "degree must be a whole number from 1 to 10"))
      if (c_origin && power != 1) return(problem("options.compareWith.origin", "a power of Y is not offered through the origin"))
      if (c_origin == origin && c_degree == degree) return(problem("options.compareWith", "the model to compare with is the model fitted"))
      compare <- list(origin = c_origin, degree = as.integer(c_degree))
    }
    unknowns <- read_unknowns(o$unknowns)
    if (!is.null(unknowns$errors)) return(unknowns)
    segmented <- FALSE
    if (!is.null(o$segmented)) {
      if (!identical(o$segmented, TRUE) && !identical(o$segmented, FALSE)) return(problem("options.segmented", "segmented must be true or false"))
      segmented <- o$segmented
    }
    segmented_at <- o$segmentedAt
    if (!is.null(segmented_at) && !(is.numeric(segmented_at) && length(segmented_at) == 1L && is.finite(segmented_at))) return(problem("options.segmentedAt", "segmentedAt must be a finite number"))
    segmented_jump <- o$segmentedJump %||% FALSE
    if (!is.logical(segmented_jump) || length(segmented_jump) != 1L || is.na(segmented_jump)) return(problem("options.segmentedJump", "segmentedJump must be true or false"))
    smooth <- FALSE
    if (!is.null(o$smooth)) {
      if (!identical(o$smooth, TRUE) && !identical(o$smooth, FALSE)) return(problem("options.smooth", "smooth must be true or false"))
      smooth <- o$smooth
    }
    smooth_method <- o$smoothMethod %||% "gam"
    if (!is.character(smooth_method) || length(smooth_method) != 1L || !(smooth_method %in% c("gam", "loess"))) return(problem("options.smoothMethod", "smoothMethod must be gam or loess"))
    smooth_k <- o$smoothK %||% SMOOTH_K
    if (!is.numeric(smooth_k) || length(smooth_k) != 1L || is.na(smooth_k) || smooth_k != round(smooth_k) || smooth_k < 4 || smooth_k > 50) return(problem("options.smoothK", "smoothK must be a whole number from 4 to 50"))
    smooth_span <- o$smoothSpan %||% 0.75
    if (!is.numeric(smooth_span) || length(smooth_span) != 1L || is.na(smooth_span) || smooth_span < 0.1 || smooth_span > 1) return(problem("options.smoothSpan", "smoothSpan must be from 0.1 to 1"))
    compare_lines <- o$compareLines %||% FALSE
    if (!is.logical(compare_lines) || length(compare_lines) != 1L || is.na(compare_lines)) return(problem("options.compareLines", "compareLines must be true or false"))
    quantiles <- NULL
    if (!is.null(o$quantiles)) {
      quantiles <- as_values(o$quantiles)
      if (is.null(quantiles) || length(quantiles) < 1L || length(quantiles) > QUANTILES_MAX || any(quantiles <= 0 | quantiles >= 1)) return(problem("options.quantiles", sprintf("quantiles must be 1 to %d numbers above 0 and below 1", QUANTILES_MAX)))
      quantiles <- sort(unique(quantiles))
    }
    robust <- NULL
    if (!is.null(o$robust)) {
      if (!is.character(o$robust) || length(o$robust) != 1L || !(o$robust %in% ROBUST_PSI)) return(problem("options.robust", "robust must be huber or bisquare"))
      robust <- o$robust
    }
    rout <- o$rout
    if (!is.null(rout)) {
      if (!is_rout_q(rout)) return(problem("options.rout", "rout must be a percent above 0 and at most 10"))
      if (!is.null(weighting) || power != 1) return(problem("options.rout", "ROUT is not offered with weights or a power of Y"))
      rout <- as.numeric(rout)
    }
    bad <- irls_problem(o)
    if (!is.null(bad)) return(bad)
    return(list(procedure = "lm", irls = isTRUE(o$irls), irls_max = as.integer(o$irlsMax %||% 200L), rout = rout, level = as.numeric(level), origin = origin, degree = as.integer(degree), power = as.numeric(power), weighting = weighting, compare = compare, unknowns = unknowns$values, robust = robust, quantiles = quantiles, smooth = smooth, smooth_method = smooth_method, smooth_k = as.integer(smooth_k), smooth_span = as.numeric(smooth_span), segmented = segmented, segmented_at = if (is.null(segmented_at)) NULL else as.numeric(segmented_at), segmented_jump = segmented_jump, compare_lines = compare_lines, ids = got$ids, pairs = got$pairs))
  }
  if (identical(b$procedure, "growth")) {
    random <- o$random %||% "slope"
    if (!is.character(random) || length(random) != 1L || !(random %in% c("slope", "intercept"))) return(problem("options.random", "random must be slope or intercept"))
    if (!is.list(input) || !identical(input$design, "growth")) return(problem("input.design", "the design must be growth"))
    gr <- input$groups
    if (!is.list(gr) || length(gr) == 0L) return(request_problem("input.groups", "there must be at least one group"))
    ids <- character(); groups <- list()
    for (i in seq_along(gr)) {
      g <- gr[[i]]
      id <- g$id
      if (!is.character(id) || length(id) != 1L || !nzchar(id) || id %in% ids) return(request_problem(sprintf("input.groups[%d].id", i - 1L), "each group needs an ID of its own"))
      if (!is.list(g$subjects)) return(request_problem(sprintf("input.groups[%d].subjects", i - 1L), "subjects must be a list of {x, y}"))
      subs <- list()
      for (j in seq_along(g$subjects)) {
        s <- g$subjects[[j]]
        x <- as_values(s$x %||% list()); y <- as_values(s$y %||% list())
        if (is.null(x) || is.null(y) || length(x) != length(y)) return(request_problem(sprintf("input.groups[%d].subjects[%d]", i - 1L, j - 1L), "x and y must be finite numbers, the same number of each (leave missing values out)"))
        subs[[j]] <- list(x = x, y = y)
      }
      ids <- c(ids, id); groups[[id]] <- subs
    }
    return(list(procedure = "growth", level = as.numeric(level), random = random, ids = ids, groups = groups))
  }
  if (identical(b$procedure, "nonlinear_mixed")) {
    model <- o$model
    if (!is.character(model) || length(model) != 1L || !(model %in% names(NL_PARAMS))) return(problem("options.model", paste("model must be one of:", paste(names(NL_PARAMS), collapse = ", "))))
    xscale <- o$xScale %||% "conc"
    if (!is.character(xscale) || length(xscale) != 1L || !(xscale %in% c("conc", "log10"))) return(problem("options.xScale", "xScale must be conc or log10"))
    random <- unlist(o$random)
    keys <- nl_params(model, xscale)
    if (!is.character(random) || length(random) == 0L || anyDuplicated(random) > 0L || !all(random %in% keys)) return(problem("options.random", paste("random must be one or more of the parameters of the curve, each once:", paste(keys, collapse = ", "))))
    if (!is.list(input) || !identical(input$design, "xy")) return(problem("input.design", "the design must be xy"))
    got <- read_series(input$series)
    if (!is.null(got$errors)) return(got)
    return(list(procedure = "nonlinear_mixed", level = as.numeric(level), model = model, xscale = xscale, random = random, ids = got$ids, pairs = got$pairs))
  }
  if (identical(b$procedure, "nonlinear")) {
    model <- o$model
    if (!is.character(model) || length(model) != 1L || !(model %in% names(NL_PARAMS))) return(problem("options.model", paste("model must be one of:", paste(names(NL_PARAMS), collapse = ", "))))
    xscale <- o$xScale %||% "conc"
    if (!is.character(xscale) || length(xscale) != 1L || !(xscale %in% c("conc", "log10"))) return(problem("options.xScale", "xScale must be conc or log10"))
    ecx <- o$ecx
    if (!is.null(ecx) && !(is.numeric(ecx) && length(ecx) == 1L && is.finite(ecx) && ecx > 0 && ecx < 100)) return(problem("options.ecx", "ecx must be a percent above 0 and below 100"))
    weighting <- o$weighting
    if (!is.null(weighting) && !(is.character(weighting) && length(weighting) == 1L && weighting %in% WEIGHTINGS)) return(problem("options.weighting", paste("weighting must be one of:", paste(WEIGHTINGS, collapse = ", "))))
    # Fixed and bounded parameters (contract 42): by the key of the parameter, each a fixed value or a lower and an upper bound (either may be left out); at least one parameter stays free.
    constraints <- NULL
    if (!is.null(o$constraints)) {
      cs <- o$constraints
      if (!is.list(cs) || (length(cs) > 0L && is.null(names(cs)))) return(problem("options.constraints", "constraints must be an object keyed by the parameters of the curve"))
      keys <- nl_params(model, xscale)
      parsed <- list()
      for (key in names(cs)) {
        at <- paste0("options.constraints.", key)
        if (!(key %in% keys)) return(problem(at, paste("the curve has no such parameter; its parameters are:", paste(keys, collapse = ", "))))
        v <- cs[[key]]
        if (!is.list(v) || length(v) == 0L || !all(names(v) %in% c("fixed", "lower", "upper"))) return(problem(at, "a constraint has fixed, or lower and upper"))
        one <- function(f) if (is.null(v[[f]])) NULL else if (is.numeric(v[[f]]) && length(v[[f]]) == 1L && is.finite(v[[f]])) as.numeric(v[[f]]) else NA
        fx <- one("fixed"); lo <- one("lower"); hi <- one("upper")
        if (anyNA(c(fx, lo, hi))) return(problem(at, "fixed, lower and upper must be finite numbers"))
        if (!is.null(fx) && (!is.null(lo) || !is.null(hi))) return(problem(at, "a parameter is fixed or bounded, not both"))
        if (!is.null(lo) && !is.null(hi) && !(lo < hi)) return(problem(at, "the lower bound must be below the upper bound"))
        if (key %in% c("ec50", "kd", "km", "ki")) {
          if (!is.null(fx) && !(fx > 0)) return(problem(at, "a concentration must be fixed above 0"))
          if (!is.null(hi) && !(hi > 0)) return(problem(at, "the upper bound of a concentration must be above 0"))
        }
        parsed[[key]] <- c(if (!is.null(fx)) list(fixed = fx), if (!is.null(lo)) list(lower = lo), if (!is.null(hi)) list(upper = hi))
      }
      if (length(setdiff(keys, names(Filter(function(v) !is.null(v$fixed), parsed)))) < 1L) return(problem("options.constraints", "at least one parameter must be left free"))
      if (length(parsed) > 0L) constraints <- parsed
    }
    compare <- NULL
    if (!is.null(o$compareWith)) {
      if (identical(weighting, "power")) return(problem("options.compareWith", "a comparison of models is not offered with weights estimated from the data"))
      cm <- if (is.list(o$compareWith)) o$compareWith$model else NULL
      if (!is.character(cm) || length(cm) != 1L || !(cm %in% names(NL_PARAMS))) return(problem("options.compareWith.model", paste("model must be one of:", paste(names(NL_PARAMS), collapse = ", "))))
      if (cm == model) return(problem("options.compareWith.model", "the curve to compare with is the curve fitted"))
      compare <- list(model = cm)
    }
    profile <- FALSE
    if (!is.null(o$profile)) {
      if (!is.logical(o$profile) || length(o$profile) != 1L || is.na(o$profile)) return(problem("options.profile", "profile must be true or false"))
      profile <- o$profile
    }
    if (!is.list(input) || !identical(input$design, "xy")) return(problem("input.design", "the design must be xy"))
    got <- read_series(input$series)
    if (!is.null(got$errors)) return(got)
    unknowns <- read_unknowns(o$unknowns)
    if (!is.null(unknowns$errors)) return(unknowns)
    predict <- NULL
    if (!is.null(o$predict)) {
      predict <- as_values(o$predict)
      if (is.null(predict) || length(predict) < 1L || length(predict) > UNKNOWNS_MAX) return(problem("options.predict", sprintf("predict must be 1 to %d finite numbers", UNKNOWNS_MAX)))
    }
    area <- NULL
    if (!is.null(o$area)) {
      a <- o$area
      ok <- is.list(a) && is.numeric(a$from) && is.numeric(a$to) && length(a$from) == 1L && length(a$to) == 1L && is.finite(a$from) && is.finite(a$to)
      if (!ok) return(problem("options.area", "area needs from and to, two finite numbers"))
      if (!(a$from < a$to)) return(problem("options.area", "from must be below to"))
      area <- list(from = as.numeric(a$from), to = as.numeric(a$to))
    }
    quantities <- read_quantities(o$quantities, nl_params(model, xscale))
    if (!is.null(quantities$errors)) return(quantities)
    bootstrap <- NULL
    if (!is.null(o$bootstrap)) {
      b <- o$bootstrap
      if (!(is.numeric(b) && length(b) == 1L && is.finite(b) && b == round(b) && b >= BOOTSTRAP_MIN && b <= BOOTSTRAP_NL_MAX)) return(problem("options.bootstrap", sprintf("bootstrap must be a whole number of resamples from %d to %d", BOOTSTRAP_MIN, BOOTSTRAP_NL_MAX)))
      if (identical(weighting, "power")) return(problem("options.bootstrap", "the bootstrap is not offered with weights estimated from the data"))
      bootstrap <- as.integer(b)
    }
    potency <- NULL
    if (!is.null(o$potency)) {
      ref <- if (is.list(o$potency)) o$potency$reference else NULL
      if (!is.character(ref) || length(ref) != 1L || !(ref %in% got$ids)) return(problem("options.potency.reference", "the reference must be the ID of one of the series"))
      if (!(model %in% c("dr4", "dr3"))) return(problem("options.potency", "relative potency is for the dose-response curves (dr4, dr3)"))
      if (!is.null(weighting) || length(constraints) > 0L) return(problem("options.potency", "relative potency is not offered with weights or fixed or bounded parameters"))
      if (length(got$ids) < 2L) return(problem("options.potency", "relative potency needs a reference and at least one other series"))
      potency <- list(reference = ref)
    }
    rout <- o$rout
    if (!is.null(rout)) {
      if (!is_rout_q(rout)) return(problem("options.rout", "rout must be a percent above 0 and at most 10"))
      if (!is.null(weighting)) return(problem("options.rout", "ROUT is not offered with weights"))
      rout <- as.numeric(rout)
    }
    bad <- irls_problem(o)
    if (!is.null(bad)) return(bad)
    return(list(procedure = "nonlinear", irls = isTRUE(o$irls), irls_max = as.integer(o$irlsMax %||% 200L), rout = rout, level = as.numeric(level), model = model, xscale = xscale, ecx = if (is.null(ecx)) NULL else as.numeric(ecx), compare = compare, constraints = constraints, profile = profile, weighting = weighting, unknowns = unknowns$values, potency = potency, area = area, quantities = quantities$values, bootstrap = bootstrap, predict = predict, ids = got$ids, pairs = got$pairs))
  }
  if (b$procedure %in% c("logistic", "auc")) {
    xat <- NULL
    baseline <- 0
    if (identical(b$procedure, "logistic")) {
      xat <- o$xAt
      if (!is.null(o$firth) && !isTRUE(o$firth) && !isFALSE(o$firth)) return(problem("options.firth", "firth must be true or false"))
      if (!is.null(xat) && !(is.numeric(xat) && length(xat) == 1L && is.finite(xat) && xat > 0 && xat < 100)) return(problem("options.xAt", "xAt must be a percent above 0 and below 100"))
    } else {
      baseline <- o$baseline %||% 0
      if (!is.numeric(baseline) || length(baseline) != 1L || !is.finite(baseline)) return(problem("options.baseline", "the baseline must be a finite number"))
    }
    if (!is.list(input) || !identical(input$design, "xy")) return(problem("input.design", "the design must be xy"))
    got <- read_series(input$series)
    if (!is.null(got$errors)) return(got)
    return(list(procedure = b$procedure, level = as.numeric(level), xat = if (is.null(xat)) NULL else as.numeric(xat), firth = isTRUE(o$firth) && identical(b$procedure, "logistic"), baseline = as.numeric(baseline), ids = got$ids, pairs = got$pairs))
  }
  if (identical(b$procedure, "roc")) {
    direction <- o$direction %||% "higher"
    if (!is.character(direction) || length(direction) != 1L || !(direction %in% ROC_DIRECTIONS)) return(problem("options.direction", "direction must be higher or lower"))
    cutoff <- o$cutoff
    if (!is.null(cutoff) && !(is.numeric(cutoff) && length(cutoff) == 1L && is.finite(cutoff))) return(problem("options.cutoff", "cutoff must be a finite number"))
    pa <- o$partialAuc
    if (!is.null(pa) && !(is.list(pa) && is.numeric(pa$from) && is.numeric(pa$to) && length(pa$from) == 1L && length(pa$to) == 1L && is.finite(pa$from) && is.finite(pa$to) && pa$from >= 0 && pa$to <= 1 && pa$from < pa$to)) return(problem("options.partialAuc", "partialAuc must be {from, to}, two numbers with 0 <= from < to <= 1 (a range of the false positive rate)"))
    if (!is.list(input) || !identical(input$design, "xy")) return(problem("input.design", "the design must be xy"))
    got <- read_series(input$series)
    if (!is.null(got$errors)) return(got)
    return(list(procedure = "roc", pauc = if (is.null(pa)) NULL else list(from = as.numeric(pa$from), to = as.numeric(pa$to)), level = as.numeric(level), direction = direction, cutoff = if (is.null(cutoff)) NULL else as.numeric(cutoff), ids = got$ids, pairs = got$pairs))
  }
  if (identical(b$procedure, "bland")) {
    scale <- o$scale %||% "difference"
    if (!is.character(scale) || length(scale) != 1L || !(scale %in% BLAND_SCALES)) return(problem("options.scale", "scale must be difference or ratio"))
    if (!is.list(input) || !identical(input$design, "xy")) return(problem("input.design", "the design must be xy"))
    got <- read_series(input$series)
    if (!is.null(got$errors)) return(got)
    deming <- o$deming
    if (!is.null(deming) && !(is.numeric(deming) && length(deming) == 1L && is.finite(deming) && deming > 0)) return(problem("options.deming", "deming must be an error ratio above 0"))
    pb <- o$passingBablok
    if (!is.null(pb) && !(is.logical(pb) && length(pb) == 1L && !is.na(pb))) return(problem("options.passingBablok", "passingBablok must be true or false"))
    rl <- o$regressionLimits
    if (!is.null(rl) && !(is.logical(rl) && length(rl) == 1L && !is.na(rl))) return(problem("options.regressionLimits", "regressionLimits must be true or false"))
    bs <- o$bootstrap
    if (!is.null(bs) && !(is.numeric(bs) && length(bs) == 1L && is.finite(bs) && bs == round(bs) && bs >= BOOTSTRAP_MIN && bs <= BOOTSTRAP_MAX)) return(problem("options.bootstrap", sprintf("bootstrap must be a whole number of resamples from %d to %d", BOOTSTRAP_MIN, BOOTSTRAP_MAX)))
    if (!is.null(bs) && is.null(deming) && !isTRUE(pb)) return(problem("options.bootstrap", "bootstrap needs options.deming or options.passingBablok"))
    return(list(procedure = "bland", level = as.numeric(level), scale = scale, deming = if (is.null(deming)) NULL else as.numeric(deming), passing_bablok = isTRUE(pb), bootstrap = if (is.null(bs)) NULL else as.integer(bs), regression_limits = isTRUE(rl), ids = got$ids, pairs = got$pairs))
  }
  if (identical(b$procedure, "dose_proportion")) {
    if (!is.list(input) || !identical(input$design, "variables")) return(problem("input.design", "the design must be variables"))
    got <- read_variables(input$variables)
    if (!is.null(got$errors)) return(got)
    ids3 <- list(dose = o$dose, responders = o$responders, total = o$total)
    for (nm in names(ids3)) if (!is.character(ids3[[nm]]) || length(ids3[[nm]]) != 1L || !(ids3[[nm]] %in% got$ids)) return(problem(paste0("options.", nm), paste(nm, "must be the ID of one of the variables")))
    if (anyDuplicated(unlist(ids3)) > 0L) return(problem("options.dose", "the dose, the responders and the group size must be three different variables"))
    link <- o$link %||% "logit"
    if (!is.character(link) || length(link) != 1L || !(link %in% c("logit", "probit", "cloglog"))) return(problem("options.link", "link must be logit, probit or cloglog"))
    xat <- o$xAt
    if (!is.null(xat) && !(is.numeric(xat) && length(xat) == 1L && is.finite(xat) && xat > 0 && xat < 100)) return(problem("options.xAt", "xAt must be a percent above 0 and below 100"))
    quasi <- o$quasi
    if (!is.null(quasi) && !(is.logical(quasi) && length(quasi) == 1L && !is.na(quasi))) return(problem("options.quasi", "quasi must be true or false"))
    return(list(procedure = "dose_proportion", quasi = isTRUE(quasi), level = as.numeric(level), dose = ids3$dose, responders = ids3$responders, total = ids3$total, link = link, xat = if (is.null(xat)) NULL else as.numeric(xat), ids = got$ids, cells = got$cells))
  }
  if (b$procedure %in% c("multiple_lm", "multiple_logistic", "multiple_poisson", "multiple_gamma", "multiple_multinomial", "multiple_ordinal", "multiple_cox")) {
    if (!is.list(input) || !identical(input$design, "variables")) return(problem("input.design", "the design must be variables"))
    got <- read_variables(input$variables)
    if (!is.null(got$errors)) return(got)
    ids <- got$ids; cells <- got$cells
    dependent <- o$dependent
    if (!is.character(dependent) || length(dependent) != 1L || !(dependent %in% ids)) return(problem("options.dependent", "dependent must be the ID of one of the variables"))
    predictors <- unlist(o$predictors %||% list())
    if (!is.character(predictors) || length(predictors) == 0L || anyDuplicated(predictors) > 0L || !all(predictors %in% ids) || dependent %in% predictors)
      return(problem("options.predictors", "predictors must be the IDs of one or more of the other variables, each once"))
    inter <- o$interactions
    if (!is.null(inter)) {
      if (!identical(b$procedure, "multiple_lm")) return(problem("options.interactions", "interactions are offered for the multiple linear regression only"))
      if (!(is.logical(inter) && length(inter) == 1L && !is.na(inter))) return(problem("options.interactions", "interactions must be true or false"))
      if (isTRUE(inter) && length(predictors) < 2L) return(problem("options.interactions", "interactions need 2 or more predictors"))
      if (isTRUE(inter) && isTRUE(o$origin)) return(problem("options.interactions", "interactions are not fitted through the origin"))
    }
    if (identical(b$procedure, "multiple_cox")) {
      if (!is.null(o$origin)) return(problem("options.origin", "a Cox regression has no origin option"))
      if (!is.null(o$power)) return(problem("options.power", "a Cox regression has no power option"))
      event <- o$event
      if (!is.character(event) || length(event) != 1L || !(event %in% ids) || event == dependent || event %in% predictors) return(problem("options.event", "event must be the ID of a variable that is neither the time nor a predictor"))
      return(list(procedure = "multiple_cox", level = as.numeric(level), dependent = dependent, predictors = predictors, event = event, ids = ids, cells = cells))
    }
    if (identical(b$procedure, "multiple_ordinal")) {
      if (!is.null(o$origin)) return(problem("options.origin", "an ordinal regression has no origin option"))
      if (!is.null(o$power)) return(problem("options.power", "an ordinal regression has no power option"))
      return(list(procedure = "multiple_ordinal", level = as.numeric(level), dependent = dependent, predictors = predictors, ids = ids, cells = cells))
    }
    if (identical(b$procedure, "multiple_multinomial")) {
      if (!is.null(o$origin)) return(problem("options.origin", "a multinomial regression has no origin option"))
      if (!is.null(o$power)) return(problem("options.power", "a multinomial regression has no power option"))
      reference <- o$reference
      if (!is.null(reference) && (!is.numeric(reference) || length(reference) != 1L || !is.finite(reference))) return(problem("options.reference", "reference must be one number: a value of the variable explained"))
      return(list(procedure = "multiple_multinomial", level = as.numeric(level), dependent = dependent, predictors = predictors, reference = reference, ids = ids, cells = cells))
    }
    if (identical(b$procedure, "multiple_gamma")) {
      if (!is.null(o$origin)) return(problem("options.origin", "a Gamma regression has no origin option"))
      if (!is.null(o$power)) return(problem("options.power", "a Gamma regression has no power option"))
      return(list(procedure = "multiple_gamma", level = as.numeric(level), dependent = dependent, predictors = predictors, ids = ids, cells = cells))
    }
    if (identical(b$procedure, "multiple_poisson")) {
      if (!is.null(o$origin)) return(problem("options.origin", "a Poisson regression has no origin option"))
      if (!is.null(o$power)) return(problem("options.power", "a Poisson regression has no power option"))
      family <- o$family %||% "poisson"
      if (!is.character(family) || length(family) != 1L || !(family %in% c("poisson", "quasipoisson", "negbin"))) return(problem("options.family", "family must be poisson, quasipoisson or negbin"))
      offset <- o$offset
      if (!is.null(offset) && (!is.character(offset) || length(offset) != 1L || !(offset %in% ids) || offset == dependent || offset %in% predictors)) return(problem("options.offset", "offset must be the ID of a variable that is neither the dependent nor a predictor"))
      return(list(procedure = "multiple_poisson", level = as.numeric(level), dependent = dependent, predictors = predictors, offset = offset, family = family, ids = ids, cells = cells))
    }
    if (identical(b$procedure, "multiple_logistic")) {
      if (!is.null(o$origin)) return(problem("options.origin", "a logistic regression has no origin option"))
      if (!is.null(o$power)) return(problem("options.power", "a logistic regression has no power option"))
      cg <- o$calibrationGroups %||% 10L
      if (!(is.numeric(cg) && length(cg) == 1L && is.finite(cg) && cg == round(cg) && cg >= 4 && cg <= 20)) return(problem("options.calibrationGroups", "calibrationGroups must be a whole number from 4 to 20"))
      return(list(procedure = "multiple_logistic", level = as.numeric(level), dependent = dependent, predictors = predictors, calibration_groups = as.integer(cg), ids = ids, cells = cells))
    }
    origin <- o$origin %||% FALSE
    if (!is.logical(origin) || length(origin) != 1L || is.na(origin)) return(problem("options.origin", "origin must be true or false"))
    power <- o$power %||% 1
    if (!is.numeric(power) || length(power) != 1L || !(power %in% c(POWERS, 1))) return(problem("options.power", "power must be one of -2, -1, -0.5, 0 (log), 0.5, 1 or 2"))
    if (origin && power != 1) return(problem("options.power", "a power of Y is not offered through the origin"))
    return(list(procedure = "multiple_lm", level = as.numeric(level), dependent = dependent, predictors = predictors, origin = origin, power = as.numeric(power), interactions = isTRUE(inter), ids = ids, cells = cells))
  }
  if (identical(b$procedure, "correlation")) {
    method <- o$method %||% "pearson"
    if (!is.character(method) || length(method) != 1L || !(method %in% CORRELATION_METHODS)) return(problem("options.method", "method must be pearson, spearman or kendall"))
    if (is.list(input) && identical(input$design, "matrix")) {
      got <- read_variables(input$variables)
      if (!is.null(got$errors)) return(got)
      ids <- got$ids; cells <- got$cells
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
    got <- read_series(input$series)
    if (!is.null(got$errors)) return(got)
    return(list(procedure = "correlation", mu = 0, sides = sides, level = as.numeric(level), adjust = adjust, normality = FALSE, lognormality = FALSE, method = method, design = "xy", ids = got$ids, pairs = got$pairs))
  }
  if (b$procedure %in% TWO_GROUP) {
    paired <- o$paired %||% FALSE
    variances <- o$variances %||% "welch"
    hedges <- o$hedges %||% FALSE
    if (!is.logical(paired) || length(paired) != 1L) return(problem("options.paired", "paired must be true or false"))
    if (identical(b$procedure, "paired_sign_test") && !isTRUE(paired)) return(problem("options.paired", "the sign test needs paired values (paired must be true)"))
    if (!is.character(variances) || length(variances) != 1L || !(variances %in% c("welch", "student", "levene", "pooled"))) return(problem("options.variances", "variances must be welch, student, levene or pooled"))
    if (identical(variances, "pooled") && (isTRUE(paired) || !identical(b$procedure, "two_sample_t"))) return(problem("options.variances", "pooled is for the t test of independent groups"))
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
  got <- read_groups(groups)
  if (!is.null(got$errors)) return(got)
  list(procedure = b$procedure, mu = as.numeric(mu), sides = sides, level = as.numeric(level), adjust = adjust, normality = normality, lognormality = lognormality, estimation = estimation, seed = seed, ids = got$ids, values = got$values)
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
                                survival = if (has_survival) as.character(utils::packageVersion("survival")) else "not installed",
                                lme4 = if (has_mixed) as.character(utils::packageVersion("lme4")) else "not installed",
                                pbkrtest = if (has_mixed) as.character(utils::packageVersion("pbkrtest")) else "not installed",
                                lmtest = if (has_lmtest) as.character(utils::packageVersion("lmtest")) else "not installed",
                                nlme = if (has_nlme) as.character(utils::packageVersion("nlme")) else "not installed",
                                plumber2 = as.character(utils::packageVersion("plumber2")),
                                jsonlite = as.character(utils::packageVersion("jsonlite")))))
}

# The reply of a run whose p-values are not adjusted across its results.
reply <- function(status, procedure, options, results, started) {
  list(status = status, procedure = procedure, options = options, results = results, adjustment = NULL, errors = list(), provenance = provenance(started))
}

# The status of a run from which of its parts have an answer: ok when all do, partial when some do, failed when none do.
status_of <- function(done) if (all(done)) "ok" else if (any(done)) "partial" else "failed"

# Runs a checked request. The status is ok when every group has its result, partial when some have none, failed when none do.
# Student's t tests of several comparisons with one SD pooled over all of them (variances "pooled", independent groups: the categories of a grouped table taken to have one
# scatter, as the error term of an ANOVA). s^2 is the sum of the squares about each group's mean, over every group of every comparison tested, divided by the sum of
# n_a + n_b - 2; each comparison's t, df, p and interval use s and that df. Cohen's d and Levene's test stay those of the comparison alone. With fewer than two comparisons
# tested, or no scatter at all, each stays Student's t test.
pool_comparisons <- function(results, r) {
  done <- which(vapply(results, function(g) is.null(g$unavailable), logical(1)))
  if (length(done) < 2L) return(results)
  ids <- vapply(results[done], function(g) g$id, character(1))
  ss <- sum(vapply(ids, function(id) { p <- r$pairs[[id]]; sum((p$a$values - mean(p$a$values))^2) + sum((p$b$values - mean(p$b$values))^2) }, numeric(1)))
  df <- sum(vapply(ids, function(id) { p <- r$pairs[[id]]; length(p$a$values) + length(p$b$values) - 2 }, numeric(1)))
  s <- sqrt(ss / df)
  if (!is.finite(s) || s <= 0) return(results)
  for (i in done) {
    g <- results[[i]]
    p <- r$pairs[[g$id]]
    est <- mean(p$a$values) - mean(p$b$values)
    se <- s * sqrt(1 / length(p$a$values) + 1 / length(p$b$values))
    t <- est / se
    pv <- switch(r$sides, two = 2 * stats::pt(-abs(t), df), less = stats::pt(t, df), greater = stats::pt(t, df, lower.tail = FALSE))
    ci <- switch(r$sides, two = est + c(-1, 1) * stats::qt(1 - (1 - r$level) / 2, df) * se, less = c(-Inf, est + stats::qt(r$level, df) * se), greater = c(est - stats::qt(r$level, df) * se, Inf))
    g$method <- "T-test, SD pooled over the comparisons"
    g$statistic <- list(name = "t", value = num(t), df = list(num(df)))
    g$p <- list(raw = num(pv), calculation = "t distribution")
    g$estimate$interval <- interval(ci)
    g$estimate$se <- num(se)
    g$variances <- "pooled"
    g$pooled <- list(sd = num(s), df = num(df), comparisons = length(done))
    g$output <- paste0(g$output %||% "", "\n\nOne SD pooled over the ", length(done), " comparisons: SD = ", format(s, digits = 7), ", df = ", df,
                       ", t = ", format(t, digits = 7), ", p = ", format(pv, digits = 7), ", ", format(100 * r$level), "% CI ", format(ci[1], digits = 7), " to ", format(ci[2], digits = 7))
    results[[i]] <- g
  }
  results
}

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
  if (identical(r$procedure, "logrank")) return(run_logrank(r, started))
  if (identical(r$procedure, "nonlinear")) return(run_nonlinear(r, started))
  if (identical(r$procedure, "growth")) return(run_growth(r, started))
  if (identical(r$procedure, "nonlinear_mixed")) return(run_nonlinear_mixed(r, started))
  if (identical(r$procedure, "logistic")) return(run_logistic(r, started))
  if (identical(r$procedure, "multiple_lm")) return(run_multiple_lm(r, started))
  if (identical(r$procedure, "multiple_logistic")) return(run_multiple_logistic(r, started))
  if (identical(r$procedure, "multiple_poisson")) return(run_multiple_poisson(r, started))
  if (identical(r$procedure, "multiple_gamma")) return(run_multiple_gamma(r, started))
  if (identical(r$procedure, "multiple_multinomial")) return(run_multiple_multinomial(r, started))
  if (identical(r$procedure, "multiple_ordinal")) return(run_multiple_ordinal(r, started))
  if (identical(r$procedure, "multiple_cox")) return(run_multiple_cox(r, started))
  if (identical(r$procedure, "dose_proportion")) return(run_dose_proportion(r, started))
  if (identical(r$procedure, "auc")) return(run_auc(r, started))
  if (identical(r$procedure, "roc")) return(run_roc(r, started))
  if (identical(r$procedure, "bland")) return(run_bland(r, started))
  if (r$procedure %in% c("rm_anova", "friedman")) return(run_repeated(r, started))
  if (identical(r$procedure, "rm_mixed")) return(run_rm_mixed(r, started))
  if (identical(r$procedure, "outliers")) return(run_outliers(r, started))
  if (identical(r$procedure, "assumptions")) return(run_assumptions(r, started))
  if (identical(r$procedure, "twoway")) return(run_twoway(r, started))
  if (identical(r$procedure, "nested")) return(run_nested(r, started))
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
      if (isTRUE(r$estimation) && !identical(r$procedure, "paired_sign_test")) {
        # The rank-sum (and paired signed-rank) test: the plot is of the ranks of the two groups' values together.
        ranked <- identical(r$procedure, "two_sample_wilcoxon")
        pooled <- if (ranked) rank(c(cmp$a$values, cmp$b$values))
        na <- length(cmp$a$values)
        # The second group is the control, so that the difference is first minus second, as the sheet's.
        g$estimation <- estimation_entry(cmp$b$id, if (ranked) pooled[na + seq_along(cmp$b$values)] else cmp$b$values, cmp$a$id, if (ranked) pooled[seq_len(na)] else cmp$a$values, r$level, paired = r$paired, seed_value = r$seed, rank = if (ranked) "pooled")
      }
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
    if (isTRUE(r$estimation) && r$procedure %in% c("one_sample_t", "wilcoxon_signed_rank")) {
      if (identical(r$procedure, "wilcoxon_signed_rank")) {
        # The signed ranks of x - mu: the test's own ranks, with the sign of each difference; zero is the test value.
        d <- r$values[[id]] - r$mu
        g$estimation <- estimation_entry("reference", NULL, id, sign(d) * rank(abs(d)), r$level, 0, seed_value = r$seed, rank = "signed")
      } else {
        g$estimation <- estimation_entry("reference", NULL, id, r$values[[id]], r$level, r$mu, seed_value = r$seed)
      }
    }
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
  if (two_group && identical(r$variances, "pooled")) results <- pool_comparisons(results, r)
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  adjustment <- NULL
  if (r$adjust != "none" && any(done)) {
    raw <- vapply(results[done], function(g) g$p$raw, numeric(1))
    adjusted <- stats::p.adjust(raw, method = ADJUST_METHODS[[r$adjust]])
    k <- 0L
    for (i in which(done)) {
      k <- k + 1L
      results[[i]]$p$adjusted <- num(adjusted[k])
    }
    adjustment <- list(method = r$adjust, controls = if (r$adjust == "bh") "false discovery rate" else "family-wise error rate", family = as.list(r$ids[done]), size = sum(done))
  }
  list(
    status = status_of(done),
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
  if (!has_rstatix && !(r$procedure %in% c("descriptive", "response_rate", "two_by_two", "table_test", "proportion_trend", "mcnemar", "logrank", "rm_anova", "friedman", "rm_mixed", "assumptions", "twoway", "nested", "lm", "nonlinear", "nonlinear_mixed", "growth", "logistic", "multiple_lm", "multiple_logistic", "multiple_poisson", "multiple_gamma", "multiple_multinomial", "multiple_ordinal", "multiple_cox", "dose_proportion", "auc", "roc", "bland", "outliers"))) return(failed(500L, list(list(code = "no_rstatix", message = "the R package rstatix is not installed on the server"))))
  done <- catching(run_request(r))
  if (is.null(done$value)) return(failed(500L, list(list(code = "r_error", message = done$error))))
  done$value
}
