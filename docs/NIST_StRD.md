# OctavaPlot against the NIST Statistical Reference Datasets

Run on 2026-12-21 by `src/model/inference/strd.test.ts` against the R server of the app (`scripts/plumber2.R`).

- R 4.6.0 (2026-04-24), x86_64-w64-mingw32, LAPACK 3.12.1; packages: stats 4.6.0, rstatix 1.1.0, plumber2 0.2.0, jsonlite 2.0.0.
- Windows 11 x64 (build 26300); 11th Gen Intel(R) Core(TM) i7-1185G7 @ 3.00GHz.
- Data and certified values: the compact StRD file (64 datasets in all), NIST Statistical Reference Datasets, https://www.itl.nist.gov/div898/strd/ . 58 datasets were run (27 of them nonlinear).
- Measure: log relative error, LRE = -log10(|x - c| / |c|), at most 15 (all the digits of the certified value). Required: 9 for the easy and average datasets (but the nonlinear ones: see their section); the hard ones are reported.
- Wampler1: the certified F is infinite (an exact fit); R gave 3.05514320181385e+32, not compared.
- Wampler2: the certified F is infinite (an exact fit); R gave 4.23930265272277e+31, not compared.
- Rat43: NIST gives 9 residual degrees of freedom, but 15 observations less 4 parameters are 11, and its own residual standard deviation is the square root of its residual sum of squares over 11; the degrees of freedom are not compared.
- Below 9 digits on an easy or average dataset: 0.

## Findings

