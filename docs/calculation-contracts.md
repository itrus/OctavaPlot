# Calculation contracts and preset catalogue

Carried over from the earlier specification. These are the behavioural rules for calculations, the preset IDs used in the New Graph gallery, and the acceptance fixtures. See [ROADMAP.md](ROADMAP.md) for scope and phases.

Labels: **D** = documented by a public source (published user guides, R packages and manuals). **P** = proposal for this app, not a verified default. **U** = unverified. Every default is P unless marked D. Units are `pt` and `px` (1 px = 0.75 pt); browser zoom and device pixel ratio affect rasterisation only.

## 1. Principles

- A **preset** configures compatible layers. A **geometry** draws. A **calculation** produces values for a geometry. A **theme** assigns defaults.
- Calculations belong to layers. Hiding a path must not erase the summary or band beneath it.
- **Missing** is not zero. **Excluded** removes a value from calculations. **Hidden** is visual only. A hidden layer keeps its calculation and (by default) its axis-range contribution; a disabled layer does neither.
- A viewport change never refits, recomputes histograms, or removes observations.
- Supplied spread needs a semantic label (SD, SEM, CI, prediction interval, range, IQR, unspecified). Unspecified cannot become a CI.
- Numeric-looking category labels never silently become numeric coordinates.
- Style precedence: object override > group override > layer override > preset > theme.
- Stable IDs for series, observations, groups, annotations and layers. Reordering data never moves a custom style to another observation.
- Validation severity: **blocking** (reject, keep last valid state), **calculation unavailable** (keep the valid centre, omit the uncertainty, explain), **visual warning** (render truthfully, report affected objects), **informational**.
- Calculation identity: input IDs and version, exclusions, grouping, method, parameters, confidence level, seed, algorithm version. Style-only edits reuse results. A newer edit is never overwritten by an older completed calculation.
- Use binary64, stable summation and variance, integer counts until division, survival functions for small tail probabilities.

## 2. Preset catalogue

`src/model/graph/chartGallery.ts` uses these IDs for planned graphs.

| Group | Preset IDs |
|---|---|
| Numeric XY | `xy.scatter`, `xy.line`, `xy.line_symbols`, `xy.area`, `xy.bars`, `xy.spikes`, `xy.bubble`, `xy.trajectory`, `xy.offset_traces` |
| Category and distribution | `category.strip`, `category.aligned`, `category.paired`, `category.bar`, `category.summary`, `category.range`, `distribution.box`, `distribution.violin`, `category.grouped`, `category.stacked`, `category.normalised_stack`, `category.nested`, `category.counts` |
| Calculated curves and diagnostics | `distribution.histogram`, `distribution.frequency_polygon`, `distribution.ecdf`, `curve.survival`, `curve.cumulative_event`, `curve.fit`, `curve.function` |
| Matrix, composition, specialised | `matrix.heatmap`, `whole.pie`, `whole.doughnut`, `whole.bar`, `whole.dot_grid`, `special.forest` |

Boxes and violins can sit at numeric X. Horizontal versions rotate the roles, not the calculation. A band is an ordered lower/upper layer, not a shaded rectangle; it can stay visible when its centre path is hidden. A categorical axis never gets measurement uncertainty by rotation.

## 3. Summaries and error bars

- Mean `m = Σy/n`; sample variance `s² = Σ(y−m)²/(n−1)`; `SEM = s/√n`.
- Mean CI: `m ± t(1−α/2, n−1)·SEM`, with `α = 1−C`. Never `m ± 1.96·SD`.
- Geometric mean: `exp(mean(ln y))` for positive values. GSD is the factor `exp(sd(ln y))`; limits `g/GSD`, `g·GSD`. Geometric CI is the exponentiated t interval of the log values (asymmetric on a linear axis).
- Range is `[min, max]`; IQR is `[Q1, Q3]`. Neither is a CI.
- Median CI (exact, order statistic): sort; take the largest `k ≥ 1` with `1 − 2·P(Binomial(n, 0.5) ≤ k−1) ≥ C`; draw `[y(k), y(n−k+1)]` and report achieved coverage. If none reaches `C`, report unavailable.
- Conversions: SD and n give SEM and CI; SEM and n give SD and CI; percent CV with a nonzero mean gives SD. **Without n no t-based CI.** Asymmetric endpoints are not assumed to encode a symmetric SD.
- Small samples: draw the centre, omit undefined spread, never draw a zero-width CI. Geometric summaries require positive values.
- Error distances are nonnegative; absolute endpoints need `lower ≤ upper` and the centre inside. Transform endpoints through the axis, not the length. Invalid log endpoint: clip with warning (default), never substitute an epsilon. X and Y error bars are independent; X error does not enter a fit's objective.
- Cap length is the full cap width (default 5 pt).
- Bands: kinds are summary interval, fitted-mean CI, prediction interval, survival CI, supplied. The meaning stays attached (legend text such as "95% pointwise confidence interval"). A prediction band includes residual variation. Pointwise is not simultaneous. Invalid or missing limits break the band. Crossing limits are rejected, not swapped.

## 4. Box plots and violins

- Quartiles: type 6. For sorted values, `r = (n+1)·p`, linear interpolation between 1-based ranks, clamped to 1..n. Values 1..8 give Q1 = 2.25, median = 4.5, Q3 = 6.75.
- Whisker rules: min-max (default), Tukey, 10-90, 5-95, 2.5-97.5, 1-99 percentiles. Tukey fences are `Q1 − 1.5·IQR` and `Q3 + 1.5·IQR`; whiskers end at the most extreme **observed values inside** the fences. "Outside whiskers" is a display class, never an exclusion.
- n < 4: median and range without a box (n = 3 draws no quartile rectangle). A supplied five-number summary cannot give Tukey outliers or a violin.
- Violin (P estimator): Gaussian kernel, `a = min(s, IQR/1.34)` (the positive one if only one is), `h0 = 0.9·a·n^(−1/5)`, light/medium/heavy = 0.5/1/2 × h0, `f(v) = Σ exp(−½((v−yᵢ)/h)²) / (n·h·√(2π))`. Numeric bandwidth overrides. Default trim is the sample min-max (no artificial taper); full-tail mode extends at least three bandwidths and discloses it. Grid size 256. Normalisation: equal maximum width (default), equal area, or count-scaled with an explicit comparison population. Constant data: degenerate line with a notice. n < 3: points or summary fallback. A log axis does not switch the density to log data.

## 5. Histograms, ECDF, smoothing

- Boundary rule `[left, right)`, final edge inclusive (P). Out-of-range values are omitted and counted, never folded into edge bins. Density is `count/(n·width)`; unequal widths must integrate to the included proportion. Cumulative density integrates. The denominator choice is shown when tails are omitted.
- Automatic bins (P): start at `max(1, ceil(log2(n)+1))` bins, derive a width from the range, round up to a `1, 2, 2.5, 5, 10` decimal multiple, anchor the first edge at a width multiple not above the minimum, extend to include the maximum, record resolved edges. Constant input: one bin with an explicit unit-scale width. Never a zero-width bin or a NaN density.
- ECDF: `F(x) = count(yᵢ ≤ x)/n`; ties are one jump. Descending is `1 − F(x)` (strictly above). Straight display is an approximation, not a different calculation.

## 6. Variable-driven symbols

- Proportional area: `d = d_ref·√(z/z_ref)`. Range-mapped area: `t = (z−zmin)/(zmax−zmin)`, `d = √(dmin² + t(dmax²−dmin²))`. Never interpolate diameter. Non-circular shapes scale by filled area. Degenerate domain: fixed size and a notice.
- Categorical mappings are keyed by category ID. Size and colour legends are combined only for the same discrete mapping, and legend symbols use the plotted mapping.
- Origin-to-each vectors are separate segments. A zero origin cannot sit on a log axis; require an explicit valid origin.

## 7. Heatmap, composition

- Replicate reduction, then normalisation, then colour scaling. Geometric mean rejects non-positive values. Percent CV at zero mean is undefined. Zero denominator gives missing with a notice. Auto min/max ignores missing and excluded cells. Interval colours use `[b(i), b(i+1))` with an inclusive final maximum. Reversing colours does not reverse row order. Labels name which value they show. Gaps are layout objects.
- Weights must be finite, nonnegative, with a positive included total. Hiding a part keeps it in the denominator; excluding removes it. Zero parts keep their ID, with no fabricated slice. A supplied denominator above the included sum shows the remainder or is rejected. Slice angle `2π·w/total`.
- Stacks: an additive component's height is its own value; positive and negative accumulate separately. Normalised stacks reject negatives; an all-zero denominator is undefined. Component errors are not the total's uncertainty.
- Nested data: group uncertainty comes from unit summaries, with equal weight per independent unit. n counts units.
- Counts: nonnegative integers; cross-tabulate after exclusions; no chi-square or effect-size report.

## 8. Survival

- Sort and combine ties. At event time `tⱼ`: `nⱼ` at risk just before, `dⱼ` events, `cⱼ` censored. `S(t) = Π(1 − dⱼ/nⱼ)`. The event decrement applies before tied censored subjects leave; censor marks at a tied time sit at the post-event level.
- Greenwood: `G = Σ dⱼ/[nⱼ(nⱼ−dⱼ)]`, `SE(S) = S·√G`. For `0 < S < 1`, `g = ln(−ln S)`, `SE_g = √G/|ln S|`, `z = Φ⁻¹(1−α/2)`: lower `exp(−exp(g + z·SE_g))`, upper `exp(−exp(g − z·SE_g))` (log-log, default). Symmetric limits `S ± z·SE` are clipped to [0, 1]. Limits at S = 0 or 1 are omitted; the band stops at the last finite bound.
- Cumulative event `F = 1 − S`, limits `[1−upper, 1−lower]`. Not competing risks. Median is the first time `S ≤ 0.5`, else "not reached". No events: S stays 1.
- Unknown status codes are invalid, not censored. Event at time 0 is allowed with explicit pre and post states.

## 9. ROC

Not planned (dropped by decision, 1 November 2026); the section number stays so that the others do not move.

## 10. Fitted and generated curves

> **Superseded on 29 November 2026 for fits.** A fit is the linear regression of section 19g (`lm` in R); the nonlinear models, the worker and the browser fitting listed below were removed, so the models, solver and band rules of this section describe what was dropped. Generated functions are not built.

- A fit is a chart-bound producer of a curve and optional uncertainty. Raw observations remain a separate layer. The displayed X range never changes the fit domain. Visual log axes do not select log fitting. Separate fit per series; no global fit.
- Models (P): `linear`, `polynomial` (degree 2-6, X normalised internally), `exp_decay`, `exp_association`, `exp_two_phase`, `gaussian_peak`, `hyperbola`, `hill_4pl`, `asymmetric_5pl`, `custom` (validated expression; no code execution or I/O). Distinguish raw concentration X from a precomputed log so logs are not applied twice.
- Linear least squares uses a stable solver. Nonlinear: bounded, convergence-checked, reproducible start. Scaling, fixed values and bounds belong to the calculation identity. A failed or singular fit is never shown as converged. Defaults: 1000 iterations, tolerance 1e-8, 150 curve segments.
- Linear bands: `s_r² = RSS/(n−p)`, `V = s_r²(X′X)⁻¹`, mean SE `√(vVv′)`, t quantile with `n−p` df; prediction SE `√(vVv′ + s_r²)`. Nonlinear: local Jacobian, `SE(x) = √(JVJ′)`, labelled approximate and pointwise. Parameter intervals (including profile likelihood) are not curve bands.
- Bands are unavailable with no residual degrees of freedom, a singular covariance, failed convergence or an unsupported variance model. The centre curve may remain with a warning. Repeats are not silently treated as independent. Weights are declared as known inverse variances or relative weights.
- Generated functions: one curve per parameter set; adaptive sampling to a screen tolerance with a vertex limit; split at poles and undefined values; derivatives and integrals are separate named layers.

## 11. Diagnostics and recipes

- *Status, 31 October 2026: the forest plot is built as a gallery preset: a grouped table "Mean (or median), Upper/Lower limits" drawn as lines over categories turned horizontal, with the typed estimates and limits, a dashed null line at 0 (differences) or 1 (ratios, on a log axis), no pooling and no weights. The summary diamond is built for the rows the owner ticks (explicitly supplied, as the rule says): it runs from the lower to the upper limit of the row, centred on its estimate.*
- Forest: supplied intervals only, no pooled effect, no weight manufactured from n. Null value 0 (differences) or 1 (ratios). Diamond for an explicitly supplied summary row.
- Offset traces: per-series display offsets, disclosed; not cumulative unless generated so.

## 12. Axes

