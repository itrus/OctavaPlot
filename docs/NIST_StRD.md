# OctavaPlot against the NIST Statistical Reference Datasets

Run on 2026-12-19 by `src/model/inference/strd.test.ts` against the R server of the app (`scripts/plumber2.R`).

- R 4.6.0 (2026-04-24), x86_64-w64-mingw32, LAPACK 3.12.1; packages: stats 4.6.0, rstatix 1.1.0, plumber2 0.2.0, jsonlite 2.0.0.
- Windows 11 x64 (build 26300); 11th Gen Intel(R) Core(TM) i7-1185G7 @ 3.00GHz.
- Data and certified values: the compact StRD file (64 datasets in all), NIST Statistical Reference Datasets, https://www.itl.nist.gov/div898/strd/ . 31 datasets were run.
- Measure: log relative error, LRE = -log10(|x - c| / |c|), at most 15 (all the digits of the certified value). Required: 9 for the easy and average datasets; the hard ones are reported.
- Wampler1: the certified F is infinite (an exact fit); R gave 3.05514320181385e+32, not compared.
- Wampler2: the certified F is infinite (an exact fit); R gave 4.23930265272277e+31, not compared.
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

### Filip, and the polynomial fit

Before the polynomial fit, the powers of x were given to `multiple_lm` as predictors. R's `lm`, with its default tolerance, took x^10 as a combination of the other powers (x runs from -9 to -3, where its powers are nearly collinear) and dropped it, so Filip had no fit; Wampler4 and Wampler5 gave 7.5 and 5.5 digits. Centring and scaling each predictor column of `multiple_lm` does not help (x^10 is still dropped; with a lower tolerance it gives 7.5 digits). Centring and scaling x before the powers are taken does: `lm` with `options.degree` (contract 35) fits Filip to 13.5 digits.

### What the first run found, and the change it led to

The first run (before the change below) gave no result for AtmWtAg (R reported "residual sum of squares is 0 (within rounding error)": the values differ only in the seventh digit) and a wrong eta squared for SmLs09 (0.234 where the certified value is 0.471), with no warning. F, p and eta squared of a one-way ANOVA do not change when the values are shifted and scaled, but the arithmetic does. `multi_group_omnibus` in `scripts/plumber2.R` now runs the ANOVA (classic and Welch) on the values centred on their mean and in units of their SD. The groups' means, the Levene test and the post-tests keep the original units. After the change AtmWtAg agrees to 10.2 digits and SmLs09 to 4.4.

## How to run

```
# in R, from the repository root (the same file the app uses; any free port)
Rscript -e "plumber2::api('scripts/plumber2.R') |> plumber2::api_run(host = '127.0.0.1', port = 51001)"

# then
STRD_R_URL=http://127.0.0.1:51001 STRD_REPORT=report.md npx vitest run src/model/inference/strd.test.ts
```

Without `STRD_R_URL` the test is skipped, so CI needs no R. `STRD_XML` names another compact file; `STRD_REPORT` is where the report is written.

## The data

`src/model/inference/fixtures/NIST_StRD.xml` holds, for each of 64 datasets of the NIST Statistical Reference Datasets (https://www.itl.nist.gov/div898/strd/), the values, the certified values and the NIST URL and SHA-256 of the original `.dat` file, so the data can be checked against NIST. It is a conversion made for this project, not a file published by NIST. To keep it short, the univariate sets hold 20 values to a line in row order (`format="values"`) and the one-way ANOVA sets one line per group (`format="groups"`: `1:1.4,1.3,...`); the other sets have one row per line (`format="csv"`). 31 of the datasets are used so far (see below); the rest (nonlinear regression, MCMC) are there for later. The folder is marked `linguist-vendored` in `.gitattributes`, so GitHub counts it neither as code nor in the diffs.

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

## Not covered

- The lag-1 autocorrelation of the univariate sets: the app does not calculate it.
- One-way ANOVA: the sums of squares, the mean squares and the residual standard deviation are not in the reply of the app (F, the degrees of freedom and eta squared, which equals R squared, are compared).
- Multiple regression (Longley): the analysis of variance (sums of squares and mean squares) is not in the reply of the multiple regression (F, its degrees of freedom, R squared and sigma are compared).
- Nonlinear regression: the app fits models of its own (dose-response curves, the hyperbola, exponential decay and growth), not the models of the NIST sets. MCMC: the app has none.