- **Univariate statistics** (PiDigits, Lottery, Lew, Mavro, Michelso, NumAcc1-3): 13 to 15 digits, except the standard deviation of NumAcc3 (9.5 digits, an average dataset, so it passes). NumAcc4, which NIST rates higher, gives 8.3 digits for the standard deviation.
- **One-way ANOVA, easy sets** (SiRstv, SmLs01-03): F and eta squared to 13 to 15 digits; both degrees of freedom exact.
- **One-way ANOVA, average sets** (SmLs04-06, AtmWtAg): 10 digits or more.
- **One-way ANOVA, hard sets** (SmLs07-09, values near 1e12 with a spread of 0.1): 4.2 to 4.4 digits. This is about what a double allows: near 1e12 the spacing of doubles is 1.2e-4, so values that differ by 0.1 are held to about 4 digits before any calculation. NumAcc4 (values near 1e7, spread 0.1) is limited the same way, at 8.3 digits.
- **Simple linear regression** (Norris): 12.5 to 15 digits for the estimates, standard errors, residual standard deviation, R squared and the analysis of variance.
- **Through the origin** (NoInt1-2, procedure `lm` with `origin`): 14.1 digits or more. R, like NIST, gives R squared and the regression sum of squares about 0, not about the mean, so they agree.
- **Polynomials** (procedure `lm` with `options.degree`; x is centred and scaled before the powers are taken, and the coefficients are converted back to the powers of x): Pontius (quadratic, rated lower) 11.9 digits or more; Filip (degree 10) 13.5 or more; Wampler1-3 9.4 to 13.0; Wampler4 9.7; Wampler5 7.8 (it adds large noise to a fifth-degree polynomial in x = 0 to 20). For the exact fits Wampler1 and Wampler2 the certified F is infinite and is not compared (R gives about 3e32 and 4e31).
- **Multiple regression** (Longley, six predictors, rated higher, procedure `multiple_lm`): 13.0 digits or more.
- **Nonlinear regression** (the 27 NIST sets, with the fitting function of the server, `nl_fit`, from both NIST starts): 49 of the 54 starts converged, and every one of them to the certified minimum: the estimates to 4.0 digits or more (the fewest: b8 of ENSO, a poorly determined period). Apart from Lanczos1 (below), the standard errors also agree to 4.0 digits or more and the residual sum of squares to 9.8 or more. The 5 starts that did not converge are reported as such, which is what the app says ('the fit did not converge'); none converged to a wrong answer. All five are NIST's start 1, far from the solution (Nelson, MGH17, MGH09, BoxBOD, MGH10). Lanczos2 and Lanczos3 from start 2 stopped at their minimum, with nls's own message "step factor reduced below minFactor", because data given to 5 digits cannot meet its convergence tolerance (1e-5) there (the criterion was 5e-5 and 1.6e-5); since contract 44 the server takes the last iterate of `nls(warnOnly = TRUE)` when its criterion is at most 1e-3 and says so in a warning, and both reach the certified minimum (4.0 digits or more for every estimate and standard error). The Lanczos sets have residuals near 0 (residual sum of squares 1.4e-25, 2.2e-11 and 1.6e-8). Before contract 40 the convergence test of nls, which is relative to the residuals, was never met on them, and 10 starts failed (R's documentation warns against nls on data with no scatter). The server now passes a scale offset to `nls.control` (1e-6 times the largest |y|), so Lanczos1 converges from both starts and Lanczos2 from start 1. Lanczos1 is the edge case: its estimates agree to 9.4 digits or more, but its residuals are rounding error alone, so its residual sum of squares (2.0 digits from start 2, -1.6 from start 1: 6.4e-24 against 1.4e-25) and its standard errors, which scale with the square root of it (2.3 and -0.8 digits), cannot be reproduced. The test holds the estimates of a converged fit, not these values. Rat42, Eckerle4 and Rat43 converged from start 1 with the port algorithm, the second try of the server. Misra1d, which is the hyperbola of the app (Bmax = b1, Kd = 1 / b2), fitted through a request of the app from its own starting values, agrees to 7.7 digits or more. NIST's Rat43 gives 9 residual degrees of freedom where 15 observations less 4 parameters are 11 (its own residual standard deviation uses 11): its degrees of freedom are not compared.

### Filip, and the polynomial fit

Before the polynomial fit, the powers of x were given to `multiple_lm` as predictors. R's `lm`, with its default tolerance, took x^10 as a combination of the other powers (x runs from -9 to -3, where its powers are nearly collinear) and dropped it, so Filip had no fit; Wampler4 and Wampler5 gave 7.5 and 5.5 digits. Centring and scaling each predictor column of `multiple_lm` does not help (x^10 is still dropped; with a lower tolerance it gives 7.5 digits). Centring and scaling x before the powers are taken does: `lm` with `options.degree` (contract 35) fits Filip to 13.5 digits.

### What the first run found, and the change it led to

The first run (before the change below) gave no result for AtmWtAg (R reported "residual sum of squares is 0 (within rounding error)": the values differ only in the seventh digit) and a wrong eta squared for SmLs09 (0.234 where the certified value is 0.471), with no warning. F, p and eta squared of a one-way ANOVA do not change when the values are shifted and scaled, but the arithmetic does. `multi_group_omnibus` in `scripts/plumber2.R` now runs the ANOVA (classic and Welch) on the values centred on their mean and in units of their SD. The groups' means, the Levene test and the post-tests keep the original units. After the change AtmWtAg agrees to 10.2 digits and SmLs09 to 4.4.

## How to run

```
# in R, from the repository root (the same file the app uses; any free port)
Rscript -e "plumber2::api('scripts/plumber2.R') |> plumber2::api_run(host = '127.0.0.1', port = 51001)"

# then
STRD_R_URL=http://127.0.0.1:51001 STRD_RSCRIPT="C:/Program Files/R/R-4.6.0/bin/Rscript.exe" STRD_REPORT=report.md npx vitest run src/model/inference/strd.test.ts
```

Without `STRD_R_URL` the test is skipped, so CI needs no R. `STRD_XML` names another compact file; `STRD_REPORT` is where the report is written. `STRD_RSCRIPT` (Rscript) adds the nonlinear sets: `src/model/inference/fixtures/strdNonlinear.R` sources `scripts/plumber2.R` and fits each set with its `nl_fit`, the function the app's curves are fitted with; the models are written in the test as R formulas, checked by the residual sum of squares at the certified estimates. The report is written over this file: keep the sections above when it is rewritten.

## The data

`src/model/inference/fixtures/NIST_StRD.xml` holds, for each of 64 datasets of the NIST Statistical Reference Datasets (https://www.itl.nist.gov/div898/strd/), the values, the certified values and the NIST URL and SHA-256 of the original `.dat` file, so the data can be checked against NIST. It is a conversion made for this project, not a file published by NIST. To keep it short, the univariate sets hold 20 values to a line in row order (`format="values"`) and the one-way ANOVA sets one line per group (`format="groups"`: `1:1.4,1.3,...`); the other sets have one row per line (`format="csv"`). 58 of the datasets are used (see below); the rest (MCMC) are there for later. The folder is marked `linguist-vendored` in `.gitattributes`, so GitHub counts it neither as code nor in the diffs.

## Smallest agreement per dataset

| Dataset | NIST difficulty | Values compared | Fewest digits | Where |
|---|---|---|---|---|
| PiDigits | lower | 3 | 15.0 | mean |
| Lottery | lower | 3 | 15.0 | mean |
| Lew | lower | 3 | 15.0 | mean |
| Mavro | lower | 3 | 13.1 | standard deviation |
| Michelso | lower | 3 | 13.9 | standard deviation |
| NumAcc1 | lower | 3 | 15.0 | mean |
| NumAcc2 | average | 3 | 15.0 | mean |
| NumAcc3 | average | 3 | 9.5 | standard deviation |
| NumAcc4 | higher | 3 | 8.3 | standard deviation |
| SiRstv | lower | 4 | 13.1 | F |
| SmLs01 | lower | 4 | 14.7 | R squared |
| SmLs02 | lower | 4 | 14.1 | R squared |
| SmLs03 | lower | 4 | 13.3 | R squared |
| AtmWtAg | average | 4 | 10.2 | F |
| SmLs04 | average | 4 | 10.4 | F |
| SmLs05 | average | 4 | 10.2 | F |
| SmLs06 | average | 4 | 10.2 | F |
| SmLs07 | higher | 4 | 4.4 | F |
| SmLs08 | higher | 4 | 4.2 | F |
| SmLs09 | higher | 4 | 4.2 | F |
| Norris | lower | 13 | 12.5 | B0 estimate |
| Pontius | lower | 15 | 11.9 | B0 estimate |
| NoInt1 | average | 11 | 14.1 | residual sum of squares |
| NoInt2 | average | 11 | 14.9 | F |
| Filip | higher | 31 | 13.5 | B0 standard error |
| Wampler1 | higher | 20 | 9.5 | B1 estimate |
| Wampler2 | higher | 20 | 13.0 | B2 estimate |
| Wampler3 | higher | 21 | 9.4 | B0 estimate |
| Wampler4 | higher | 21 | 9.7 | B0 estimate |
| Wampler5 | higher | 21 | 7.8 | B1 estimate |
| Longley | higher | 19 | 13.0 | B1 estimate |

## Every value

| Dataset | Quantity | Certified | OctavaPlot (R) | Digits |
|---|---|---|---|---|
| PiDigits | mean | 4.5348 | 4.5348 | 15.0 |
| PiDigits | standard deviation | 2.86733906028871 | 2.86733906028871 | 15.0 |
| PiDigits | number of values | 5000 | 5000 | 15.0 |
| Lottery | mean | 518.95871559633 | 518.95871559633 | 15.0 |
| Lottery | standard deviation | 291.699727470969 | 291.699727470969 | 15.0 |
| Lottery | number of values | 218 | 218 | 15.0 |
| Lew | mean | -177.435 | -177.435 | 15.0 |
| Lew | standard deviation | 277.332168044316 | 277.332168044316 | 15.0 |
| Lew | number of values | 200 | 200 | 15.0 |
| Mavro | mean | 2.001856 | 2.001856 | 15.0 |
| Mavro | standard deviation | 0.000429123454003053 | 0.000429123454003085 | 13.1 |
| Mavro | number of values | 50 | 50 | 15.0 |
| Michelso | mean | 299.8524 | 299.8524 | 15.0 |
| Michelso | standard deviation | 0.0790105478190518 | 0.0790105478190507 | 13.9 |
| Michelso | number of values | 100 | 100 | 15.0 |
| NumAcc1 | mean | 10000002 | 10000002 | 15.0 |
| NumAcc1 | standard deviation | 1 | 1 | 15.0 |
| NumAcc1 | number of values | 3 | 3 | 15.0 |
| NumAcc2 | mean | 1.2 | 1.2 | 15.0 |
| NumAcc2 | standard deviation | 0.1 | 0.1 | 15.0 |
| NumAcc2 | number of values | 1001 | 1001 | 15.0 |
| NumAcc3 | mean | 1000000.2 | 1000000.2 | 15.0 |
| NumAcc3 | standard deviation | 0.1 | 0.100000000034925 | 9.5 |
| NumAcc3 | number of values | 1001 | 1001 | 15.0 |
| NumAcc4 | mean | 10000000.2 | 10000000.2 | 15.0 |
| NumAcc4 | standard deviation | 0.1 | 0.100000000558794 | 8.3 |
| NumAcc4 | number of values | 1001 | 1001 | 15.0 |
| SiRstv | F | 1.18046237440255 | 1.18046237440245 | 13.1 |
| SiRstv | df between | 4 | 4 | 15.0 |
| SiRstv | df within | 20 | 20 | 15.0 |
| SiRstv | R squared | 0.190999039051129 | 0.190999039051116 | 13.2 |
| SmLs01 | F | 21 | 21 | 15.0 |
| SmLs01 | df between | 8 | 8 | 15.0 |
| SmLs01 | df within | 180 | 180 | 15.0 |
| SmLs01 | R squared | 0.482758620689655 | 0.482758620689656 | 14.7 |
| SmLs02 | F | 201 | 201 | 15.0 |
| SmLs02 | df between | 8 | 8 | 15.0 |
| SmLs02 | df within | 1800 | 1800 | 15.0 |
| SmLs02 | R squared | 0.471830985915493 | 0.471830985915497 | 14.1 |
| SmLs03 | F | 2001 | 2001 | 15.0 |
| SmLs03 | df between | 8 | 8 | 15.0 |
| SmLs03 | df within | 18000 | 18000 | 15.0 |
| SmLs03 | R squared | 0.470712773465067 | 0.470712773465045 | 13.3 |
| AtmWtAg | F | 15.946733567793 | 15.9467335666769 | 10.2 |
| AtmWtAg | df between | 1 | 1 | 15.0 |
| AtmWtAg | df within | 46 | 46 | 15.0 |
| AtmWtAg | R squared | 0.257426544538321 | 0.257426544524943 | 10.3 |
| SmLs04 | F | 21 | 21.0000000007761 | 10.4 |
| SmLs04 | df between | 8 | 8 | 15.0 |
| SmLs04 | df within | 180 | 180 | 15.0 |
| SmLs04 | R squared | 0.482758620689655 | 0.482758620698884 | 10.7 |
| SmLs05 | F | 201 | 201.000000012418 | 10.2 |
| SmLs05 | df between | 8 | 8 | 15.0 |
| SmLs05 | df within | 1800 | 1800 | 15.0 |
| SmLs05 | R squared | 0.471830985915493 | 0.471830985930894 | 10.5 |
| SmLs06 | F | 2001 | 2001.00000012883 | 10.2 |
| SmLs06 | df between | 8 | 8 | 15.0 |
| SmLs06 | df within | 18000 | 18000 | 15.0 |
| SmLs06 | R squared | 0.470712773465067 | 0.470712773481117 | 10.5 |
| SmLs07 | F | 21 | 21.0008118878188 | 4.4 |
| SmLs07 | df between | 8 | 8 | 15.0 |
| SmLs07 | df within | 180 | 180 | 15.0 |
| SmLs07 | R squared | 0.482758620689655 | 0.48276827434799 | 4.7 |
| SmLs08 | F | 201 | 201.013004095948 | 4.2 |
| SmLs08 | df between | 8 | 8 | 15.0 |
| SmLs08 | df within | 1800 | 1800 | 15.0 |
| SmLs08 | R squared | 0.471830985915493 | 0.471847108335383 | 4.5 |
| SmLs09 | F | 2001 | 2001.13492622095 | 4.2 |
| SmLs09 | df between | 8 | 8 | 15.0 |
| SmLs09 | df within | 18000 | 18000 | 15.0 |
| SmLs09 | R squared | 0.470712773465067 | 0.470729572443806 | 4.4 |
| Norris | B0 estimate | -0.262323073774029 | -0.262323073774117 | 12.5 |
| Norris | B0 standard error | 0.232818234301152 | 0.232818234301154 | 14.1 |
| Norris | B1 estimate | 1.00211681802045 | 1.00211681802045 | 15.0 |
| Norris | B1 standard error | 0.000429796848199937 | 0.00042979684819994 | 14.2 |
| Norris | residual standard deviation | 0.884796396144373 | 0.884796396144379 | 14.2 |
| Norris | R squared | 0.999993745883712 | 0.999993745883712 | 15.0 |
| Norris | regression df | 1 | 1 | 15.0 |
| Norris | regression sum of squares | 4255954.13232369 | 4255954.13232369 | 15.0 |
| Norris | regression mean square | 4255954.13232369 | 4255954.13232369 | 15.0 |
| Norris | F | 5436385.54079785 | 5436385.54079776 | 13.8 |
| Norris | residual df | 34 | 34 | 15.0 |
| Norris | residual sum of squares | 26.6173985294224 | 26.6173985294228 | 13.8 |
| Norris | residual mean square | 0.782864662630069 | 0.782864662630082 | 13.8 |
| Pontius | B0 estimate | 0.000673565789473684 | 0.000673565789472821 | 11.9 |
| Pontius | B0 standard error | 0.000107938612033077 | 0.000107938612033118 | 12.4 |
| Pontius | B1 estimate | 7.32059160401003e-7 | 7.32059160401003e-7 | 15.0 |
| Pontius | B1 standard error | 1.57817399981659e-10 | 1.57817399981719e-10 | 12.4 |
| Pontius | B2 estimate | -3.16081871345029e-15 | -3.16081871345044e-15 | 13.3 |
| Pontius | B2 standard error | 4.86652849992036e-17 | 4.86652849992222e-17 | 12.4 |
| Pontius | residual standard deviation | 0.000205177424076185 | 0.000205177424076263 | 12.4 |
| Pontius | R squared | 0.999999900178537 | 0.999999900178537 | 15.0 |
| Pontius | regression df | 2 | 2 | 15.0 |
| Pontius | regression sum of squares | 15.6040343244198 | 15.6040343244198 | 15.0 |
| Pontius | regression mean square | 7.80201716220991 | 7.80201716220991 | 15.0 |
| Pontius | F | 185330865.995752 | 185330865.99561 | 12.1 |
| Pontius | residual df | 37 | 37 | 15.0 |
| Pontius | residual sum of squares | 0.00000155761768796992 | 0.00000155761768797111 | 12.1 |
| Pontius | residual mean square | 4.20977753505385e-8 | 4.20977753505707e-8 | 12.1 |
| NoInt1 | B1 estimate | 2.07438016528926 | 2.07438016528926 | 15.0 |
| NoInt1 | B1 standard error | 0.0165289256198347 | 0.0165289256198348 | 14.2 |
| NoInt1 | residual standard deviation | 3.56753034006338 | 3.56753034006339 | 14.6 |
| NoInt1 | R squared | 0.999365492298663 | 0.999365492298663 | 15.0 |
| NoInt1 | regression df | 1 | 1 | 15.0 |
| NoInt1 | regression sum of squares | 200457.727272727 | 200457.727272727 | 15.0 |
| NoInt1 | regression mean square | 200457.727272727 | 200457.727272727 | 15.0 |
| NoInt1 | F | 15750.25 | 15750.2499999999 | 14.2 |
| NoInt1 | residual df | 10 | 10 | 15.0 |
| NoInt1 | residual sum of squares | 127.272727272727 | 127.272727272728 | 14.1 |
| NoInt1 | residual mean square | 12.7272727272727 | 12.7272727272728 | 14.1 |
| NoInt2 | B1 estimate | 0.727272727272727 | 0.727272727272727 | 15.0 |
| NoInt2 | B1 standard error | 0.0420827318078432 | 0.0420827318078432 | 15.0 |
| NoInt2 | residual standard deviation | 0.369274472937998 | 0.369274472937998 | 15.0 |
| NoInt2 | R squared | 0.993348115299335 | 0.993348115299335 | 15.0 |
| NoInt2 | regression df | 1 | 1 | 15.0 |
| NoInt2 | regression sum of squares | 40.7272727272727 | 40.7272727272727 | 15.0 |
| NoInt2 | regression mean square | 40.7272727272727 | 40.7272727272727 | 15.0 |
| NoInt2 | F | 298.6666666666667 | 298.666666666667 | 14.9 |
| NoInt2 | residual df | 2 | 2 | 15.0 |
| NoInt2 | residual sum of squares | 0.272727272727273 | 0.272727272727273 | 15.0 |
| NoInt2 | residual mean square | 0.136363636363636 | 0.136363636363636 | 15.0 |
| Filip | B0 estimate | -1467.4896142298 | -1467.48961422978 | 13.9 |
| Filip | B0 standard error | 298.084530995537 | 298.084530995527 | 13.5 |
| Filip | B1 estimate | -2772.17959193342 | -2772.17959193339 | 14.0 |
| Filip | B1 standard error | 559.77986547495 | 559.779865474932 | 13.5 |
| Filip | B2 estimate | -2316.37108160893 | -2316.3710816089 | 13.9 |
| Filip | B2 standard error | 466.477572127796 | 466.477572127781 | 13.5 |
| Filip | B3 estimate | -1127.97394098372 | -1127.9739409837 | 13.8 |
| Filip | B3 standard error | 227.204274477751 | 227.204274477744 | 13.5 |
| Filip | B4 estimate | -354.478233703349 | -354.478233703345 | 13.9 |
| Filip | B4 standard error | 71.6478660875927 | 71.6478660875904 | 13.5 |
| Filip | B5 estimate | -75.1242017393757 | -75.1242017393749 | 14.0 |
| Filip | B5 standard error | 15.28971787474 | 15.2897178747395 | 13.5 |
| Filip | B6 estimate | -10.8753180355343 | -10.8753180355341 | 13.7 |
| Filip | B6 standard error | 2.23691159816033 | 2.23691159816026 | 13.5 |
| Filip | B7 estimate | -1.06221498588947 | -1.06221498588946 | 14.0 |
| Filip | B7 standard error | 0.221624321934227 | 0.22162432193422 | 13.5 |
| Filip | B8 estimate | -0.0670191154593408 | -0.0670191154593402 | 14.0 |
| Filip | B8 standard error | 0.0142363763154724 | 0.014236376315472 | 13.6 |
| Filip | B9 estimate | -0.00246781078275479 | -0.00246781078275476 | 13.9 |
| Filip | B9 standard error | 0.000535617408889821 | 0.000535617408889804 | 13.5 |
| Filip | B10 estimate | -0.0000402962525080404 | -0.00004029625250804 | 14.0 |
| Filip | B10 standard error | 0.00000896632837373868 | 0.00000896632837373841 | 13.5 |
| Filip | residual standard deviation | 0.00334801051324544 | 0.0033480105132454 | 13.9 |
| Filip | R squared | 0.99672741618562 | 0.99672741618562 | 15.0 |
| Filip | regression df | 10 | 10 | 15.0 |
| Filip | regression sum of squares | 0.242391619837339 | 0.242391619837339 | 15.0 |
| Filip | regression mean square | 0.0242391619837339 | 0.0242391619837339 | 15.0 |
| Filip | F | 2162.43954511489 | 2162.43954511494 | 13.6 |
| Filip | residual df | 71 | 71 | 15.0 |
| Filip | residual sum of squares | 0.000795851382172941 | 0.000795851382172924 | 13.7 |
| Filip | residual mean square | 0.000011209174396802 | 0.0000112091743968017 | 13.6 |
| Wampler1 | B0 estimate | 1 | 0.999999999781721 | 9.7 |
| Wampler1 | B0 standard error | 0 | 1.01207536770764e-10 | 10.0 |
| Wampler1 | B1 estimate | 1 | 1.00000000031287 | 9.5 |
| Wampler1 | B1 standard error | 0 | 1.11139865276749e-10 | 10.0 |
| Wampler1 | B2 estimate | 1 | 0.999999999921783 | 10.1 |
| Wampler1 | B2 standard error | 0 | 3.66465997028959e-11 | 10.4 |
| Wampler1 | B3 estimate | 1 | 1.00000000001091 | 11.0 |
| Wampler1 | B3 standard error | 0 | 4.77162148493539e-12 | 11.3 |
| Wampler1 | B4 estimate | 1 | 0.999999999999368 | 12.2 |
| Wampler1 | B4 standard error | 0 | 2.65472700179632e-13 | 12.6 |
| Wampler1 | B5 estimate | 1 | 1.00000000000001 | 14.0 |
| Wampler1 | B5 standard error | 0 | 5.28178378032862e-15 | 14.3 |
| Wampler1 | residual standard deviation | 0 | 1.10979673568074e-10 | 10.0 |
| Wampler1 | R squared | 1 | 1 | 15.0 |
| Wampler1 | regression df | 5 | 5 | 15.0 |
| Wampler1 | regression sum of squares | 18814317208116.7 | 18814317208116.7 | 15.0 |
| Wampler1 | regression mean square | 3762863441623.33 | 3762863441623.33 | 15.0 |
| Wampler1 | residual df | 15 | 15 | 15.0 |
| Wampler1 | residual sum of squares | 0 | 1.84747319179145e-19 | 15.0 |
| Wampler1 | residual mean square | 0 | 1.23164879452764e-20 | 15.0 |
| Wampler2 | B0 estimate | 1 | 0.999999999999996 | 14.4 |
| Wampler2 | B0 standard error | 0 | 5.08985217701449e-15 | 14.3 |
| Wampler2 | B1 estimate | 0.1 | 0.0999999999999971 | 13.5 |
| Wampler2 | B1 standard error | 0 | 5.58936125985599e-15 | 14.3 |
| Wampler2 | B2 estimate | 0.01 | 0.010000000000001 | 13.0 |
| Wampler2 | B2 standard error | 0 | 1.84300281608914e-15 | 14.7 |
| Wampler2 | B3 estimate | 0.001 | 0.000999999999999921 | 13.1 |
| Wampler2 | B3 standard error | 0 | 2.39970745044388e-16 | 15.0 |
| Wampler2 | B4 estimate | 0.0001 | 0.000100000000000002 | 13.7 |
| Wampler2 | B4 standard error | 0 | 1.33509503744542e-17 | 15.0 |
| Wampler2 | B5 estimate | 0.00001 | 0.00001 | 15.0 |
| Wampler2 | B5 standard error | 0 | 2.65627437744254e-19 | 15.0 |
| Wampler2 | residual standard deviation | 0 | 5.58130502073435e-15 | 14.3 |
| Wampler2 | R squared | 1 | 1 | 15.0 |
| Wampler2 | regression df | 5 | 5 | 15.0 |
| Wampler2 | regression sum of squares | 6602.91858365167 | 6602.91858365167 | 15.0 |
| Wampler2 | regression mean square | 1320.58371673033 | 1320.58371673033 | 15.0 |
| Wampler2 | residual df | 15 | 15 | 15.0 |
| Wampler2 | residual sum of squares | 0 | 4.67264486017116e-28 | 15.0 |
| Wampler2 | residual mean square | 0 | 3.11509657344744e-29 | 15.0 |
| Wampler3 | B0 estimate | 1 | 1.0000000003929 | 9.4 |
| Wampler3 | B0 standard error | 2152.3262467817 | 2152.32624678177 | 13.5 |
| Wampler3 | B1 estimate | 1 | 1.00000000029831 | 9.5 |
| Wampler3 | B1 standard error | 2363.55173469681 | 2363.55173469686 | 13.7 |
| Wampler3 | B2 estimate | 1 | 0.999999999870852 | 9.9 |
| Wampler3 | B2 standard error | 779.343524331583 | 779.343524331599 | 13.7 |
| Wampler3 | B3 estimate | 1 | 1.00000000001671 | 10.8 |
| Wampler3 | B3 standard error | 101.47550755035 | 101.475507550352 | 13.7 |
| Wampler3 | B4 estimate | 1 | 0.999999999999098 | 12.0 |
| Wampler3 | B4 standard error | 5.64566512170752 | 5.64566512170763 | 13.7 |
| Wampler3 | B5 estimate | 1 | 1.00000000000002 | 13.7 |
| Wampler3 | B5 standard error | 0.112324854679312 | 0.112324854679314 | 13.7 |
| Wampler3 | residual standard deviation | 2360.14502379268 | 2360.14502379272 | 13.8 |
| Wampler3 | R squared | 0.99999555902582 | 0.99999555902582 | 15.0 |
| Wampler3 | regression df | 5 | 5 | 15.0 |
| Wampler3 | regression sum of squares | 18814317208116.7 | 18814317208116.7 | 15.0 |
| Wampler3 | regression mean square | 3762863441623.33 | 3762863441623.33 | 15.0 |
| Wampler3 | F | 675524.458240122 | 675524.458240097 | 13.4 |
| Wampler3 | residual df | 15 | 15 | 15.0 |
| Wampler3 | residual sum of squares | 83554268 | 83554268.0000032 | 13.4 |
| Wampler3 | residual mean square | 5570284.53333333 | 5570284.53333355 | 13.4 |
| Wampler4 | B0 estimate | 1 | 0.999999999796273 | 9.7 |
| Wampler4 | B0 standard error | 215232.62467817 | 215232.624678173 | 13.9 |
| Wampler4 | B1 estimate | 1 | 1.00000000018917 | 9.7 |
| Wampler4 | B1 standard error | 236355.173469681 | 236355.173469681 | 15.0 |
| Wampler4 | B2 estimate | 1 | 0.99999999992724 | 10.1 |
| Wampler4 | B2 standard error | 77934.3524331583 | 77934.3524331584 | 14.9 |
| Wampler4 | B3 estimate | 1 | 1.00000000001182 | 10.9 |
| Wampler4 | B3 standard error | 10147.550755035 | 10147.550755035 | 15.0 |
| Wampler4 | B4 estimate | 1 | 0.999999999999247 | 12.1 |
| Wampler4 | B4 standard error | 564.566512170752 | 564.566512170752 | 15.0 |
| Wampler4 | B5 estimate | 1 | 1.00000000000002 | 13.7 |
| Wampler4 | B5 standard error | 11.2324854679312 | 11.2324854679312 | 15.0 |
| Wampler4 | residual standard deviation | 236014.502379268 | 236014.502379268 | 15.0 |
| Wampler4 | R squared | 0.957478440825662 | 0.957478440825662 | 15.0 |
| Wampler4 | regression df | 5 | 5 | 15.0 |
| Wampler4 | regression sum of squares | 18814317208116.7 | 18814317208116.7 | 15.0 |
| Wampler4 | regression mean square | 3762863441623.33 | 3762863441623.33 | 15.0 |
| Wampler4 | F | 67.5524458240122 | 67.5524458240122 | 15.0 |
| Wampler4 | residual df | 15 | 15 | 15.0 |
| Wampler4 | residual sum of squares | 835542680000 | 835542680000 | 15.0 |
| Wampler4 | residual mean square | 55702845333.3333 | 55702845333.3334 | 14.7 |
| Wampler5 | B0 estimate | 1 | 0.999999987849151 | 7.9 |
| Wampler5 | B0 standard error | 21523262.467817 | 21523262.4678171 | 14.3 |
| Wampler5 | B1 estimate | 1 | 1.00000001733861 | 7.8 |
| Wampler5 | B1 standard error | 23635517.3469681 | 23635517.3469681 | 15.0 |
| Wampler5 | B2 estimate | 1 | 0.999999994306563 | 8.2 |
| Wampler5 | B2 standard error | 7793435.24331583 | 7793435.24331584 | 14.9 |
| Wampler5 | B3 estimate | 1 | 1.00000000072805 | 9.1 |
| Wampler5 | B3 standard error | 1014755.0755035 | 1014755.0755035 | 15.0 |
| Wampler5 | B4 estimate | 1 | 0.99999999996033 | 10.4 |
| Wampler5 | B4 standard error | 56456.6512170752 | 56456.6512170752 | 15.0 |
| Wampler5 | B5 estimate | 1 | 1.00000000000077 | 12.1 |
| Wampler5 | B5 standard error | 1123.24854679312 | 1123.24854679312 | 15.0 |
| Wampler5 | residual standard deviation | 23601450.2379268 | 23601450.2379268 | 15.0 |
| Wampler5 | R squared | 0.0022466892157494 | 0.00224668921574939 | 14.4 |
| Wampler5 | regression df | 5 | 5 | 15.0 |
| Wampler5 | regression sum of squares | 18814317208116.7 | 18814317208116.7 | 15.0 |
| Wampler5 | regression mean square | 3762863441623.33 | 3762863441623.33 | 15.0 |
| Wampler5 | F | 0.006755244582401224 | 0.00675524458240123 | 15.0 |
| Wampler5 | residual df | 15 | 15 | 15.0 |
| Wampler5 | residual sum of squares | 8355426800000000 | 8355426800000000 | 15.0 |
| Wampler5 | residual mean square | 557028453333333 | 557028453333333 | 15.0 |
| Longley | B0 estimate | -3482258.63459582 | -3482258.63459582 | 15.0 |
| Longley | B0 standard error | 890420.383607373 | 890420.383607368 | 14.3 |
| Longley | B1 estimate | 15.0618722713733 | 15.0618722713749 | 13.0 |
| Longley | B1 standard error | 84.9149257747669 | 84.9149257747667 | 14.6 |
| Longley | B2 estimate | -0.035819179292591 | -0.0358191792925914 | 13.9 |
| Longley | B2 standard error | 0.0334910077722432 | 0.033491007772243 | 14.2 |
| Longley | B3 estimate | -2.02022980381683 | -2.02022980381683 | 15.0 |
| Longley | B3 standard error | 0.488399681651699 | 0.488399681651696 | 14.2 |
| Longley | B4 estimate | -1.03322686717359 | -1.03322686717359 | 15.0 |
| Longley | B4 standard error | 0.214274163161675 | 0.214274163161674 | 14.3 |
| Longley | B5 estimate | -0.0511041056535807 | -0.0511041056535786 | 13.4 |
| Longley | B5 standard error | 0.22607320006937 | 0.226073200069368 | 14.1 |
| Longley | B6 estimate | 1829.15146461355 | 1829.15146461355 | 15.0 |
| Longley | B6 standard error | 455.478499142212 | 455.478499142209 | 14.2 |
| Longley | residual standard deviation | 304.854073561965 | 304.854073561963 | 14.2 |
| Longley | R squared | 0.995479004577296 | 0.995479004577296 | 15.0 |
| Longley | F | 330.285339234588 | 330.285339234591 | 14.0 |
| Longley | regression df | 6 | 6 | 15.0 |
| Longley | residual df | 9 | 9 | 15.0 |

## Nonlinear regression

Each NIST nonlinear set fitted by the fitting function of the server (`nl_fit`: stats::nls, Gauss-Newton, at most 500 iterations, then the port algorithm if that fails), from NIST's start 1 (far from the solution) and start 2 (near it), as `src/model/inference/fixtures/strdNonlinear.R` calls it. A fit the server reports must have every estimate right to 3 digits; a start from which it does not converge is reported, not counted as wrong (the app then says that the fit did not converge). Misra1d is also fitted through a request of the app, as its hyperbola, from the starting values of the app.

| Dataset | NIST difficulty | Start | Converged | Fewest digits | Where |
|---|---|---|---|---|---|
| Misra1a | lower | start 1 | yes, 11 iterations | 6.3 | b1 standard error |
| Misra1a | lower | start 2 | yes, 3 iterations | 7.4 | b1 standard error |
| Chwirut2 | lower | start 1 | yes, 4 iterations | 4.9 | b1 estimate |
| Chwirut2 | lower | start 2 | yes, 5 iterations | 5.9 | b1 estimate |
| Chwirut1 | lower | start 1 | yes, 5 iterations | 5.9 | b1 estimate |
| Chwirut1 | lower | start 2 | yes, 5 iterations | 5.9 | b1 estimate |
| Lanczos3 | lower | start 1 | yes, 14 iterations | 4.7 | b6 standard error |
| Lanczos3 | lower | start 2 | yes, 9 iterations | 4.4 | b3 standard error |
| Gauss1 | lower | start 1 | yes, 4 iterations | 6.8 | b2 standard error |
| Gauss1 | lower | start 2 | yes, 4 iterations | 6.6 | b2 standard error |
| Gauss2 | lower | start 1 | yes, 4 iterations | 6.2 | b7 standard error |
| Gauss2 | lower | start 2 | yes, 4 iterations | 6.3 | b5 estimate |
| DanWood | lower | start 1 | yes, 5 iterations | 8.0 | b1 estimate |
| DanWood | lower | start 2 | yes, 3 iterations | 6.6 | b1 estimate |
| Misra1b | lower | start 1 | yes, 8 iterations | 6.1 | b2 standard error |
| Misra1b | lower | start 2 | yes, 4 iterations | 6.2 | b1 standard error |
| Kirby2 | average | start 1 | yes, 7 iterations | 6.3 | b4 standard error |
| Kirby2 | average | start 2 | yes, 5 iterations | 5.8 | b1 estimate |
| Hahn1 | average | start 1 | yes, 10 iterations | 6.2 | b4 estimate |
| Hahn1 | average | start 2 | yes, 10 iterations | 5.1 | b4 estimate |
| Nelson | average | start 1 | no: Convergence failure: false convergence (8) |  |  |
| Nelson | average | start 2 | yes, 6 iterations | 5.5 | b2 estimate |
| MGH17 | average | start 1 | no: singular gradient matrix at initial parameter estimates |  |  |
| MGH17 | average | start 2 | yes, 6 iterations | 5.3 | b2 standard error |
| Lanczos1 | average | start 1 | yes, 13 iterations | -1.6 | residual sum of squares |
| Lanczos1 | average | start 2 | yes, 7 iterations | 2.0 | residual sum of squares |
| Lanczos2 | average | start 1 | yes, 13 iterations | 4.4 | b6 standard error |
| Lanczos2 | average | start 2 | yes, 14 iterations | 4.0 | b6 standard error |
| Gauss3 | average | start 1 | yes, 5 iterations | 5.9 | b3 standard error |
| Gauss3 | average | start 2 | yes, 5 iterations | 5.9 | b6 standard error |
| Misra1c | average | start 1 | yes, 5 iterations | 6.7 | b2 standard error |
| Misra1c | average | start 2 | yes, 3 iterations | 6.7 | b2 standard error |
| Misra1d | average | start 1 | yes, 7 iterations | 6.4 | b1 standard error |
| Misra1d | average | start 2 | yes, 3 iterations | 6.9 | b2 standard error |
| Roszman1 | average | start 1 | yes, 4 iterations | 5.5 | b2 estimate |
| Roszman1 | average | start 2 | yes, 3 iterations | 5.5 | b2 estimate |
| ENSO | average | start 1 | yes, 27 iterations | 4.1 | b8 estimate |
| ENSO | average | start 2 | yes, 22 iterations | 4.0 | b8 estimate |
| MGH09 | higher | start 1 | no: Convergence failure: false convergence (8) |  |  |
| MGH09 | higher | start 2 | yes, 14 iterations | 4.8 | b2 estimate |
| Thurber | higher | start 1 | yes, 28 iterations | 4.8 | b7 standard error |
| Thurber | higher | start 2 | yes, 22 iterations | 4.8 | b7 standard error |
| BoxBOD | higher | start 1 | no: Missing value or an infinity produced when evaluating the model |  |  |
| BoxBOD | higher | start 2 | yes, 9 iterations | 5.7 | b2 standard error |
| Rat42 | higher | start 1 | yes (port), 9 iterations | 7.1 | b2 standard error |
| Rat42 | higher | start 2 | yes, 5 iterations | 6.8 | b1 standard error |
| MGH10 | higher | start 1 | no: Convergence failure: function evaluation limit reached without convergence (9) |  |  |
| MGH10 | higher | start 2 | yes, 7 iterations | 5.6 | b1 standard error |
| Eckerle4 | higher | start 1 | yes (port), 15 iterations | 7.5 | b2 standard error |
| Eckerle4 | higher | start 2 | yes, 6 iterations | 7.0 | b2 standard error |
| Rat43 | higher | start 1 | yes (port), 10 iterations | 5.6 | b4 estimate |
| Rat43 | higher | start 2 | yes, 7 iterations | 5.7 | b4 estimate |
| Bennett5 | higher | start 1 | yes, 9 iterations | 4.8 | b1 standard error |
| Bennett5 | higher | start 2 | yes, 10 iterations | 5.2 | b1 standard error |
| Misra1d, hyperbola of the app | average | the app | yes | 7.7 | Kd standard error |

### Every nonlinear value

| Dataset | Start | Quantity | Certified | OctavaPlot (R) | Digits |
|---|---|---|---|---|---|
| Misra1a | start 1 | b1 estimate | 238.94212918 | 238.942092385534 | 6.8 |
| Misra1a | start 1 | b1 standard error | 2.7070075241 | 2.70700600324685 | 6.3 |
| Misra1a | start 1 | b2 estimate | 0.00055015643181 | 0.000550156528380346 | 6.8 |
| Misra1a | start 1 | b2 standard error | 0.0000072668688436 | 0.00000726686734077025 | 6.7 |
| Misra1a | start 1 | residual sum of squares | 0.12455138894 | 0.124551388946662 | 10.3 |
| Misra1a | start 1 | residual standard deviation | 0.1018787633 | 0.101878763303359 | 10.5 |
| Misra1a | start 1 | residual df | 12 | 12 | 15.0 |
| Misra1a | start 2 | b1 estimate | 238.94212918 | 238.942133918879 | 7.7 |
| Misra1a | start 2 | b1 standard error | 2.7070075241 | 2.70700764441554 | 7.4 |
| Misra1a | start 2 | b2 estimate | 0.00055015643181 | 0.000550156419124657 | 7.6 |
| Misra1a | start 2 | b2 standard error | 0.0000072668688436 | 0.00000726686888059527 | 8.3 |
| Misra1a | start 2 | residual sum of squares | 0.12455138894 | 0.124551388944441 | 10.4 |
| Misra1a | start 2 | residual standard deviation | 0.1018787633 | 0.101878763302451 | 10.6 |
| Misra1a | start 2 | residual df | 12 | 12 | 15.0 |
| Chwirut2 | start 1 | b1 estimate | 0.16657666537 | 0.166574404154969 | 4.9 |
| Chwirut2 | start 1 | b1 standard error | 0.03830328681 | 0.0383030884051751 | 5.3 |
| Chwirut2 | start 1 | b2 estimate | 0.0051653291286 | 0.00516529427123147 | 5.2 |
| Chwirut2 | start 1 | b2 standard error | 0.00066621605126 | 0.000666217342743915 | 5.7 |
| Chwirut2 | start 1 | b3 estimate | 0.012150007096 | 0.0121500941060925 | 5.1 |
| Chwirut2 | start 1 | b3 standard error | 0.0015304234767 | 0.00153042421851451 | 6.3 |
| Chwirut2 | start 1 | residual sum of squares | 513.04802941 | 513.048029440594 | 10.2 |
| Chwirut2 | start 1 | residual standard deviation | 3.171713304 | 3.17171330405964 | 10.7 |
| Chwirut2 | start 1 | residual df | 51 | 51 | 15.0 |
| Chwirut2 | start 2 | b1 estimate | 0.16657666537 | 0.166576452597555 | 5.9 |
| Chwirut2 | start 2 | b1 standard error | 0.03830328681 | 0.0383032676600617 | 6.3 |
| Chwirut2 | start 2 | b2 estimate | 0.0051653291286 | 0.0051653262063538 | 6.2 |
| Chwirut2 | start 2 | b2 standard error | 0.00066621605126 | 0.000666216143687144 | 6.9 |
| Chwirut2 | start 2 | b3 estimate | 0.012150007096 | 0.0121500148011021 | 6.2 |
| Chwirut2 | start 2 | b3 standard error | 0.0015304234767 | 0.00153042352646083 | 7.5 |
| Chwirut2 | start 2 | residual sum of squares | 513.04802941 | 513.048029407165 | 11.3 |
| Chwirut2 | start 2 | residual standard deviation | 3.171713304 | 3.17171330395631 | 10.9 |
| Chwirut2 | start 2 | residual df | 51 | 51 | 15.0 |
| Chwirut1 | start 1 | b1 estimate | 0.1902781837 | 0.190277962886426 | 5.9 |
| Chwirut1 | start 1 | b1 standard error | 0.021938557035 | 0.0219385459055633 | 6.3 |
| Chwirut1 | start 1 | b2 estimate | 0.0061314004477 | 0.00613139836035054 | 6.5 |
| Chwirut1 | start 1 | b2 standard error | 0.00034500025051 | 0.00034500030900563 | 6.8 |
| Chwirut1 | start 1 | b3 estimate | 0.010530908399 | 0.0105309149175092 | 6.2 |
| Chwirut1 | start 1 | b3 standard error | 0.00079281847748 | 0.000792818486986909 | 7.9 |
| Chwirut1 | start 1 | residual sum of squares | 2384.4771393 | 2384.47713931066 | 11.3 |
| Chwirut1 | start 1 | residual standard deviation | 3.361672132 | 3.36167213196042 | 10.9 |
| Chwirut1 | start 1 | residual df | 211 | 211 | 15.0 |
| Chwirut1 | start 2 | b1 estimate | 0.1902781837 | 0.190277915774893 | 5.9 |
| Chwirut1 | start 2 | b1 standard error | 0.021938557035 | 0.0219385427716376 | 6.2 |
| Chwirut1 | start 2 | b2 estimate | 0.0061314004477 | 0.00613139692898203 | 6.2 |
| Chwirut1 | start 2 | b2 standard error | 0.00034500025051 | 0.000345000316720827 | 6.7 |
| Chwirut1 | start 2 | b3 estimate | 0.010530908399 | 0.0105309175828962 | 6.1 |
| Chwirut1 | start 2 | b3 standard error | 0.00079281847748 | 0.000792818479524687 | 8.6 |
| Chwirut1 | start 2 | residual sum of squares | 2384.4771393 | 2384.47713931099 | 11.3 |
| Chwirut1 | start 2 | residual standard deviation | 3.361672132 | 3.36167213196066 | 10.9 |
| Chwirut1 | start 2 | residual df | 211 | 211 | 15.0 |
| Lanczos3 | start 1 | b1 estimate | 0.086816414977 | 0.0868169226387959 | 5.2 |
| Lanczos3 | start 1 | b1 standard error | 0.017197908859 | 0.0171977993673747 | 5.2 |
| Lanczos3 | start 1 | b2 estimate | 0.95498101505 | 0.954983865704218 | 5.5 |
| Lanczos3 | start 1 | b2 standard error | 0.097041624475 | 0.0970405863168271 | 5.0 |
| Lanczos3 | start 1 | b3 estimate | 0.84400777463 | 0.844009006802928 | 5.8 |
| Lanczos3 | start 1 | b3 standard error | 0.041488663282 | 0.0414879173670872 | 4.7 |
| Lanczos3 | start 1 | b4 estimate | 2.9515951832 | 2.95159838917166 | 6.0 |
| Lanczos3 | start 1 | b4 standard error | 0.10766312506 | 0.107661772162282 | 4.9 |
| Lanczos3 | start 1 | b5 estimate | 1.5825685901 | 1.58256685054671 | 6.0 |
| Lanczos3 | start 1 | b5 standard error | 0.058371576281 | 0.0583707143861816 | 4.8 |
| Lanczos3 | start 1 | b6 estimate | 4.9863565084 | 4.98635753243434 | 6.7 |
| Lanczos3 | start 1 | b6 standard error | 0.034436403035 | 0.0344357123104561 | 4.7 |
| Lanczos3 | start 1 | residual sum of squares | 1.6117193594e-8 | 1.61171935943443e-8 | 10.7 |
| Lanczos3 | start 1 | residual standard deviation | 0.000029923229172 | 0.000029923229172839 | 10.6 |
| Lanczos3 | start 1 | residual df | 18 | 18 | 15.0 |
| Lanczos3 | start 2 | b1 estimate | 0.086816414977 | 0.0868157970416463 | 5.1 |
| Lanczos3 | start 2 | b1 standard error | 0.017197908859 | 0.0171974534760486 | 4.6 |
| Lanczos3 | start 2 | b2 estimate | 0.95498101505 | 0.954977529373394 | 5.4 |
| Lanczos3 | start 2 | b2 standard error | 0.097041624475 | 0.0970398706369679 | 4.7 |
| Lanczos3 | start 2 | b3 estimate | 0.84400777463 | 0.844006323577101 | 5.8 |
| Lanczos3 | start 2 | b3 standard error | 0.041488663282 | 0.0414870058931767 | 4.4 |
| Lanczos3 | start 2 | b4 estimate | 2.9515951832 | 2.95159133409925 | 5.9 |
| Lanczos3 | start 2 | b4 standard error | 0.10766312506 | 0.107659868027369 | 4.5 |
| Lanczos3 | start 2 | b5 estimate | 1.5825685901 | 1.58257065889372 | 5.9 |
| Lanczos3 | start 2 | b5 standard error | 0.058371576281 | 0.0583694515532529 | 4.4 |
| Lanczos3 | start 2 | b6 estimate | 4.9863565084 | 4.98635529884172 | 6.6 |
| Lanczos3 | start 2 | b6 standard error | 0.034436403035 | 0.034435092549103 | 4.4 |
| Lanczos3 | start 2 | residual sum of squares | 1.6117193594e-8 | 1.61171935946813e-8 | 10.4 |
| Lanczos3 | start 2 | residual standard deviation | 0.000029923229172 | 0.0000299232291731517 | 10.4 |
| Lanczos3 | start 2 | residual df | 18 | 18 | 15.0 |
| Gauss1 | start 1 | b1 estimate | 98.778210871 | 98.7782084572738 | 7.6 |
| Gauss1 | start 1 | b1 standard error | 0.5752731273 | 0.575273104512989 | 7.4 |
| Gauss1 | start 1 | b2 estimate | 0.010497276517 | 0.010497275267546 | 6.9 |
| Gauss1 | start 1 | b2 standard error | 0.00011406289017 | 0.000114062870862432 | 6.8 |
| Gauss1 | start 1 | b3 estimate | 100.48990633 | 100.489904261093 | 7.7 |
| Gauss1 | start 1 | b3 standard error | 0.58831775752 | 0.588317749699667 | 7.9 |
| Gauss1 | start 1 | b4 estimate | 67.481111276 | 67.4811115090792 | 8.5 |
| Gauss1 | start 1 | b4 standard error | 0.10460593412 | 0.104605933588567 | 8.3 |
| Gauss1 | start 1 | b5 estimate | 23.12977336 | 23.129772501798 | 7.4 |
| Gauss1 | start 1 | b5 standard error | 0.17439951146 | 0.174399508033123 | 7.7 |
| Gauss1 | start 1 | b6 estimate | 71.994503004 | 71.994500444738 | 7.4 |
| Gauss1 | start 1 | b6 standard error | 0.62622793913 | 0.626227951143088 | 7.7 |
| Gauss1 | start 1 | b7 estimate | 178.99805021 | 178.998050644075 | 8.6 |
| Gauss1 | start 1 | b7 standard error | 0.12436988217 | 0.124369883458422 | 8.0 |
| Gauss1 | start 1 | b8 estimate | 18.389389025 | 18.3893881682697 | 7.3 |
| Gauss1 | start 1 | b8 standard error | 0.20134312832 | 0.201343131367238 | 7.8 |
| Gauss1 | start 1 | residual sum of squares | 1315.8222432 | 1315.82224320423 | 11.5 |
| Gauss1 | start 1 | residual standard deviation | 2.331798018 | 2.33179801799206 | 11.5 |
| Gauss1 | start 1 | residual df | 242 | 242 | 15.0 |
| Gauss1 | start 2 | b1 estimate | 98.778210871 | 98.7782097721842 | 8.0 |
| Gauss1 | start 2 | b1 standard error | 0.5752731273 | 0.575273090797157 | 7.2 |
| Gauss1 | start 2 | b2 estimate | 0.010497276517 | 0.0104972749462527 | 6.8 |
| Gauss1 | start 2 | b2 standard error | 0.00011406289017 | 0.00011406286018375 | 6.6 |
| Gauss1 | start 2 | b3 estimate | 100.48990633 | 100.489905117509 | 7.9 |
| Gauss1 | start 2 | b3 standard error | 0.58831775752 | 0.588317755878426 | 8.6 |
| Gauss1 | start 2 | b4 estimate | 67.481111276 | 67.4811113387942 | 9.0 |
| Gauss1 | start 2 | b4 standard error | 0.10460593412 | 0.104605928254736 | 7.3 |
| Gauss1 | start 2 | b5 estimate | 23.12977336 | 23.1297710101925 | 7.0 |
| Gauss1 | start 2 | b5 standard error | 0.17439951146 | 0.174399494392403 | 7.0 |
| Gauss1 | start 2 | b6 estimate | 71.994503004 | 71.9945005540833 | 7.5 |
| Gauss1 | start 2 | b6 standard error | 0.62622793913 | 0.62622796270982 | 7.4 |
| Gauss1 | start 2 | b7 estimate | 178.99805021 | 178.99805063503 | 8.6 |
| Gauss1 | start 2 | b7 standard error | 0.12436988217 | 0.1243698803812 | 7.8 |
| Gauss1 | start 2 | b8 estimate | 18.389389025 | 18.3893873362793 | 7.0 |
| Gauss1 | start 2 | b8 standard error | 0.20134312832 | 0.201343121386511 | 7.5 |
| Gauss1 | start 2 | residual sum of squares | 1315.8222432 | 1315.82224320502 | 11.4 |
| Gauss1 | start 2 | residual standard deviation | 2.331798018 | 2.33179801799276 | 11.5 |
| Gauss1 | start 2 | residual df | 242 | 242 | 15.0 |
| Gauss2 | start 1 | b1 estimate | 99.018328406 | 99.018332076667 | 7.4 |
| Gauss2 | start 1 | b1 standard error | 0.53748766879 | 0.537487725345869 | 7.0 |
| Gauss2 | start 1 | b2 estimate | 0.010994945399 | 0.010994946798741 | 6.9 |
| Gauss2 | start 1 | b2 standard error | 0.00013335306766 | 0.000133353102385601 | 6.6 |
| Gauss2 | start 1 | b3 estimate | 101.88022528 | 101.88022789985 | 7.6 |
| Gauss2 | start 1 | b3 standard error | 0.59217315772 | 0.592173159026585 | 8.7 |
| Gauss2 | start 1 | b4 estimate | 107.03095519 | 107.030953277822 | 7.7 |
| Gauss2 | start 1 | b4 standard error | 0.15006798316 | 0.150068025831458 | 6.5 |
| Gauss2 | start 1 | b5 estimate | 23.578584029 | 23.5785824260765 | 7.2 |
| Gauss2 | start 1 | b5 standard error | 0.22695595067 | 0.226955966572106 | 7.2 |
| Gauss2 | start 1 | b6 estimate | 72.045589471 | 72.0455853828935 | 7.2 |
| Gauss2 | start 1 | b6 standard error | 0.61721965884 | 0.617219576306029 | 6.9 |
| Gauss2 | start 1 | b7 estimate | 153.27010194 | 153.270101705954 | 8.8 |
| Gauss2 | start 1 | b7 standard error | 0.19466674341 | 0.194666853468579 | 6.2 |
| Gauss2 | start 1 | b8 estimate | 19.525972636 | 19.5259796331801 | 6.4 |
| Gauss2 | start 1 | b8 standard error | 0.26416549393 | 0.264165642813338 | 6.2 |
| Gauss2 | start 1 | residual sum of squares | 1247.5282092 | 1247.52820923563 | 10.5 |
| Gauss2 | start 1 | residual standard deviation | 2.2704790782 | 2.27047907825096 | 10.6 |
| Gauss2 | start 1 | residual df | 242 | 242 | 15.0 |
| Gauss2 | start 2 | b1 estimate | 99.018328406 | 99.0183287823529 | 8.4 |
| Gauss2 | start 2 | b1 standard error | 0.53748766879 | 0.537487707680842 | 7.1 |
| Gauss2 | start 2 | b2 estimate | 0.010994945399 | 0.010994946791923 | 6.9 |
| Gauss2 | start 2 | b2 standard error | 0.00013335306766 | 0.000133353102924846 | 6.6 |
| Gauss2 | start 2 | b3 estimate | 101.88022528 | 101.880219643094 | 7.3 |
| Gauss2 | start 2 | b3 standard error | 0.59217315772 | 0.592173100835482 | 7.0 |
| Gauss2 | start 2 | b4 estimate | 107.03095519 | 107.030959441425 | 7.4 |
| Gauss2 | start 2 | b4 standard error | 0.15006798316 | 0.150068001022703 | 6.9 |
| Gauss2 | start 2 | b5 estimate | 23.578584029 | 23.5785945709009 | 6.3 |
| Gauss2 | start 2 | b5 standard error | 0.22695595067 | 0.226956026653032 | 6.5 |
| Gauss2 | start 2 | b6 estimate | 72.045589471 | 72.0455876182396 | 7.6 |
| Gauss2 | start 2 | b6 standard error | 0.61721965884 | 0.617219754301385 | 6.8 |
| Gauss2 | start 2 | b7 estimate | 153.27010194 | 153.270109732255 | 7.3 |
| Gauss2 | start 2 | b7 standard error | 0.19466674341 | 0.194666686184228 | 6.5 |
| Gauss2 | start 2 | b8 estimate | 19.525972636 | 19.5259657953784 | 6.5 |
| Gauss2 | start 2 | b8 standard error | 0.26416549393 | 0.264165392468419 | 6.4 |
| Gauss2 | start 2 | residual sum of squares | 1247.5282092 | 1247.52820924258 | 10.5 |
| Gauss2 | start 2 | residual standard deviation | 2.2704790782 | 2.27047907825728 | 10.6 |
| Gauss2 | start 2 | residual df | 242 | 242 | 15.0 |
| DanWood | start 1 | b1 estimate | 0.76886226176 | 0.76886225426206 | 8.0 |
| DanWood | start 1 | b1 standard error | 0.01828197386 | 0.0182819738205285 | 8.7 |
| DanWood | start 1 | b2 estimate | 3.8604055871 | 3.86040560854179 | 8.3 |
| DanWood | start 1 | b2 standard error | 0.051726610913 | 0.0517266109192111 | 9.9 |
| DanWood | start 1 | residual sum of squares | 0.0043173084083 | 0.00431730840829131 | 11.7 |
| DanWood | start 1 | residual standard deviation | 0.032853114039 | 0.0328531140392022 | 11.2 |
| DanWood | start 1 | residual df | 4 | 4 | 15.0 |
| DanWood | start 2 | b1 estimate | 0.76886226176 | 0.768862457499598 | 6.6 |
| DanWood | start 2 | b1 standard error | 0.01828197386 | 0.0182819775693832 | 6.7 |
| DanWood | start 2 | b2 estimate | 3.8604055871 | 3.86040502748761 | 6.8 |
| DanWood | start 2 | b2 standard error | 0.051726610913 | 0.0517266080186903 | 7.3 |
| DanWood | start 2 | residual sum of squares | 0.0043173084083 | 0.00431730840841837 | 10.6 |
| DanWood | start 2 | residual standard deviation | 0.032853114039 | 0.0328531140396857 | 10.7 |
| DanWood | start 2 | residual df | 4 | 4 | 15.0 |
| Misra1b | start 1 | b1 estimate | 337.99746163 | 337.997408519964 | 6.8 |
| Misra1b | start 1 | b1 standard error | 3.1643950207 | 3.16439644662342 | 6.3 |
| Misra1b | start 1 | b2 estimate | 0.00039039091287 | 0.000390390982421721 | 6.7 |
| Misra1b | start 1 | b2 standard error | 0.0000042547321834 | 0.00000425473570923846 | 6.1 |
| Misra1b | start 1 | residual sum of squares | 0.075464681533 | 0.0754646815356447 | 10.5 |
| Misra1b | start 1 | residual standard deviation | 0.079301471998 | 0.0793014719996024 | 10.7 |
| Misra1b | start 1 | residual df | 12 | 12 | 15.0 |
| Misra1b | start 2 | b1 estimate | 337.99746163 | 337.997392771321 | 6.7 |
| Misra1b | start 2 | b1 standard error | 3.1643950207 | 3.16439323335718 | 6.2 |
| Misra1b | start 2 | b2 estimate | 0.00039039091287 | 0.000390391002846461 | 6.6 |
| Misra1b | start 2 | b2 standard error | 0.0000042547321834 | 0.00000425473170977275 | 7.0 |
| Misra1b | start 2 | residual sum of squares | 0.075464681533 | 0.0754646815373888 | 10.2 |
| Misra1b | start 2 | residual standard deviation | 0.079301471998 | 0.0793014720005188 | 10.5 |
| Misra1b | start 2 | residual df | 12 | 12 | 15.0 |
| Kirby2 | start 1 | b1 estimate | 1.6745063063 | 1.67450573163547 | 6.5 |
| Kirby2 | start 1 | b1 standard error | 0.087989634338 | 0.0879896181952782 | 6.7 |
| Kirby2 | start 1 | b2 estimate | -0.13927397867 | -0.139273944376738 | 6.6 |
| Kirby2 | start 1 | b2 standard error | 0.0041182041386 | 0.00411820278522675 | 6.5 |
| Kirby2 | start 1 | b3 estimate | 0.0025961181191 | 0.00259611775308677 | 6.9 |
| Kirby2 | start 1 | b3 standard error | 0.000041856520458 | 0.0000418565026740078 | 6.4 |
| Kirby2 | start 1 | b4 estimate | -0.001724181187 | -0.00172418166886544 | 6.6 |
| Kirby2 | start 1 | b4 standard error | 0.000058931897355 | 0.000058931865135624 | 6.3 |
| Kirby2 | start 1 | b5 estimate | 0.000021664802578 | 0.0000216648009103896 | 7.1 |
| Kirby2 | start 1 | b5 standard error | 2.0129761919e-7 | 2.01297572311868e-7 | 6.6 |
| Kirby2 | start 1 | residual sum of squares | 3.9050739624 | 3.90507396239315 | 11.8 |
| Kirby2 | start 1 | residual standard deviation | 0.16354535131 | 0.163545351307213 | 10.8 |
| Kirby2 | start 1 | residual df | 146 | 146 | 15.0 |
| Kirby2 | start 2 | b1 estimate | 1.6745063063 | 1.6745090146018 | 5.8 |
| Kirby2 | start 2 | b1 standard error | 0.087989634338 | 0.0879896615787399 | 6.5 |
| Kirby2 | start 2 | b2 estimate | -0.13927397867 | -0.139274134717683 | 6.0 |
| Kirby2 | start 2 | b2 standard error | 0.0041182041386 | 0.00411820641436603 | 6.3 |
| Kirby2 | start 2 | b3 estimate | 0.0025961181191 | 0.00259611977149381 | 6.2 |
| Kirby2 | start 2 | b3 standard error | 0.000041856520458 | 0.0000418565499935735 | 6.2 |
| Kirby2 | start 2 | b4 estimate | -0.001724181187 | -0.00172417902188371 | 5.9 |
| Kirby2 | start 2 | b4 standard error | 0.000058931897355 | 0.0000589319499220099 | 6.0 |
| Kirby2 | start 2 | b5 estimate | 0.000021664802578 | 0.0000216648101033308 | 6.5 |
| Kirby2 | start 2 | b5 standard error | 2.0129761919e-7 | 2.01297732334179e-7 | 6.3 |
| Kirby2 | start 2 | residual sum of squares | 3.9050739624 | 3.90507396243639 | 11.0 |
| Kirby2 | start 2 | residual standard deviation | 0.16354535131 | 0.163545351308118 | 10.9 |
| Kirby2 | start 2 | residual df | 146 | 146 | 15.0 |
| Hahn1 | start 1 | b1 estimate | 1.0776351733 | 1.07763566046043 | 6.3 |
| Hahn1 | start 1 | b1 standard error | 0.17070154742 | 0.170701553583458 | 7.4 |
| Hahn1 | start 1 | b2 estimate | -0.12269296921 | -0.122693005377937 | 6.5 |
| Hahn1 | start 1 | b2 standard error | 0.012000289189 | 0.0120002896938708 | 7.4 |
| Hahn1 | start 1 | b3 estimate | 0.004086375061 | 0.00408637574893522 | 6.8 |
| Hahn1 | start 1 | b3 standard error | 0.00022508314937 | 0.000225083158569292 | 7.4 |
| Hahn1 | start 1 | b4 estimate | -0.0000014262662514 | -0.00000142626724681846 | 6.2 |
| Hahn1 | start 1 | b4 standard error | 2.7578037666e-7 | 2.75780382923973e-7 | 7.6 |
| Hahn1 | start 1 | b5 estimate | -0.0057609940901 | -0.00576099401135257 | 7.9 |
| Hahn1 | start 1 | b5 standard error | 0.00024712888219 | 0.000247128862701965 | 7.1 |
| Hahn1 | start 1 | b6 estimate | 0.00024053735503 | 0.000240537385217705 | 6.9 |
| Hahn1 | start 1 | b6 standard error | 0.000010449373768 | 0.0000104493744083635 | 7.2 |
| Hahn1 | start 1 | b7 estimate | -1.2314450199e-7 | -1.2314454931974e-7 | 6.4 |
| Hahn1 | start 1 | b7 standard error | 1.3027335327e-8 | 1.30273360216442e-8 | 7.3 |
| Hahn1 | start 1 | residual sum of squares | 1.5324382854 | 1.53243828536073 | 10.6 |
| Hahn1 | start 1 | residual standard deviation | 0.081803852243 | 0.0818038522427269 | 11.5 |
| Hahn1 | start 1 | residual df | 229 | 229 | 15.0 |
| Hahn1 | start 2 | b1 estimate | 1.0776351733 | 1.0776409245544 | 5.3 |
| Hahn1 | start 2 | b1 standard error | 0.17070154742 | 0.170701709461056 | 6.0 |
| Hahn1 | start 2 | b2 estimate | -0.12269296921 | -0.122693396047317 | 5.5 |
| Hahn1 | start 2 | b2 standard error | 0.012000289189 | 0.0120003039768473 | 5.9 |
| Hahn1 | start 2 | b3 estimate | 0.004086375061 | 0.00408638326419038 | 5.7 |
| Hahn1 | start 2 | b3 standard error | 0.00022508314937 | 0.000225083474241298 | 5.8 |
| Hahn1 | start 2 | b4 estimate | -0.0000014262662514 | -0.00000142627728838305 | 5.1 |
| Hahn1 | start 2 | b4 standard error | 2.7578037666e-7 | 2.75780645351744e-7 | 6.0 |
| Hahn1 | start 2 | b5 estimate | -0.0057609940901 | -0.00576099252878644 | 6.6 |
| Hahn1 | start 2 | b5 standard error | 0.00024712888219 | 0.000247129005467295 | 6.3 |
| Hahn1 | start 2 | b6 estimate | 0.00024053735503 | 0.000240537717652208 | 5.8 |
| Hahn1 | start 2 | b6 standard error | 0.000010449373768 | 0.0000104493885916975 | 5.8 |
| Hahn1 | start 2 | b7 estimate | -1.2314450199e-7 | -1.23145028889261e-7 | 5.4 |
| Hahn1 | start 2 | b7 standard error | 1.3027335327e-8 | 1.30273492422235e-8 | 6.0 |
| Hahn1 | start 2 | residual sum of squares | 1.5324382854 | 1.53243828537186 | 10.7 |
| Hahn1 | start 2 | residual standard deviation | 0.081803852243 | 0.0818038522430242 | 12.5 |
| Hahn1 | start 2 | residual df | 229 | 229 | 15.0 |
| Nelson | start 2 | b1 estimate | 2.5906836021 | 2.59068357517389 | 8.0 |
| Nelson | start 2 | b1 standard error | 0.019149996413 | 0.019149996113472 | 7.8 |
| Nelson | start 2 | b2 estimate | 5.6177717026e-9 | 5.61775215368816e-9 | 5.5 |
| Nelson | start 2 | b2 standard error | 6.112409654e-9 | 6.11239123075718e-9 | 5.5 |
| Nelson | start 2 | b3 estimate | -0.057701013174 | -0.0577010258854215 | 6.7 |
| Nelson | start 2 | b3 standard error | 0.0039572366543 | 0.00395723897776405 | 6.2 |
| Nelson | start 2 | residual sum of squares | 3.7976833176 | 3.79768331764547 | 10.9 |
| Nelson | start 2 | residual standard deviation | 0.1743028013 | 0.174302801300391 | 11.6 |
| Nelson | start 2 | residual df | 125 | 125 | 15.0 |
| MGH17 | start 2 | b1 estimate | 0.37541005211 | 0.375410065149126 | 7.5 |
| MGH17 | start 2 | b1 standard error | 0.0020723153551 | 0.00207231726451764 | 6.0 |
| MGH17 | start 2 | b2 estimate | 1.9358469127 | 1.9358491051535 | 5.9 |
| MGH17 | start 2 | b2 standard error | 0.22031669222 | 0.220317851951172 | 5.3 |
| MGH17 | start 2 | b3 estimate | -1.4646871366 | -1.46468933197801 | 5.8 |
| MGH17 | start 2 | b3 standard error | 0.22175707739 | 0.221758240057321 | 5.3 |
| MGH17 | start 2 | b4 estimate | 0.01286753464 | 0.0128675387466068 | 6.5 |
| MGH17 | start 2 | b4 standard error | 0.00044861358114 | 0.000448614867473823 | 5.5 |
| MGH17 | start 2 | b5 estimate | 0.022122699662 | 0.0221226898995389 | 6.4 |
| MGH17 | start 2 | b5 standard error | 0.00089471996575 | 0.000894721496385707 | 5.8 |
| MGH17 | start 2 | residual sum of squares | 0.000054648946975 | 0.0000546489469753178 | 11.2 |
| MGH17 | start 2 | residual standard deviation | 0.0013970497866 | 0.00139704978660796 | 11.2 |
| MGH17 | start 2 | residual df | 28 | 28 | 15.0 |
| Lanczos1 | start 1 | b1 estimate | 0.095100000027 | 0.0950999999929744 | 9.4 |
| Lanczos1 | start 1 | b1 standard error | 5.3347304234e-11 | 3.57327822511394e-10 | -0.8 |
| Lanczos1 | start 1 | b2 estimate | 1.0000000001 | 1.00000000000662 | 10.0 |
| Lanczos1 | start 1 | b2 standard error | 2.7473038179e-10 | 1.84018628858569e-9 | -0.8 |
| Lanczos1 | start 1 | b3 estimate | 0.86070000013 | 0.860700000003991 | 9.8 |
| Lanczos1 | start 1 | b3 standard error | 1.3576062225e-10 | 9.09336869125297e-10 | -0.8 |
| Lanczos1 | start 1 | b4 estimate | 3.0000000002 | 2.9999999999556 | 10.1 |
| Lanczos1 | start 1 | b4 standard error | 3.3308253069e-10 | 2.2310245088663e-9 | -0.8 |
| Lanczos1 | start 1 | b5 estimate | 1.5575999998 | 1.55760000000299 | 9.9 |
| Lanczos1 | start 1 | b5 standard error | 1.8815731448e-10 | 1.26029625743423e-9 | -0.8 |
| Lanczos1 | start 1 | b6 estimate | 5.0000000001 | 5.00000000001243 | 10.8 |
| Lanczos1 | start 1 | b6 standard error | 1.1057500538e-10 | 7.40641283675269e-10 | -0.8 |
| Lanczos1 | start 1 | residual sum of squares | 1.4307867721e-25 | 6.42032589054565e-24 | -1.6 |
| Lanczos1 | start 1 | residual standard deviation | 8.9156129349e-14 | 5.97230919910365e-13 | -0.8 |
| Lanczos1 | start 1 | residual df | 18 | 18 | 15.0 |
| Lanczos1 | start 2 | b1 estimate | 0.095100000027 | 0.0951000000278462 | 11.1 |
| Lanczos1 | start 2 | b1 standard error | 5.3347304234e-11 | 5.36391250077505e-11 | 2.3 |
| Lanczos1 | start 2 | b2 estimate | 1.0000000001 | 1.00000000012964 | 10.5 |
| Lanczos1 | start 2 | b2 standard error | 2.7473038179e-10 | 2.7623316194049e-10 | 2.3 |
| Lanczos1 | start 2 | b3 estimate | 0.86070000013 | 0.860700000136567 | 11.1 |
| Lanczos1 | start 2 | b3 standard error | 1.3576062225e-10 | 1.36503321324712e-10 | 2.3 |
| Lanczos1 | start 2 | b4 estimate | 3.0000000002 | 3.0000000002383 | 10.9 |
| Lanczos1 | start 2 | b4 standard error | 3.3308253069e-10 | 3.34904695730261e-10 | 2.3 |
| Lanczos1 | start 2 | b5 estimate | 1.5575999998 | 1.55759999983566 | 10.6 |
| Lanczos1 | start 2 | b5 standard error | 1.8815731448e-10 | 1.89186668535197e-10 | 2.3 |
| Lanczos1 | start 2 | b6 estimate | 5.0000000001 | 5.00000000011337 | 11.6 |
| Lanczos1 | start 2 | b6 standard error | 1.1057500538e-10 | 1.11179968364825e-10 | 2.3 |
| Lanczos1 | start 2 | residual sum of squares | 1.4307867721e-25 | 1.44642679667958e-25 | 2.0 |
| Lanczos1 | start 2 | residual standard deviation | 8.9156129349e-14 | 8.9642090705191e-14 | 2.3 |
| Lanczos1 | start 2 | residual df | 18 | 18 | 15.0 |
| Lanczos2 | start 1 | b1 estimate | 0.096251029939 | 0.0962510607204095 | 6.5 |
| Lanczos2 | start 1 | b1 standard error | 0.00066770575477 | 0.00066772319442728 | 4.6 |
| Lanczos2 | start 1 | b2 estimate | 1.0057332849 | 1.00573344144703 | 6.8 |
| Lanczos2 | start 1 | b2 standard error | 0.0033989646176 | 0.00339904733116613 | 4.6 |
| Lanczos2 | start 1 | b3 estimate | 0.86424689056 | 0.864246968350428 | 7.0 |
| Lanczos2 | start 1 | b3 standard error | 0.0017185846685 | 0.00171865290028927 | 4.4 |
| Lanczos2 | start 1 | b4 estimate | 3.0078283915 | 3.00782858326359 | 7.2 |
| Lanczos2 | start 1 | b4 standard error | 0.0041707005856 | 0.0041708329863505 | 4.5 |
| Lanczos2 | start 1 | b5 estimate | 1.5529016879 | 1.55290157930769 | 7.2 |
| Lanczos2 | start 1 | b5 standard error | 0.0023744381417 | 0.00237452434999813 | 4.4 |
| Lanczos2 | start 1 | b6 estimate | 5.00287981 | 5.00287987339065 | 7.9 |
| Lanczos2 | start 1 | b6 standard error | 0.0013958787284 | 0.00139593473341396 | 4.4 |
| Lanczos2 | start 1 | residual sum of squares | 2.2299428125e-11 | 2.22994281282183e-11 | 9.8 |
| Lanczos2 | start 1 | residual standard deviation | 0.0000011130395851 | 0.00000111303958520546 | 10.0 |
| Lanczos2 | start 1 | residual df | 18 | 18 | 15.0 |
| Lanczos2 | start 2 | b1 estimate | 0.096251029939 | 0.0962511065924761 | 6.1 |
| Lanczos2 | start 2 | b1 standard error | 0.00066770575477 | 0.000667642696760545 | 4.0 |
| Lanczos2 | start 2 | b2 estimate | 1.0057332849 | 1.00573367462587 | 6.4 |
| Lanczos2 | start 2 | b2 standard error | 0.0033989646176 | 0.00339864954589264 | 4.0 |
| Lanczos2 | start 2 | b3 estimate | 0.86424689056 | 0.864247084144561 | 6.6 |
| Lanczos2 | start 2 | b3 standard error | 0.0017185846685 | 0.00171839843100147 | 4.0 |
| Lanczos2 | start 2 | b4 estimate | 3.0078283915 | 3.00782886921103 | 6.8 |
| Lanczos2 | start 2 | b4 standard error | 0.0041707005856 | 0.00417027672342541 | 4.0 |
| Lanczos2 | start 2 | b5 estimate | 1.5529016879 | 1.55290141765941 | 6.8 |
| Lanczos2 | start 2 | b5 standard error | 0.0023744381417 | 0.00237418756666488 | 4.0 |
| Lanczos2 | start 2 | b6 estimate | 5.00287981 | 5.00287996770756 | 7.5 |
| Lanczos2 | start 2 | b6 standard error | 0.0013958787284 | 0.00139572687042326 | 4.0 |
| Lanczos2 | start 2 | residual sum of squares | 2.2299428125e-11 | 2.22994281397443e-11 | 9.2 |
| Lanczos2 | start 2 | residual standard deviation | 0.0000011130395851 | 0.00000111303958549311 | 9.5 |
| Lanczos2 | start 2 | residual df | 18 | 18 | 15.0 |
| Gauss3 | start 1 | b1 estimate | 98.94036897 | 98.9403701681964 | 7.9 |
| Gauss3 | start 1 | b1 standard error | 0.53005192833 | 0.530051950657209 | 7.4 |
| Gauss3 | start 1 | b2 estimate | 0.010945879335 | 0.0109458798025754 | 7.4 |
| Gauss3 | start 1 | b2 standard error | 0.00012554058911 | 0.000125540602403383 | 7.0 |
| Gauss3 | start 1 | b3 estimate | 100.69553078 | 100.695518800404 | 6.9 |
| Gauss3 | start 1 | b3 standard error | 0.81256587317 | 0.812566866630923 | 5.9 |
| Gauss3 | start 1 | b4 estimate | 111.63619459 | 111.636188190067 | 7.2 |
| Gauss3 | start 1 | b4 standard error | 0.35317859757 | 0.353178829108144 | 6.2 |
| Gauss3 | start 1 | b5 estimate | 23.300500029 | 23.3004958797898 | 6.7 |
| Gauss3 | start 1 | b5 standard error | 0.36584783023 | 0.365847893449597 | 6.8 |
| Gauss3 | start 1 | b6 estimate | 73.705031418 | 73.7050461214929 | 6.7 |
| Gauss3 | start 1 | b6 standard error | 1.2091239082 | 1.20912394396128 | 7.5 |
| Gauss3 | start 1 | b7 estimate | 147.76164251 | 147.76163539158 | 7.3 |
| Gauss3 | start 1 | b7 standard error | 0.40488183351 | 0.404882184404097 | 6.1 |
| Gauss3 | start 1 | b8 estimate | 19.66822123 | 19.6682282661666 | 6.4 |
| Gauss3 | start 1 | b8 standard error | 0.37806634336 | 0.378066622332347 | 6.1 |
| Gauss3 | start 1 | residual sum of squares | 1244.484636 | 1244.48463601538 | 10.9 |
| Gauss3 | start 1 | residual standard deviation | 2.2677077625 | 2.2677077624622 | 10.8 |
| Gauss3 | start 1 | residual df | 242 | 242 | 15.0 |
| Gauss3 | start 2 | b1 estimate | 98.94036897 | 98.9403670139532 | 7.7 |
| Gauss3 | start 2 | b1 standard error | 0.53005192833 | 0.530051868527383 | 6.9 |
| Gauss3 | start 2 | b2 estimate | 0.010945879335 | 0.0109458774309646 | 6.8 |
| Gauss3 | start 2 | b2 standard error | 0.00012554058911 | 0.000125540543813777 | 6.4 |
| Gauss3 | start 2 | b3 estimate | 100.69553078 | 100.695535772759 | 7.3 |
| Gauss3 | start 2 | b3 standard error | 0.81256587317 | 0.812565676396886 | 6.6 |
| Gauss3 | start 2 | b4 estimate | 111.63619459 | 111.636193010747 | 7.8 |
| Gauss3 | start 2 | b4 standard error | 0.35317859757 | 0.353178297209331 | 6.1 |
| Gauss3 | start 2 | b5 estimate | 23.300500029 | 23.3004914822212 | 6.4 |
| Gauss3 | start 2 | b5 standard error | 0.36584783023 | 0.365847559507257 | 6.1 |
| Gauss3 | start 2 | b6 estimate | 73.705031418 | 73.7050503130977 | 6.6 |
| Gauss3 | start 2 | b6 standard error | 1.2091239082 | 1.20912249816082 | 5.9 |
| Gauss3 | start 2 | b7 estimate | 147.76164251 | 147.761638776425 | 7.6 |
| Gauss3 | start 2 | b7 standard error | 0.40488183351 | 0.404881557961402 | 6.2 |
| Gauss3 | start 2 | b8 estimate | 19.66822123 | 19.6682191271445 | 7.0 |
| Gauss3 | start 2 | b8 standard error | 0.37806634336 | 0.378066232167234 | 6.5 |
| Gauss3 | start 2 | residual sum of squares | 1244.484636 | 1244.48463602064 | 10.8 |
| Gauss3 | start 2 | residual standard deviation | 2.2677077625 | 2.26770776246699 | 10.8 |
| Gauss3 | start 2 | residual df | 242 | 242 | 15.0 |
| Misra1c | start 1 | b1 estimate | 636.42725809 | 636.427260384265 | 8.4 |
| Misra1c | start 1 | b1 standard error | 4.6638326572 | 4.66383364457908 | 6.7 |
| Misra1c | start 1 | b2 estimate | 0.00020813627256 | 0.000208136271675369 | 8.4 |
| Misra1c | start 1 | b2 standard error | 0.0000017728423155 | 0.00000177284269354794 | 6.7 |
| Misra1c | start 1 | residual sum of squares | 0.040966836971 | 0.0409668369706666 | 11.1 |
| Misra1c | start 1 | residual standard deviation | 0.058428615257 | 0.0584286152573282 | 11.3 |
| Misra1c | start 1 | residual df | 12 | 12 | 15.0 |
| Misra1c | start 2 | b1 estimate | 636.42725809 | 636.42724737096 | 7.8 |
| Misra1c | start 2 | b1 standard error | 4.6638326572 | 4.6638335293278 | 6.7 |
| Misra1c | start 2 | b2 estimate | 0.00020813627256 | 0.000208136276597364 | 7.7 |
| Misra1c | start 2 | b2 standard error | 0.0000017728423155 | 0.00000177284266575394 | 6.7 |
| Misra1c | start 2 | residual sum of squares | 0.040966836971 | 0.0409668369707069 | 11.1 |
| Misra1c | start 2 | residual standard deviation | 0.058428615257 | 0.0584286152573569 | 11.2 |
| Misra1c | start 2 | residual df | 12 | 12 | 15.0 |
| Misra1d | start 1 | b1 estimate | 437.36970754 | 437.369640890896 | 6.8 |
| Misra1d | start 1 | b1 standard error | 3.6489174345 | 3.6489160342369 | 6.4 |
| Misra1d | start 1 | b2 estimate | 0.00030227324449 | 0.000302273296456376 | 6.8 |
| Misra1d | start 1 | b2 standard error | 0.0000029334354479 | 0.00000293343535666119 | 7.5 |
| Misra1d | start 1 | residual sum of squares | 0.056419295283 | 0.0564192952848627 | 10.5 |
| Misra1d | start 1 | residual standard deviation | 0.068568272111 | 0.0685682721118538 | 10.9 |
| Misra1d | start 1 | residual df | 12 | 12 | 15.0 |
| Misra1d | start 2 | b1 estimate | 437.36970754 | 437.369708302882 | 8.8 |
| Misra1d | start 2 | b1 standard error | 3.6489174345 | 3.64891699746818 | 6.9 |
| Misra1d | start 2 | b2 estimate | 0.00030227324449 | 0.000302273243876807 | 8.7 |
| Misra1d | start 2 | b2 standard error | 0.0000029334354479 | 0.00000293343508306393 | 6.9 |
| Misra1d | start 2 | residual sum of squares | 0.056419295283 | 0.0564192952826493 | 11.2 |
| Misra1d | start 2 | residual standard deviation | 0.068568272111 | 0.0685682721105088 | 11.1 |
| Misra1d | start 2 | residual df | 12 | 12 | 15.0 |
| Roszman1 | start 1 | b1 estimate | 0.20196866396 | 0.201968545762097 | 6.2 |
| Roszman1 | start 1 | b1 standard error | 0.019172666023 | 0.0191726716162188 | 6.5 |
| Roszman1 | start 1 | b2 estimate | -0.0000061953516256 | -0.00000619533411031917 | 5.5 |
| Roszman1 | start 1 | b2 standard error | 0.0000032058931691 | 0.00000320589386802918 | 6.7 |
| Roszman1 | start 1 | b3 estimate | 1204.4556708 | 1204.45618003382 | 6.4 |
| Roszman1 | start 1 | b3 standard error | 74.050983057 | 74.0509901899926 | 7.0 |
| Roszman1 | start 1 | b4 estimate | -181.34269537 | -181.342940648372 | 5.9 |
| Roszman1 | start 1 | b4 standard error | 49.573513849 | 49.5735660713185 | 6.0 |
| Roszman1 | start 1 | residual sum of squares | 0.00049484847331 | 0.000494848473310781 | 11.8 |
| Roszman1 | start 1 | residual standard deviation | 0.004854298406 | 0.00485429840603141 | 11.2 |
| Roszman1 | start 1 | residual df | 21 | 21 | 15.0 |
| Roszman1 | start 2 | b1 estimate | 0.20196866396 | 0.201968541743306 | 6.2 |
| Roszman1 | start 2 | b1 standard error | 0.019172666023 | 0.0191726763784539 | 6.3 |
| Roszman1 | start 2 | b2 estimate | -0.0000061953516256 | -0.00000619533336066905 | 5.5 |
| Roszman1 | start 2 | b2 standard error | 0.0000032058931691 | 0.00000320589488266871 | 6.3 |
| Roszman1 | start 2 | b3 estimate | 1204.4556708 | 1204.45618862466 | 6.4 |
| Roszman1 | start 2 | b3 standard error | 74.050983057 | 74.051002484037 | 6.6 |
| Roszman1 | start 2 | b4 estimate | -181.34269537 | -181.342954004951 | 5.8 |
| Roszman1 | start 2 | b4 standard error | 49.573513849 | 49.5735746239931 | 5.9 |
| Roszman1 | start 2 | residual sum of squares | 0.00049484847331 | 0.000494848473310811 | 11.8 |
| Roszman1 | start 2 | residual standard deviation | 0.004854298406 | 0.00485429840603156 | 11.2 |
| Roszman1 | start 2 | residual df | 21 | 21 | 15.0 |
| ENSO | start 1 | b1 estimate | 10.510749193 | 10.5107489568632 | 7.6 |
| ENSO | start 1 | b1 standard error | 0.17488832467 | 0.174888332175146 | 7.4 |
| ENSO | start 1 | b2 estimate | 3.0762128085 | 3.07621310820305 | 7.0 |
| ENSO | start 1 | b2 standard error | 0.24310052139 | 0.243100521107302 | 8.9 |
| ENSO | start 1 | b3 estimate | 0.53280138227 | 0.53280162200794 | 6.3 |
| ENSO | start 1 | b3 standard error | 0.24354686618 | 0.243546859324644 | 7.6 |
| ENSO | start 1 | b4 estimate | 44.3110887 | 44.3110700492389 | 6.4 |
| ENSO | start 1 | b4 standard error | 0.94408025976 | 0.944078668933801 | 5.8 |
| ENSO | start 1 | b5 estimate | -1.6231428586 | -1.62314517514302 | 5.8 |
| ENSO | start 1 | b5 standard error | 0.28078369611 | 0.280782929870265 | 5.6 |
| ENSO | start 1 | b6 estimate | 0.52554493756 | 0.525539953359473 | 5.0 |
| ENSO | start 1 | b6 standard error | 0.48073701119 | 0.480737322449191 | 6.2 |
| ENSO | start 1 | b7 estimate | 26.88761444 | 26.8875941652624 | 6.1 |
| ENSO | start 1 | b7 standard error | 0.4161293913 | 0.416128466864195 | 5.7 |
| ENSO | start 1 | b8 estimate | 0.21232288488 | 0.212304753288335 | 4.1 |
| ENSO | start 1 | b8 standard error | 0.51460022911 | 0.514600479771258 | 6.3 |
| ENSO | start 1 | b9 estimate | 1.4966870418 | 1.49668971905081 | 5.7 |
| ENSO | start 1 | b9 standard error | 0.25434468893 | 0.254343167713416 | 5.2 |
| ENSO | start 1 | residual sum of squares | 788.53978668 | 788.539786705102 | 10.5 |
| ENSO | start 1 | residual standard deviation | 2.2269642403 | 2.22696424032921 | 10.9 |
| ENSO | start 1 | residual df | 159 | 159 | 15.0 |
| ENSO | start 2 | b1 estimate | 10.510749193 | 10.5107489205416 | 7.6 |
| ENSO | start 2 | b1 standard error | 0.17488832467 | 0.174888334402428 | 7.3 |
| ENSO | start 2 | b2 estimate | 3.0762128085 | 3.07621313391377 | 7.0 |
| ENSO | start 2 | b2 standard error | 0.24310052139 | 0.243100523819563 | 8.0 |
| ENSO | start 2 | b3 estimate | 0.53280138227 | 0.532801740926889 | 6.2 |
| ENSO | start 2 | b3 standard error | 0.24354686618 | 0.243546864755678 | 8.2 |
| ENSO | start 2 | b4 estimate | 44.3110887 | 44.3110679825347 | 6.3 |
| ENSO | start 2 | b4 standard error | 0.94408025976 | 0.94407847136559 | 5.7 |
| ENSO | start 2 | b5 estimate | -1.6231428586 | -1.62314546554963 | 5.8 |
| ENSO | start 2 | b5 standard error | 0.28078369611 | 0.280782852110692 | 5.5 |
| ENSO | start 2 | b6 estimate | 0.52554493756 | 0.525539478565741 | 5.0 |
| ENSO | start 2 | b6 standard error | 0.48073701119 | 0.480737352285847 | 6.1 |
| ENSO | start 2 | b7 estimate | 26.88761444 | 26.8875917323041 | 6.1 |
| ENSO | start 2 | b7 standard error | 0.4161293913 | 0.416128270523425 | 5.6 |
| ENSO | start 2 | b8 estimate | 0.21232288488 | 0.212302632339117 | 4.0 |
| ENSO | start 2 | b8 standard error | 0.51460022911 | 0.51460041474055 | 6.4 |
| ENSO | start 2 | b9 estimate | 1.4966870418 | 1.49669004110326 | 5.7 |
| ENSO | start 2 | b9 standard error | 0.25434468893 | 0.254343004296753 | 5.2 |
| ENSO | start 2 | residual sum of squares | 788.53978668 | 788.539786710821 | 10.4 |
| ENSO | start 2 | residual standard deviation | 2.2269642403 | 2.22696424033728 | 10.8 |
| ENSO | start 2 | residual df | 159 | 159 | 15.0 |
| MGH09 | start 2 | b1 estimate | 0.19280693458 | 0.19280707435355 | 6.1 |
| MGH09 | start 2 | b1 standard error | 0.011435312227 | 0.0114352661428923 | 5.4 |
| MGH09 | start 2 | b2 estimate | 0.19128232873 | 0.191279169787727 | 4.8 |
| MGH09 | start 2 | b2 standard error | 0.19633220911 | 0.196329652608421 | 4.9 |
| MGH09 | start 2 | b3 estimate | 0.12305650693 | 0.123055902509292 | 5.3 |
| MGH09 | start 2 | b3 standard error | 0.080842031232 | 0.0808412756033457 | 5.0 |
| MGH09 | start 2 | b4 estimate | 0.13606233068 | 0.136060869308978 | 5.0 |
| MGH09 | start 2 | b4 standard error | 0.090025542308 | 0.0900245709012924 | 5.0 |
| MGH09 | start 2 | residual sum of squares | 0.00030750560385 | 0.000307505603868094 | 10.2 |
| MGH09 | start 2 | residual standard deviation | 0.0066279236551 | 0.00662792365535061 | 10.4 |
| MGH09 | start 2 | residual df | 7 | 7 | 15.0 |
| Thurber | start 1 | b1 estimate | 1288.13968 | 1288.13967603279 | 8.5 |
| Thurber | start 1 | b1 standard error | 4.6647963344 | 4.66479573250254 | 6.9 |
| Thurber | start 1 | b2 estimate | 1491.0792535 | 1491.08009149705 | 6.3 |
| Thurber | start 1 | b2 standard error | 39.571156086 | 39.5705731349922 | 4.8 |
| Thurber | start 1 | b3 estimate | 583.23836877 | 583.23895367466 | 6.0 |
| Thurber | start 1 | b3 standard error | 28.698696102 | 28.6982743731271 | 4.8 |
| Thurber | start 1 | b4 estimate | 75.416644291 | 75.4167586597595 | 5.8 |
| Thurber | start 1 | b4 standard error | 5.567537027 | 5.56745320453857 | 4.8 |
| Thurber | start 1 | b5 estimate | 0.96629502864 | 0.966295593064113 | 6.2 |
| Thurber | start 1 | b5 standard error | 0.031333340687 | 0.0313329446244631 | 4.9 |
| Thurber | start 1 | b6 estimate | 0.39797285797 | 0.397973116338188 | 6.2 |
| Thurber | start 1 | b6 standard error | 0.014984928198 | 0.014984739880436 | 4.9 |
| Thurber | start 1 | b7 estimate | 0.049727297349 | 0.0497274657632999 | 5.5 |
| Thurber | start 1 | b7 standard error | 0.0065842344623 | 0.00658413484626038 | 4.8 |
| Thurber | start 1 | residual sum of squares | 5642.7082397 | 5642.70823988889 | 10.5 |
| Thurber | start 1 | residual standard deviation | 13.714600784 | 13.7146007839442 | 11.4 |
| Thurber | start 1 | residual df | 30 | 30 | 15.0 |
| Thurber | start 2 | b1 estimate | 1288.13968 | 1288.13968520487 | 8.4 |
| Thurber | start 2 | b1 standard error | 4.6647963344 | 4.6647971785818 | 6.7 |
| Thurber | start 2 | b2 estimate | 1491.0792535 | 1491.07827075045 | 6.2 |
| Thurber | start 2 | b2 standard error | 39.571156086 | 39.5718382688535 | 4.8 |
| Thurber | start 2 | b3 estimate | 583.23836877 | 583.237683492166 | 5.9 |
| Thurber | start 2 | b3 standard error | 28.698696102 | 28.699188952437 | 4.8 |
| Thurber | start 2 | b4 estimate | 75.416644291 | 75.4165103225304 | 5.8 |
| Thurber | start 2 | b4 standard error | 5.567537027 | 5.56763509547266 | 4.8 |
| Thurber | start 2 | b5 estimate | 0.96629502864 | 0.966294367803595 | 6.2 |
| Thurber | start 2 | b5 standard error | 0.031333340687 | 0.031333803755931 | 4.8 |
| Thurber | start 2 | b6 estimate | 0.39797285797 | 0.39797255692656 | 6.1 |
| Thurber | start 2 | b6 standard error | 0.014984928198 | 0.0149851521819391 | 4.8 |
| Thurber | start 2 | b7 estimate | 0.049727297349 | 0.0497270989895461 | 5.4 |
| Thurber | start 2 | b7 standard error | 0.0065842344623 | 0.00658435068644884 | 4.8 |
| Thurber | start 2 | residual sum of squares | 5642.7082397 | 5642.70823997701 | 10.3 |
| Thurber | start 2 | residual standard deviation | 13.714600784 | 13.7146007840513 | 11.4 |
| Thurber | start 2 | residual df | 30 | 30 | 15.0 |
| BoxBOD | start 2 | b1 estimate | 213.80940889 | 213.809484450249 | 6.5 |
| BoxBOD | start 2 | b1 standard error | 12.354515176 | 12.3545270820899 | 6.0 |
| BoxBOD | start 2 | b2 estimate | 0.54723748542 | 0.547236609355007 | 5.8 |
| BoxBOD | start 2 | b2 standard error | 0.10455993237 | 0.104559744464861 | 5.7 |
| BoxBOD | start 2 | residual sum of squares | 1168.0088766 | 1168.00887657169 | 10.6 |
| BoxBOD | start 2 | residual standard deviation | 17.088072423 | 17.08807242327 | 10.8 |
| BoxBOD | start 2 | residual df | 4 | 4 | 15.0 |
| Rat42 | start 1 | b1 estimate | 72.462237576 | 72.4622366974049 | 7.9 |
| Rat42 | start 1 | b1 standard error | 1.7340283401 | 1.73402822595585 | 7.2 |
| Rat42 | start 1 | b2 estimate | 2.6180768402 | 2.61807686079555 | 8.1 |
| Rat42 | start 1 | b2 standard error | 0.088295217536 | 0.0882952237902021 | 7.1 |
| Rat42 | start 1 | b3 estimate | 0.067359200066 | 0.0673592016930791 | 7.6 |
| Rat42 | start 1 | b3 standard error | 0.0034465663377 | 0.00344656652572814 | 7.3 |
| Rat42 | start 1 | residual sum of squares | 8.0565229338 | 8.05652293381171 | 11.8 |
| Rat42 | start 1 | residual standard deviation | 1.1587725499 | 1.15877254985694 | 10.4 |
| Rat42 | start 1 | residual df | 6 | 6 | 15.0 |
| Rat42 | start 2 | b1 estimate | 72.462237576 | 72.4622401613396 | 7.4 |
| Rat42 | start 2 | b1 standard error | 1.7340283401 | 1.73402859577429 | 6.8 |
| Rat42 | start 2 | b2 estimate | 2.6180768402 | 2.61807676727988 | 7.6 |
| Rat42 | start 2 | b2 standard error | 0.088295217536 | 0.0882952136570478 | 7.4 |
| Rat42 | start 2 | b3 estimate | 0.067359200066 | 0.0673591950371037 | 7.1 |
| Rat42 | start 2 | b3 standard error | 0.0034465663377 | 0.00344656617184618 | 7.3 |
| Rat42 | start 2 | residual sum of squares | 8.0565229338 | 8.05652293381493 | 11.7 |
| Rat42 | start 2 | residual standard deviation | 1.1587725499 | 1.15877254985717 | 10.4 |
| Rat42 | start 2 | residual df | 6 | 6 | 15.0 |
| MGH10 | start 2 | b1 estimate | 0.005609636471 | 0.00560963525217573 | 6.7 |
| MGH10 | start 2 | b1 standard error | 0.00015687892471 | 0.000156878500731763 | 5.6 |
| MGH10 | start 2 | b2 estimate | 6181.3463463 | 6181.34652740239 | 7.5 |
| MGH10 | start 2 | b2 standard error | 23.309021107 | 23.3089636793065 | 5.6 |
| MGH10 | start 2 | b3 estimate | 345.22363462 | 345.223640720027 | 7.8 |
| MGH10 | start 2 | b3 standard error | 0.78486103508 | 0.78485935771319 | 5.7 |
| MGH10 | start 2 | residual sum of squares | 87.945855171 | 87.9458551712369 | 11.6 |
| MGH10 | start 2 | residual standard deviation | 2.6009740065 | 2.6009740064835 | 11.2 |
| MGH10 | start 2 | residual df | 13 | 13 | 15.0 |
| Eckerle4 | start 1 | b1 estimate | 1.5543827178 | 1.5543827263065 | 8.3 |
| Eckerle4 | start 1 | b1 standard error | 0.015408051163 | 0.0154080511119616 | 8.5 |
| Eckerle4 | start 1 | b2 estimate | 4.0888321754 | 4.08883222126269 | 8.0 |
| Eckerle4 | start 1 | b2 standard error | 0.046803020753 | 0.046803022375361 | 7.5 |
| Eckerle4 | start 1 | b3 estimate | 451.54121844 | 451.541218462403 | 10.3 |
| Eckerle4 | start 1 | b3 standard error | 0.046800518816 | 0.0468005194127284 | 7.9 |
| Eckerle4 | start 1 | residual sum of squares | 0.0014635887487 | 0.00146358874872753 | 10.7 |
| Eckerle4 | start 1 | residual standard deviation | 0.0067629245447 | 0.00676292454473176 | 11.3 |
| Eckerle4 | start 1 | residual df | 32 | 32 | 15.0 |
| Eckerle4 | start 2 | b1 estimate | 1.5543827178 | 1.55438277164764 | 7.5 |
| Eckerle4 | start 2 | b1 standard error | 0.015408051163 | 0.0154080516885857 | 7.5 |
| Eckerle4 | start 2 | b2 estimate | 4.0888321754 | 4.08883245912979 | 7.2 |
| Eckerle4 | start 2 | b2 standard error | 0.046803020753 | 0.0468030252581206 | 7.0 |
| Eckerle4 | start 2 | b3 estimate | 451.54121844 | 451.541218168025 | 9.2 |
| Eckerle4 | start 2 | b3 standard error | 0.046800518816 | 0.0468005221027942 | 7.2 |
| Eckerle4 | start 2 | residual sum of squares | 0.0014635887487 | 0.00146358874873048 | 10.7 |
| Eckerle4 | start 2 | residual standard deviation | 0.0067629245447 | 0.00676292454473857 | 11.2 |
| Eckerle4 | start 2 | residual df | 32 | 32 | 15.0 |
| Rat43 | start 1 | b1 estimate | 699.6415127 | 699.641445985811 | 7.0 |
| Rat43 | start 1 | b1 standard error | 16.302297817 | 16.3022823689632 | 6.0 |
| Rat43 | start 1 | b2 estimate | 5.2771253025 | 5.27713614708238 | 5.7 |
| Rat43 | start 1 | b2 standard error | 2.0828735829 | 2.08287645166384 | 5.9 |
| Rat43 | start 1 | b3 estimate | 0.75962938329 | 0.759630466682276 | 5.8 |
| Rat43 | start 1 | b3 standard error | 0.19566123451 | 0.195661655111733 | 5.7 |
| Rat43 | start 1 | b4 estimate | 1.2792483859 | 1.27925163895778 | 5.6 |
| Rat43 | start 1 | b4 standard error | 0.68761936385 | 0.687620455825224 | 5.8 |
| Rat43 | start 1 | residual sum of squares | 8786.404908 | 8786.40490799439 | 12.2 |
| Rat43 | start 1 | residual standard deviation | 28.262414662 | 28.2624146623204 | 10.9 |
| Rat43 | start 2 | b1 estimate | 699.6415127 | 699.641605519437 | 6.9 |
| Rat43 | start 2 | b1 standard error | 16.302297817 | 16.3023154871005 | 6.0 |
| Rat43 | start 2 | b2 estimate | 5.2771253025 | 5.27711485499995 | 5.7 |
| Rat43 | start 2 | b2 standard error | 2.0828735829 | 2.08287160953554 | 6.0 |
| Rat43 | start 2 | b3 estimate | 0.75962938329 | 0.759628232250851 | 5.8 |
| Rat43 | start 2 | b3 standard error | 0.19566123451 | 0.195660920851758 | 5.8 |
| Rat43 | start 2 | b4 estimate | 1.2792483859 | 1.27924560529496 | 5.7 |
| Rat43 | start 2 | b4 standard error | 0.68761936385 | 0.687618553350044 | 5.9 |
| Rat43 | start 2 | residual sum of squares | 8786.404908 | 8786.40490802188 | 11.6 |
| Rat43 | start 2 | residual standard deviation | 28.262414662 | 28.2624146623646 | 10.9 |
| Bennett5 | start 1 | b1 estimate | -2523.5058043 | -2523.5045301285 | 6.3 |
| Bennett5 | start 1 | b1 standard error | 297.15175411 | 297.147526787601 | 4.8 |
| Bennett5 | start 1 | b2 estimate | 46.736564644 | 46.7365593028456 | 6.9 |
| Bennett5 | start 1 | b2 standard error | 1.2448871856 | 1.24487003075602 | 4.9 |
| Bennett5 | start 1 | b3 estimate | 0.93218483193 | 0.932184918803037 | 7.0 |
| Bennett5 | start 1 | b3 standard error | 0.020272299378 | 0.0202720253284771 | 4.9 |
| Bennett5 | start 1 | residual sum of squares | 0.00052404744073 | 0.000524047440733449 | 11.2 |
| Bennett5 | start 1 | residual standard deviation | 0.0018629312528 | 0.00186293125276791 | 10.8 |
| Bennett5 | start 1 | residual df | 151 | 151 | 15.0 |
| Bennett5 | start 2 | b1 estimate | -2523.5058043 | -2523.51469789177 | 5.5 |
| Bennett5 | start 2 | b1 standard error | 297.15175411 | 297.153481454442 | 5.2 |
| Bennett5 | start 2 | b2 estimate | 46.736564644 | 46.7366019017969 | 6.1 |
| Bennett5 | start 2 | b2 standard error | 1.2448871856 | 1.24488981343897 | 5.7 |
| Bennett5 | start 2 | b3 estimate | 0.93218483193 | 0.932184225194815 | 6.2 |
| Bennett5 | start 2 | b3 standard error | 0.020272299378 | 0.0202723167350695 | 6.1 |
| Bennett5 | start 2 | residual sum of squares | 0.00052404744073 | 0.000524047440729829 | 12.5 |
| Bennett5 | start 2 | residual standard deviation | 0.0018629312528 | 0.00186293125276147 | 10.7 |
| Bennett5 | start 2 | residual df | 151 | 151 | 15.0 |
| Misra1d, hyperbola of the app | the app | Bmax estimate (b1) | 437.36970754 | 437.369703371206 | 8.0 |
| Misra1d, hyperbola of the app | the app | Bmax standard error | 3.6489174345 | 3.64891744735105 | 8.5 |
| Misra1d, hyperbola of the app | the app | Kd estimate (1 / b2) | 3308.2650159368723 | 3308.26497920044 | 8.0 |
| Misra1d, hyperbola of the app | the app | Kd standard error | 32.105328690835336 | 32.1053292849892 | 7.7 |
| Misra1d, hyperbola of the app | the app | residual sum of squares | 0.056419295283 | 0.0564192952826521 | 11.2 |
| Misra1d, hyperbola of the app | the app | residual standard deviation | 0.068568272111 | 0.0685682721105105 | 11.1 |
| Misra1d, hyperbola of the app | the app | residual df | 12 | 12 | 15.0 |

## Not covered

- The lag-1 autocorrelation of the univariate sets: the app does not calculate it.
- One-way ANOVA: the sums of squares, the mean squares and the residual standard deviation are not in the reply of the app (F, the degrees of freedom and eta squared, which equals R squared, are compared).
- Multiple regression (Longley): the analysis of variance (sums of squares and mean squares) is not in the reply of the multiple regression (F, its degrees of freedom, R squared and sigma are compared).
- Nonlinear regression: the app fits models of its own (dose-response curves, the hyperbola, exponential decay and growth). Of the NIST models only Misra1d is one of them (the hyperbola); the others are fitted with the fitting function of the server, not through a request of the app.
- MCMC: the app has none.
