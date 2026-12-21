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
# 31 (17 Dec 2026): nonlinear regression (procedure nonlinear, input.design "xy": series with x and y, as lm; options.model "dr4" (four-parameter dose-response), "dr3" (three parameters, the Hill slope fixed at 1 or -1 by the trend of the data), "hyperbola"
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
CONTRACT_VERSION <- 47L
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
PROCEDURES <- c("one_sample_t", "wilcoxon_signed_rank", "sign_test", TWO_GROUP, MULTI_GROUP, "correlation", "response_rate", "two_by_two", "table_test", "proportion_trend", "mcnemar", "cochran_q", "logrank", "rm_anova", "friedman", "rm_mixed", "assumptions", "twoway", "descriptive", "lm", "nonlinear", "logistic", "multiple_lm", "auc", "roc", "bland", "outliers")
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
LOGRANK_WEIGHTS <- c("logrank", "peto", "gehan", "trend")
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

# Levene's test of the groups of `data` (value ~ group) by rstatix, centred on the medians (Brown-Forsythe): of two groups and of three or more.
levene_rstatix <- function(data) {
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
    entry$test <- if (is.null(run$value)) list(unavailable = run$error) else list(
      name = "Friedman test", method = run$value$method, statistic = list(name = "chi-squared", value = num(unname(run$value$statistic)), df = list(num(unname(run$value$parameter)))),
      p = num(run$value$p.value), calculation = "chi-squared distribution")
    if (!is.null(run$value)) entry$effect <- list(kendallW = num(unname(run$value$statistic) / (n * (k - 1))))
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
  done <- function(status) reply(status, r$procedure, list(level = r$level, postHoc = r$post_hoc), list(entry), started)
  fail <- function(why) { entry$test <<- list(unavailable = why); entry$warnings <<- list(); entry$output <<- ""; done("failed") }
  if (!has_mixed) return(fail("the R packages lme4 and pbkrtest are not installed on the server"))
  if (!any(rowSums(has) >= 2L)) return(fail("no subject has values under two conditions, so nothing is matched"))
  if (any(colSums(has) == 0L)) return(fail("a condition has no value"))
  if (sum(has) <= k + 1L) return(fail(sprintf("the model needs more values than its %d means and 2 variances", k)))
  d <- data.frame(y = Y[has], condition = factor(ids[col(Y)[has]], levels = ids), subject = factor(row(Y)[has]))
  fit <- catching(suppressMessages(lme4::lmer(y ~ 0 + condition + (1 | subject), data = d, REML = TRUE)))
  if (is.null(fit$value)) return(fail(fit$error))
  m <- fit$value
  warnings <- fit$warnings
  vc <- as.data.frame(lme4::VarCorr(m))
  sd_s <- vc$sdcor[vc$grp == "subject"]; sd_e <- vc$sdcor[vc$grp == "Residual"]
  if (!(sd_e > 1e-10 * max(abs(d$y)))) return(fail("the values leave no variation within the subjects (every subject changes by the same amount, or nothing changes), so F is not defined"))
  singular <- lme4::isSingular(m)
  entry$model <- list(sdSubjects = num(sd_s), sdResidual = num(sd_e), singular = singular, reml = num(stats::deviance(m, REML = TRUE)))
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
# 30% of the values farthest from it (at least one) are tested with the false discovery rate Q: from the nearest of them outwards, the first whose two-sided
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
  r <- abs(x - mu); o <- order(r); out <- integer()
  tested <- max(1L, floor(0.3 * n)); p <- 2 * stats::pt(-r / s, n - K)
  for (i in (n - tested + 1L):n) if (p[o[i]] < q * (n - (i - 1L)) / n) { out <- o[i:n]; break }
  list(centre = mu, rsdr = s, tested = tested, p = p, out = sort(out))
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
levene_of <- function(values, center) {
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
run_twoway <- function(r, started) {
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
  entry <- list(id = "logrank", n = nrow(d), events = sum(events), groups = groups, test = tst, warnings = unique(warnings), output = paste(printed, collapse = "\n\n"))
  if (!is.null(hr)) entry$hazardRatio <- hr
  if (!is.null(mh)) entry$mantelHaenszel <- mh
  if (!is.null(cox)) { cox$printed <- NULL; entry$cox <- cox }
  if (!is.null(rmst)) { rmst$printed <- NULL; entry$rmst <- rmst }
  if (!is.null(pairwise)) entry$pairwise <- pairwise
  reply(if (is.null(tst$unavailable)) "ok" else "failed", "logrank",
        list(level = r$level, weights = r$weights, tau = if (is.null(r$tau)) NULL else r$tau, reference = ref),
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
                    definition = if (identical(rank, "signed")) "mean of the signed ranks, sign(x - mu) * rank(|x - mu|)" else if (!is.null(rank)) (if (paired) "mean of the differences of the ranks of the pairs (second minus first), the values of both columns ranked together" else "mean rank of the group minus mean rank of the control, the values of the groups compared ranked together") else if (one) "mean of the sample minus the test value" else if (paired) "mean of the differences of the pairs (second minus first)" else "mean of the group minus mean of the control", value = num(v$estimate), interval = interval(v$ci), level = level,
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
WEIGHTINGS <- c("1/y", "1/y2", "1/x", "1/x2")
weight_text <- function(kind) switch(kind, "1/y" = "1/y", "1/y2" = "1/y^2", "1/x" = "1/x", "1/x2" = "1/x^2")
weight_raw <- function(kind, x, y) switch(kind, "1/y" = 1 / y, "1/y2" = 1 / y^2, "1/x" = 1 / x, "1/x2" = 1 / x^2)
weights_of <- function(kind, x, y) {
  if (is.null(kind)) return(NULL)
  basis <- if (kind %in% c("1/y", "1/y2")) y else x
  if (!all(is.finite(basis) & basis > 0)) return(list(error = sprintf("the weights %s need every %s above 0", weight_text(kind), if (kind %in% c("1/y", "1/y2")) "y" else "x")))
  raw <- weight_raw(kind, x, y)
  list(kind = kind, w = raw / mean(raw), scale = mean(raw))
}
weights_at <- function(wt, x, fit) {
  basis <- if (wt$kind %in% c("1/y", "1/y2")) fit else x
  raw <- weight_raw(wt$kind, x, fit)
  raw[!(is.finite(basis) & basis > 0)] <- NA_real_
  raw / wt$scale
}
weighted_line <- function(wt) if (is.null(wt)) NULL else sprintf("Weighted least squares, weights %s (every point weighted by its observed value, scaled to a mean of 1): the sums of squares, sigma and the checks are weighted.", weight_text(wt$kind))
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
  wt <- weights_of(weighting, x, y)
  if (!is.null(wt$error)) return(c(base, list(unavailable = wt$error, unavailableCode = "nonpositive_weight")))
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
    output = paste(c(weighted_line(wt), paste(utils::capture.output(print(s)), collapse = "\n"), paste(utils::capture.output(print(av)), collapse = "\n"), checks$output), collapse = "\n\n")
  )
  c(base, out)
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
  wt <- weights_of(weighting, x, y)
  if (!is.null(wt$error)) return(c(base, list(unavailable = wt$error, unavailableCode = "nonpositive_weight")))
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
  ))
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

run_lm <- function(r, started) {
  results <- lapply(r$ids, function(id) {
    p <- r$pairs[[id]]
    g <- lm_series(id, p$x, p$y, r$level, r$origin, r$degree, r$power, weighting = r$weighting)
    if (!is.null(r$compare) && is.null(g$unavailable)) g <- with_comparison(g, lm_compared(g, p$x, p$y, r))
    g
  })
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  reply(status_of(done), "lm",
        c(list(level = r$level), if (r$origin) list(origin = TRUE), if (r$degree > 1L) list(degree = r$degree), if (r$power != 1) list(power = r$power), if (!is.null(r$weighting)) list(weighting = r$weighting),
          if (!is.null(r$compare)) list(compareWith = list(origin = r$compare$origin, degree = r$compare$degree))),
        results, started)
}

# ---- Nonlinear regression (stats::nls) of each Y series of an XY table on its X: dose-response curves (four parameters, or three with the Hill slope fixed at 1 or -1), the hyperbola (one-site binding,
# Michaelis-Menten) and the exponential decay and growth. Each series is fitted on its own, with its coefficients (asymptotic standard errors, t tests, intervals), the quantities derived from them
# (EC50 from LogEC50, the span, the ECx asked for, the half-life or doubling time; their intervals from the delta method or by transforming the interval of a coefficient), R squared (1 - SSres / SStot),
# the residual standard error, and the curve on a grid of x with its confidence and prediction limits (the delta method). With two or more series each parameter is tested for being the same in all (and
# all of them together), by the extra sum-of-squares F test of a fit that shares it against the separate fits.
NL_PARAMS <- list(
  dr4 = c("bottom", "top", "ec50", "hill"), dr3 = c("bottom", "top", "ec50"),
  hyperbola = c("bmax", "kd"), expDecay = c("y0", "plateau", "k"), expGrowth = c("y0", "k")
)
NL_NAMES <- c(bottom = "Bottom", top = "Top", ec50 = "EC50", logec50 = "LogEC50", hill = "HillSlope", bmax = "Bmax (Vmax)", kd = "Kd (Km)", y0 = "Y0", plateau = "Plateau", k = "K")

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
    hyperbola = "bmax * x / (kd + x)",
    expDecay = "plateau + (y0 - plateau) * exp(-k * x)",
    expGrowth = "y0 * exp(k * x)")
}

