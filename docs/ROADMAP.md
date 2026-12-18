# OctavaPlot roadmap

OctavaPlot is a scientific figure editor: composable graphical layers, trustworthy calculations, and exact output. It is not a statistics suite. Calculations exist only to draw or annotate a chart.

The calculation rules, presets and acceptance fixtures are in [docs/calculation-contracts.md](calculation-contracts.md). Where each part of the code is, is in [ARCHITECTURE.md](ARCHITECTURE.md).

## Decisions

- **Stack:** React, TypeScript and SVG (SVG is the authoritative output), with D3 scale, shape and array modules. The statistics are the exception: they are calculated by R on a server (plumber2, `scripts/plumber2.R`), never in the browser. No Rust or Python.
- **Units:** charts use `pt` and `px` (1 px = 0.75 pt). Layout pages are A4 and placed in mm. No cm or inches.
- **Export:** SVG and PNG are the authoritative outputs. The PNG of a graph is at its own size (one pixel for each pixel on screen; 96 dpi is written into the file); the PNG of a layout page is made at a resolution chosen in its Export dialog (300, 600 or 1200 dpi), which is also written into the file. A PDF is vector (built 1 November 2026): it is written from the same SVG as the SVG export (`src/chart/export/svgPdf.ts`) as paths, clips and text, so it has no resolution and scales without loss; its text uses the standard fonts Helvetica, Times and Courier (and Symbol for Greek letters and signs), the nearest to the font of the graph, not embedded.
- **Project model:** a project holds several data tables, graphs and Results sheets. The single-chart boundary of the old specification no longer applies.
- **Layers:** a graph has one data layer (its style and summary settings) and a list of *layers*, its parts (the bars, the error bars, the fit, a reference line, an annotation ...), derived from the graph and its table. What the user decides about a part is kept on the graph by the part's ID: hidden, kept out of the axis range, its own look, its place in the order. There is no `enabled` switch: hiding never changes a calculation, and taking observations out of one is exclusion.
- **Calculation interface:** the statistics are calculated by R behind one request and reply (`POST /api/stats/v1/run`, a procedure name, the options and the input in; the results with provenance out; see [calculation-contracts.md](calculation-contracts.md)). The browser builds the request and reads and shows the reply; there is no calculation engine in TypeScript (the `CalculationEngine` of the first design was removed on 29 November 2026 with the fits).
- **Out of scope:** generalized models, multiple-comparison workflows beyond the post-tests and the adjustments of p-values already built (the labels on a graph are still typed by the user, a bracket drawn with Graphics), power analysis, report builders, model selection. Taken up since: the one-way ANOVA and Kruskal-Wallis tests with their post-tests and correlations (29 Nov 2026), then the two-way and repeated-measures ANOVA, the mixed-effects model, survival tests and regressions (to 18 Dec 2026). The To do item "Statistics taken from R" ([BACKLOG.md](BACKLOG.md#to-do)) widens this: what it takes up is decided item by item, with a contract and reference values from R first.
- **Dropped by decision, 1 November 2026:** everything that was still open apart from three items, which were then built (brackets that can be dragged, a size legend for bubbles, a vector PDF). That includes the postponed statistics and families (dot apportionment as a graph, ROC, residual plots, Q-Q and Bland-Altman, the exact binomial interval, Holm and BH, fit validation against outside references for the models other than the two-phase one), the axis alignment of layout panels, a worker pool, a cancel button and the fits of the Results sheet in a worker, a look for the bodies of bars, boxes and violins, boxes and violins at numeric X, the new families of P4, and the open items of P3 and P5 (small screens in full, accessibility beyond what is done, results in more texts, further browser checks). They are not planned work; a later change of mind starts from BACKLOG.md ("Dropped and not adopted").
- **Settled:** the resolution of a PNG is chosen for a layout page only, in its Export dialog; a graph's PNG is at its own size, and the print width of a graph (`printWidthMm`, with its warnings for small text and thin lines) was removed on 8 November 2026 (a file that has it is read, and the value is not kept); the export of a graph is a page of the inspector (the export of a layout page and the batch export keep their dialogs); a subject is a free-text `subject` on each observation (the units differ between conditions of a nested design), and a factor is a text on the first column of a series; fonts in exports are diagnosed, not embedded: an SVG names the font, and a PDF uses the standard fonts nearest to it (decided 1 November 2026, when the vector PDF was built; a character none of them has is written as "?" and said in the status line).

## Architecture rules

1. A preset composes layers, calculations, styles and axes. It is not a renderer.
2. The inspector holds no scientific logic. Controls edit validated state.
3. Preview, hit-testing and export derive from one scene. Any difference is explicit and tested.
4. A calculation result is keyed by its inputs (data version, exclusions, method, parameters, level, seed, algorithm version). A style or axis edit must not recompute it.
5. Hiding a layer never changes n, a denominator or a correction family, nor the axes. Keeping a layer out of the axis range changes the axes and nothing else.
6. Invalid edits keep the last valid state and show a local error. Failed fits never show uncertainty.
7. Imports point down the layers `util`, `stats`, `model`, `state`, `chart`, `ui`. Inside `chart`, `shared` knows no family, and a family uses `shared` (and `xy`, for survival and histogram, which are drawn on the XY model). `src/architecture.test.ts` checks this and that no folder holds more than 30 files.

## Status

Phases P0 to P5 are built as far as BACKLOG.md records. For each feature it says what was tested in code and what was also tried in a browser; a line that does not say "Browser" was not. Also in place: a calculation cache keyed by identity (`src/stats/calcCache.ts`), PDF and layout export, linked graphs, a folder overview with thumbnails and multi-select (Navigator), and tags for tables and graphs. Dead code is checked with `npm run knip` (also in CI).

## Version 0.1 (22 October to 14 November 2026)

Version 0.1 was built in 63 commits over about three weeks, from an empty repository to the editor described in this file. The app shows the version as major.minor from `package.json` and the build number, which is the number of commits, for example "v0.2 (build #91)" (`vite.config.ts`). What 0.1 achieved, by date:

| Date | Achieved |
|---|---|
| 22 Oct | First TypeScript implementation (React, SVG). GitHub Pages deployment. Table types chosen first (XY, grouped, contingency, survival), replicates, CSV paste and import, palettes, zoom, inspector, licence. |
| 23 to 24 Oct | Charts with axes, curve fits and Results sheets; symbols and drawing order. The `.oplot` project file, reference lines, point exclusion, the capability registry, CI. Calculation cache keyed by identity. Page layouts, linked graphs and PDF export. |
| 25 Oct | Every chart drawn from layers; folder overview (Navigator); `src` regrouped by family. |
| 27 Oct | Data-integrity fixes; export dialog with font and glyph checks; one scene renderer for every family; heat map scales; reset ladder; annotations anchored to data; keyboard reach; editing several data sets together; Playwright browser tests and the performance measurements; the nonlinear fits checked against NIST. |
| 28 Oct | Fits in a Web Worker (pending state, results keyed by inputs); own looks and range switch for the parts of column, grouped and histogram charts; subject and factor roles; the remaining graphs of the gallery opened (nested dots, trajectories, paired and three-way bars, bars at numeric X); brackets, rich text, survival summary. |
| 29 Oct | Layouts with master legend and batch export to ZIP; date and right-hand axes; XY guides; result tokens in texts; project migrations; faster large-data preview. |
| 1 Nov | Forest plot and summary diamond; browser tests for all 57 graphs and the layouts; sparse project tables; draggable brackets; bubble size legend; vector PDF. |
| 4 to 5 Nov | Inspector icon rail and export page; new table options and changing a table's type; beeswarm, notched box, volcano, slices and dot grid; one symbol kind; a source review that fixed crashes, numeric and drawing errors. |
| 8 Nov | Layout inspector, thumbnails on the Type tab, a round of fixes; the graph's print width removed. |
| 14 Nov | Shapes and lines (33 presets, on graphs and layout pages, drawn the same in SVG, PNG and PDF); comparison brackets and subjects removed. |

In numbers (14 November 2026 count): about 38.3 kLoC of source, 28.7 kLoC of tests, 57 graphs in the gallery, 63 browser tests. Phases P0 to P5 were built as far as BACKLOG.md records; items dropped by decision are listed under "Decisions".

## To do

The to-do list is in [BACKLOG.md](BACKLOG.md#to-do), the one place where the status is kept (what is open, how far each feature was checked, the known issues, the change log). This file holds the decisions, the architecture rules, the testing approach, the performance table and the history of version 0.1.

## Testing

- **Reference fixtures:** independent values (SciPy, R, published examples), never a second call into the same implementation. Start with section 15 (Acceptance fixtures) of the calculation contracts.
- **Metamorphic:** translating X, rescaling units, reordering rows, changing style and hiding layers leave results unchanged. Stable ids are tested against restyling, resizing, saving and reordering the rows.
- **Geometry:** clipping, breaks, log transforms, band intersections.
- **Export fidelity:** SVG viewBox, text and stroke sizes, PNG pixel dimensions and resolution, golden exports of the legacy renderer (`src/chart/export/__snapshots__/`). A change of how a family is drawn is compared with its recorded old output before it is accepted.
- **Data integrity:** malformed CSV, ragged paste, missing values. No silent conversion or loss.
- **State:** undo and redo, failed save, migrations (the version chain with injected steps, and three files written by earlier commits).
- **Architecture:** the layers, the shared parts and the folder sizes (`src/architecture.test.ts`).
- **Browser (Playwright):** `e2e/` (`npm run e2e`): 108 tests in 27 files (29 Nov 2026 count) in the installed Google Chrome (101 run by default; the 6 measurements run with `npm run perf`, and `realR.spec.ts` runs every analysis through a real R server when OCTAVA_R_URL names one), each in a fresh profile (`graphObjects.spec.ts`, formerly `brackets.spec.ts`, 1 November 2026: the size legend and its switch, and a PDF that holds shapes and text and no picture; the bracket tests went with the comparison brackets on 14 November 2026). Built (27 October 2026): editing a cell and Undo, exclusion, Duplicate with its status message, saving and opening a project, the size and resolution of a PNG export, the keyboard of the grid, the chart, the Navigator, Fill series, the focus of the Export dialog, several data sets together (Mixed, reset), dragging an annotation, an annotation anchored to data, the legend offset and the narrow window; and (31 October 2026, `families.spec.ts`) every one of the 57 graphs of the gallery, built from the catalogue on its table type's sample data, opened in the browser: each draws with no page error and no number that is not one in its markup (a smoke test, not a comparison of the drawing). Also (`layouts.spec.ts`, 31 October 2026) the page layouts: every standard arrangement of both orientations, an array across and down, swapping and emptying a panel, turning the page, title, panel labels and scaling, the master legend, free placement (typed boxes, add and remove, a dragged box) and the SVG, PNG and PDF exports.

## Performance targets (provisional, on a defined reference laptop)

These are measurements for the record. A target that is not met is not planned work.

Measured on 27 October 2026 with `npm run perf` (`e2e/performance.spec.ts`, in the installed Google Chrome, on the production build): an 11th Gen Intel Core i7-1185G7 (8 threads), 16 GB, Windows 11. Two runs; where they differ, both are given. Re-measured in part on 29 October 2026 on the same machine and build type, after work on the column family; that machine was shared with other agents' runs, so the 29 October figures are ranges over 2 to 3 runs and should be read as such. Rows that were not re-measured say so. "Next frame" is the time until the browser has drawn the change; "observations" are values in the table (a graph of 100k observations draws 100k dots).

| Workload | Target | Measured |
|---|---|---|
| Edit title, colour or stroke | Visible within 50 ms | Normal graph: title 18 to 20 ms (met; 27 and 29 October, 29 October for the column family only). 10 000 observations: 119 to 172 ms (31 October, three runs; not met). 100 000 observations: title 0.12 s once the first paint has settled, 1.6 s for the next frame after the first edit after opening (it waits for the browser's first raster); stroke width 0.10 to 0.11 s (not met at 50 ms). The 27 October figures for 100 000 observations were 2.3 to 2.5 s (title) and 1.1 to 1.3 s (stroke), before the column-family change |
| Select one point in 10k | Within 100 ms | 27 October: 25 to 32 ms until the drawing changes, but 246 to 297 ms until the next frame (not met). **29 October:** 27 to 45 ms to the next frame (before, on the same day: 182 ms) (met) |
| Pan and zoom 100k points | 30+ fps | Not measured, also on 29 October (there is no clipping of the preview to the viewport) |
| Open a project with 100k observations | Under 3 s | 27 October: the table shows after 1.4 s (met); the graph is drawn after 5.7 to 7.8 s (not met). **29 October:** the graph is drawn after 2.0 to 2.7 s (met; before, on the same day: 5.6 to 5.8 s). The measure is the presence of the drawing in the page, not painted pixels, so the time to the first painted frame is longer. The table time was not re-measured |
| Export a normal figure | Under 2 s, UI not blocked | 124 ms to the PNG (met); whether the UI stays responsive was not measured. Not re-measured on 29 October, and the export of 100 000 dots was not timed |
| Style edit during a fit | Main thread not blocked (worker) | **Built and measured once, 28 October 2026** (`e2e/fitWorker.spec.ts`, development server, same i7-1185G7): a two-phase fit of 300 points. On the main thread the longest gap between frames was 2121 ms (curve after 2.5 s). In the worker 65 to 133 ms (curve after 2.4 to 2.7 s), and a title edit made during the fit was drawn after 80 to 140 ms. One data set, one machine, the development build; the production build was not measured, nor a fit of 100 000 points |

The development server is slower (React in development mode): the same runs gave 10 s for the graph of 100 000 observations and 3.9 s for its title edit (27 October; not repeated).

What changed on 29 October 2026, so that a later change does not undo it (column family only; details in BACKLOG, "Performance"):

- **Runs.** Lists of more than 256 scene elements are written to React as memoised fragments (`sceneRuns.ts`); the markup is byte-identical, and a run is skipped when its shapes are the same objects.
- **Stable dot lists.** The model keeps the previous list of dots for a data set when every dot is equal to the last one (`stable.ts`), so a title, font or text-colour edit gives React the same shapes. Equality is by value; a restyle, rescale or hide gives new shapes.
- **Simplified preview.** With 100 000 dots or more, the preview (the graph view only) draws consecutive opaque dots of one look as one path per 12 pt square (`denseDots.ts`). Squares of 48 pt made a title edit take 3 to 4.6 s, because a path as wide as the plot is painted whole. Dots with transparency are not merged. The export, thumbnails and layouts draw every dot, and a note says the preview is simplified.
- **Where the time goes.** A trace of a 10k-dot selection showed about 14 ms of painting on the main thread and about 350 ms of GPU raster, so the first frame after an open waits for raster. The model rebuild takes about 60 ms and the JavaScript commit about 140 to 180 ms for a title edit at 100k. Meeting 50 ms would need the model, or its layout and scale step, to be skipped when only chrome changes.

Above about 100k points, clip to the viewport and simplify the preview only. Never downsample the data or the export silently.

## Fits in a worker

> **Removed on 29 November 2026.** Fits are no longer made in the browser: the Results has one fit, the linear regression, calculated by R (`lm`), and a graph draws its line from R's answer. The design below is kept as a record.

Done 28 October 2026. The design, so the next change does not undo it:

- **The reference stays synchronous.** `fitCurve` (`src/stats/fit.ts`) is now `solveFit` (the numerical part; returns plain data, a `FitSolution`) followed by `fitFromSolution` (builds the curve and band functions, which cannot cross a worker boundary). The worker runs `solveFit`; the main thread runs `fitFromSolution`. A result is the same whichever thread solved it (tested bit for bit for every model, through a structured clone).
- **The seam** is `CalculationEngine` (`src/stats/fitService.ts`): request in, reply with outcome, diagnostics and provenance (algorithm version, engine, model, points, level, ms) out. Two implementations: the main thread, and `WorkerFitEngine` (one worker, one fit at a time; aborting a running fit ends the worker; any worker error makes the main thread calculate, as before).
- **Keyed by inputs.** The worker's result goes into the same calculation cache, under the same identity, as a synchronous one (rule 4). A style or axis edit asks, finds the result or finds the job already running, and starts nothing. The graph, the export and the Results sheet share it.
- **Pending state.** `FitRun.pending`, `FittedCurve.pending`, `XyModel.fitsPending`. While pending a series has no curve, band, numbers or reason (rule 6), the graph says "Fitting the curve…" and its Export button waits. A model waiting for a fit is not kept in the model cache.
- **Stale results.** A place that waits (a *slot*: one series of one graph) wants one identity at a time. Asking for another cancels the old job if nobody else wants it, and a result that still arrives for it is dropped, not kept.
- **Export** (`buildAnyModel` without `deferFits`) calculates the fit itself if it is not in the cache, so a file holds the final fit. The preview differs from it only by the pending fit (tested).
- **Threshold.** A fit is sent to the worker when its expected time on the main thread is over 8 ms (half a frame at 60 fps): milliseconds per point for each model, measured in node on the reference laptop (linear 0.001, exponentials, peak and hyperbola 0.007, four-parameter logistic 0.011, five-parameter 0.02, rounded up). The two-phase exponential is always sent: its time depends on the data more than on n (10 to 430 ms for 16 to 60 points; 0.7 s for 100 and 4.7 s for 1000 on one noisy set). The per-point costs are from node, not the browser.

## Output quality

- Sizes in pt and px independent of zoom; strokes, dashes, caps and symbols are physical quantities.
- SVG with metadata and stable identifiers; PNG with explicit dimensions and resolution (for example 1063 px wide is about 90 mm at 300 dpi; the app states the pixels, and for a layout page the dpi; a graph's PNG is at its own size, with no resolution to choose).
- Export inspection panel: output size, fonts and fallbacks, raster resolution, clipped objects, known limits. Built as a dialog behind the Export button (size in px, pt and mm, fonts requested, used and missing, raster size and the canvas limit, the warnings of the chart model, known limits, a copyable JSON report). Clipped objects appear only as the models word them. Glyph checks are in the dialog (see "Done so far"); page layouts are checked too since 29 October 2026 (one check for each font on the page, unit-tested, not tried in a browser).
- Rich text with Greek letters, sub- and superscripts, written as plain text with braces (`H_{2}O`, `m^{-2}`, `\mu`); missing glyphs are reported. Built 28 October 2026 for the text of a graph, and 29 October 2026 for the title and panel labels of a layout page.

The dated list of what was done is in [CHANGELOG.md](CHANGELOG.md).
