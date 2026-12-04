# OctavaPlot against the NIST Statistical Reference Datasets

Run on 2026-12-04 by `src/model/inference/strd.test.ts` against the R server of the app (`scripts/plumber2.R`).

- R 4.6.0 (2026-04-24), x86_64-w64-mingw32, LAPACK 3.12.1; packages: stats 4.6.0, rstatix 1.1.0, plumber2 0.2.0, jsonlite 2.0.0.
- Windows 11 x64 (build 26300); 11th Gen Intel(R) Core(TM) i7-1185G7 @ 3.00GHz.
- Data and certified values: the compact StRD file (64 datasets in all), NIST Statistical Reference Datasets, https://www.itl.nist.gov/div898/strd/ . 21 datasets were run.
- Measure: log relative error, LRE = -log10(|x - c| / |c|), at most 15 (all the digits of the certified value). Required: 9 for the easy and average datasets; the hard ones are reported.
- Below 9 digits on an easy or average dataset: 0.

## Findings

- **Univariate statistics** (PiDigits, Lottery, Lew, Mavro, Michelso, NumAcc1-3): 13 to 15 digits, except the standard deviation of NumAcc3 (9.5 digits, an average dataset, so it passes). NumAcc4, which NIST rates higher, gives 8.3 digits for the standard deviation.
- **One-way ANOVA, easy sets** (SiRstv, SmLs01-03): F and eta squared to 13 to 15 digits; both degrees of freedom exact.
- **One-way ANOVA, average sets** (SmLs04-06, AtmWtAg): 10 digits or more.
- **One-way ANOVA, hard sets** (SmLs07-09, values near 1e12 with a spread of 0.1): 4.2 to 4.4 digits. This is about what a double allows: near 1e12 the spacing of doubles is 1.2e-4, so values that differ by 0.1 are held to about 4 digits before any calculation. NumAcc4 (values near 1e7, spread 0.1) is limited the same way, at 8.3 digits.
- **Linear regression** (Norris): 12.5 to 15 digits for the estimates, standard errors, residual standard deviation, R squared and the analysis of variance.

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

`src/model/inference/fixtures/NIST_StRD.xml` holds, for each of 64 datasets of the NIST Statistical Reference Datasets (https://www.itl.nist.gov/div898/strd/), the values, the certified values and the NIST URL and SHA-256 of the original `.dat` file, so the data can be checked against NIST. It is a conversion made for this project, not a file published by NIST. Only 21 of the datasets are used so far (see below); the rest (nonlinear regression, MCMC, the other forms of linear regression) are there for later. The folder is marked `linguist-vendored` in `.gitattributes`, so GitHub counts it neither as code nor in the diffs.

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

## Not covered

- The lag-1 autocorrelation of the univariate sets: the app does not calculate it.
- One-way ANOVA: the sums of squares, the mean squares and the residual standard deviation are not in the reply of the app (F, the degrees of freedom and eta squared, which equals R squared, are compared).
- Linear regression of other forms: Pontius, Filip (polynomials), Longley (several predictors), Wampler1-5 (polynomials) and NoInt1-2 (no intercept). The app fits y = B0 + B1 x only.
- Nonlinear regression and MCMC: the app has neither (the curve fits were replaced by the linear regression).