nl_start <- function(model, xscale, x, y) {
  lo <- min(y); hi <- max(y)
  xs <- if (xscale == "log10") x else log(x[x > 0])
  up <- length(xs) > 1L && stats::sd(if (xscale == "log10") x else log(pmax(x, 1e-300))) > 0 && stats::sd(y) > 0 && suppressWarnings(stats::cor(if (xscale == "log10") x else log(pmax(x, 1e-300)), y)) >= 0
  switch(model,
    dr4 = , dr3 = {
      xm <- x[which.min(abs(y - (lo + hi) / 2))]
      s <- list(bottom = lo, top = hi)
      if (xscale == "log10") s$logec50 <- xm else s$ec50 <- xm
      if (model == "dr4") s$hill <- if (up) 1 else -1
      s
    },
    hyperbola = list(bmax = hi * 1.2, kd = stats::median(x[x > 0])),
    expDecay = list(y0 = y[which.min(x)], plateau = y[which.max(x)], k = 3 / max(diff(range(x)), 1e-8)),
    expGrowth = {
      ok <- y > 0
      if (sum(ok) < 2L) return(NULL)
      cf <- stats::coef(stats::lm(log(y[ok]) ~ x[ok]))
      list(y0 = exp(cf[[1]]), k = cf[[2]])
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
    if (!is.null(r$value)) return(list(fit = r$value, warnings = r$warnings))
    last <- r$error
    lower <- vapply(names(v), function(n) if (n %in% c("ec50", "kd")) 1e-300 else -Inf, numeric(1))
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
  if (length(given) > 0L) for (q in intersect(c("ec50", "kd"), free)) lower[[q]] <- max(lower[[q]], 1e-300)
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
  if (model %in% c("dr4", "dr3") && xscale == "conc") { keep <- x > 0; dropped <- sum(!keep); x <- x[keep]; y <- y[keep]; position <- position[keep] }
  if (model %in% c("hyperbola") ) { keep <- x >= 0; dropped <- dropped + sum(!keep); x <- x[keep]; y <- y[keep]; position <- position[keep] }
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
  wt <- weights_of(weighting, x, y)
  if (!is.null(wt$error)) return(fail(wt$error, "nonpositive_weight"))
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
  if (!is.null(ecx) && model %in% c("dr4", "dr3") && any(c("hill", "ec50", "logec50") %in% names(est))) {
    h <- if (is.null(fixed_hill)) NULL else fixed_hill
    logf <- function(p) {
      a <- pall(p)
      hh <- if (is.null(h)) a[["hill"]] else h
      lg <- log10(ecx / (100 - ecx)) / hh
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
    output = paste(c(weighted_line(wt), if (length(cs$fixed) > 0L) paste("Fixed:", paste(sprintf("%s = %s", names(cs$fixed), format(unlist(cs$fixed), digits = 10)), collapse = ", ")),
                     paste(utils::capture.output(print(s)), collapse = "\n"), checked$output), collapse = "\n\n"),
    .fit = list(x = x, y = y, ssr = ssr, df = df, est = est, rhs = rhs, start = as.list(est), hill = fixed_hill, position = position, free = cs$free, fixed = cs$fixed, bounds = cs$bounds, w = wt$w, weighting = weighting)
  ), if (length(bounds) > 0L) list(bounds = bounds), if (isTRUE(profile)) list(profile = nl_profile(m, level, cs, xscale)))
}

# The extra sum-of-squares F test: the series fitted with a parameter shared (the others separate) against each on its own; and with every parameter shared.
nl_compare <- function(done, model, xscale) {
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
    if (is.null(r$value)) return(list(error = r$error))
    list(ss = sum(as.numeric(r$value$m$resid())^2), df = nrow(d) - sum(lengths(start)))
  }
  test <- function(share, label) {
    r <- shared_fit(share)
    if (!is.null(r$error)) return(list(parameter = label, unavailable = r$error))
    ddf <- r$df - df_sep
    if (!(ddf > 0) || !(df_sep > 0)) return(list(parameter = label, unavailable = "no degrees of freedom to test with"))
    f <- ((r$ss - ss_sep) / ddf) / (ss_sep / df_sep)
    list(parameter = label, sumSqShared = num(r$ss), sumSqSeparate = num(ss_sep), df1 = ddf, df2 = df_sep, statistic = num(f), p = num(stats::pf(f, ddf, df_sep, lower.tail = FALSE)))
  }
  rows <- lapply(params, function(p) test(p, unname(NL_NAMES[p])))
  rows[[length(rows) + 1L]] <- test(params, "All parameters (one curve for all the series)")
  list(rows = rows)
}

# The curves in words, for the comparison of two of them.
NL_LABELS <- c(dr4 = "the four-parameter dose-response curve", dr3 = "the three-parameter dose-response curve", hyperbola = "the hyperbola",
               expDecay = "the exponential decay", expGrowth = "the exponential growth")

# Whether curve a is a special case of curve b (contract 41): the three-parameter dose-response curve of the four (the Hill slope fixed); the hyperbola of a
# dose-response curve on the concentration scale (Bottom 0 and the Hill slope 1; of the three-parameter curve only when its slope is fixed at 1, a rising curve);
# exponential growth of the decay (Plateau 0, K of the opposite sign).
nl_within <- function(a, b, xscale, hill_b) {
  (a == "dr3" && b == "dr4") ||
    (a == "hyperbola" && xscale == "conc" && (b == "dr4" || (b == "dr3" && identical(hill_b, 1)))) ||
    (a == "expGrowth" && b == "expDecay")
}

# The curve of the request compared with options.compareWith on the same points.
# The start of curve `to` at the estimates of curve `from` when `to` contains it: the larger curve then starts where the smaller one ended, which is at
# least as good a fit (NULL otherwise).
nl_nested_start <- function(from, to, xscale, est, hill) {
  e <- as.list(est)
  if (from == "dr3" && to == "dr4") return(c(e, list(hill = hill)))
  if (from == "hyperbola" && to %in% c("dr4", "dr3") && xscale == "conc") return(c(list(bottom = 0, top = e$bmax, ec50 = e$kd), if (to == "dr4") list(hill = 1)))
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

run_nonlinear <- function(r, started) {
  results <- lapply(r$ids, function(id) {
    g <- nl_series(id, r$pairs[[id]]$x, r$pairs[[id]]$y, r$level, r$model, r$xscale, r$ecx, NULL, r$constraints, r$profile, r$weighting)
    if (!is.null(r$compare) && is.null(g$unavailable)) g <- with_comparison(g, nl_compared(g, r$pairs[[id]]$x, r$pairs[[id]]$y, r))
    g
  })
  done <- Filter(function(g) is.null(g$unavailable), results)
  comparison <- if (length(done) >= 2L) nl_compare(done, r$model, r$xscale) else NULL
  results <- lapply(results, function(g) { g$.fit <- NULL; g })
  out <- reply(if (length(done) == length(results)) "ok" else if (length(done) > 0L) "partial" else "failed", "nonlinear",
        c(list(level = r$level, model = r$model, xScale = r$xscale, ecx = if (is.null(r$ecx)) NULL else r$ecx), if (!is.null(r$compare)) list(compareWith = list(model = r$compare$model)), if (length(r$constraints) > 0L) list(constraints = r$constraints), if (isTRUE(r$profile)) list(profile = TRUE), if (!is.null(r$weighting)) list(weighting = r$weighting)),
        results, started)
  if (!is.null(comparison)) out$comparison <- comparison
  out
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
  results <- lapply(r$ids, function(id) logistic_series(id, r$pairs[[id]]$x, r$pairs[[id]]$y, r$level, r$xat))
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  reply(status_of(done), "logistic",
        list(level = r$level, xAt = if (is.null(r$xat)) NULL else r$xat),
        results, started)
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
    if (any(gone)) return(c(base, list(unavailable = "a predictor is constant on the complete rows, or a combination of the other predictors, so it has no coefficient of its own", unavailableCode = "collinear", aliased = as.list(r$predictors[gone]))))
    s <- summary(m)
    co <- stats::coef(s)
    ci <- stats::confint(m, level = r$level)
    xs <- d[, -1, drop = FALSE]
    vif <- vapply(seq_len(p), function(j) {
      if (p == 1L) return(1)
      r2 <- summary(stats::lm(xs[[j]] ~ ., data = xs[, -j, drop = FALSE]))$r.squared
      1 / (1 - r2)
    }, numeric(1))
    names <- c(if (!origin) "Intercept", r$predictors)
    first <- if (origin) 0L else 1L
    coefficients <- lapply(seq_along(names), function(i) {
      c(list(name = names[i], estimate = num(co[i, 1]), se = num(co[i, 2]), statistic = num(co[i, 3]), p = num(co[i, 4]), interval = interval(ci[i, ])),
        if (i > first) list(vif = num(vif[i - first])) else list())
    })
    f <- s$fstatistic
    labels <- paste0(c(sprintf("v%d = %s", seq_along(used), used), if (power != 1) sprintf("v1 fitted as %s", sub("y", "v1", power_label(power), fixed = TRUE)), if (origin) "no intercept (through the origin)"), collapse = "; ")
    checks <- lm_diagnostics(m, which(complete) - 1L, NULL, do.call(paste, c(unname(as.list(xs)), sep = "\r")), as.matrix(xs), names, level = r$level, with_box_cox = !origin && power == 1)
    c(base, list(
      df = as.integer(m$df.residual),
      coefficients = coefficients,
      rSquared = num(s$r.squared), adjustedRSquared = num(s$adj.r.squared), sigma = num(s$sigma),
      fTest = list(statistic = num(f[1]), df1 = as.integer(f[2]), df2 = as.integer(f[3]), p = num(stats::pf(f[1], f[2], f[3], lower.tail = FALSE))),
      diagnostics = checks$diagnostics,
      warnings = fit$warnings,
      output = paste(c(paste("#", labels), paste(utils::capture.output(print(s)), collapse = "\n"), paste(utils::capture.output(print(ci)), collapse = "\n"),
                       paste(c("Variance inflation factors:", utils::capture.output(print(stats::setNames(vif, paste0("v", seq_len(p) + 1L))))), collapse = "\n"), checks$output), collapse = "\n\n")
    ))
  })()
  reply(if (is.null(result$unavailable)) "ok" else "failed", "multiple_lm",
        c(list(level = r$level, dependent = r$dependent, predictors = as.list(r$predictors)), if (origin) list(origin = TRUE), if (power != 1) list(power = power)),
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

roc_series <- function(id, x, y, level, direction, cutoff) {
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
  out
}

run_roc <- function(r, started) {
  results <- lapply(r$ids, function(id) roc_series(id, r$pairs[[id]]$x, r$pairs[[id]]$y, r$level, r$direction, r$cutoff))
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  reply(status_of(done), "roc", c(list(level = r$level, direction = r$direction), if (!is.null(r$cutoff)) list(cutoff = r$cutoff)), results, started)
}

# ---- Bland-Altman agreement of two methods (contract 47; plan item 5.9). Procedure bland, input.design "xy" as lm: X is the first method (A), each Y series a second method (B) measuring the same samples,
# the pairs in rows. options.scale "difference" (the default: d = B - A, the mean of the pair (A + B) / 2) or "ratio" (every value above 0: the analysis is of the logarithms, d = log B - log A and the
# mean of the logs, and the bias and the limits are given back as ratios B / A by exp). The bias is mean(d), with the interval mean +- t(n - 1) SD / sqrt(n) and the t test of 0 (stats::t.test); the
# limits of agreement are bias +- 1.96 SD, each with the interval limit +- t(n - 1) SE and SE = SD sqrt(1 / n + 1.96^2 / (2 (n - 1))) (Bland and Altman 1999, the approximate method). A proportional bias,
# the difference growing with the size of the measurement, is `lm(d ~ mean)`: its slope with the t interval and P. Normality of d by Shapiro-Wilk (3 to 5000 pairs). Fewer than 3 pairs: unavailable.
# `points` gives the mean and the difference of each pair on the scale analysed (the logarithms for the ratio) for the plot; SD and the SEs are on that scale too.
BLAND_SCALES <- c("difference", "ratio")

bland_series <- function(id, x, y, level, scale) {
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
  c(base, list(
    scale = scale, bias = num(back(bias)), biasSe = num(se_b), biasInterval = interval(back(ci_b)), t = test$t, df = n - 1L, p = test$p, sd = num(s),
    lower = num(back(lower)), lowerInterval = interval(back(ci_lo)), upper = num(back(upper)), upperInterval = interval(back(ci_up)), limitSe = num(se_l), multiplier = num(k),
    slope = prop$slope, slopeSe = prop$slopeSe, slopeInterval = prop$slopeInterval, slopeP = prop$slopeP, intercept = prop$intercept,
    normality = normality, points = list(mean = lapply(m, num), difference = lapply(d, num)),
    warnings = warnings, output = paste(lines, collapse = "\n")))
}

run_bland <- function(r, started) {
  results <- lapply(r$ids, function(id) bland_series(id, r$pairs[[id]]$x, r$pairs[[id]]$y, r$level, r$scale))
  done <- vapply(results, function(g) is.null(g$unavailable), logical(1))
  reply(status_of(done), "bland", list(level = r$level, scale = r$scale), results, started)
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
  if (identical(b$procedure, "twoway")) {
    ss_type <- o$ssType %||% "III"
    if (!is.character(ss_type) || length(ss_type) != 1L || !(ss_type %in% c("II", "III"))) return(problem("options.ssType", "ssType must be II or III"))
    post_hoc <- o$postHoc %||% "none"
    if (!is.character(post_hoc) || length(post_hoc) != 1L || !(post_hoc %in% c("none", "tukey", "series", "categories"))) return(problem("options.postHoc", "postHoc must be none, tukey, series or categories"))
    repeated <- o$repeated %||% FALSE
    if (!is.logical(repeated) || length(repeated) != 1L || is.na(repeated)) return(problem("options.repeated", "repeated must be true or false"))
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
        v <- as_values(sj$values %||% list())
        if (is.null(v) || length(v) != length(rows)) return(problem(sprintf("input.subjects[%d].values", i - 1L), "each subject needs one finite number for each row"))
        sids <- c(sids, id); svals[[id]] <- v; scol[[id]] <- sj$column
      }
      if (!all(cols %in% scol)) return(problem("input.subjects", "every column needs at least one subject"))
      return(list(procedure = "twoway", level = as.numeric(level), repeated = TRUE, post_hoc = post_hoc, rows = rows, cols = cols, subject_ids = sids, subject_values = svals, subject_col = scol[sids]))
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
    return(list(procedure = "twoway", level = as.numeric(level), ss_type = ss_type, post_hoc = post_hoc, ids = ids, rows = rows, cols = cols, cell_row = cell_row[ids], cell_col = cell_col[ids], values = values))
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
    return(list(procedure = b$procedure, level = as.numeric(level), post_hoc = post_hoc, ids = ids, values = values))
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
    return(list(procedure = "logrank", level = as.numeric(level), weights = weights, reference = reference, tau = if (is.null(tau)) NULL else as.numeric(tau), ids = ids, times = times, events = events))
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
    return(list(procedure = "lm", level = as.numeric(level), origin = origin, degree = as.integer(degree), power = as.numeric(power), weighting = weighting, compare = compare, ids = got$ids, pairs = got$pairs))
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
        if (key %in% c("ec50", "kd")) {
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
    return(list(procedure = "nonlinear", level = as.numeric(level), model = model, xscale = xscale, ecx = if (is.null(ecx)) NULL else as.numeric(ecx), compare = compare, constraints = constraints, profile = profile, weighting = weighting, ids = got$ids, pairs = got$pairs))
  }
  if (b$procedure %in% c("logistic", "auc")) {
    xat <- NULL
    baseline <- 0
    if (identical(b$procedure, "logistic")) {
      xat <- o$xAt
      if (!is.null(xat) && !(is.numeric(xat) && length(xat) == 1L && is.finite(xat) && xat > 0 && xat < 100)) return(problem("options.xAt", "xAt must be a percent above 0 and below 100"))
    } else {
      baseline <- o$baseline %||% 0
      if (!is.numeric(baseline) || length(baseline) != 1L || !is.finite(baseline)) return(problem("options.baseline", "the baseline must be a finite number"))
    }
    if (!is.list(input) || !identical(input$design, "xy")) return(problem("input.design", "the design must be xy"))
    got <- read_series(input$series)
    if (!is.null(got$errors)) return(got)
    return(list(procedure = b$procedure, level = as.numeric(level), xat = if (is.null(xat)) NULL else as.numeric(xat), baseline = as.numeric(baseline), ids = got$ids, pairs = got$pairs))
  }
  if (identical(b$procedure, "roc")) {
    direction <- o$direction %||% "higher"
    if (!is.character(direction) || length(direction) != 1L || !(direction %in% ROC_DIRECTIONS)) return(problem("options.direction", "direction must be higher or lower"))
    cutoff <- o$cutoff
    if (!is.null(cutoff) && !(is.numeric(cutoff) && length(cutoff) == 1L && is.finite(cutoff))) return(problem("options.cutoff", "cutoff must be a finite number"))
    if (!is.list(input) || !identical(input$design, "xy")) return(problem("input.design", "the design must be xy"))
    got <- read_series(input$series)
    if (!is.null(got$errors)) return(got)
    return(list(procedure = "roc", level = as.numeric(level), direction = direction, cutoff = if (is.null(cutoff)) NULL else as.numeric(cutoff), ids = got$ids, pairs = got$pairs))
  }
  if (identical(b$procedure, "bland")) {
    scale <- o$scale %||% "difference"
    if (!is.character(scale) || length(scale) != 1L || !(scale %in% BLAND_SCALES)) return(problem("options.scale", "scale must be difference or ratio"))
    if (!is.list(input) || !identical(input$design, "xy")) return(problem("input.design", "the design must be xy"))
    got <- read_series(input$series)
    if (!is.null(got$errors)) return(got)
    return(list(procedure = "bland", level = as.numeric(level), scale = scale, ids = got$ids, pairs = got$pairs))
  }
  if (identical(b$procedure, "multiple_lm")) {
    if (!is.list(input) || !identical(input$design, "variables")) return(problem("input.design", "the design must be variables"))
    got <- read_variables(input$variables)
    if (!is.null(got$errors)) return(got)
    ids <- got$ids; cells <- got$cells
    dependent <- o$dependent
    if (!is.character(dependent) || length(dependent) != 1L || !(dependent %in% ids)) return(problem("options.dependent", "dependent must be the ID of one of the variables"))
    predictors <- unlist(o$predictors %||% list())
    if (!is.character(predictors) || length(predictors) == 0L || anyDuplicated(predictors) > 0L || !all(predictors %in% ids) || dependent %in% predictors)
      return(problem("options.predictors", "predictors must be the IDs of one or more of the other variables, each once"))
    origin <- o$origin %||% FALSE
    if (!is.logical(origin) || length(origin) != 1L || is.na(origin)) return(problem("options.origin", "origin must be true or false"))
    power <- o$power %||% 1
    if (!is.numeric(power) || length(power) != 1L || !(power %in% c(POWERS, 1))) return(problem("options.power", "power must be one of -2, -1, -0.5, 0 (log), 0.5, 1 or 2"))
    if (origin && power != 1) return(problem("options.power", "a power of Y is not offered through the origin"))
    return(list(procedure = "multiple_lm", level = as.numeric(level), dependent = dependent, predictors = predictors, origin = origin, power = as.numeric(power), ids = ids, cells = cells))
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
  if (identical(r$procedure, "logistic")) return(run_logistic(r, started))
  if (identical(r$procedure, "multiple_lm")) return(run_multiple_lm(r, started))
  if (identical(r$procedure, "auc")) return(run_auc(r, started))
  if (identical(r$procedure, "roc")) return(run_roc(r, started))
  if (identical(r$procedure, "bland")) return(run_bland(r, started))
  if (r$procedure %in% c("rm_anova", "friedman")) return(run_repeated(r, started))
  if (identical(r$procedure, "rm_mixed")) return(run_rm_mixed(r, started))
  if (identical(r$procedure, "outliers")) return(run_outliers(r, started))
  if (identical(r$procedure, "assumptions")) return(run_assumptions(r, started))
  if (identical(r$procedure, "twoway")) return(run_twoway(r, started))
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
        g$estimation <- estimation_entry(cmp$a$id, if (ranked) pooled[seq_len(na)] else cmp$a$values, cmp$b$id, if (ranked) pooled[na + seq_along(cmp$b$values)] else cmp$b$values, r$level, paired = r$paired, seed_value = r$seed, rank = if (ranked) "pooled")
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
  if (!has_rstatix && !(r$procedure %in% c("descriptive", "response_rate", "two_by_two", "table_test", "proportion_trend", "mcnemar", "logrank", "rm_anova", "friedman", "rm_mixed", "assumptions", "twoway", "lm", "nonlinear", "logistic", "multiple_lm", "auc", "roc", "bland", "outliers"))) return(failed(500L, list(list(code = "no_rstatix", message = "the R package rstatix is not installed on the server"))))
  done <- catching(run_request(r))
  if (is.null(done$value)) return(failed(500L, list(list(code = "r_error", message = done$error))))
  done$value
}
