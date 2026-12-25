<p align="center">
  <img src="src/assets/logo.svg" alt="OctavaPlot logo" width="128" height="128">
</p>

<h1 align="center">OctavaPlot — v0.5</h1>

<h3 align="center">▶ <a href="https://octava.be/">Open OctavaPlot in your browser: https://octava.be/</a></h3>

<!-- Hidden for now (beta): the "try it" and "Buy me a coffee" buttons.
<p align="center">
  <a href="https://octava.be/"><img alt="Live demo" src="https://img.shields.io/badge/%E2%96%B6%20try%20it-live%20demo-2ea44f?style=for-the-badge"></a>
  <a href="https://www.buymeacoffee.com/itrus"><img height="28" src="docs/assets/buymeacoffee.svg" alt="Buy me a coffee"></a>
</p>
-->



<p align="center">
  <a href="https://github.com/itrus/OctavaPlot/actions/workflows/deploy.yml"><img alt="Test, build and deploy" src="https://github.com/itrus/OctavaPlot/actions/workflows/deploy.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: GPL v3" src="https://img.shields.io/badge/license-GPLv3-blue"></a>
</p>

<p align="center">
  <b>Tech:</b>
  <img alt="Node.js 26" src="https://img.shields.io/badge/node-26-339933?logo=nodedotjs&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white">
  <img alt="Vite" src="https://img.shields.io/badge/Vite-646cff?logo=vite&logoColor=white">
  <img alt="D3" src="https://img.shields.io/badge/D3-7-f9a03c?logo=d3dotjs&logoColor=white">
  <img alt="R" src="https://img.shields.io/badge/R-276dc3?logo=r&logoColor=white">
  <img alt="plumber2" src="https://img.shields.io/badge/plumber2-R%20web%20API-75aadb">
</p>