- One X scale and at most two value scales. Linear, log10, log2, ln, normal-probability (`Φ⁻¹(p)`, `0 < p < 1`). Log axes need positive coordinates; omit invalid marks with a warning, never substitute a small number. Log changes visual coordinates only.
- Auto range includes error endpoints, whiskers, baselines and curve bounds. A clipped point is not excluded. Percent formatting must not multiply by 100 twice.
- Minor ticks: log10 uses mantissas 2-9; log2 and ln need their own subdivisions. Category axes have no numeric controls.
- Dates, instants and durations are distinct types (built for the X axis of XY charts, section 17).
- A reference identity line is `Y = X`, not a screen diagonal. Reference regions are axis-aware bands, not uncertainty. The editor's alignment grid is never exported.
- Broken axes: up to two breaks, continuous axes only; split and clamp every primitive at each segment boundary, never bridge. Reversed plus segmented is rejected. Scale bars on nonlinear axes need an explicit endpoint pair or ratio label.

## 13. Comparisons (removed)

Comparison brackets joined to data sets were removed on 14 November 2026; the number stays so that the others do not move. A bracket of the Graphics menu carries the user's own text (it may hold a result token, section 18): no test is calculated and no p-value is supplied or adjusted.

## 14. Theme (P unless noted)

The sizes are the defaults of `src/model/defaults.ts`, in pt of the drawing (1 px = 0.75 pt). Until 14 November 2026 this table gave half of each size (14 pt text, 5.6 pt ticks, a 6 pt symbol): the code had been set to twice those sizes, so that a chart at its usual size reads well, and the code is the reference.

| Token | Value |
|---|---|
| Font | Arial, Helvetica, sans-serif (one list; the export dialog says which family a missing font falls back to) |
| Axis title | 28 pt bold |
| Tick labels | 26.6 pt bold |
| Chart title | 33.6 pt bold |
| Legend text, point labels | 22.4 pt regular |
| Major / minor tick | 11.2 pt / 5.6 pt |
| Axis stroke, data line | 4 pt |
| Symbol / symbol border | 12 pt / 3 pt |
| Error stem / cap length | 4 pt / 10 pt |
| Bar, box and violin border | none (0 pt; a setting) |
| Band fill opacity | 0.20 |
| Background, text | white, black; grid and full frame off |

Default palette: Science (AAAS) of the ggsci set (user guide, "Colour palettes"); the Okabe-Ito colours that this section once called the seed palette are "Colourblind-friendly", one of the earlier palettes kept so that saved graphs open. Choosing a palette takes the colours set by hand away, so that the palette governs. Palette overflow repeats with distinct shapes and a warning (not checked on 14 November 2026). One pinned sans-serif font list is used and fallbacks are disclosed in the export dialog.

## 15. Acceptance fixtures

Exact and rational values keep exact tolerance; ordinary finite summaries target 1e-10 relative.

| Test | Input | Expected |
|---|---|---|
| Arithmetic summary | 1,2,3,4,5 | n=5; mean 3; SD √2.5; SEM √0.5 |
| Mean 95% CI | same | about [1.03675684, 4.96324316] (t, 4 df) |
| Type-6 quartiles | 1..8 | 2.25, 4.5, 6.75 |
| Tukey whisker | 1..8, 30 | Q1 2.5; Q3 7.5; upper fence 15; upper whisker 8; 30 outside |
| Geometric summary | 1, 10, 100 | mean 10; GSD 10; limits [1, 100] |
| Median CI, n=5, 95% | five values | min-max covers 93.75%; finite 95% CI unavailable |
| Median CI, n=6, 95% | six values | min-max covers 96.875% |
| Histogram edges | 0,1,2,3 with edges 0,1,2,3, final inclusive | counts 1, 1, 2 |
| ECDF ties | 1,1,2,3 | F(1)=0.5, F(2)=0.75, F(3)=1 |
| Bubble area | z=10,15,20; d 10..20 | 10, √250 (about 15.8113883), 20 |
| Nested weighting | unit A [0,0,0]; unit B [10] | equal-unit mean 5, not pooled 2.5 |
| Survival ties | (1,event),(2,event),(2,censor),(3,event) | S 0.75, 0.5, 0; median 2 |
| No-event survival | three censored | S stays 1; median not reached |
| Exact line | X 0,1,2; Y 1,3,5 | intercept 1; slope 2; zero residual |
| Log endpoint | centre 2, interval [−1, 5] on log Y | keep centre; clip or suppress the endpoint; warning |
| Date to days | 2025-03-04; 2000-02-29; 1900-02-29 | 20151 days from 1970-01-01; 11016; refused (1900 is not a leap year) |
| Time with an offset | 2025-03-04T12:30:00+02:00 and 2025-03-04T10:30:00Z | both 1741084200 s; both counted in the note "converted to UTC" |
| Time without a zone | 2025-03-04T10:30:00 | 1741084200 s, no note; the same on every machine time zone |
| Zones mixed | 2025-03-04T10:30:00, then 2025-03-04T10:30:00Z | the second is refused |
| Calendar ticks, a year | dates 2024-01-01 to 2025-01-01 | ticks on 1 Oct 2023, then every third month, to 1 Apr 2025 |
| Calendar ticks, a month | dates 2025-03-03 to 2025-03-31 | ticks on Mondays, 24 Feb to 7 Apr |
| Calendar ticks, years | dates 2015-06-15 to 2024-06-15 | ticks on 1 January of 2014, 2016 ... 2026 |
| Duration | 1:30:00 in a column of hours, minutes, seconds | 1.5, 90, 5400 |
| Composition zero total | weights 0, 0 | that row is not drawn (no angle, percent or fabricated slice) and a warning names it; other rows still draw |

Status of the fixtures above, 1 November 2026 (a row is "tested" when a unit test holds the stated values, written from outside the code under test). Every row is tested:

| Tested |
|---|
| Arithmetic summary, mean CI, type-6 quartiles, Tukey whisker (fence 15 pinned), geometric summary, median CI n=5 and n=6, histogram edges, ECDF ties, bubble area, nested weighting, survival ties, no-event survival, exact line, log endpoint (geometry; the warning text was not checked), composition zero total, the eight date, time, zone, tick and duration rows |

Interaction and applicability tests:

- Absent controls matter as much as present ones: a bar has error stems but no curve ribbon; a box has whisker rules but no SEM; a supplied-summary violin is blocked; a category axis has no log scale; a heatmap has a colourbar but no second value axis; a pie has no numeric-axis inspector.
- Switching error bars to a band keeps the bound calculation. Hiding the centre path leaves a valid band.
- Rotating a categorical chart rotates errors, labels and roles together.
- Reordering categories keeps custom point styles, pairs and legend labels on the same IDs.
- Undo of a theme edit leaves data edits. A data change updates labels and comparison results together. An invalid property keeps the last valid render.

## 16. Open fidelity items (U)

Exact palette arrays; symbol outlines and font metrics; automatic ranges, ticks and label collision; strip-plot packing (`standard`, `classic`, `expanded` must be deterministic, seeded and versioned, with no value-axis jitter); violin kernel behind the named levels; default bar widths and legend spacing; solver and band details for every model; full domain-specific equation libraries (out of scope); advanced post-hoc or multi-factor p values (render supplied results only). Before calling a feature matched, record a fixture with data, settings, size in pt, font identity and expected result.

## 17. Dates, times and durations

Built for the X column of an XY table (29 October 2026). Y columns, survival, histogram and category axes are not.

**What is stored.** A column holds numbers, as every column does. The type of the X column (`Group.time`, `{kind, unit}`) says what they mean; setting it never changes a number.

| Type | Stored as | Written as |
|---|---|---|
| `date` | whole days since 1970-01-01 (proleptic Gregorian, years 0001 to 9999) | `2025-03-04` |
| `datetime` | seconds since 1970-01-01T00:00:00, a fraction to a microsecond (exact within about 270 years of 1970; at the far ends of the years 1 to 9999 a double holds it to about 30 microseconds, so a fraction there is rounded to that) | `2025-03-04T10:30:00` (a space is read too) |
| `time` | seconds since midnight, 0 up to 86400 (hours 0 to 23; no date, no zone) | `14:30`, or `14:30:05` when seconds are written |
| `duration` | a length in the unit of the column (days, hours, minutes or seconds) | `1:30:00` (hours may pass 24) |

Dates are counted with integer calendar arithmetic. `Date` and the machine's time zone are never used for values, so a file reads the same everywhere, with one opt-in exception: a `datetime` column with `zone: "local"` (X type… → Time zone). It still stores the instant in UTC, but reads a time written without an offset as the wall clock of the computer, shows every value as that clock reads (daylight saving included) and puts the axis ticks on local boundaries; the same file shows other text on a computer in another zone (an exported graph carries the labels of the computer that exported it). A time skipped by the clocks going forward is read as the hour after.

**Reading (ISO 8601 first).**
- A date column takes `YYYY-MM-DD` only; a datetime column takes a date, `T` or a space, and `hh:mm` or `hh:mm:ss[.ffffff]`. A date in a datetime column, or a time of day in a date column, is refused, not completed or cut. Nothing else is guessed (`03/04/2025`, `4 March 2025`, `2025-3-4`, `2025-03`, `20250304` are refused with the form to use). A month or day that does not exist, a leap second (:60), 24:00 and more than six fraction digits are refused.
- A duration is `H:MM[:SS[.f]]`, an ISO 8601 duration (`PT1H30M`, `P1DT2H`, `P2W`; years and months are refused, since they have no fixed length), or a number with an optional unit (`90 min`, `1.5h`, `2d`). A bare number is in the unit of the column.
- Empty is missing, never zero.

**Time zones (decided 29 October 2026).**
1. A time written **without** a zone is a wall-clock reading. It is stored as it is, as if it were UTC, and shown again as it is. It is not read as the machine's local time.
2. A time written **with** an offset (`Z`, `+02:00`, `+0200`, `+02`) is an instant. It is converted to UTC when it is read, and the paste, import or edit says how many were converted ("2 times had a UTC offset and were converted to UTC (times are stored and shown in UTC)"). Nothing is converted silently.
3. A column is all one or all the other. In a paste or an import, the cells that differ from the first filled cell are refused, since they would put readings of different clocks on one axis.
4. Times are always shown and written in UTC, with no zone designator, so a file that was written reads back to the same numbers (an offset that was converted is not restored). The axis is in UTC and has no daylight saving: every day is 24 hours.
5. A date has no zone and no conversion.

**Writing.** A value that cannot be written in its form is written as the next form that can, never rounded: a date column with a fraction of a day shows a date and time, a number outside the years 0001 to 9999 shows as the number. Durations are shown to a microsecond with trailing zeros dropped.

**Axis.**
- Dates and times: ticks fall on calendar boundaries in UTC, never at an even number of days from the first value. The steps are 1, 2, 5, 10, 15, 30 seconds; 1, 2, 5, 10, 15, 30 minutes; 1, 2, 3, 6, 12 hours; 1 day; 1 week (Monday); 1, 3, 6 months (on January, April, July, October for 3); 1, 2, 5, 10, 20, 50 ... years (on years divisible by the step). A date axis starts at 1 day. The step is the one nearest the wanted spacing (about 120 pt) whose labels still fit between ticks.
- Labels name the boundary and always carry the year: `2025`, `2025-03`, `2025-03-04`, `2025-03-04 10:30`, `2025-03-04 10:30:15`. A value that is not a boundary (the end value of a short stretch of a broken axis, an extra tick) is written in full.
- Durations are not a calendar: ticks are multiples of 1, 2, 5, 10, 15, 30 seconds, minutes or hours (2, 3, 6, 12 hours), then 1, 2, 5 times a power of ten days, counted from zero. Labels are `h:mm`, `h:mm:ss` below a minute, and `N d` for whole-day steps. Minor ticks are evenly spaced.
- The range is the data and 5% each side, then out to the ticks, as for a numeric axis. A single value gets a day (date), an hour (time) or one unit (duration) on each side. Zero is never added to the range. Limits set by hand are in the unit of the column and are typed as dates in the inspector; a pair that cannot be one is ignored with a warning.
- **Log:** a time axis is linear. A log scale set on it is not applied and a notice says so.
- **Breaks and reversal:** as on a numeric axis (a broken axis is not reversed). Ticks are only where there is axis; a stretch with no boundary gets its end values.
- **Not used, and said so:** a major tick interval (the ticks follow the calendar), minor ticks on a date or time axis.
- **Fitted lines** are not drawn on a time X axis (a fit needs numbers; the X values are 1.7 billion seconds from an arbitrary origin). Equal units are not applied.
- The tooltip of a point writes its X as a date, time or duration.

