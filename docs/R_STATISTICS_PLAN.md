# Statistics that R could add: candidates

A list of statistics the R server (`scripts/plumber2.R`) could add on top of what it does now. It covers only what base R and the packages already installed can do. Made on 20 December 2026 and checked the same day against `plumber2.R` (contract 35) and the R installed on Windows. It is a list of candidates, not a commitment: what is built is recorded in [BACKLOG.md](BACKLOG.md) and [calculation-contracts.md](calculation-contracts.md).

Contents: [Rules](#rules) · [What the server already uses](#what-the-server-already-uses) · [Packages](#packages) · [Status](#status) · [Stage 1](#stage-1-check-the-fits-already-made) · [Stage 2](#stage-2-shared-building-blocks) · [Stage 3](#stage-3-compare-and-refine-fits) · [Stage 4](#stage-4-standard-curves-and-derived-quantities) · [Stage 5](#stage-5-more-kinds-of-lines-and-curves) · [Stage 6](#stage-6-binary-count-and-category-outcomes) · [Stage 7](#stage-7-mixed-models-and-repeated-measures) · [Stage 8](#stage-8-survival)

## Rules

- **No new R packages.** Only base R and the packages already installed on both the VPS and the Windows machine (listed below). A method that no installed package has is written by hand in R. These items are marked **by hand**.
- **Stages** follow the build order: each stage uses the fits or helpers of the stages before it.
- **Effort:** **L** = R code and rows in a results table; **M** = also a new option, input or graph in the app; **H** = a new analysis with its own input and interface.

## What the server already uses

`lm` (the line, through the origin, polynomial with `options.degree`, multiple regression), `nls` (dose-response, hyperbola, exponential; shared-parameter F tests), `nls` with `algorithm = "port"` bounds, with `weights` and `confint` (profile intervals), `lm` with `weights`, and `AIC`/`BIC`/`logLik` for the comparison of models, `glm` (simple logistic regression: Wald and likelihood-ratio tests, profile intervals, Tjur's R², AIC), `lme4::lmer` with `pbkrtest` (repeated measures with missing values), `survival` (log-rank and its variants, Cox regression by group, `cox.zph`), and `rstatix` for the tests.

Written by hand in `plumber2.R`, not taken from a package: the type II and III sums of squares of the two-way ANOVA (equal to `car::Anova`, which is not called), the variance inflation factors (not `car::vif`), the delta method of the nonlinear fits (`nl_delta`, gradient by central differences; not `car::deltaMethod` or `numDeriv`), and the BCa bootstrap of the estimation plot (`bca_mean_difference`, fixed seed `ESTIMATION_SEED`; not `boot`). Since contract 36 the checks of a linear fit (Stage 1) use `stats::influence.measures` and `lmtest::dwtest`; the rest of them are by hand.

## Packages

Installed on both machines and usable: base R (`stats`, `splines`, `stats4`), **MASS**, **car**, **lmtest**, **lme4**, **pbkrtest**, **nlme**, **mgcv**, **boot**, **quantreg**, **numDeriv**, **Deriv**, **nnet**, **survival**, **rstatix**.

Versions differ slightly: the VPS runs R 4.6.2 (MASS 7.3-66, survival 3.8-12, nlme 3.1-171), the Windows machine R 4.6.0 (MASS 7.3-65, survival 3.8-6, nlme 3.1-169; the Windows versions checked on 20 Dec 2026, the VPS versions not checked). A check that must match the VPS exactly is best run on the VPS. `doBy` is on the VPS only, so it is not used.

Checked on Windows on 20 Dec 2026: `stats::confint` has the profile method for `nls` (moved from MASS in R 4.4.0), and `MASS::dose.p`, `nlme::gnls`, `nlme::corCAR1` and the self-starting models of 5.7 exist.

Not installed, and not to be added: investr, mcr, segmented, pROC, logistf, performance, emmeans, coin.

## Status

| Item | State |
|---|---|
| 1.1 to 1.7 | Built, 20 Dec 2026, contracts 36 and 37: for the linear regression (with or without the origin, and the polynomial in R) and the multiple regression. The browser shows the tests under the results, each point on a **Residuals** tab, the residual plot and the normal Q-Q plot on a **Residual plots** tab, and the checks in the Interpretation. |
| 1.8 | Built, 21 Dec 2026, contract 39: the Box-Cox power of Y for the linear regression (not through the origin; the line and the polynomial) and the multiple regression, by the profile likelihood written by hand (the likelihood of `MASS::boxcox`, maximised rather than read from a grid; MASS is not called), with its interval, the tests of λ = 1 and λ = 0 and the power suggested. `car::powerTransform` is not used. |
| 1.9 | Built, 20 Dec 2026, contract 38: the checks of each curve of the nonlinear regression (1.1, 1.3, 1.5, the lack of fit and the residual plots, with the leverage of the tangent plane; no influence measures beyond it), and the 27 NIST nonlinear sets fitted with the server's `nl_fit` from both starts, Misra1d also through the app (`strd.test.ts` with `STRD_RSCRIPT`; `docs/NIST_StRD.md`). |
| 3.8 | Built, 21 Dec 2026, no change to R: the Options of the linear regression choose the Model (a line, through the origin, or a polynomial of degree 2 to 10); the sheet, Interpretation, R script, file and the curve on a graph. |
| Gaps (contract 40) | Built, 21 Dec 2026: the polynomial through the origin and a power of Y for the linear regression; the origin and a power for the multiple regression; the profile likelihood of the Box-Cox power and its plot; the residual plots on a page of a layout; the influence measures of the tangent plane for the nonlinear fit (beyond the leverage of 1.9) and `scaleOffset` for the convergence of nls on data with almost no scatter. A nonlinear curve through the origin is item 3.5. |
| 2.3 and 3.1 | Built, 21 Dec 2026, contract 41: two models of the same data compared. Options → Compare with in the linear regression (line or polynomial, with or without the origin) and the nonlinear regression (another curve); the extra sum-of-squares F test when one model is a special case of the other, otherwise AICc; AIC, AICc, BIC, Akaike weights (from AICc) and the evidence ratio; on the sheet, in the Interpretation and the R script. Not for the multiple regression, nor a linear against a nonlinear model. The same contract adds the covariance ratio and DFBETAS of the tangent plane to the checks of a nonlinear fit. |
| 3.5 | Built, 21 Dec 2026, contract 42: fixed and bounded parameters of the nonlinear regression (Options: Free, Fixed at, Between bounds; fixed = a constant in the formula, bounds = `nls` port; a bound reached is warned about; a comparison of curves with a constraint is by AICc only). |
| 3.6 | Built, 21 Dec 2026, contract 43: profile-likelihood intervals of the parameters of a nonlinear fit (Options; `confint` of the nls fit, beside the t intervals; bounds cut an end; the EC50 of a log10 X). Not for Span, ECx or the half-life. |
| Lanczos2 and 3 (contract 44) | Built, 21 Dec 2026: `nl_fit` has a last resort for a fit that stops at its minimum without meeting the convergence tolerance of `nls` (the iterate of `warnOnly` is taken when its criterion is at most 1e-3, with a warning); the NIST Lanczos2 and Lanczos3 from start 2 now converge (49 of 54 starts). |
| 6.7 | Built, 22 Dec 2026, contract 67: Firth's penalised logistic regression as an option of the simple logistic regression, written by hand (Jeffreys penalty, modified-score Newton steps, profile penalised-likelihood intervals and tests): finite estimates for separated data. Not the multiple logistic regression, FLIC or FLAC, or an automatic switch from the ordinary fit. |
| 6.6 | Built, 22 Dec 2026, contract 66: dose-response of proportions as the grouped data of the simple logistic regression: responders out of n at each dose, a logit, probit or complementary log-log fit, the ED50 and other ED with Fieller intervals, the dose-response curve. Not the Abbott correction, the comparison of two curves or a quasi-binomial model. |
| 6.12 | Built, 22 Dec 2026, contract 65: ordinal regression (proportional odds, `MASS::polr`) as a sixth Model of the multiple regression: odds ratios of a higher category, thresholds, Brant's test of proportional odds (written by hand), classification. Not partial proportional odds, other links or predictions for new rows. |
| 6.11 | Built, 22 Dec 2026, contract 64: multinomial regression as a fifth Model of the multiple regression, with a reference category, relative risk ratios, likelihood-ratio tests of each predictor and a classification table. Not ordered categories (6.12), profile intervals or predictions for new rows. |
| 6.10 | Built, 22 Dec 2026, contract 63: Gamma regression (log link) as a fourth Model of the multiple regression: ratios of means, F tests, dispersion, deviance explained. Not other links, the inverse Gaussian family or a residual plot. |
| 6.9 | Built, 22 Dec 2026, contract 62: a Distribution of the Poisson regression (Poisson, quasi-Poisson, negative binomial) and a regression test of overdispersion. Not robust standard errors, zero inflation or other count distributions. |
| 6.8 | Built, 22 Dec 2026, contract 61: Poisson regression as a third Model of the multiple regression, with an optional exposure as the offset; rate ratios, likelihood-ratio tests, goodness of fit and dispersion. Not quasi-Poisson or the negative binomial (6.9), zero inflation, or categorical predictors. |
| 6.4 | Built, 22 Dec 2026, contract 60: the Hosmer-Lemeshow test and a calibration table and plot (groups of rows by fitted probability, observed rate with its exact interval against the diagonal) for the multiple logistic regression. Not a choice of the number of groups, the calibration slope and intercept, or the simple logistic regression. |
| 6.1 and 6.5 | Built, 22 Dec 2026, contract 59: the Options of the multiple regression have a Model, Linear or Logistic (a 0/1 variable explained by numeric predictors): `glm` binomial with adjusted odds ratios and profile-likelihood intervals, the likelihood-ratio test of each predictor (`drop1`) and of the model, Tjur and McFadden R squared, AIC, VIF, and the refusals for separation and a value that is not 0 or 1. Not categorical predictors, interactions, predictions for new rows. |
| 5.8 | Built in part, 22 Dec 2026, contract 58: the standardised coefficients (with their standard errors and intervals) and the partial and semipartial correlations of the multiple regression, and a sentence on the predictor with the largest effect in SDs. Not interactions, categorical predictors, or predictions for new rows. |
| 5.7 | Built in part, 22 Dec 2026, contract 57: the logistic, Gompertz, Gaussian peak, substrate-inhibition and Weibull growth curves in the nonlinear regression, each with a start taken from the data, with the FWHM and the optimum X as derived values. Not the two-phase decay, two-site binding, the biphasic dose-response, the one-phase association, or the self-starting models of R. |
| 5.4 | Built in part, 22 Dec 2026, contract 56: two straight lines joined at a breakpoint, found by a profile of the residual sum of squares and refitted by `nls`, with the breakpoint's standard error and profile interval, the slopes before and after, an approximate F test against one line, and a plot. Not more than one breakpoint, a fixed breakpoint, a jump, a bootstrap test. |
| 5.3 | Built in part, 22 Dec 2026, contract 55: a smooth trend of Y on X by `mgcv::gam(y ~ s(x))` with the smoothing chosen by REML, its effective degrees of freedom, the F test of a trend, a confidence band and a plot. Not the LOWESS and smoothing-spline choices, a choice of k, a test against a straight line. |
| 5.2 | Built, 22 Dec 2026, contract 54: percentiles in the Options of the linear regression; the straight line (with or without the origin) at each by `quantreg::rq`, with nid standard errors and rank-inversion intervals, a table and a plot of the points with the lines. Not polynomials, weights, bootstrap intervals, a test of equal slopes. |
| 5.1 | Built, 22 Dec 2026, contract 53: a robust refit of the straight line (with or without the origin) by `MASS::rlm`, Huber or bisquare, beside least squares; coefficients with approximate P and intervals, the residual scale, the final weight of each point with the downweighted ones marked. Not polynomials, the plot, MM estimators, a robust test of the slope. |
| 4.5 | Built in part, 22 Dec 2026, contract 52: the fitted Y at chosen X of a nonlinear fit with a delta-method confidence interval and the prediction interval (weighted too). The other quantities of the item are covered by earlier items: the X at a Y or the time to a level (4.2, unknowns), the X at a percent effect (the ECx), the area (4.4). Not a quantity written as a formula, the slope at X, the linear regression. |
| 4.4 | Built, 22 Dec 2026, contract 51: two limits in the Options of the nonlinear regression; the integral of the fitted curve (`integrate`) with its SE and a delta-method interval, any model, weighted or not, a range beyond the data marked. Not the area between two curves, a baseline other than 0, bootstrap intervals. |
| 4.3 | Built, 22 Dec 2026, contract 50: a reference series in the Options of the nonlinear regression (dr4, dr3; two or more series; no weights or constraints); for each other series the ratio EC50 reference / EC50 test with a delta-method interval from the shared fit (Bottom, Top, Hill shared, a LogEC50 each) and the F test of parallelism, with a warning when not parallel. Not weighted or constrained shared fits, a potency at another ECx, an equivalence test, a plot of the shared fit. |
| 4.1 and 4.2 | Built, 22 Dec 2026, contract 49: an Unknowns box in the Options of the linear regression (a straight line, with or without the origin) and of the nonlinear regression; the X of each measured Y with an interval (a line: the prediction interval inverted exactly; a curve: the delta method by implicit differentiation, plus the concentration on a log10 X), values below or above the standards marked and not extrapolated, a line too flat for an interval said so. Not with a polynomial, a power of Y or weights. Not replicates of an unknown, bootstrap intervals (2.2), the Interpretation text. |
| 5.5 and 5.6 | Built, 22 Dec 2026, contract 48: options of the Bland-Altman analysis (the XY table, X the first method, each Y series a second): the Deming regression (error ratio given, default 1; standard errors and intervals by the leave-one-out jackknife, t on n − 2 df) and the Passing-Bablok regression (median of the pairwise slopes shifted by K, the published intervals; pairs with the same X are left out), with a Comparison plot tab. Not the Cusum test of linearity, bootstrap intervals, an error ratio from replicates, or the plot on a layout page. |
| 5.9 | Built, 21 Dec 2026, contract 47: Bland-Altman agreement as an analysis of an XY table (X the first method, each Y series a second one): the bias with its interval and t test, the limits of agreement with their intervals (Bland and Altman 1999, approximate), the proportional bias by `lm(difference ~ mean)`, normality of the differences, the plot; the difference or the ratio scale. Not limits from a regression on the mean, repeated measurements, percent differences. |
| 6.2 and 6.3 | Built, 21 Dec 2026, contract 46: the ROC curve as an analysis of an XY table (score X, outcome Y): AUC (Mann-Whitney) with DeLong's SE, interval and z test, the curve, Youden's best cutoff, and the measures at it and at a chosen cutoff with Clopper-Pearson intervals; a ROC curve tab. Not the comparison of two AUCs, a band, the partial AUC (the plots are offered to a layout page). |
| 3.3 | Built, 21 Dec 2026, contract 45: fixed weights 1/Y, 1/Y², 1/X, 1/X² for the line, the polynomial and the nonlinear curves (Options → Weights; `lm` and `nls` `weights`, scaled to a mean of 1; weighted checks, comparison and series F tests). Not 1/SD² (no SD per point), not the multiple regression. |
| Everything else | Not started. |

## Stage 1: Check the fits already made

Diagnostics for `lm`, the multiple regression and `nls`. No new input is needed: only new result tables and a residual graph.

| # | Feature | What it is and why it matters | In R | Effort |
|---|---|---|---|---|
| 1.1 | Residual table and residual plot | Each point's fitted value and residual, plotted against X or the fitted value. Curvature means the model shape is wrong; a funnel means the scatter grows with the value; a single far point is a candidate outlier. Most problems of a fit show up here first. | `residuals`, `fitted`, `rstandard` | M |
| 1.2 | Influential points | For each point: the leverage (how unusual its X is), the studentised residual, Cook's distance (how much the fit changes without it), DFFITS and DFBETAS. Flags the points that alone decide the slope, so they can be checked before the result is trusted. | `influence.measures`, `hatvalues`, `cooks.distance` | L |
| 1.3 | Normality of the residuals | Shapiro-Wilk and a Q-Q plot of the residuals, not of Y. Regression assumes the residuals are normal; Y itself need not be. | `shapiro.test(residuals(m))`, `qqnorm` | L |
| 1.4 | Constant variance | A test of whether the scatter grows with the fitted value. If it does, the standard errors are wrong and a weighted fit (3.3, 3.4) is needed. | `car::ncvTest`, `lmtest::bptest` (built: Koenker's studentised Breusch-Pagan by hand, the same as `bptest`) | L |
| 1.5 | Independence of the residuals | Durbin-Watson (each residual correlated with the next) and a runs test (too few changes of sign: long stretches above or below the curve, so the model misses systematically). | `lmtest::dwtest` (exact p-value by Pan's algorithm; not `car::durbinWatsonTest`, whose p-value is a bootstrap and changes between runs); the runs test by hand | L |
| 1.6 | Lack-of-fit test | When X has replicates: is the scatter around the line bigger than the scatter within the replicates? If so the shape of the model is inadequate, such as a straight line through curved data. | `anova(lm(y ~ x), lm(y ~ factor(x)))` (built by hand: the pure error of the points that share their predictors) | L |
| 1.7 | Outlier test | A Bonferroni test of the largest studentised residual: is the most extreme point more extreme than chance allows among n points? | `car::outlierTest` (built by hand, the same numbers) | L |
| 1.8 | Suggested transformation | Box-Cox finds the power (log, square root, reciprocal) that makes the residuals most normal with even scatter, with an interval. Tells whether to log-transform from the data, not from habit. | `MASS::boxcox` (every Y must be above 0: refuse otherwise; `plotit = FALSE`, it draws a plot by default), `car::powerTransform` | L |
| 1.9 | Diagnostics of nonlinear fits | 1.1, 1.3 and 1.5 for the `nls` curves. The runs test matters most there: a sigmoid that misses the plateau systematically is common. Also the check of the `nls` fits against the NIST nonlinear reference datasets (StRD: Misra1a, Thurber, MGH09 and the others), as `strd.test.ts` does for the linear ones. | the above on the `nls` fit | L |

## Stage 2: Shared building blocks

Little to see on their own, but stages 3 to 7 use them.

| # | Feature | What it is and why it matters | In R | Effort |
|---|---|---|---|---|
| 2.1 | Delta-method intervals | One function: given any quantity computed from the fitted parameters (an EC50 ratio, an ECx, an X read off a curve, a half-life), it returns a standard error and an interval from the covariance of the parameters. No formula to derive by hand for each quantity. | Mostly built: `nl_delta` in `plumber2.R` does this for the nonlinear fits; make it general rather than adding `car::deltaMethod` | L |
| 2.2 | Bootstrap intervals | Resample the data, refit, and take BCa intervals. For quantities whose delta-method interval is poor (skewed, bounded, or from a model that sometimes fails to converge). Slower, and needs a fixed seed so that results can be repeated. | Reuse the hand-written BCa of the estimation plot (`bca_mean_difference`, `ESTIMATION_SEED`), or move both to `boot::boot` and `boot::boot.ci(type = "bca")`; not two BCa implementations | M |
| 2.3 | Model comparison | Two models of the same data: the extra sum-of-squares F test when one contains the other, and AIC/BIC with Akaike weights ("model A is 87% likely to be the better one") when neither does. | `anova(m1, m2)`, `AIC`, `BIC` | L |

## Stage 3: Compare and refine fits

| # | Feature | What it is and why it matters | In R | Effort |
|---|---|---|---|---|
| 3.1 | Choose between models | Straight line or quadratic; 3 or 4 parameters for a dose-response curve; one- or two-site binding; with or without an intercept. Uses 2.3 and says which model the data support, and how strongly. | `anova`, `AIC` | M |
| 3.2 | Compare slopes and intercepts | For two or more series: are the slopes equal? If they are, are the lines at the same height? Gives the common slope and the vertical gap with an interval. The usual question of whether a treatment shifts the line. | `anova(lm(y ~ x + g), lm(y ~ x * g))` | M |
| 3.3 | Weighted fits with fixed weights | Weights 1/Y, 1/Y², 1/X or 1/SD², chosen by the user. Assay data usually scatter in proportion to the value, and an unweighted fit then lets the high points dominate. | `lm(..., weights = )`, `nls(..., weights = )` | M |
| 3.4 | Weights estimated from the data | Instead of a guess, the model estimates how the variance grows with the fitted value (variance proportional to fitted^2θ) and reports θ. An answer to 3.3 from the data. | `nlme::gls(..., weights = varPower())` for the linear fits; `nlme::gnls(..., weights = varPower())` for the nonlinear curves (`gls` fits linear models only) | M |
| 3.5 | Fixed and bounded parameters | Fix Bottom = 0 and Top = 100 for data normalised to %, fix the Hill slope, or keep a parameter positive. Without this, sparse data give a Top of 140% or a negative Kd. | fixed: the parameter left out of the formula; bounds: `nls(algorithm = "port")` | M |
| 3.6 | Profile-likelihood intervals | Asymmetric intervals for nonlinear parameters (EC50, Kd, rate constants). The present symmetric intervals can include impossible values, such as a negative concentration. | `confint` of the `nls` fit (in stats since R 4.4.0, checked) | L |
| 3.7 | The shared fit as a result | The fit with shared parameters (one Hill slope for all curves, for example) reported as a result of its own; today only its F test is used. | already fitted in `shared_fit` | L |
| 3.8 | The polynomial in the browser | The R option `degree`, already built (degree 2 to 10, x centred and scaled), offered in the app: Options → degree, and the curve on the graph. | done in R | M |

## Stage 4: Standard curves and derived quantities

| # | Feature | What it is and why it matters | In R | Effort |
|---|---|---|---|---|
| 4.1 | Unknowns from a straight-line standard curve | The user enters measured Y values (absorbance, signal) and gets X (the concentration) for each, with an interval. The interval is where the measured Y crosses the prediction band; when the line is too flat to give one, the app says so instead of showing a misleading number. | by hand: X solved from the line, interval by inverting `predict(interval = "prediction")` | H |
| 4.2 | Unknowns from a nonlinear standard curve | The same for the 4-parameter dose-response curve, the hyperbola and the exponentials: X where the curve reaches Y, with an interval from 2.1 or 2.2. Values outside the range of the curve are marked as above or below it, not extrapolated. | `uniroot` on the fitted curve; 2.1 or 2.2 | H |
| 4.3 | Relative potency | A test curve against a reference curve, fitted with shared slope, top and bottom after checking that the curves are parallel. Reports the ratio of the EC50s with an interval. Standard in bioassays. | shared `nls`, 2.3 for parallelism, 2.1 | M |
| 4.4 | Area under the fitted curve | The integral of the model between two X values, with an interval. Smoother than the trapezoid over the points (which the app has), and usable when the data are sparse. | `integrate`, 2.1 | L |
| 4.5 | Any quantity of the fit | Derived values chosen by the user, with intervals: Y at a given X, X at a given % effect, the time to reach a level. | `predict`, `uniroot`, 2.1 | M |

## Stage 5: More kinds of lines and curves

| # | Feature | What it is and why it matters | In R | Effort |
|---|---|---|---|---|
| 5.1 | Robust regression | A line fitted so that outliers get less weight instead of pulling it. Reports the final weight of each point, which shows the points that were discounted. | `MASS::rlm` | M |
| 5.2 | Quantile regression | A line through the median of Y (or any percentile) at each X. Hardly moved by outliers, and assumes no normal residuals; lines for the 10th and 90th percentiles show how the spread changes with X. | `quantreg::rq` | M |
| 5.3 | Smooth trend with a band | A curve that follows the data without a chosen model, with a confidence band and a test of whether there is any trend. The amount of smoothing is chosen from the data. LOWESS and smoothing splines can be offered as simpler choices. | `mgcv::gam(y ~ s(x))`; `lowess`, `smooth.spline` | M |
| 5.4 | Segmented regression | Two straight lines joined at a breakpoint, with the breakpoint and its interval. For a threshold or a change of trend. | by hand: profile over the breakpoint, then `nls` | M |
| 5.5 | Deming regression | A line when both X and Y have measurement error, given the ratio of their errors. The right method to compare two measurement methods; ordinary regression biases the slope towards 0. | by hand (closed form); interval by jackknife or 2.2 | M |
| 5.6 | Passing-Bablok regression | A line for method comparison from the medians of the slopes of all pairs of points. Robust to outliers and assumes no distribution of the errors. Reports intervals for the slope and the intercept: a slope interval that holds 1 and an intercept interval that holds 0 mean the methods agree. | by hand (slopes of the pairs, the published interval formula) | M |
| 5.7 | More nonlinear models | Two-site binding, biphasic dose-response, logistic and Gompertz growth, one-phase association, two-phase decay, Gaussian peak, Weibull, substrate inhibition. Each is a formula with starting values; R's self-starting models give the starting values of several. | `SSlogis`, `SSfpl`, `SSgompertz`, `SSweibull`, `SSbiexp`, `SSasymp`, `SSmicmen` | M per model |
| 5.8 | More from the multiple regression | Standardised coefficients (which predictor matters most), partial correlations, categorical predictors (factors), interaction terms, predicted values with intervals for new rows. | `scale`, `lm(y ~ a * b)`, `predict` | M |
| 5.9 | Bland–Altman agreement | Two methods measuring the same samples: the mean difference (bias) and the limits of agreement (bias ± 1.96 SD of the differences), with their intervals, and the plot of the difference against the mean. Goes with 5.5 and 5.6; the dropped Bland–Altman plot that BACKLOG reopened. | by hand (`mean`, `sd`, `qt`); a proportional bias by `lm(difference ~ mean)` | M |

## Stage 6: Binary, count and category outcomes

| # | Feature | What it is and why it matters | In R | Effort |
|---|---|---|---|---|
| 6.1 | Multiple logistic regression | A yes/no outcome against several predictors (numbers or categories). Adjusted odds ratios with profile intervals: the effect of each predictor with the others held fixed. | `glm(y ~ a + b, binomial)` | H |
| 6.2 | ROC curve and AUC | How well a score or a model separates two outcomes: the curve, the AUC with an interval (the AUC equals the Mann-Whitney statistic; DeLong's interval by hand) and the best cutoff by Youden's index. The standard check of a diagnostic test. | by hand | M |
| 6.3 | Classification at a cutoff | Sensitivity, specificity, PPV, NPV and accuracy at a chosen cutoff, with exact (Clopper-Pearson) intervals. | `binom.test` for the intervals | L |
| 6.4 | Calibration | The Hosmer-Lemeshow test and a calibration plot (predicted against observed rate in groups of risk). Checks that a predicted 30% means 30%, not only that the ranking is right. | by hand | L |
| 6.5 | Test of each predictor | The likelihood-ratio test of leaving each predictor out of the model. More reliable than the Wald z tests, above all in small samples. | `drop1(m, test = "Chisq")` | L |
| 6.6 | Dose-response of proportions | Responders out of n at each dose: a probit or logit fit, the ED50 (or any EDx) with an interval, and the curve. | `glm(cbind(r, n - r) ~ x, binomial("probit"))`, `MASS::dose.p` | M |
| 6.7 | Firth logistic regression | Penalised logistic regression that gives finite estimates when an X separates the 0s and 1s completely, which the app now refuses. Common in small samples. | by hand: the likelihood with Jeffreys' penalty maximised with `optim`, profile intervals | H |
| 6.8 | Poisson regression | Counts (cells, colonies, events) against predictors. Rate ratios with intervals, and an offset for the exposure (time, area, volume) so that the model compares rates, not raw counts. | `glm(..., poisson)`, `offset(log(t))` | H |
| 6.9 | Overdispersed counts | Real counts usually vary more than Poisson allows, which makes its p-values too small. A test of the dispersion, then quasi-Poisson or the negative binomial. | `quasipoisson`, `MASS::glm.nb` | L after 6.8 |
| 6.10 | Gamma regression | Positive, right-skewed outcomes (concentrations, times, sizes) on their own scale with a log link. Effects are ratios, without log-transforming the data. | `glm(..., Gamma("log"))` | M |
| 6.11 | Multinomial regression | An outcome with 3 or more unordered categories (a cell type or subtype, for example) against predictors. | `nnet::multinom` | H |
| 6.12 | Ordinal regression | Ordered categories (response grades such as complete, partial, stable, progressive; scores 0 to 3). Uses the order, which a chi-squared test ignores, and reports a common odds ratio of being in a better category. | `MASS::polr` | H |

## Stage 7: Mixed models and repeated measures

| # | Feature | What it is and why it matters | In R | Effort |
|---|---|---|---|---|
| 7.1 | Intraclass correlation | The share of the variation that lies between subjects, from the SDs already in the reply of the mixed model. Measures repeatability and how much the repeated measures gain. | by hand | L |
| 7.2 | Intervals for the variance components | Profile intervals for the SDs between and within subjects, so that the user sees how well the variation itself is estimated. | `confint(fit, method = "profile")` | L |
| 7.3 | Comparison of mixed models | The likelihood-ratio test of a model with a term against one without it (refitted by ML), and the AIC. | `anova(fit1, fit2)` | L |
| 7.4 | R² of a mixed model | Nakagawa's marginal R² (fixed effects only) and conditional R² (fixed and random effects). | by hand from `VarCorr` and the variance of the fixed effects | L |
| 7.5 | Two-way mixed model with missing values | Condition × group with repeated measures, keeping the subjects who miss some values; the present two-way repeated-measures ANOVA leaves them out. | `lmer(y ~ cond * group + (1 \| subject))`, `pbkrtest` | M |
| 7.6 | Growth curves with random slopes | Measurements over continuous time, each subject with its own intercept and slope. Compares the average slopes of groups (rates of tumour growth, for example) and copes with uneven times and missed visits. | `lmer(y ~ time * group + (time \| subject))` | H |
| 7.7 | Correlation over time | Repeated measures where nearer time points are more alike, modelled as AR(1). More honest standard errors than assuming that every pair of times is equally correlated. | `nlme::lme(..., correlation = corAR1())` for evenly spaced visits; `corCAR1(form = ~ time \| subject)` when the times are uneven (as 7.6 allows), since `corAR1` takes the visits as equally spaced | M |
| 7.8 | Nested replicates | Wells within plates within experiments: how much variation each level adds, and the right standard error of a group mean, so that technical replicates are not counted as independent samples. | `lmer(y ~ g + (1 \| exp/plate))`, `VarCorr` | H |
| 7.9 | Repeated yes/no or count outcomes | Logistic or Poisson regression with a random effect of the subject, such as a response yes/no measured repeatedly. | `lme4::glmer` | H |
| 7.10 | Nonlinear mixed models | Dose-response or growth curves of several experiments fitted together: shared average parameters and each experiment's own deviation. Better than averaging separate fits. | `nlme::nlme` | H |

## Stage 8: Survival

| # | Feature | What it is and why it matters | In R | Effort |
|---|---|---|---|---|
| 8.1 | Parametric survival models | A Weibull or log-normal fit of survival data, reporting a time ratio ("the group lives 1.8 times longer") and smooth survival curves that can extend past the last event. A complement to Cox regression. | `survival::survreg` | M |
| 8.2 | Survival with several predictors | Cox regression with several covariates (adjusted hazard ratios), built on the Cox regression by group that the app already runs. | `survival::coxph(Surv(time, event) ~ a + b)` | H |