OctavaPlot is a React + TypeScript + Vite + D3 app, with statistical tests calculated in R through plumber2, for editing data tables (column, XY, grouped, contingency and survival) and the charts drawn from them: 34 chart types, from dot plots, bars, box plots and violins to XY, survival, heat map and pie charts. Tables, charts, layouts and files work offline after `npm install`; statistical tests are calculated by R: at octava.be on the website, by your own R server (see [Run](#run)) in a local copy.

## Why OctavaPlot

- **Your own copy.** GPL v3: run it, copy it, change it and share it. The whole source is in this repository, with no licence fee, account or subscription.
- **Runs on Linux, Windows, macOS and Android.** In a modern browser, or offline after `npm install` (statistical tests need R: the server at octava.be for the website, which works on Android too, or your own for a local copy).
- **Everything is live, and results are kept.** Graphs follow the table, and linked graphs follow their source. A statistical result is calculated by R once and then **kept in the project file** (all its tabs): opening the file shows it as it was, at once and without R; it is calculated again only when its table or options change, or when you press Recalculate. Changing a stroke width on a graph of 100 000 observations showed on screen after 114 ms; a title edit on a normal graph, after 20 ms.
- **Files you can read.** A `.oplot` project is plain JSON that any text tool can open and diff.
- **Data stays local, except for statistics.** Tables, graphs and project files stay in your browser and on your computer. Only the values of a test you set up are sent to the R server at octava.be (again when its table or its settings change); the column names are not sent (About → R and Benchmark only ask the server whether it answers, what it runs and how fast).
- **No cookies, no tracking.** No analytics or trackers, and nothing is loaded from other sites. The R server sets no cookie either. Settings and autosave are kept in the browser's `localStorage`, which is never sent anywhere.
- **Results on the page.** A panel of a page layout can hold, in place of a graph, the table or a plot (estimation, residual, ROC, Bland–Altman) of an analysis, with a title, in a small font that shrinks to fit the panel. It is live like the graphs: the text follows the table, and the PDF, SVG and PNG of the page carry it as real text, next to the figure that it is about.
- **Estimation plot.** The tests of one sample, of two groups (independent or paired) and of three or more groups, of a column table, have an **Estimation plot** tab: the values with their mean and SD, and beside them the difference of means with a BCa bootstrap confidence interval and the distribution of the bootstrap, calculated by R, in one fixed style. Save it as SVG or PNG, or put it in a panel of a page layout.
- **Statistics with R.** Statistical tests are calculated in R (with rstatix) through a plumber2 web API and follow the table like the other results, with R's own output and an R script that does the same; every analysis is calculated by R (descriptive statistics, the tests, correlation, contingency tables, matched outcomes and the linear regression of an XY table, `lm`), and the fitted line of a graph is drawn from R's answer: nothing statistical is calculated in the browser but the summaries a graph draws (means, error bars, box plots, the survival chart).

**One screenshot, three advantages.** The numbers below match the parts of the picture.

<p align="center">
  <img src="docs/assets/layout.png" alt="OctavaPlot with the navigator at the left, a page layout of three 10 × 10 dot plots (circles, squares, merged squares) with panel letters A to C and one legend in the middle, and the page settings in a side panel at the right" width="900">
</p>

1. **The chart stays in view.** Settings are in a side panel (right of the picture) next to the chart, not in windows that cover it.
2. **10 × 10 dot plot with circles, squares or merged squares.** 100 dots for each group, filled row by row (plots A, B and C). Set the dot size to 1 and the squares touch and merge into one block (plot C).
3. **Automatic panel labels and legend.** In a page layout the labels (A, B, C, a, b, c, I, II, III or 1, 2, 3) and one master legend merged from the graphs' own legends are made for you and follow the graphs (letters A to C, legend right of the plots).

Also:

- **Symbol picker.** 28 symbol shapes, solid or open, in one grid, including four half circles (left, right, up, down):

<p align="center">
  <img src="docs/assets/symbols.png" alt="The symbol picker open over an XY graph: a grid of solid and open shapes, with half circles facing left, right, up and down in the third and fourth rows" width="220">
</p>

- **59 nice colour palettes** (journals, software, published styles) and 27 heat-map gradients, with colour-blind checks. Point at a palette to see all its colours, its source and how well it works for colour-blind readers:

<p align="center">
  <img src="docs/assets/palette-picker.png" alt="The colour palette window: palettes in groups, each with its first colours, and the details of The Lancet palette at the bottom" width="900">
</p>

## Join in

OctavaPlot is in beta and open to contributors, beta-testers, translators, bug-hunters, and anyone with an idea. Found a bug or have a request? [Open an issue on GitHub](https://github.com/itrus/OctavaPlot/issues). Want to change the code or a translation? Send a pull request. Or write to ivan.trus [at] gmail [dot] com.

## Contents

1. [Run](#run)
2. [Project file (.oplot)](#project-file-oplot)
3. [Statistics in R](#statistics-in-r)
4. [Structure of the source](#structure-of-the-source)
5. [Documentation](#documentation)
6. [Compliance note](#compliance-note)
7. [Status and verification](#status-and-verification)
8. [Version history](#version-history)
9. [To do](#to-do)
10. [License](#license)

## Run

Requires Node.js 26.

```bash
npm install
npm run dev       # development server
npm run build     # type-check (strict) + production build
npm test          # unit tests (vitest)
npm run perf      # timings of the performance table, taken in the browser on the production build (node_modules/.cache/perf.json)
npm run e2e       # browser tests (Playwright, in the installed Google Chrome; starts its own dev server on port 5199)
npm run typecheck # type-check only (no unused locals or parameters allowed)
npm run knip      # unused files, exports and dependencies
```

Statistics need R (developed with 4.6) with the packages plumber2, jsonlite, rstatix, survival, lme4, pbkrtest, car, lmtest, nlme, mgcv, MASS, nnet and quantreg. Start the server from the repository root, beside `npm run dev`:

```bash
Rscript -e "plumber2::api('scripts/plumber2.R') |> plumber2::api_run(host = '127.0.0.1', port = 51000)"
```

## Project file (.oplot)

A project is saved as a `.oplot` file: UTF-8 JSON, not compressed, signed or encrypted, so it can be read and diffed with any text tool. The envelope is `{ "format": "octavaplot-project", "version": 1, "project": { ... } }`. Autosave in the browser stores the same text.

- **Versions.** Version 1 is the only one written so far. Files that earlier builds wrote are brought to the current shape by the steps in `src/state/migrate.ts` (tested against three real old files); a newer version is refused with a message saying so.
- **What is refused.** A file that is not named `*.oplot`, is over 64 MB, is not UTF-8 JSON, has another format or version, or holds a damaged project. The open project is kept.
- **What is repaired.** A value of the wrong type is reset to its default and listed in the status bar; excluded values, annotations and reference lines are checked field by field.
- **Units.** Lengths in `...Pt` keys are true points; the chart size is in px.

The full description (contents, units, what is checked, what is not stored, privacy) is in [docs/FILE_FORMAT.md](docs/FILE_FORMAT.md); a small example is [docs/example.oplot](docs/example.oplot).

## Statistics in R

Statistical tests are calculated in R [1] with the rstatix package [4]: the app sends the values of a test to the R server at octava.be and shows the results R returns. The server is built with plumber2 [2], which turns R functions into a web API (`scripts/plumber2.R`). There are no calculations of statistics in the browser.

**Descriptive statistics** of each column are calculated in base R (the same set as before, without the 10% and 90% percentiles and the interval of the median), and follow the table and the confidence level.

**Tests of two groups** (Analyze → New analysis… → Tests of groups → Test of two groups, of a column table, or of a grouped table of values or replicates, one test for each category): compares the first two columns by the t test (Welch's or Student's, or the one Levene's test chooses, with Cohen's d or Hedges' g and its interval) or the Wilcoxon (Mann-Whitney) test, independent or paired, calculated by R with rstatix; the results, the interpretation and the R script are shown like those of the one-sample tests.
**Tests of three or more groups** (Analyze → New analysis… → Tests of groups → Test of three or more groups, of a column table, or of a grouped table of values or replicates, one test for each category): every column is a group; one-way ANOVA (classic or Welch's, with eta squared and Levene's test) or the Kruskal-Wallis test, then Tukey HSD, Games-Howell, pairwise t tests or Dunn's test for every pair of groups, calculated by R with rstatix; the results, the interpretation, the R script and R's output are shown as for the other tests.
**Contingency table analysis** (Analyze → Counts and proportions → Contingency table analysis, of a contingency table whose rows are outcomes and columns are groups): the response rate of each group, with a Clopper-Pearson, Wilson score or Agresti-Coull interval, or the first two columns compared as a 2 × 2 table (risk difference, odds ratio with its exact interval, Fisher's exact or chi-squared test), the whole table (chi-squared or Fisher, Cramér's V, expected counts), or the trend of the response over the groups in order, calculated by R.

**Matched binary outcomes** (Analyze → Counts and proportions → Matched binary outcomes, of a column table of 0 and 1: each column a condition, each row a subject): McNemar's test of two conditions (with the odds ratio of the discordant pairs; also from a contingency table of the four counts of pairs) or Cochran's Q test of two or more, calculated by R.

**Estimation plot** (a tab after Results of the one-sample test, the test of two groups (independent or paired) and the test of three or more groups, of a column table; on by default, off in Options): every column against the first (the control) by the difference of means with a BCa bootstrap interval, calculated by R and drawn in one fixed style (Cumming's estimation plot); saved as SVG or PNG, or placed on a Layout page.

**Correlation** (Analyze → New analysis… → Correlation, of an XY table, or of a column or grouped table as a matrix of every column or series against every other): the X column against each Y series, or every variable against every other, by Pearson's r (with r squared and its interval), Spearman's rho (with an approximate interval) or Kendall's tau, one- or two-sided, replicates pooled, calculated by R with rstatix; the results, the interpretation, the R script and R's output are shown as for the other tests.

**One-sample tests** (Analyze → New analysis… → Tests of groups → One-sample test, of a column table, or of a grouped table of values or replicates, one test for each category): an options window asks for the test, the test value, the sides, the confidence level and Holm's adjustment, then the test runs in R; Options… changes them, and the test runs again, as it does when the table changes. The t test gives the mean with its confidence interval and Cohen's d with its magnitude; the Wilcoxon signed-rank test gives the pseudo-median with its interval and the rank-biserial r; each column also gets a Shapiro-Wilk test, for information. The Interpretation tab has the results, the methods (with citations of R and rstatix) and the references; the R input tab has an R script that does the same with the data in it, and the R output tab what R printed. Results are saved in the project file; they are asked of R again only when the table or the options change, or when you press Recalculate. The numbers were checked against values worked out without R (see [calculation contracts](docs/calculation-contracts.md), section 19).

Info → R shows whether the R server answers and what it runs: the versions of R, LAPACK and plumber2, the platform, and the machine (system, CPU, cores and threads, memory). Info → Benchmark times this browser (drawing a graph of 1,000 dots, and putting it in the page), then the round trip to R (ping) and three workloads timed by R itself (the R total includes the ping): a cross-product of a 500 × 500 matrix (with GFLOP/s) and a sort of 500,000 numbers, both after R Benchmark 2.5 [3], and a bootstrap of a mean (2,000 resamples of 100 values). Opening these tabs only asks the server; no data is sent.

**Comparison with reference values.** We compared the results of OctavaPlot with the certified values of the NIST Statistical Reference Datasets [5]: summary statistics (9 datasets), one-way ANOVA (11) and linear regression (11: the line, through the origin, polynomials and multiple regression). The values agree to at least 9 digits on every dataset NIST rates easy or average (10 digits or more for the ANOVA sets). The hard univariate and ANOVA datasets, whose values are near 1e7 to 1e12 with a spread of 0.1, agree to 4 to 8 digits, about what a double-precision number can hold. Of the hard regression sets, Filip (a tenth-degree polynomial) and Longley agree to 13 digits or more, and Wampler1-5 to 7.8 to 13. The nonlinear and MCMC datasets are not covered. The details, with the R and package versions, are in [docs/NIST_StRD.md](docs/NIST_StRD.md).

**References**

1. R Core Team. R: a language and environment for statistical computing [Internet]. Vienna (Austria): R Foundation for Statistical Computing; 2026 [cited 2026 Nov 28]. doi:10.32614/R.manuals. Available from: https://www.R-project.org/
2. Pedersen TL. plumber2: easy and powerful web servers [Internet]. R package version 0.2.0. 2026 [cited 2026 Nov 28]. doi:10.32614/CRAN.package.plumber2. Available from: https://CRAN.R-project.org/package=plumber2
3. Urbanek S, Grosjean P. R Benchmark 2.5 [Internet]. 2008 [cited 2026 Nov 28]. Available from: https://mac.r-project.org/benchmarks/
4. Kassambara A. rstatix: pipe-friendly framework for basic statistical tests [Internet]. R package version 1.1.0. 2026 [cited 2026 Nov 28]. doi:10.32614/CRAN.package.rstatix. Available from: https://CRAN.R-project.org/package=rstatix
5. National Institute of Standards and Technology. Statistical Reference Datasets (StRD) [Internet]. Gaithersburg (MD): NIST, Information Technology Laboratory; [cited 2026 Dec 4]. Available from: https://www.itl.nist.gov/div898/strd/

## Structure of the source

`src/` holds the app, its unit tests and the logo (`src/assets/`), `e2e/` the browser tests, `docs/` the specifications and `scripts/` helpers. The layers, the folders and the drawing rules are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Documentation

- [User guide](docs/GUIDE.md): table and chart types, what each chart type can do, chart reference, analyses, linked graphs, layouts and export, editing, calculation settings and colour palettes.
- [Project file](docs/FILE_FORMAT.md): the `.oplot` format, what is checked on opening, privacy.
- [Source structure](docs/ARCHITECTURE.md), [calculation contracts](docs/calculation-contracts.md), [roadmap](docs/ROADMAP.md), [backlog](docs/BACKLOG.md) and [change log](docs/CHANGELOG.md).

## Compliance note

Row titles, data-set names and values are stored unencrypted in the browser (`localStorage` autosave) and in saved `.oplot` files. The values of a statistical test are sent to the R server when you set it up, and again when its table or its settings change; the results R returns are kept in the project, so they are stored like the data. Autosave can be switched off in Settings; switching it off deletes the copy kept in the browser (after asking). A project saved as a file stays wherever the file is kept.

## Status and verification

- **Known limits.** Reference lines are not drawn on pie charts or heat maps; a graph has one data layer (a file with more is read with a note and only the first is kept); the look per part is not offered for pie charts, heat maps and stacked bars.
- **What was checked.** [docs/BACKLOG.md](docs/BACKLOG.md) says, for each feature, whether it was tested in code and whether it was also tried in a browser; a feature that does not say "Browser" was not. `npm run e2e` runs the browser tests in Chrome. Only Edge 142 and Chrome have been used; Firefox and Safari are not verified.
- **Where the rest is.** To do, known issues and gaps: [docs/BACKLOG.md](docs/BACKLOG.md). Decisions, architecture rules and performance targets: [docs/ROADMAP.md](docs/ROADMAP.md). What changed and when: [docs/CHANGELOG.md](docs/CHANGELOG.md).

## Version history

| Version | Dates | Commits | Code | What it is |
|---|---|---|---|---|
| v0.1 | 22 Oct – 14 Nov 2026 (to f978e1b) | 63 | 66.8 kLoC (40.0 source + 26.8 tests) | From an empty repository to the full editor: 5 table types, 57 gallery graphs (34 chart types), curve fits in a Web Worker, `.oplot` files, layouts, SVG/PNG/PDF export, forest plots, heat maps, shapes and rich text. 63 browser tests |
| v0.2 | 14 – 26 Nov 2026 (f978e1b to eb40b0e) | 29 | 71.8 kLoC (43.7 source + 28.1 tests) | Audit fixes with regression tests, symbol picker, palette and gradient pickers, export panels, new-graph and layout dialogs, axis and chart defaults, a shorter README with the details in `docs/`; highlights, label angles, reference-line options and one-column pies; review fixes and 65 fewer source files; deployment to octava.be; the version label with the build number; plots lined up in layouts; copy and paste of texts and shapes. 63 browser tests |
| v0.3 | 26 – 29 Nov 2026 (eb40b0e to 336d275) | 6 | 89.2 kLoC (55.1 source + 34.2 tests; R included, v0.1 and v0.2 not) | Statistical tests in R through plumber2 on the VPS, with rstatix: the connection (Info → R), descriptive statistics, tests of one, two and three or more groups, correlation, contingency tables and linear regression. Nothing is calculated in the browser any more (the curve fits and the survival summary were removed). Works on Android |
| v0.5 | 29 Nov – 18 Dec 2026 (336d275 to 9a911ad) | 7 | 106.5 kLoC (71.6 source + 34.9 tests; R included) | Beta-testing: statistics move from alpha to beta. Any analysis's results table can go in a layout panel; "Points with a fitted line" and "Points with a fitted curve" in New Graph and the Inspector, also through the origin, and Reset graph keeps the whole fit; X type "Time of day" and date and time columns in this computer's time zone; every R output starts with the versions of R and its packages; NIST StRD check; the estimation plot (also rank-based), import from Prism, survival tests (log-rank, Cox, RMST), repeated measures, two-way ANOVA (also mixed), assumption checks and outliers, pairs of counts, nonlinear, logistic and multiple regression, area under the curve; results in plain words at the start of the Interpretation; a grouped Analyze menu with larger icons; fixes from a code review (saving, Ctrl+S in a cell, small values in repeated measures, memory, exports, CI with real R). 4,780 unit tests and 121 browser tests (110 run without R) |
| after v0.5 (unreleased) | 18 – 22 Dec 2026 (9a911ad to eefa2e1) | 7 | 135.3 kLoC (94.5 source + 40.9 tests; R included) | Contracts 35 to 67 of the R statistics: the NIST StRD check extended to all linear regression sets; polynomial and nonlinear fits with checks of the fit and residual plots; Box-Cox; model comparison, fixed and bounded parameters, profile intervals and weighted fits; dose-response and Firth models; ROC curve and Bland–Altman agreement; citations in the interpretations; results by data set and a smaller first bundle; fixes from a project review. Test counts not recounted |

What changed and when: [docs/CHANGELOG.md](docs/CHANGELOG.md). Day-by-day history of v0.1: [docs/ROADMAP.md](docs/ROADMAP.md#version-01-22-october-to-14-november-2026).

## To do

1. **Beta-testing.**
2. **Tooling.** Choose a few lint rules and try the stricter compiler flags (`knip` is in place since 23 Nov 2026).

The full list, with what has not yet been tried in a browser and the known issues, is in [docs/BACKLOG.md](docs/BACKLOG.md).

## License

Released under the [GNU General Public License v3.0](LICENSE).