**File.** `time` on the first column of an XY table: `{"kind":"date","unit":"d"}`, `{"kind":"datetime","unit":"s"}`, `{"kind":"duration","unit":"s"|"min"|"h"|"d"}`. Optional, so a file without it opens as before and no migration step is needed; no version change. A `time` that is not one of these, or on any other column, refuses the file. An older program ignores it and reads the numbers as plain ones.

**Not built (29 October 2026):** a type on Y columns, survival times, histogram values and the other tables; a date as the axis of a category chart; a major tick interval in calendar units (every 2 weeks); minor ticks on dates; local time zones and daylight saving; locale date forms; week numbers; Fill series, annotations and shapes in dates (they take numbers in the stored unit); the Results sheet and a fit on dates.

Fixtures: section 15 (dates to days, offsets, zones, ticks). The tests are `src/util/timeColumn.test.ts`, `src/chart/shared/axes/timeAxis.test.ts`, `src/chart/xy/xyTime.test.ts` and `src/ui/data/timeCells.test.ts`; the reference values are Unix times and day numbers known from outside the code.

## 18. Guides and results in text (XY and others)

Built 29 October 2026, tested on the model and in the SVG export (the reference values are worked by hand or are geometric properties). Controls not tried in a browser.

**Results in text.** A text of a figure (an annotation, a reference line label, the text of a shape) may hold `{{stat Name}}` or `{{stat Name|d}}`: `stat` is n, sum, mean, sd, sem, median, min or max, `Name` a data set (its table name or the name shown on the chart, case ignored; a table with one data set needs none) and `d` the decimals. The value is the descriptive statistic of the values of that data set with excluded values left out, as in every calculation (SD and SEM need two values). It is filled each time the graph is drawn, so it follows the data. A token that cannot be filled (no such data set, no values) stays as typed and the chart warns. Fixture: values 2, 4, 4, 4, 5, 5, 7, 9 give mean 5, SD √(32/7), SEM SD/√8, median 4.5. A reference line bound to a result (`valueFrom`) is drawn at it; when it is unavailable the line is not drawn and a notice says so.

**X error bars** (XY table layout `xerror`: Y, Y error, X error; plus or minus). The bar runs from X − e to X + e (one side only, when the error direction setting says so). A negative error draws no bar and is counted in a notice; an empty one is no bar and no notice. On a log axis an end at or below 0 is drawn at the low end and counted as clipped; on a broken axis a bar with an end in the omitted range is not drawn and is counted. They enter the axis range unless kept out. The OP-008 check (centre inside its limits) does not apply, since the error is given as plus or minus.

**Oblique reference lines.** `y = intercept + slope · x` (the identity line is slope 1, intercept 0), drawn from where it enters the plot to where it leaves, sampled on a log axis, cut at the omitted range of a broken axis. A line that misses the plot is skipped with a notice. **Equal units** widens the axis with more room until one unit has the same length on both (pt per unit equal; the identity line then runs at 45 degrees). A limit set by hand is kept; with both limits of that axis fixed, or on a log, broken or time axis, it is not applied and a notice says so.

**Extra ticks and regions.** An extra tick (value, optional text, at most 12) is merged among the automatic ticks, replaces a minor tick it lands on and carries a gridline when the grid is on; a value outside the range, in an omitted range or at or below 0 on a log axis is skipped with a notice. A region is a band between two values of an axis, cut to the axis range and pieced around gaps; one with nothing left is skipped with a notice; on a log axis a limit at or below 0 reaches to the edge. Regions do not enter the axis range.

**Right Y axis on XY charts.** A series bound to the right axis is scaled on it (points, lines, bars, spikes, areas, error bars, the fit curve). The right axis has its own range, log scale, reversal and limits, and no breaks. Reference lines, regions, extra ticks and annotations in data units use the left axis. A bracket joining two series on the right axis uses its scale; one joining series on different axes is skipped with a notice.



**Heat map intervals.** `steps` (2 to 12) cuts the scale into equal intervals and `breaks` (up to 11 edges) into the intervals you give, which win; an interval takes the scale colour at its middle; intervals are `[b(i), b(i+1))` with an inclusive final maximum (section 7). Missing, excluded and out-of-range cells each have a mark and, for the last two, a colour of their own; a cell is excluded only when it has no value left after exclusion.

**Large graphs (preview only).** Above 100 000 dots the screen preview of a column-family graph merges consecutive opaque dots of one look into paths per 12 pt square (dots with transparency are not merged); every dot keeps its position. The export, thumbnails and layouts draw every dot, and a note says the preview is simplified. Dots are counted only on points layers that are shown.

## 19. One-sample tests (calculated by R)

The first statistical tests (28 November 2026). R calculates them on the server with the rstatix package (`scripts/plumber2.R`, `POST /v1/run`, protocol 1, contract version 3); the app builds the input, runs the test when its settings are chosen and again when its table or settings change, and writes the interpretation (`src/model/inference/`). Results are not stored. The file side is in [FILE_FORMAT.md](FILE_FORMAT.md) (Statistical tests).

- **Input.** A column table: each column is one sample, each value one independent unit (the options window says so). Empty cells and excluded values are left out and counted; the column names are not sent. Other table kinds are refused with a reason. **D** for the tests, **P** for the rest.
- **Choice.** The user chooses the procedure in the options window before the first run: the t test is about the mean, the Wilcoxon signed-rank test about the location (pseudo-median) of values assumed symmetric about their centre. Shapiro-Wilk (`stats::shapiro.test`, which rstatix wraps) of each column, and of the logarithms of its values (lognormality, only when all values are above 0), is reported beside the result when the option normality is on (the default for this test), for information, and never chooses the test (choosing from a preliminary test on the same data changes the error rate of the whole procedure). **P**
- **t test.** `rstatix::t_test(value ~ 1, mu, alternative, conf.level, detailed = TRUE, effect.size = TRUE)`, which calls `stats::t.test`: t, df = n − 1, p, the mean with its interval (one-sided: open at one end), and Cohen's d = (mean − μ₀) / SD with rstatix's magnitude (negligible, small, moderate, large). No interval for d. At least 2 values. **D** (R, rstatix)
- **Wilcoxon signed-rank.** `rstatix::wilcox_test(value ~ 1, mu, alternative, conf.level, detailed = TRUE)`, which calls `stats::wilcox.test(conf.int = TRUE)` with R's defaults (ties are exact equalities; rstatix does not pass `digits.rank`). In R 4.6 (read in its source): under 50 values the exact test, where values equal to μ₀ keep their rank and add nothing to V (Pratt) and the p-value with ties or such values comes from the distribution conditional on the ranks; from 50 values the normal approximation with a continuity correction, where values equal to μ₀ are left out (Wilcoxon). The estimate is the pseudo-median (Hodges-Lehmann), with an interval whose level an exact test reaches only approximately (rstatix does not return the level reached; the methods say so). Effect size: the matched-pairs rank-biserial correlation (R+ − R−) / (R+ + R−) with the ranks R used, worked out on the server (rstatix's one-sample effect size needs the coin package). **D** (R, rstatix), **P** (r)
- **Several columns.** Each column is tested on its own. Holm's adjustment (`rstatix::adjust_pvalue`) over the columns tested is optional (it controls the family-wise error rate); without it the interpretation says the p-values were not adjusted. **P**
- **Verdicts.** The interpretation compares p (adjusted when Holm is on) with α = 0.05 and says "the data do not show …, which is not evidence that it equals μ₀" when p > α. Asterisks are a display rule chosen in Options (default: three levels, set in Settings → Statistics), not sent to R: four levels (≤ 0.05 `*`, ≤ 0.01 `**`, ≤ 0.001 `***`, ≤ 0.0001 `****`, else `ns`), three levels (< 0.05 `*`, < 0.01 `**`, < 0.001 `***`, else `ns`) or none; they are shown for the P values (the adjusted one with Holm) and for both Shapiro-Wilk tests. **P**
- **Checked.** Against values worked out without R (`src/model/inference/oneSampleReply.test.ts`): t, df, p, the interval of the mean, d, Holm, and for Wilcoxon V, the exact p over all sign patterns, r and the pseudo-median, on Student's sleep data (also the published t = 1.3257, p = 0.2176 of drug 1). Shapiro-Wilk is checked against R only. Contract 1 (the same day, before rstatix) also gave a noncentral-t interval of d and rounded ties to 7 digits.

## 19b. Tests of two groups (calculated by R)

A test of two groups compares two columns at a time (contract version 5; `scripts/plumber2.R`, procedures `two_sample_t` and `two_sample_wilcoxon`, rstatix 1.1.0).

- **Input.** The browser sends one comparison, of the first two columns of a column table, by ID (the server accepts several comparisons in one request, each tested on its own, and a Holm `adjust` over them; the browser uses neither since 29 Nov 2026). Independent groups: empty and excluded values are left out and counted in the browser. Paired groups: the values of a row of the two columns are one pair; a row with an empty or excluded value in either column is left out whole, and the rows left out are counted; the server refuses two groups of different sizes when paired. A comparison with a group of fewer than 2 values (t test) or no value is not tested and says why.
- **t test.** `rstatix::t_test(value ~ group, paired, var.equal, alternative, conf.level, detailed = TRUE)`, which calls `stats::t.test`: Welch's by default (fractional df), Student's with `var.equal`, the paired test about the differences (df = pairs − 1). The option `variances` is `welch`, `student` or `levene`: for independent groups `rstatix::levene_test(value ~ group)` (Levene's test centred on the medians, the Brown-Forsythe form) is always run and reported; with `levene` it chooses Student's test when its p-value is above 0.05 and Welch's otherwise, or when it cannot be calculated (with a warning). Choosing the test from a test of the variances changes the error rates of the result, so Welch's is the default. The estimate is the mean of the first group minus the second, with its interval; the standard error of the difference is worked out here (Welch: √(s₁²/n₁ + s₂²/n₂); Student: pooled; paired: sd(d)/√n). Effect size: `rstatix::cohens_d(hedges.correction = hedges)` (Hedges' g = d × J, J = 1 − 3 / (4 df − 1), df = n₁ + n₂ − 2, or pairs − 1): the difference over the pooled SD (Student), over the root mean square of the two SDs (Welch), over the SD of the differences (paired), with rstatix's magnitude. Its confidence interval (two-sided, at the level of the analysis, whatever the sides) is worked out here, because rstatix's own is a random bootstrap: with t = d / √h, h = 1/n₁ + 1/n₂ (1/n for pairs), the noncentrality parameters at which the noncentral t distribution (df = n₁ + n₂ − 2, or n − 1) puts t at the two tails, times √h: exact for the pooled-SD d (Student) and the d of pairs; for Welch's d (root mean square of the SDs) there is no exact interval, so d ± z √((n₁ + n₂)/(n₁n₂) + d²/(2(n₁ + n₂))) (Hedges and Olkin) is used, and the reply says which (`intervalMethod`). The interval of g is the interval of d times J.
- **Wilcoxon.** `rstatix::wilcox_test(value ~ group, paired, alternative, conf.level, detailed = TRUE)`, which calls `stats::wilcox.test(conf.int = TRUE)`: for independent groups W (the Mann-Whitney U of the first group), the Hodges-Lehmann estimate of the location shift (the median of the differences between a value of the first group and a value of the second) and its interval; the p-value is exact when both groups have under 50 values, ties included (R 4.6 gives the exact distribution conditional on the ranks, `calculation` "exact, conditional on the ranks"; for 1, 1, 2 against 2, 3, 4 it is W = 0.5, p = 0.2, where the normal approximation would give 0.1157), and the normal approximation with a continuity correction from 50 values in a group (before 29 Nov 2026, contract 11, the label said normal approximation for every tied sample, and the methods text said exact only without ties). Effect size: the rank-biserial correlation 2U/(n₁n₂) − 1, worked out here (rstatix needs the coin package for it). Paired: the signed-rank test of the differences, V, the pseudo-median of the differences, and the matched-pairs rank-biserial r, with the same handling of zero differences (Pratt, under 50 pairs) as in the one-sample test (`signed_rank_details`, shared).
- **Several comparisons.** The server tests each on its own, with an optional Holm adjustment over the comparisons tested; the app sends one comparison and no adjustment.
- **Shapiro-Wilk.** For information only: of the values of each group (`normality`, on by default) and, as its own option (`lognormality`, off by default), of their logarithms; of the differences when paired (no lognormality).
- **Checked.** Against R's own results for Student's sleep data (Levene F = 0.2482, df 1 and 18, p = 0.6244; the Student's d interval −1.739 to 0.0955, which agrees with the noncentral-t interval of the effectsize package; `t.test(extra ~ group, data = sleep)`: t = −1.8608, df = 17.776, p = 0.07939; paired: t = −4.0621, df = 9, p = 0.002833), and the R script the app writes gives the same numbers as the server (`src/model/inference/twoGroupReply.test.ts`).

## 19c. Tests of three or more groups (calculated by R)

A test of three or more groups compares every column of a column table (contract version 6; `scripts/plumber2.R`, procedures `anova` and `kruskal`, rstatix 1.1.0).

- **Input.** Each column is a group, by ID; empty and excluded values are left out and counted in the browser; a column without a value is not sent and is named in the notes. At least 2 groups with values, and more values than groups, or the overall test says why it has no result (the Levene test and the post-test are still tried).
- **One-way ANOVA.** `rstatix::anova_test(value ~ group)` (the classic F test) or `rstatix::welch_anova_test` (Welch's, fractional denominator df). rstatix rounds the F and p of both to 3 decimals, so the numbers reported are those of `stats::oneway.test(var.equal)`, whose F test is the same, at full precision; rstatix's table is what R's output shows. The effect size is eta squared from `rstatix::eta_squared(aov(value ~ group))` (sum of squares between over total; for Welch's ANOVA it is that of the classic ANOVA, and says so). `rstatix::levene_test` (centred on the medians) is reported for information.
- **Kruskal-Wallis.** `rstatix::kruskal_test` (H, df, p from the chi-squared distribution; ties corrected as `stats::kruskal.test` does) and `rstatix::kruskal_effsize`, eta squared of H = (H − k + 1) / (n − k), with rstatix's magnitude word (no interval: the bootstrap one is random).
- **Post-test of every pair.** Run whether or not the overall test is significant (the Interpretation says when it was not). The difference is the second group minus the first, as `tukey_hsd` and `TukeyHSD` give it. *Tukey HSD* (`rstatix::tukey_hsd`; difference of means, interval at the level, p adjusted through the studentized range distribution), *Games-Howell* (`rstatix::games_howell_test`; the same with Welch's df, for unequal variances; a group with fewer than 2 values gives NA for its pairs), *pairwise t tests* (`rstatix::pairwise_t_test(pool.sd = TRUE, p.adjust.method = "holm")`: raw and Holm-adjusted p; the difference of the means is worked out from the groups, with no interval), *Dunn's test* (`rstatix::dunn_test(p.adjust.method = "holm", detailed = TRUE)`: z, raw and Holm-adjusted p; the estimate is the difference of the mean ranks).
- **Shapiro-Wilk.** For information only: of the values of each group (`normality`, on by default) and, as its own option (`lognormality`, off by default; contract 7), of their logarithms.
- **Checked.** Against R's own results for R's PlantGrowth data (`oneway.test`: F = 4.846, df 2 and 27, p = 0.01591, and Welch's F = 5.181, df 2 and 17.13, p = 0.01739; eta squared 0.2641; Levene F = 1.119, p = 0.3412; `kruskal.test`: H = 7.988, p = 0.01842, eta squared of H 0.2218; the Tukey, Games-Howell, pairwise t and Dunn tables of rstatix), taken from replies of the server (`src/model/inference/multiGroupReply.test.ts`).

## 19d. Correlation (calculated by R)

A correlation tests the X column of an XY table against each Y series, or every variable of a column, grouped or XY table against every other (contract version 10; `scripts/plumber2.R`, procedure `correlation`, rstatix 1.1.0).

- **Input.** The pairs of a row: X and Y of the same row; a row with either empty or excluded is left out and counted in the browser. Replicates are pooled: every replicate column of a series is a point of its own, paired with the X of its row (the points are then not all independent, and the Interpretation says so). A table of means and spreads is refused (the values themselves are needed); with a size or an X error beside Y, the Y column is used. A series with no pair is not sent and is named in the notes. A series needs at least 3 pairs, and X and Y each need some variation (not all values equal: values near 1e-200 vary), or it says why it has no result. The mean of the replicates of a row is the mean of the stats layer (`meanOf`), which does not overflow: two replicates of 1e308 are 1e308, where a plain sum is Infinity and JSON would send it to R as an empty cell.
- **Every variable against every other.** Column tables (each column a variable), grouped tables (each series a variable, a value for each row, which is a category) and XY tables with the option (X and each Y series are variables). A pair has no result when fewer than 3 rows have both values (`too_few_pairs`) or when one of its variables is the same in every row used (`constant_x`, `constant_y`: a constant column of any length, 100 values included, has no correlation with anything); the reply says which, and the Interpretation and the notes say it in those words and name the variable. The diagonal of the matrix is 1 for a variable that varies and NA for one that does not, since a constant has no correlation, not even with itself. A series with replicates is one value in each row, the mean of its replicates, so that a pair is a row and the pairs are independent (X against each Y still pools the replicates). For each pair the rows where both values are present are used (pairwise-complete), and the number of pairs is reported; a pair with fewer than 3 says so. At most 30 variables (435 pairs); the p-values can be adjusted by Holm over all the pairs. The sheet is the matrices of the coefficient, the P value (and the Holm-adjusted one, with the asterisks) and the number of pairs; the intervals are not in the matrices and are in the R output.
- **Numbers.** From `stats::cor.test(method, alternative, conf.level, exact = NULL)`; `rstatix::cor_test` gives the table R prints, but it rounds the coefficient to 2 decimals, so the numbers are not taken from it.
- **Pearson.** r, t on n − 2 df, p; the interval is cor.test's (Fisher z, 4 pairs or more, open at one end for a one-sided test); r squared.
- **Spearman.** rho, S; the p-value is exact for no ties (R's `prho`: enumeration up to 9 pairs, an Edgeworth series approximation from 10 to 1289) and a t approximation with ties or from 1290 pairs. R gives no interval: the interval here is an approximation, Fisher z with the Bonett-Wright standard error sqrt((1 + rho² / 2) / (n − 3)), at 4 pairs or more, and says so.
- **Kendall.** tau-b, T (exact below 50 pairs without ties) or z (normal approximation); no interval.
- **Several series.** Each is tested on its own; Holm's adjustment over the series tested is optional. A series or pair that cannot be tested is skipped and the others go on, in the server and in the R script the app writes (which tests a pair only when it has 3 rows with both values and some variation in each, and catches any other error of one pair).
- **Not checked against other programs.** The p-values and the Spearman interval are not compared with GraphPad Prism's: Prism's exact permutation p-value for few pairs and its Spearman interval may differ from R's algorithms.
- **Checked.** Against R's own results for x = 1 to 10 against two series (`cor.test`: Pearson r = 0.9806, t = 14.159 on 8 df, p = 6.022e-07, interval 0.9175 to 0.9956; the second series r = −0.7676, p = 0.009541; Spearman rho = 0.9758, S = 4, and with ties rho = −0.7768, p = 0.008213; Kendall tau = 0.9111, T = 43, p = 2.976e-05, and with ties tau-b = −0.6441, z = −2.535, p = 0.01124; the Spearman interval 0.8618 to 0.9960 from the formula above), taken from replies of the server (`src/model/inference/correlationReply.test.ts`).

## 19e. Contingency tables: response rate (calculated by R)

The first analysis of a contingency table: the proportion of each group that has one outcome, with a confidence interval (contract version 12; `scripts/plumber2.R`, procedure `response_rate`, base R only); the comparison of two groups follows it.

- **Reading the table.** Rows are outcomes and columns are groups of subjects (a column is one whole, as in a pie chart). The rows used are those up to the last one with a count or a title. A cell must be a whole number of 0 or more; an excluded cell, a negative or a fractional count is refused with its place (never guessed). An empty cell in the rows used counts as 0, and the notes say how many did. A column whose total is 0 is not sent and is named in the notes.
- **The response.** One row (the first unless another is chosen). For a group, x is the count of that row and n the total of its column, so the other outcomes, however many, are "without the outcome". The proportion is x / n.
- **Clopper-Pearson.** `stats::binom.test(x, n, conf.level)$conf.int`: the exact interval, conservative (its coverage is at least the level); 0 to the upper limit when x = 0 and the lower limit to 1 when x = n.
- **Wilson score.** `stats::prop.test(x, n, conf.level, correct = FALSE)$conf.int`, the score interval without a continuity correction. The test of p = 0.5 that prop.test also makes is not used, and its chi-squared warning is not passed on.
- **Agresti-Coull.** With z = qnorm((1 + level) / 2), n' = n + z², p' = (x + z² / 2) / n': p' ± z · sqrt(p' (1 − p') / n'), cut to 0 and 1. Written in base R in the server and in the script of the app.
- **Printed output.** R's own print of binom.test or prop.test for each group (including its test of p = 0.5, which the sheet does not show), or of the Agresti-Coull data frame.
- **Checked.** Against R's own values for 8/20, 0/10 and 15/15 at 95%: Clopper-Pearson 0.19119 to 0.63946, 0 to 0.30850 and 0.78198 to 1; Wilson 0.21881 to 0.61342, 0 to 0.27753 and 0.79612 to 1; Agresti-Coull 0.21826 to 0.61397, 0 to 0.32089 and 0.76144 to 1 (the last worked out apart from R, in JavaScript, from the formula above). Not compared with GraphPad Prism.
- **Not done.** Several outcomes at once. Paired and matched designs are a separate analysis, below (section 19f).

### 2 × 2 comparison (procedure `two_by_two`, contract version 13)

The first two columns of the table are the groups, in that order (the others are not used and the notes say so); the response is one row against all the others, so each group is x with the outcome and n − x without it. The table given to R has the groups as rows and "with" and "without" as columns.

- **Risk difference.** The response rate of the first group minus that of the second, with the interval of `stats::prop.test(c(x1, x2), c(n1, n2), conf.level, correct = FALSE)$conf.int` (a normal approximation; Newcombe's Wilson-based interval is not offered). Its own test is not used.
- **Odds ratio.** `stats::fisher.test(tab, conf.level)`: the conditional maximum-likelihood estimate (not the sample odds ratio (x1 / (n1 − x1)) / (x2 / (n2 − x2))) and the exact interval. A zero cell gives an infinite estimate or limit, shown as ∞. GraphPad Prism's Baptista-Pike interval is a different procedure and is not offered.
- **Test of the two proportions.** Fisher's exact test (two-sided, the p-value of `fisher.test`), or `stats::chisq.test(tab)`, which applies Yates' continuity correction to a 2 × 2 table as R's default; R's own warning about small expected counts is passed on in the notes. Only two-sided tests are offered.
- **When nobody has the outcome (or everybody has it).** The odds ratio and the test are not defined: R would give 0 or NaN without saying so, so the server marks both unavailable with the reason and keeps the risk difference.
- **Checked.** Against R's own values for 12 of 20 against 5 of 20 at 95%: risk difference 0.35 (0.06345 to 0.63655), odds ratio 4.3191 (0.98171 to 21.947), Fisher p = 0.053551, chi-squared (Yates) 3.6829 on 1 df, p = 0.054974; 10 of 10 against 0 of 10 (odds ratio ∞, lower limit 11.136, Fisher p = 1.0825e-05) and 0 of 10 against 0 of 10 (no odds ratio, no test). Not compared with GraphPad Prism.

### The whole table (procedure `table_test`, contract version 14)

Every column with a subject is a group and every row with a subject an outcome (a row or column with none is left out and the notes say so; at least 2 of each, at most 50 of each). No response is chosen.

- **Chi-squared.** `stats::chisq.test(tab)`: Pearson's test of independence of outcome and group, on (r − 1)(c − 1) df. R applies Yates' continuity correction only when the table is 2 × 2; for a larger table there is none. R's warning when an expected count is under 5 is passed on in the notes.
- **Fisher.** `stats::fisher.test(tab, workspace = 2e7)`: the exact test (the Freeman-Halton extension for a table larger than 2 × 2). A table too large for the workspace gives R's error as the reason the test is unavailable, and the effect size and the expected counts are still given.
- **Cramér's V.** sqrt(X² / (n · (min(rows, columns) − 1))) from the chi-squared without continuity correction, whichever test was chosen. No verbal magnitude (small, large) is given: there is no rule in the app for them.
- **Expected counts.** The smallest expected count and the number of cells under 5, from `chisq.test(tab, correct = FALSE)$expected`, to judge whether the chi-squared approximation can be trusted.
- **Pairs (three or more groups; contract version 22).** Every pair of groups on its own two columns (outcomes with no subject in either left out), with the same test as the whole table (`fisher.test` or `chisq.test`, which applies Yates' correction to a 2 × 2 pair), and the p-values adjusted by Holm's method over the pairs; a pair whose subjects are all under one outcome has no test and says so. Checked against `fisher.test` on the three 2 × 2 sub-tables of 20, 10 / 12, 18 / 6, 24 (raw p 0.0692, 0.000574, 0.158; Holm 0.138, 0.00172, 0.158).
- **Checked.** Against R's own values for the table 20, 10, 5 / 12, 15, 8 / 6, 14, 15 (groups in columns): X² = 14.509 on 4 df, p = 0.005835, Fisher-Freeman-Halton p = 0.006503, Cramér's V = 0.26285, smallest expected count 9.333 (V worked out from X²); and for 3, 1, 0 / 1, 2, 1 / 0, 2, 3: X² = 7.1175, p = 0.1298, every expected count under 5 with R's warning.

### The trend of the response (procedure `proportion_trend`, contract version 14)

The groups are the columns with subjects, in the order of the table, with the scores 1, 2, 3 and so on; the response is one row against all the others (as in the response rate).

- **Test.** `stats::prop.trend.test(x, n, score)`: the chi-squared test for trend in proportions, on 1 df. It is two-sided in effect (a chi-squared), and the direction is that of the slope. R's own warning (for example "ANOVA F-tests on an essentially perfect fit are unreliable", when the rates lie exactly on a line) is passed on in the notes.
- **Slope.** The coefficient of `lm(x / n ~ score, weights = n)`: the change of the response rate per step, the line the test is based on. The scores are always equally spaced; other scores are not offered.
- **Checked.** Against R's own values for 4, 9, 14 and 19 responses of 30: X² = 17.626 on 1 df, p = 2.688e-05, slope 0.1667 per step.

## 19f. Matched binary outcomes (calculated by R)

Outcomes of the same subjects under two or more conditions (contract version 15; `scripts/plumber2.R`, procedures `mcnemar` and `cochran_q`).

- **Layout.** A column table at the level of the subject: each column is a condition, each row a subject, each value 0 (no outcome) or 1 (the outcome). It is not a contingency table of counts: those hold groups of different subjects. A value that is not 0 or 1 is refused with its column and row. A subject (row) with an empty or excluded value under a condition used is left out of every condition, and the notes count them. McNemar's test uses the first two columns (the others are named as not used); Cochran's Q test every column with values, two or more (a column with none is named).
- **Counts of pairs.** McNemar's test can instead be given the four counts (the outcome under both conditions, under the first only, under the second only, under neither) as a contingency table: its first two rows are the result under the first condition (outcome, then none) and its first two columns the result under the second (outcome, then none), so the cell in row 1 and column 2 holds the pairs with the outcome under the first condition only. Counts must be whole numbers of 0 or more (an excluded cell, a negative or a fractional count is refused with its place); an empty cell counts as 0 and is said; rows and columns beyond the first two are not used and the notes say so; at least one pair is needed. Everything after the table of pairs is the same as for subjects, and R gives the same numbers for the same pairs (checked). Cochran's Q test needs the subjects.
- **McNemar's test.** The 2 × 2 table of the pairs (rows: the first condition, 1 then 0; columns: the second condition) has the discordant pairs b (outcome under the first only) and c (under the second only). The default is `stats::mcnemar.test(tab)`, the chi-squared statistic (|b − c| − 1)² / (b + c) with R's continuity correction, on 1 df; the other is the exact binomial test `stats::binom.test(b, b + c, 0.5)` (two-sided). With no discordant pair (b + c = 0) there is no test and no odds ratio, and the server says so.
- **Odds ratio of the discordant pairs.** b / c, with the exact interval of `binom.test(b, b + c, 0.5, conf.level)` (Clopper-Pearson for b / (b + c)) turned into odds, p / (1 − p); infinite when c = 0. This is the conditional estimate of the odds ratio of matched pairs. No interval for the difference of the two proportions is given.
- **Cochran's Q test.** `rstatix::cochran_qtest(data, value ~ group | id)`: Q = (k − 1)(k · Σ C² − T²) / (k · T − Σ R²) for k conditions (C: the number with the outcome in each column, R: in each row, T: all), on k − 1 df. With k = 2 it is McNemar's chi-squared without continuity correction. Only the overall test is given: the pairs of conditions are not compared.
- **Checked.** McNemar against R's own values for 20 subjects with the outcome under both conditions, 12 under the first only, 4 under the second only and 4 under neither: X² = 3.0625, p = 0.08012; exact p = 0.07681; odds ratio 3 with the exact interval 0.9092 to 12.76. Cochran's Q against R and against the formula worked out by hand from the totals: 12 subjects, three conditions with 8, 4 and 2 outcomes, Q = 9.3333 on 2 df, p = 0.009404 (rstatix gives it at full precision). Not compared with GraphPad Prism.
- **What R cannot calculate is said, not shown as NaN.** With every subject having the same outcome under every condition (all or none, the denominator of Q is 0) there is no Q and the reply says so; the same for the trend of a response that nobody has, or everybody; for the odds ratio and the tests of a 2 × 2 table with no subject with the outcome or none without it; and for Fisher's test of a table too large for R's algorithm ("the exact test cannot be calculated for a table this large"), where the chi-squared test can be used.
- **Counts.** Every count (a cell, the events or the size of a group, a pair count) is a whole number from 0 to 2 147 483 647, the largest whole number R holds; the browser refuses a cell above it with its place and the server answers 400 for a request that has one.
- **Pairs (three or more conditions; contract version 22).** McNemar's test (`stats::mcnemar.test`, chi-squared with continuity correction) of every pair of conditions, with the p-values adjusted by Holm's method over the pairs; a pair that agrees for every subject has no test and says so. Checked against `mcnemar.test` for the three conditions of 12 subjects in the tests (raw p 0.134, 0.0412, 0.480; Holm 0.267, 0.124, 0.480). The exact form of McNemar's test is not offered for the pairs.
- **Not done.** An interval for the difference of the two proportions, Cochran's Q test from counts (it needs the subjects).

## 19h. Estimation plot of the tests of groups (calculated by R)

Since 8 December 2026 a request of a test of two independent groups, or of three or more groups, of a column table may have `options.estimation: true` (contract version 19; the browser sends it unless the Estimation plot tab is switched off in Options). The result of the two-group test then has `estimation`, and the result of the test of three or more groups has `estimation`, a list with one entry for each group after the first: the **difference of means** (group minus control, the control being the first group) with a **BCa bootstrap** interval (Efron, 1987) at the level of the test, in base R. The method is fixed: each group is resampled on its own (5000 resamples, `sample` with replacement), the bias correction is z0 = qnorm(share of the resampled differences below the estimate), the acceleration is the jackknife of both groups together (the leave-one-out differences, skewness form `sum(d^3) / (6 * sum(d^2)^1.5)`), and the interval is the quantiles (type 7) of the resampled differences at pnorm(z0 + (z0 + z) / (1 - a (z0 + z))). The entry has `a` and `b` (the control and the group: n, mean, SD), `estimate` (value, `interval`, level, method), `bootstrap` (resamples, seed, bias z0, acceleration, mean, SD of the resampled differences, `density`) or `unavailable`, with `warnings` and `output`. The random numbers come from `set.seed(seed)` for each comparison, the seed being `options.seed` (a whole number from 1 to 2147483647, otherwise 2012; the browser sends the seed of Settings → General → Estimation plot seed, 2012 unless changed; another value is refused with `options.seed`; the same data and seed always give the same interval), so a result does not depend on the other comparisons or on R's history, and R's own random state is put back afterwards. The reply has the density of the resampled differences (`stats::density`, Silverman's bandwidth `nrd0`, 128 points) for the plot. A bootstrap lying wholly on one side of the estimate (z0 not defined), or a group with fewer than 2 values, has no interval and the reply says why. The **one-sample tests** (`one_sample_t`, `wilcoxon_signed_rank`) of a column table take the same option: each result has `estimation` with `a` = `{ id: "reference", n: 0, mean: the test value }`, the estimate being the **mean of the column minus the test value** (the resampled means minus the test value; the jackknife of the column alone). **Paired** two-group tests of a column table take it too: the entry has `paired: true`, the estimate is the mean of the differences of the pairs (second minus first), the pairs are resampled (the differences are the one sample, the jackknife leaves out one pair), and `bootstrap` is the same shape. Not done: other effect sizes, the choice of resamples and seed.

## 19g. Linear regression (calculated by R)

Since 29 November 2026 the Results analysis Linear regression (kind `regression`, an XY table) is calculated by R in base R (procedure `lm` of `POST /v1/run`, contract version 18), replacing the curve fits made in the browser. For each Y series, `lm(y ~ x)` by least squares over the pairs with X and Y both present (every replicate a point of its own; fewer than 3 points, or every X the same, is refused for that series with a reason). The reply gives what R gives and nothing is recalculated in the browser:

- **Coefficients** (`Intercept`, `Slope`): the estimate, its standard error, the t statistic and the two-sided P value of `summary(lm)`, and the confidence interval of `confint` at the level (t based, n − 2 degrees of freedom).
- **Analysis of variance table** (`anova(lm)`): the regression (1 df) and the residuals, with sums of squares, mean squares, F and its P value. With one predictor F is the square of the slope's t and has its P value.
- **R squared, adjusted R squared** and the **residual standard error** (`sigma`, Sy.x).
- **The line and its bands** for a graph: `predict(lm, interval = "confidence")` and `interval = "prediction"` at the level, on 201 values of X from half a data range below the smallest X to half a range above the largest. The graph draws the line from the two coefficients and the bands from this grid; `extend` carries the line over the whole axis, and the band as far as the grid goes.
- **Through the origin (contract version 34, 18 December 2026).** With `options.origin: true` (absent or false = the line above) the line is forced through (0, 0): `lm(y ~ 0 + x)`. The reply has one coefficient, `Slope` (its t test and `confint` on n − 1 degrees of freedom), `df` = n − 1, the analysis of variance table with the regression (`x`, 1 df) and the residuals, and `options.origin: true` (echoed only when true). **R squared and adjusted R squared are those R gives for a model without an intercept: they are measured about 0, not about the mean of Y** (1 − RSS / Σy², not 1 − RSS / Σ(y − ȳ)²), so they are larger than for a line with an intercept and are not comparable with it; the sheet, the Interpretation and the footnote say so. A series needs at least 2 points (`too_few_points` otherwise), and not every X equal to 0 (`constant_x`). The grid of the line and its bands covers the range of the data together with 0 (`curve.from` and `curve.to` are that range), so that a graph draws the line from the origin, where its confidence band has no width. The browser sends `origin` only when it is on, so the request, and the result kept with an analysis, of a line with an intercept do not change. Checked by hand, apart from R, for x = 1 to 5 and y = 2.1, 3.9, 6.2, 7.8, 10.1: slope = Σxy / Σx² = 110.2 / 55 = 2.003636, its standard error √(RSS / 4 / Σx²) = 0.0222866, R squared about 0 = 0.9995054 (`src/model/inference/regressionOrigin.test.ts`, with R's own reply as the fixture).
- Tested: the shape of the reply (units) and, against the real R, the sheet and the graph (`e2e/realR.spec.ts`, `e2e/regressionOrigin.spec.ts`). The numbers in the tests of the shape are made by hand and are not R's.

## 20. Descriptive statistics (calculated by R)

Since 28 November 2026 the Results analysis Descriptive statistics is calculated by R in base R (procedure `descriptive` of `POST /v1/run`, `scripts/plumber2.R`), as the user's script gave it: n, minimum, 25% and 75% percentiles (`quantile(type = 6)`, the (n + 1) p kind), median, maximum, range, mean, SD, SEM, the t interval of the mean (`qt` at the chosen level), CV in percent, geometric mean, geometric SD factor and the t interval of the geometric mean (from the logarithms; all values above 0), skewness and kurtosis (the sample-adjusted G1 and G2), sum. SD, SEM, the intervals, the CV, skewness and kurtosis are worked out from the deviations from the mean divided by the largest one (values of opposite sign near the largest number are halved first), as `src/stats/moments.ts` does, so that they are right for values of any magnitude: R's `sd` gives 0 for 1, 2, 3, 4, 9 times 1e-200 and Infinity for times 1e200, and the plain formulas for skewness said the small values were all equal (contract 11; the same SD is the SD of every group a test describes and the SE of the one-sample t test). A statistic that cannot be calculated (too few values, values not all above 0, a mean of 0 for the CV, values all equal for skewness and kurtosis) is NA with the reason and shown empty; a skewness or kurtosis below 1e-10 in size is shown as 0 (rounding error), the copy keeps R's number. The 10% and 90% percentiles and the exact interval of the median of the browser version are not in it. The browser's own calculation (`src/stats/summary.ts`) still serves the result tokens of graphs, and the tests compare R's numbers with it (`src/model/inference/descriptive.test.ts`): they agree to 10 decimals for every statistic both have.

## Log-rank test of a survival table

Survival curves of two or more groups compared (contract version 21, Cox model and RMST added in 29, more tests in 30; `scripts/plumber2.R`, procedure `logrank`; the `survival` package, which ships with R).

- **Layout.** A survival table: the time in the first column, one column for each group; a subject is one row: its time, and 1 (the event) or 0 (censored) in the column of its group, the other columns of the row empty. A row with a time and no 1 or 0 (or the reverse) is left out and counted; a row with a value in two group columns, a value other than 0 or 1, or a negative time is refused with its place. A group with no subject is not used; at least two groups and one event are needed.
- **Test.** `survival::survdiff(Surv(time, event) ~ group, rho = 0)` (log-rank, Mantel-Cox) or `rho = 1` (Peto-Peto, Fleming-Harrington); chi-squared with groups − 1 degrees of freedom. The expected events of each group are given for the log-rank test only (the weighted test's are weighted sums, not counts).
- **Gehan-Breslow-Wilcoxon test (contract 30).** The log-rank statistic with each event time weighted by the number at risk N: Z = sum of N (d_k - n_k D / N), variance sum of N^2 D (N - D) / (N - 1) (diag(n / N) - n n' / N^2), chi-squared = Z' V^-1 Z over all but one group, groups - 1 degrees of freedom (`weighted_logrank_chisq` in `plumber2.R`; `survdiff` has no such weights). The same function with weight 1 gives `survdiff`'s log-rank chi-squared exactly (checked, with tied times). The expected events are not shown, as for the Peto-Peto test. The pairs of three or more groups use the same test.
- **Log-rank test for trend (contract 30).** From `survdiff`'s observed (O), expected (E) and variance matrix V: chi-squared = (sum x (O - E))^2 / (x' V x) with x = 1, 2, 3 ... the place of the group in the table, 1 degree of freedom; the groups are taken as equally spaced and in a meaningful order. Three or more groups (otherwise the test is unavailable, with the reason). The pairs are log-rank tests; the expected events are the log-rank ones.
- **Median survival.** `survfit` with a log-log interval at the analysis's confidence level; NA (shown "not reached") where the curve does not fall to 0.5 or the interval does not.
- **Hazard ratio (two groups).** `survival::coxph(Surv(time, event) ~ group)`: the second group over the first, with the Wald interval; it assumes proportional hazards.
- **Cox model (contract 29).** `coxph(Surv(time, event) ~ group)` with Efron ties, for any number of groups: the hazard ratio of each group over the first with a Wald interval, z and p; the likelihood-ratio, Wald and score tests of the model; the concordance; the test of proportional hazards `cox.zph` (global chi-squared). A model that cannot be fitted says why (`unavailable`), as does a test of proportional hazards that cannot be made.
- **Restricted mean survival time (contract 29).** The area under each group's Kaplan-Meier curve up to tau: `summary(survfit(...), rmean = tau)`, with its standard error and a normal interval at the analysis's level. tau is `options.tau` (a number above 0; refused otherwise) or, when absent, the shortest of the groups' longest times. The difference of each group from the first adds the two standard errors (independent groups) and tests z with a normal distribution. A group whose longest time is below tau is flagged `beyond`: survfit carries its curve on from the last value, so its RMST is an extrapolation (a note says so).
- **Number at risk.** Not calculated by R: the browser counts, from the table's own times, the subjects with a time at or after each moment, and the events and censorings before it (`model/inference/survival/atRisk.ts`; the step is the Options field, or a round step giving about 8 columns). It is the Number at risk tab.
- **Mantel-Haenszel hazard ratio (contract 30, two groups).** From the log-rank statistics of `survdiff` (rho = 0) with the reference group first: exp(-(O - E) / V) of the other group over the reference, with the interval exp(-(O - E) / V +- z / sqrt(V)) at the analysis's level. This is the estimate that Prism calls Mantel-Haenszel (not verified), also known as the one-step (Peto) estimate; it is shown beside the Cox ratio and is close to it when the groups are not far apart (0.359 against 0.378 for the sample of the checks).
- **Reference group (contract 30).** `options.reference` is the ID of the group the hazard ratios (Cox, Mantel-Haenszel), the Cox model's coefficients and the RMST differences are against; absent = the first group. An ID that is not a group is refused by R and left out by the browser (a removed column). The sheet's columns keep the order of the table.
- **Pairs (three or more groups).** Every pair tested in the same way, with a Holm adjustment over the pairs.
- **Checked.** Against R's own `survdiff`, `survfit` and `coxph` for the sample survival table (log-rank chi-squared 5.26, p = 0.0218, hazard ratio 0.2601 [0.07582, 0.8922]) and a three-group request. Seen in a browser for the two-group sample.
- **Checked (29).** Against R by hand for a three-group request (Cox HR 0.3811 and 0.9367, likelihood-ratio chi-squared 2.27 on 2 df; RMST up to 20: 12.21, 16.17, 11.19), tau beyond the follow-up, and tau 0 or negative refused. Not seen in a browser yet.
- **Checked (30).** Against R by hand for the three-group request (Gehan-Breslow-Wilcoxon chi-squared 2.016 on 2 df, p = 0.365; trend chi-squared 0.00407, p = 0.949), two groups with the reference changed (Cox ratio 0.3779 becomes 2.646, Mantel-Haenszel 0.3590 becomes 2.786), the R script of each against the server. Not seen in a browser yet.
- **Not done.** Covariates other than the group (a Cox model needs a table with covariates; the survival table has none), time-dependent effects, the ratio of RMSTs, survRM2's covariate adjustment, the Tarone-Ware weights, user-chosen scores for the trend test, stratified tests, a survival-curve plot beside the results (the survival graph draws the curves).

## Repeated measures

The same subjects under two or more conditions, from a column table (contract version 23; `scripts/plumber2.R`, procedures `rm_anova` and `friedman`; base R).

- **Layout.** Each column with a value is a condition (at least two), each row a subject; a subject needs a value under every condition (a row with an empty or excluded cell is left out and counted); at least two subjects. A column with no value is not used.
- **One-way repeated-measures ANOVA.** The sums of squares worked out directly: conditions n Σ(mean_j − grand)², subjects k Σ(mean_i − grand)², error = Σ(y_ij − mean_i − mean_j + grand)² of the residuals themselves (the same number as total − conditions − subjects, without the loss to rounding when it is small); F = (SS_c / (k − 1)) / (SS_e / ((n − 1)(k − 1))). It equals `aov(y ~ cond + Error(subject/cond))` and `rstatix::anova_test`. Generalized eta squared = SS_c / (SS_c + SS_s + SS_e); partial eta squared = SS_c / (SS_c + SS_e). No test (and no effect sizes) when the error variation is 0, judged against the size of the values (SS_e ≤ 1e-20 Σy², a residual of 1e-10 of the values) and not against a fixed number, so that F does not depend on the unit. The same scale-relative rule is used by the two-way mixed design and the mixed-effects model. The bootstrap of the estimation plot draws its resamples a batch at a time, with the numbers of one draw of all of them.
- **Sphericity (three or more conditions).** `stats::mauchly.test(lm(Y ~ 1), X = ~1)`; the Greenhouse-Geisser epsilon from the double-centred covariance matrix, (Σ diag)² / ((k − 1) Σ S²), the Huynh-Feldt epsilon (n (k − 1) ε − 2) / ((k − 1)(n − 1 − (k − 1) ε)) capped at 1 (not defined when n − 1 − (k − 1) ε ≤ 0); each corrected p-value multiplies both degrees of freedom by the epsilon. Two conditions: sphericity holds (one difference).
- **Friedman test.** `stats::friedman.test(Y)`; Kendall's W = chi-squared / (n (k − 1)); the mean rank of each condition within the subjects.
- **Pairs (three or more conditions, postHoc "pairwise").** Paired t tests after the ANOVA, paired Wilcoxon signed-rank tests (`wilcox.test(paired = TRUE)`) after Friedman's test, every pair, with a Holm adjustment over the pairs; a pair with no test (every subject changes by the same amount; equal in every subject) says why.
- **Checked.** The ANOVA against `rstatix::anova_test` for 8 subjects under 4 conditions (8, 7, 9, 6, 8, 7, 10, 9 …): F(3, 21) = 146.44, p = 3.09e-14, generalized eta squared 0.536, Mauchly W = 0.442 (p = 0.464), GG epsilon 0.683 (p = 2.57e-10), HF epsilon 0.969 (p = 7.4e-14); Friedman chi-squared = 23.538 on 3 df, p = 3.118e-05, W = 0.981. Seen in a browser (both analyses).
- **Not done.** Two-way and mixed designs, the Nemenyi post-test, Kendall's W with an interval, a Wilcoxon pair test with the exact p-value reported as such when there are ties. Missing values: the mixed-effects model (contract 33, below).

## Assumption checks

The columns of a column table checked before a test (contract version 24; `scripts/plumber2.R`, procedure `assumptions`; base R).

- **Layout.** Every column with a value is checked; empty and excluded cells are left out (noted); a column with none is not used.
- **Each column.** The Shapiro-Wilk test (`stats::shapiro.test`, 3 to 5000 values) and Tukey's fences: outliers beyond Q1 − 1.5 IQR or Q3 + 1.5 IQR, extreme beyond 3 IQR, the quartiles of `quantile(type = 7)` as `rstatix::identify_outliers`; the outlying values are listed.
- **Equal variances (two columns with two values or more).** Levene's test as the analysis of variance of the absolute deviations from the median (Brown-Forsythe, the default) or from the mean (`options.center`); `stats::bartlett.test` (sensitive to non-normality); `stats::fligner.test` (robust).
- **Two such columns.** `stats::var.test` (the F test of the ratio of the variances, first over second, with the interval of the analysis's level) and `stats::ks.test` (the two-sample Kolmogorov-Smirnov test, exact when there are no ties; the reply says "exact" or "asymptotic").
- **Checked.** Against R's own tests for a column of 10 values with one extreme value (12.0 among 4 to 6.2) and another of 10 values: Shapiro-Wilk W = 0.680 (p = 0.0005), Levene (median) F(1, 18) = 1.227 (p = 0.283), Bartlett chi-squared = 9.876 (p = 0.00167), Fligner-Killeen p = 0.197, F = 10.64 (95% CI 2.64 to 42.85), KS D = 0.5 (p = 0.152). Seen in a browser.
- **Not done.** `box_m` and `mshapiro_test` (multivariate), the outliers' effect on a chosen test, a plot of the checks.

## Adjustment of the p-values (contract version 25)

`options.adjust` of the one-sample test, the tests of two groups on a grouped table (over the categories) and the correlation (over the Y series or the pairs) is `none`, `holm`, `bonferroni`, `hochberg`, `hommel` or `bh`: `stats::p.adjust` of the raw p-values of the columns, categories or pairs that have one (the others are left out), with the methods `holm`, `bonferroni`, `hochberg`, `hommel` and `BH`. Holm, Bonferroni, Hochberg and Hommel control the family-wise error rate, Benjamini-Hochberg the false discovery rate; the reply's `adjustment` names the method and what it controls, and the sheet, the sentences and the R input name it. The pairs after a test (Dunn, the pairwise t tests, the pairs of counts, repeated measures, the log-rank test) stay Holm-adjusted. Checked: for raw p-values 0.8905, 0.01667 and 0.000695 (three columns), Benjamini-Hochberg gives 0.8905, 0.02501 and 0.002084, Bonferroni 1, 0.05002 and 0.002084, Hommel 0.8905, 0.03334 and 0.002084. Seen in a browser.

## Two-way ANOVA

A grouped table with replicates analysed as two factors (contract version 26; `scripts/plumber2.R`, procedure `twoway`; base R).

- **Layout.** The categories (the rows) are the row factor, the series the column factor, the replicates of a series in a category the values of that cell. The table must hold the values themselves (not means and spreads); at least 2 categories and 2 series; every category × series cell needs a value (an empty cell is refused and named); some cell needs 2 values or more. Unequal numbers of values (an unbalanced design) are allowed and noted.
- **Model.** `lm(y ~ row * col)` with sum-to-zero contrasts. **Type III** sums of squares are `drop1(fit, scope = ~ ., test = "F")` (equal to `car::Anova(type = 3)`); **type II** are the differences of residual sums of squares of `y ~ col`, `y ~ row`, `y ~ row + col` and the full model (equal to `car::Anova(type = 2)`); the two are the same for a balanced design. F = (SS / df) / MSE on the residual df; partial eta squared SS / (SS + SS_residual); eta squared SS / (the sum of the three SS and SS_residual).
- **Assumptions.** Levene's test of the cells about the median (the analysis of variance of the absolute deviations) and the Shapiro-Wilk test of the residuals.
- **Comparisons afterwards (`postHoc`).** `series`: the series compared in each category (`categories`: the categories in each series) by t tests with the pooled error of the model (MSE, the residual df), with the difference, its interval and the Holm adjustment over all the comparisons made. `tukey`: `stats::TukeyHSD` of each main effect (the Tukey-Kramer form when unbalanced; for an unbalanced design it is the aov-based approximation). `none`.
- **Checked.** Against `car::Anova` (types II and III) and `TukeyHSD` for an unbalanced 2 × 3 design (cells of 4, 4, 3, 4, 4 and 5 values): type III row F(1, 18) = 9.019 (p = 0.007633), column F(2, 18) = 164.70 (p = 2.69e-12), interaction F(2, 18) = 16.10 (p = 9.79e-05); type II column SS 112.68, F = 185.40; Tukey column c3 − c1 = 5.1575 (95% CI 4.454 to 5.861). The generated R input prints the same numbers. Seen in a browser.
- **Not done.** Three factors, the means-and-SD form of a grouped table (summary data), omega squared, an interaction plot, Tukey's test of the cells, repeated measures on the series (only the categories can be the repeated factor) or on both factors.

### Two-way ANOVA with repeated measures on the categories (a mixed design; contract version 27)

`options.repeated` true (the check box "Repeated measures on the categories"): the series are **groups of subjects** (the between-subjects factor) and the categories the conditions **every subject is measured in** (the within-subjects factor); each replicate of a series is a subject, its value in every category being the same replicate (sub-column) of that series in each category. A subject with a value missing in some category is left out and counted; every series needs at least one subject and there must be more subjects than series. Unequal numbers of subjects are allowed (type III; the sums of squares option is then fixed at III).

- **Model.** With Y the subjects × categories matrix (k categories, N subjects, g groups), an orthonormal basis C of the contrasts orthogonal to the constant, Z = Y C and the subject scores s = (row sums) / √k: the **groups** are the one-way ANOVA of s (SS in the units of the data, df g − 1 on N − g, the error **subjects**); the **categories** are the test of the intercept of the multivariate regression Z ~ groups (sum-to-zero coding) and the **interaction** the test of the group coefficients, each the trace of the hypothesis SSP matrix over the trace of the residual SSP matrix E, df k − 1 and (g − 1)(k − 1) on (N − g)(k − 1) (the error **residuals**). With unequal groups the categories are tested on the unweighted mean of the group means (type III). Partial eta squared SS / (SS + SS_error); eta squared SS / the sum of the five SS.
- **Sphericity (three or more categories).** `stats::mauchly.test(lm(Y ~ groups), X = ~1)` (of the pooled within-group covariance); the Greenhouse-Geisser epsilon (tr E)² / ((k − 1) tr(E²)); the Huynh-Feldt epsilon ((N − g + 1)(k − 1) ε − 2) / ((k − 1)(N − g − (k − 1) ε)) capped at 1 (the form of `car`, as `rstatix`); the p-values of the categories and the interaction with both df multiplied by the epsilon. Box's test of the equality of the covariance matrices of the groups is not made.
- **Comparisons afterwards.** `series`: the groups compared at each category by Welch t tests (difference second minus first, its interval, t and the Welch df); `categories`: the categories compared within each group by paired t tests; Holm over all the comparisons made; a comparison with fewer than 2 subjects in a group (or every difference equal) is skipped and said. Tukey's test is not offered.
- **Checked.** Against `rstatix::anova_test(dv, wid, between, within, type = 3)` for 15 subjects in groups of 5, 6 and 4, measured in 4 categories: groups F(2, 12) = 2.515 (p = 0.1224), categories F(3, 36) = 94.46 (p = 3.98e-17), interaction F(6, 36) = 10.74 (p = 7.88e-07), Mauchly W = 0.374 (p = 0.0625), GG epsilon 0.676 (p 3.02e-12 and 3.49e-05), HF epsilon 0.815 (p 2.46e-14 and 6.85e-06). The generated R input prints the same numbers. Seen in a browser.

## Sign test, Conover-Iman post-test, standardised residuals (contract version 28)

- **Sign test** (procedures `sign_test`, one sample, and `paired_sign_test`, two paired groups; `rstatix::sign_test`). Only the sign of each value minus the test value (or of each difference, first minus second) counts; zeros are left out and counted (the reply has `signs` above and below and `zeros`). The p-value is the exact binomial test of the number above among those above or below (S is that number); the estimate is the median (of the differences) with the order-statistic interval of `rstatix` (its level is at least the one asked for; open-ended for a one-sided test). The sides are as for the other tests. No effect size and no estimation plot. Checked: values 1.2, 0.4, −0.3, 2.2, 1.9, 0.8, 0.5 against 0.5: 4 above, 2 below, 1 equal; p = 0.6875 (`binom.test(4, 6)`), median 0.8 [−0.3, 2.2]; seven pairs with the first above the second in 1: p = 0.125, median of the differences −0.6 [−1.1, 0.1]. An unpaired sign test is refused (`options.paired`).
- **Conover-Iman post-test** (Kruskal-Wallis, `postHoc` `conover`; `rstatix::conover_test`). A t test of every pair on the pooled ranks of the Kruskal-Wallis test (N − k df), Holm-adjusted; the reply's estimate is the difference of the mean ranks (second minus first). Checked against `rstatix` for groups of 5 values: adjusted p 0.1031, 0.00508 and 0.1031, t 1.860, 4.022 and 2.162 (Dunn's test gives 0.2555, 0.01381, 0.2555 for the same data: the Conover-Iman test finds more).
- **Standardised residuals** (the test of the whole table; `stats::chisq.test(tab)$stdres`). The adjusted residual of each cell, (observed − expected) / sqrt(expected (1 − row share)(1 − column share)), about standard normal under independence, whichever test (chi-squared or Fisher) was chosen; the reply has them by group in the order of the rows, the critical value 1.96 and its Bonferroni value qnorm(1 − 0.05 / (2 cells)). The sheet has a row for each outcome; the words list the cells beyond ±1.96 (up to 12), say how many pass the stricter cut-off, and note that each cell is judged alone. Checked: for the table 20, 10 / 12, 18 / 6, 24 the residuals are ±3.320, ∓0.3018 and ∓3.018 (Bonferroni cut-off 2.638 for 6 cells); for 20, 10, 5 / 12, 15, 8 / 6, 14, 15 the first row is 3.159, −0.2872, −2.872.
- **Not done.** Goodness of fit and `multinom_test`, the Cochran–Mantel–Haenszel test, `poisson.test`, pairwise Wilcoxon tests of independent groups (Dunn's and the Conover-Iman tests serve after Kruskal-Wallis), Box's M and the multivariate normality test.

## Nonlinear regression (contract version 31)

A curve fitted to each Y series of an XY table by nonlinear least squares (`scripts/plumber2.R`, procedure `nonlinear`; `stats::nls`, base R). The pairs are those of the linear regression (the Y of each series on the X column; a row with X or Y empty or excluded is left out; replicates are pooled).

- **Curves** (`options.model`). `dr4`: Y = Bottom + (Top − Bottom) / (1 + (EC50 / X)^HillSlope), a negative slope for a response that falls; `dr3`: the same with the Hill slope fixed at 1, or at −1 when Y falls with X (the sign of the correlation of Y with X, or log X, decides); `hyperbola`: Bmax X / (Kd + X) (one-site binding, Michaelis-Menten), X from 0; `expDecay`: Plateau + (Y0 − Plateau) exp(−K X); `expGrowth`: Y0 exp(K X), started from `lm(log(y) ~ x)` (needs 2 values of Y above 0).
- **Scale of X** (`options.xScale`, dose-response curves only). `conc`: X is the concentration, and points with X ≤ 0 are left out (the curve is not defined there; the reply's `dropped` says how many, and a note says so); `log10`: X is the logarithm of the concentration, the parameter is LogEC50 and EC50 = 10^LogEC50 with the ends of its interval transformed the same way.
- **Starting values** from the data: Bottom and Top from the extremes of Y, EC50 (or LogEC50) the X whose Y is nearest the middle, a Hill slope of ±1 from the trend; for the hyperbola Bmax = 1.2 max Y and Kd the median X; for the decay Y0 and the plateau from the first and last Y and K = 3 / range of X. If `nls` does not converge, other Hill slopes (×3, ÷3, the opposite sign) or rates (÷5, ×5) are tried, and the `port` algorithm with positive bounds for EC50 and Kd; a warning says when the bounds were needed. A series that still fails says why (`no_convergence`); fewer points than parameters + 1, constant X, or constant Y are `unavailable` with a code.
- **Coefficients.** Estimate, standard error, t and P (from `summary.nls`) and an interval estimate ± t(df) × SE: asymptotic (Wald), not profile likelihood, so approximate, and wide when the points do not define the curve. The sheet shows the estimate, SE and interval; the t tests against 0 are in R's output.
- **Derived quantities, with intervals.** EC50 from LogEC50 (the interval transformed); Span = Top − Bottom (delta method); the ECx asked for in `options.ecx` (a percent above 0 and below 100) = EC50 (x / (100 − x))^(1 / HillSlope), the delta method on log10 and then 10 to the power (so the interval stays above 0); half-life (decay) or doubling time (growth) = ln 2 / K, the interval from the ends of the interval of K when it excludes 0, otherwise no limits. The delta method takes the gradient by central differences (step 1e-6 of the estimate) and the covariance matrix of `nls`.
- **Goodness of fit.** R² = 1 − SS_res / SS_tot, adjusted R² = 1 − (SS_res / df) / (SS_tot / (n − 1)) (Prism's form), Sy.x = the residual standard error, the sum of squares, the degrees of freedom.
- **Curve.** 201 points of X over the range of the data (geometric when X is a concentration over more than two decades) with the fitted Y, the confidence limits (delta method, t) and the prediction limits (adding Sy.x²). No extrapolation beyond the data. The graph draws the curve through these points (no coefficients are used in the browser) with the band from the same grid; Extend over the whole X axis does not apply to it. A graph asks R for the curve when the stored result is missing or out of date, once the analysis has its settings.
- **Comparison of the series** (`comparison.rows`, two or more series fitted, same curve). For each parameter: a fit that shares it among the series (every other parameter separate) against the separate fits, F = ((SS_shared − SS_separate) / (df_shared − df_separate)) / (SS_separate / df_separate), P from F; and a last row sharing all the parameters ("one curve for all"). A shared fit that does not converge is `unavailable` with the reason. For `dr3` the Hill slope is fixed by the first series.
- **Checked.** Against `nls` run by hand on two simulated dose-response series (EC50 0.3 and 1.0, 10 doses in duplicate, a CI of 4.5178 / 100.08 / 0.28749 / 1.1684 for the first, F of the shared EC50 461.5149 with P 1.41e-20, F of all parameters 219.26), by the R scripts the browser writes (the same numbers, including the ECx), and by the server for every curve with data of known parameters (hyperbola Bmax 10.015 Kd 3.072 for 10 and 3; decay K 0.381 for 0.4; growth K 0.2513 for 0.25). Not seen in a browser yet.
- **Not done.** Profile-likelihood intervals, the five-parameter curve, polynomial and semilog models, interpolation of unknowns from a standard curve, outliers by ROUT, global fits with shared parameters chosen by the user, a normality test of the residuals.

## Logistic regression, multiple regression and area under the curve (contract version 32)

Three analyses calculated by R in base R (`scripts/plumber2.R`, procedures `logistic`, `multiple_lm` and `auc`). The separation check also refuses quasi-complete separation.

### Simple logistic regression (`logistic`)

- **Data.** The pairs of the linear regression (the Y of each series of an XY table on the X column; a row with X or Y empty or excluded is left out; replicates are pooled). Every Y must be 0 (no event) or 1 (an event): a series with any other value is `unavailable` (`not_binary`); all 0 or all 1 is `constant_y`; constant X is `constant_x`.
- **Separation.** When an X value separates the 0s from the 1s (max X of the 0s ≤ min X of the 1s, or the reverse) the likelihood has no maximum (the slope runs to infinity): the series is `unavailable` (`separation`) instead of reporting the huge estimates glm stops at. The equal case (quasi-complete separation) is refused too.
- **Fit.** `stats::glm(y ~ x, family = binomial)` (logit link, maximum likelihood): P(Y = 1) = 1 / (1 + e^−(B0 + B1 X)). B0 and B1 with their standard errors and Wald z tests (`summary.glm`).
- **Intervals.** Profile likelihood (`stats::confint` of the glm) at the level of the analysis; when the profile cannot be made (an error, or an end it cannot find) Wald intervals (`confint.default`) for both coefficients, with `intervalMethod` "wald" and a note. The odds ratio of one unit of X is e^B1, its interval the ends of the interval of B1 transformed.
- **X at a probability.** (logit(p) − B0) / B1, always at p = 50% and also at `options.xAt` percent when given; its standard error by the delta method (gradient (−1 / B1, −(logit p − B0) / B1²) and the covariance matrix of the fit), a normal (z) interval.
- **Fit as a whole.** The likelihood-ratio test of the slope (null deviance − deviance, chi-squared with 1 df), Tjur's R² (the mean fitted probability of the 1s minus that of the 0s), the AIC, both deviances. A note says when the events or the non-events are fewer than 10.
- **Checked (32).** The pass/fail data of hours of study (20 students): B0 −4.0777, B1 1.5046 (z 2.393, P 0.0167), profile intervals −8.585 to −1.268 and 0.5294 to 3.145, odds ratio 4.503 (1.698 to 23.22), X at 50% 2.710 (1.889 to 3.531), likelihood-ratio chi-squared 11.666 (P 0.000636), Tjur 0.4726: the server, `glm` by hand and the R script the browser writes agree. Separation, quasi-complete separation, a Y of 2 and all-1 series refused with their reasons. Not seen in a browser yet.
- **Not done.** The fitted probability curve on a graph, the area under the ROC curve, a classification table, the Hosmer-Lemeshow test, several X (multiple logistic regression), Y given as counts of events out of a number of subjects, Firth's correction for separated data.

### Multiple linear regression (`multiple_lm`)

- **Data.** The variables of a correlation matrix: the columns of a column table, or the X column and each Y series of an XY table (the replicates of a row averaged); a value for each row, null when the cell is empty or excluded. A grouped, contingency or survival table, a table of means and spreads, and more than 30 variables are refused. The request holds only the variables used: `options.dependent` and `options.predictors` (one or more, each once, not the dependent).
- **Settings.** The first column is explained by all the others at first (in an XY table the first Y series by X and the other series). With every predictor ticked the file keeps no list, so a column added later is a predictor too. A predictor no longer in the table (or with no values) is left out, with a note; a dependent no longer in the table, or no predictor left, stops the analysis with a message until new settings are chosen.
- **Fit.** `stats::lm` of the dependent on the predictors on the complete rows (every variable used has a value); the rows left out are counted (`incomplete`, and a note). Fewer than predictors + 2 complete rows is `too_few_points`; a constant dependent is `constant_y`. A predictor that is constant on those rows or a combination of the others has no coefficient (lm gives NA): the fit is refused (`collinear`) and `aliased` names the predictors to leave out.
- **Results.** Each coefficient (intercept and predictors) with its standard error, t test against 0 and interval (t, `confint`); the variance inflation factor of each predictor, 1 / (1 − R² of it regressed on the other predictors) (1 with a single predictor; a note when it is 10 or more); R², adjusted R², the residual standard error, the F test of the model against the intercept alone. The sheet is a table of the coefficients, a row for each term, after the rows of the fit.
- **Checked (32).** R's stack loss data (stack.loss on Air.Flow, Water.Temp, Acid.Conc.): −39.92, 0.7156, 1.2953, −0.1521, R² 0.9136, adjusted 0.8983, Sy.x 3.243, F 59.9 on 3 and 17 df, P 3.0e-9, VIF 2.906, 2.573, 1.334, the same from the server, `lm` by hand and the browser's script; a missing value (20 complete rows), a predictor twice another (refused, named), too few rows, a bad dependent or predictor list (refused with 400). The NIST multiple-regression datasets (Longley, Wampler) are not in the StRD test yet. Not seen in a browser yet.
- **Not done.** Interactions, categorical predictors, standardised coefficients, residual plots and tests of the residuals, the analysis of variance table of each term, stepwise selection.

### Area under the curve (`auc`)

- **Data.** The pairs of the linear regression (every replicate sent). R takes the mean Y at each distinct X (replicates, and rows with the same X, together) and sorts by X; a series with fewer than 2 distinct X is `too_few_points`. A table of means and spreads is refused (not yet read as means with their errors).
- **Area.** The trapezoidal rule on the heights above the baseline (`options.baseline`, default 0): the net area Σ (x_{i+1} − x_i)(h_i + h_{i+1}) / 2 = Σ w_i h_i, with w the trapezoid weights (half the distance to the neighbouring X on each side). The areas above and below the baseline (below is negative) split a segment that crosses the baseline at the crossing (linear interpolation), so above + below = net. The highest and lowest mean, with their X, and the range of X.
- **Standard error.** Only when every X has 2 or more values: the net area is a weighted sum of independent means, so SE = sqrt(Σ w_i² s_i² / n_i), and the interval is net ± t × SE on Satterthwaite's degrees of freedom (Σ a_i)² / Σ (a_i² / (n_i − 1)), a_i = w_i² s_i² / n_i. When an X has a single value the SE, df and interval are NA with the reason (a note says so when other X have replicates). This is our choice of method; Prism's own (from the method of Gagnon and Peterson) was not compared (not verified).
- **Checked (32).** Four X with two values each (means 0.5, 3.5, 2.5, −0.5, baseline 1): net 3, above 3.7917, below −0.7917, SE 1.0607, df 2.842, interval −0.484 to 6.484, worked by hand and by the server and the browser's script; unsorted single values (area 4), one X only (refused). Not seen in a browser yet.
- **Not done.** Tables of means with SD or SEM, each peak listed apart (with its start, end and area), ignoring peaks below a height or narrower than a number of points, the area from the first or last point to a fixed X, a comparison of the areas of groups.

## Mixed-effects model, outliers, one pooled SD (contract version 33)

### Mixed-effects model of repeated measures (`rm_mixed`)

- **Layout.** As the repeated-measures ANOVA, but a subject is kept when it has a value under any condition: the browser sends `null` for a gap. At least two subjects, and one with values under two conditions (otherwise nothing is matched).
- **Model.** `lme4::lmer(y ~ 0 + condition + (1 | subject), REML = TRUE)`: each value is the mean of its condition plus the subject's own level (a random intercept, normal) plus an error. It assumes compound symmetry (one variance between subjects, one within). A singular fit (the variance between subjects estimated as 0) is said in a note.
- **Test.** The Kenward-Roger F test of the conditions, `pbkrtest::KRmodcomp` against `y ~ 1 + (1 | subject)` (its `Ftest` row: F, numerator and denominator df, p).
- **Means and pairs.** The model mean of each condition and the difference of each pair (second − first) use the Kenward-Roger covariance (`pbkrtest::vcovAdj`) and degrees of freedom (`pbkrtest::get_Lb_ddf`), with t intervals at the analysis's level; the pairs' p-values are Holm-adjusted (the intervals are not). The reply's pairs carry `estimate`, `se`, `df` and `interval`; the result has `values`, `missing` and `model` (`sdSubjects`, `sdResidual`, `singular`).
- **Checked (33).** Complete data (8 subjects, 3 conditions): F(2, 14) = 53.79, the same F, df and p as the repeated-measures ANOVA. With 3 values missing (21 values): F(2, 11.03) = 65.74, p = 7.4e-7; model means 10.000, 11.752, 10.789 (SE 0.5257, 0.5279, 0.5307); Week 1 − Before 1.752 (1.416 to 2.088), t(11.01) = 11.47. The same from the server and the browser's R script; seen in a browser.
- **Not done.** Other covariance structures (unstructured, autoregressive), a mixed model of the two-way design, Tukey or Dunnett pairs, the Satterthwaite df as a choice.

### Outliers (`outliers`)

- **Layout.** Each column of a column table on its own; empty and excluded cells are left out (an excluded outlier is not found again); the browser keeps the row of each value, and R returns the position of each outlier in the values sent. A column needs 3 values that are not all the same.
- **Grubbs' test** (Grubbs, 1969). G = |x − mean| / SD for the value farthest from the mean; two-sided p = min(1, 2n P(T_{n−2} > t)), t = sqrt(n (n − 2) G² / ((n − 1)² − n G²)); the critical G = (n − 1) / sqrt(n) × sqrt(t_c² / (n − 2 + t_c²)), t_c the α / (2n) quantile. With `iterate` the outlier is removed and the test repeated until none is found or 3 values remain; each step is in the reply (`steps`).
- **ROUT** (Motulsky and Brown, 2006) for a column, whose curve is a constant: the robust centre fitted from the median by iteratively reweighted least squares with Lorentzian weights 1 / (1 + (r / RSDR)²), RSDR = the 68.27th percentile of |r| × n / (n − 1); then the 30% of the values farthest from it (at least one) are tested: from the nearest of them outwards, the first whose two-sided p (t = |r| / RSDR, n − 1 df) is below Q (n − (i − 1)) / n is an outlier with every value farther out (Benjamini and Hochberg's step-up). More than two thirds of the values equal: no RSDR, no test. Details such as the start of the fit and the number of values tested may differ from GraphPad Prism's ROUT (not verified).
- **Checked (33).** A column of 11 values (25.0 and 18.2 among 9.1 to 10.5): Grubbs repeated finds 25 (G = 2.605, critical 2.355, p = 0.0067) and 18.2 (G = 2.816, critical 2.290), then stops at 9.1 (G = 2.104, critical 2.215, p = 0.103); the critical values agree with the published table for n = 11, 10 and 9. ROUT at Q = 1% finds the same two (centre 10.018, RSDR 0.4986). The same from the server and the browser's R script; seen in a browser.
- **Not done.** Outliers of a curve fit, of the residuals of a regression or ANOVA, a cleaned copy of the table, Dixon's and the generalized ESD tests.

### One SD pooled over the categories (two groups, `variances` `pooled`)

- For the t test of independent groups of a grouped table: s² = Σ over the comparisons tested of Σ (x − mean)² of both groups, over Σ (n_a + n_b − 2); each comparison's t = (mean_a − mean_b) / (s sqrt(1/n_a + 1/n_b)) on that df, with its p (by the sides) and interval. Cohen's d and Levene's test stay those of the category alone. With fewer than two comparisons tested each stays Student's t test. Refused for paired groups and the other tests.
- **Checked (33).** Three categories (7, 7 and 6 values): SD = 0.99106 on 14 df, the residual SD and df of `lm(value ~ category * group)`; t = −3.017, −2.389, −0.371, the same from the server and the browser's script. Not seen in a browser.
- **Fixed.** The browser sent the adjustment over the categories only when it was Holm's: Bonferroni, Hochberg, Hommel and Benjamini-Hochberg were not applied. The R input now prints the adjusted p-values too.

## The summary in the Interpretation (browser, no contract)

Shown as the first blocks of the Interpretation tab ("In plain words", "Conditions"); the Results tab has the sheet only. Made in the browser from the reply of R (`src/model/inference/summary/`); R is not called again and the contract is unchanged.

- **Significance.** The p-value that decides is the adjusted one when there is one, else the raw one; significant at p ≤ 0.05 (`ALPHA` of `report.ts`), as the sheets.
- **Not significant.** "The data don't show …"; then "That doesn't prove there is none" (two-sided), "… the opposite" (one-sided), or "… that the mean is m" (one sample), with the confidence interval of the estimate when R gave one (an infinite end is written "at least" or "at most"). Several groups: the largest absolute end of the post-test's intervals, when it has intervals.
- **Normality.** One check of the sets the test assumes normal (the groups, or the differences when paired; the residuals of the two-way ANOVA), from R's Shapiro-Wilk p: it may not hold when any p ≤ 0.05. Not made for the rank tests.
- **Equal SDs.** Levene's p (centred on the medians): flagged only when the test used assumes equal SDs (Student's, the pooled SD, the classic ANOVA, the two-way ANOVA).
- **Expected counts** of a chi-square test (Cochran's rule): it may not hold when a count is under 1 or more than a fifth of the cells are under 5. The 2 × 2 table's expected counts are calculated from its margins (row total × column total / n); the whole table's are R's. Not made for Fisher's exact test.
- **McNemar's chi-square:** flagged under 25 discordant pairs (a rule of thumb; the exact test is offered instead).
- **Proportional hazards:** the global test of the Schoenfeld residuals of the Cox model (`cox.zph`), p ≤ 0.05. **Sphericity:** Mauchly's p ≤ 0.05 (repeated-measures ANOVA; the two-way ANOVA with repeated measures). **Mixed-effects model:** a singular fit.
- **Checked.** Unit tests on replies of R captured earlier (one sample, two groups paired and Welch's with Levene, the ANOVA with Tukey, Kruskal-Wallis, Pearson, Kendall, the correlation matrix) and on replies written by hand (2 × 2, whole table, log-rank, repeated measures, two-way ANOVA); in a browser with R: the sleep data (Welch's t, p = .079, the interval −3.365 to 0.2055), PlantGrowth (p = .016, Tukey: trt1 vs trt2) and a repeated-measures ANOVA.
