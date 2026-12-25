import type { RegressionReply } from './inference/regressionReply';
import type { TimeColumn } from '../util/timeColumn';

/** Typed project model. Everything here is plain JSON-serialisable data. */

export type Id = string;

export interface Observation {
  id: Id;
  /** null = missing observation (never zero). */
  value: number | null;
  /** The value is kept but not used by any chart or calculation (see model/table/exclusion.ts). */
  excluded?: boolean;
  /** Why it is excluded, for the record. */
  excludedReason?: string;
}

export interface Group {
  id: Id;
  name: string;
  /** Optional column title shown under the group name in the table. */
  title: string;
  /** Stable index into the theme palette, assigned at creation. */
  paletteIndex: number;
  /**
   * Tables of series (XY, grouped, contingency, survival), on the first column of a series: the palette slot of the series, kept when another series is
   * removed so that its colour does not move. Absent = the place of the series in the table (what older files and a table nobody has removed from have).
   * Stored in the file. Column, pie and histogram charts use `paletteIndex` of each column in the same way.
   */
  slot?: number;
  /** Set only on the columns a graph is drawn from: where the series of this column sat in its table, so its colour stays with it when the series are reordered or hidden. */
  seriesSlot?: number;
  /** Set with `seriesSlot` on the first column of a series of a table with factors: its place inside its factor cluster among all the series of the table (hidden ones counted), so hiding a series does not move the colours of the others. */
  clusterSlot?: number;
  /**
   * Grouped tables: the second grouping level of the series this column starts (set on the first column of a series, as `seriesSlot` is).
   * Series that name the same factor are drawn together inside each category (see model/table/factors.ts). Free text; absent = none.
   */
  factor?: string;
  /**
   * What the numbers of this column are: dates (days since 1970-01-01), times (seconds since 1970-01-01T00:00:00 UTC) or durations (in a unit). Absent = plain numbers.
   * Only the X column of an XY table has one so far; the numbers are never changed by it (util/timeColumn.ts, contract section 17).
   */
  time?: TimeColumn;
  /** Set only on a column added to a graph from another table: the row titles of that table, which are the ones its points are named by. */
  sourceRowTitles?: string[];
  /** Always exactly `DataTable.rowCount` long. */
  observations: Observation[];
}

/**
 * One table row; rows[i] pairs with observations[i] of every group.
 * Compliance: the title is free text stored unencrypted in localStorage and in saved
 * project files; those stores are not covered by the Google Workspace or Microsoft 365
 * BAAs, so it must not hold patient identifiers (policy not verified).
 */
export interface DataRow {
  id: Id;
  title: string;
}

/**
 * What the columns of a table mean. Column: each column is a group of replicate values. XY: the first column is the
 * numeric X coordinate and every other column is a Y series measured at those X values. Grouped: each row is a
 * category and each block of columns a series. Contingency: rows are outcomes, columns are groups of subjects, cells
 * are counts (so a column is one whole: one pie). Survival: the first column is the time and every other column a group (1 = event, 0 = censored).
 */
export type TableKind = 'column' | 'xy' | 'grouped' | 'contingency' | 'survival';

/** How the values of each Y series of an XY table are entered. */
export type SummaryFormat = 'mean-sd-n' | 'mean-sem-n' | 'mean-cv-n' | 'mean-sd' | 'mean-sem' | 'mean-cv' | 'mean-pm' | 'mean-limits';
export type ReplicateLayout =
  /** One Y value for each point. */
  | { kind: 'single' }
  /** `n` replicate values in side-by-side sub-columns; the chart shows their centre and spread. */
  | { kind: 'replicates'; n: number }
  /** Centre and error already calculated elsewhere (spec 2.3, supplied summary). */
  | { kind: 'summary'; format: SummaryFormat }
  /** XY tables: a Y and a size for each point, in two columns (the size of a bubble); one value for each point, no replicates. */
  | { kind: 'sized' }
  /** XY tables: a Y, a +/- error of Y and a +/- error of X for each point, in three columns: error bars along both axes, each of its own. */
  | { kind: 'xerror' };

/** The colours an item of the navigator can be marked with (model/project/highlight.ts). */
export type HighlightColor = 'yellow' | 'red' | 'blue' | 'green' | 'purple' | 'orange' | 'gray';

export interface DataTable {
  id: Id;
  name: string;
  /** A colour the item's row has in the navigator, to find it again; absent = none. */
  highlight?: HighlightColor;
  kind: TableKind;
  /** XY tables: how each Y series is entered. Absent = a single Y value. */
  layout?: ReplicateLayout;
  rowCount: number;
  /** Always exactly `rowCount` long. */
  rows: DataRow[];
  groups: Group[];
}

export type ChartAspect = 'free' | '4:3' | '3:4' | '1:1';
export type ChartType =
  | 'bar'
  | 'scatter'
  | 'mean'
  | 'box'
  | 'violin'
  | 'floating'
  | 'paired'
  | 'histogram'
  | 'ecdf'
  | 'xyScatter'
  | 'xyLine'
  | 'xyLineSymbols'
  | 'xySpikes'
  | 'xyBars'
  | 'xyBubble'
  | 'xyOffset'
  | 'xyVolcano'
  | 'xyArea'
  | 'groupedBar'
  | 'groupedLine'
  | 'heatmap'
  | 'groupedStacked'
  | 'groupedFloating'
  | 'groupedBox'
  | 'groupedViolin'
  | 'contingencyBars'
  | 'pie'
  | 'doughnut'
  | 'slices'
  | 'dotGrid'
  | 'contingencyStacked'
  | 'contingencyPercent'
  | 'survival'
  | 'cumulativeEvent';
export type SymbolShape =
  | 'circle'
  | 'square'
  | 'triangle'
  | 'triangleDown'
  | 'diamond'
  | 'hexagon'
  | 'star'
  | 'target'
  | 'plus'
  | 'cross'
  | 'asterisk'
  | 'hash'
  | 'circlePlus'
  | 'circleCross'
  | 'squareDot'
  | 'squarePlus'
  | 'squareCross'
  | 'hexagonDot'
  | 'pentagon'
  | 'octagon'
  | 'triangleLeft'
  | 'triangleRight'
  | 'halfCircleLeft'
  | 'halfCircleRight'
  | 'halfCircleUp'
  | 'halfCircleDown'
  | 'verticalBar'
  | 'horizontalBar';
export type ErrorDirection = 'both' | 'positive' | 'negative';
type ErrorCap = 'bar' | 'none';
type LegendPosition = 'right' | 'bottom' | 'top';
/** Data set to Y axis binding (spec 5.3 L322); Cartesian chart types only. */
export type AxisBinding = 'primary' | 'secondary';

/** Point labels (spec 7.1 L479-487); names and defaults are P. labelField/expression are not implemented. */
export type PointLabelSource = 'rowTitle' | 'value';
export type PointLabelPlacement = 'above-right' | 'above' | 'below' | 'left' | 'right' | 'centre' | 'custom';
export type PointLabelCollision = 'keep' | 'hide' | 'repel';

/** Bar fill (spec 5.2 L288-295); names and defaults are P (spec 1.2 L57). */
export type FillMode = 'none' | 'solid' | 'pattern';
export type FillPattern =
  | 'horizontal'
  | 'vertical'
  | 'diagonalUp'
  | 'diagonalDown'
  | 'crosshatch'
  | 'diagonalCrosshatch'
  | 'dots';

/** Summary calculation choices (spec 9.1); defaults are P. Not presentation. */
export type CentreKind = 'mean' | 'geometricMean' | 'median';
export type SpreadKind = 'none' | 'sd' | 'sem' | 'ci' | 'range' | 'iqr' | 'gsd';
export type SmallSamplePolicy = 'drawCentre' | 'reject';
export type InvalidPolicy = 'omit' | 'rejectGroup';

export interface SummarySpec {
  centre: CentreKind;
  spread: SpreadKind;
  /** Confidence level C, 0 < C < 1; used by the CI spreads only. */
  confidenceLevel: number;
  smallSamplePolicy: SmallSamplePolicy;
  invalidPolicy: InvalidPolicy;
}

/** Per-group visual style. Colours are CSS hex strings; sizes are in pt. */
export interface ChartStyle {
  showBars: boolean;
  barFill: string;
  barOpacity: number;
  barBorderColor: string;
  barBorderWidthPt: number;
  /** How opaque the border of a bar (or box, violin) is, 0 to 1. */
  barBorderOpacity: number;
  /** Fill block (P). Pattern mode ignores barFill and uses barPatternBackground. */
  barFillMode: FillMode;
  barPattern: FillPattern;
  /** Lattice spacing, pt. */
  barPatternSpacingPt: number;
  /** Stroke width or dot diameter, pt. */
  barPatternWidthPt: number;
  /** null = the bar border colour. */
  barPatternColor: string | null;
  /** null = transparent. */
  barPatternBackground: string | null;

  showSymbols: boolean;
  /** XY charts of replicates: every replicate as a small symbol behind the mean (or median). */
  showRawPoints: boolean;
  symbolColor: string;
  symbolShape: SymbolShape;
  symbolSizePt: number;
  /** How opaque the inside of a symbol is, 0 (hollow: only the border shows) to 1. */
  symbolFillOpacity: number;
  symbolBorderColor: string;
  symbolBorderWidthPt: number;
  /** How opaque the border of a symbol is, 0 to 1. */
  symbolBorderOpacity: number;

  showErrorBars: boolean;
  errorDirection: ErrorDirection;
  errorCap: ErrorCap;
  errorCapWidthPt: number;
  errorLineWidthPt: number;
  errorColor: string;
  /** How opaque the error bars are, 0 to 1. */
  errorOpacity: number;

  /** Connecting line between group means (mean/error chart only). */
  showLines: boolean;
  /** Short horizontal mean line over raw points (scatter chart only). */
  showMeanLine: boolean;
  lineColor: string;
  lineWidthPt: number;
  /** How opaque the connecting and mean lines are, 0 to 1. */
  lineOpacity: number;
  /** Pattern of the line: solid, dashes, dots, or both. */
  lineStyle: LineStyle;

  /** Which Y axis the data set is plotted on (group level; P left/right mapping, spec 5.3 L322). */
  axisBinding: AxisBinding;

  /** Point labels (P, spec 7.1 L479-487): the last 12 keys. */
  showPointLabels: boolean;
  pointLabelSource: PointLabelSource;
  pointLabelPlacement: PointLabelPlacement;
  pointLabelOffsetXPt: number;
  pointLabelOffsetYPt: number;
  pointLabelCollision: PointLabelCollision;
  /** Boolean simplification (P) of the spec leader style; drawn only for displaced labels. */
  pointLabelLeader: boolean;
  pointLabelFontSizePt: number;
  pointLabelBold: boolean;
  pointLabelItalic: boolean;
  /** null = Auto (black). */
  pointLabelColor: string | null;
  /** null = auto (6 significant digits, the whole part in full). */
  pointLabelDecimals: number | null;
}

/** What a file or a paste gives a table: the names, the row titles and the values by row and column, with what the file says besides. */
export interface ImportedTable {
  names: string[];
  /** One title per row, or null when the file has no row title column. */
  titles: string[] | null;
  values: Array<Array<number | null>>;
  /** Per row and column: the exclusion (with its reason) the file marks, or null. Only present when the file has exclusion columns. */
  excluded?: Array<Array<{ reason: string } | null>>;
  /** Per column: the factor the file names ('' for none). Only present when the file has factor columns. */
  factors?: string[];
  /** Per column: the type the values were read as (a date, a time, a duration; undefined = a number). Only present when a column has one. */
  times?: Array<TimeColumn | undefined>;
  /** What reading did that the file did not ask for: times with a UTC offset converted to UTC. */
  notes?: string[];
}

export interface ChartLayer {
  /** Layer overrides on top of chart defaults. */
  style: Partial<ChartStyle>;
  /** Keyed by group ID. */
  groupOverrides: Record<Id, Partial<ChartStyle>>;
  /** Keyed by object ID (observation ID, or `${groupId}:bar` etc.). */
  objectOverrides: Record<Id, Partial<ChartStyle>>;
  /** Calculation choices (spec 9.1) for all data sets of the layer; kept apart from style. */
  summary: SummarySpec;
  /** Per data set (group ID) overrides of the layer summary; no object level. */
  groupSummary: Record<Id, Partial<SummarySpec>>;
}

/** How an axis maps values to positions (spec 6.1). The log scales need positive values. */
export type AxisScaleKind = 'linear' | 'log10' | 'log2' | 'ln';
/** Which side of the axis line the tick marks point to (spec 6.3). */
export type TickDirection = 'out' | 'in' | 'both' | 'none';
/** How numbers on the axis are written (spec 6.4). */
export type NumberFormatKind = 'auto' | 'fixed' | 'scientific';

/** What the slices of a pie or doughnut say: nothing, the part's name, its count, its share, or two of these. */
export type PieLabelMode = 'none' | 'name' | 'value' | 'percent' | 'name-percent' | 'value-percent';

/** Settings of pies and doughnuts (spec 14), one set for the whole chart. */
export interface PieOptions {
  /** Where the first part starts, in degrees from the top, clockwise. */
  startAngle: number;
  direction: 'clockwise' | 'counterclockwise';
  /** Doughnut: the hole as a fraction of the radius. */
  hole: number;
  labels: PieLabelMode;
  percentDigits: number;
  /** The total of each pie, written under it (and in the hole of a doughnut). */
  showTotal: boolean;
  totalPrefix: string;
  /** 10 × 10 dot plot: the dots are circles or squares, and `dotSize` wide as a fraction of the space between them. */
  dotShape: 'circle' | 'square';
  dotSize: number;
}

/** Which way the columns of a column chart run: up from the category axis, or across from it. */
export type ChartOrientation = 'vertical' | 'horizontal';

/** How a box plot ends its whiskers (spec 10.1), and how smooth a violin is (spec 10.2). */
export type WhiskerRuleKind = 'minmax' | 'tukey' | 'p10_90' | 'p5_95' | 'p2_5_97_5' | 'p1_99';
export type SmoothingLevel = 'light' | 'medium' | 'heavy';
export type ViolinNormalisationKind = 'width' | 'area' | 'count';
/** Which observations are drawn as dots over a box or a violin. */
export type DistributionPoints = 'none' | 'outside' | 'all';

/** Settings of box plots and violins, one set for the whole chart; the colours come from each data set's style. */
export interface DistributionOptions {
  whisker: WhiskerRuleKind;
  /** Multiplier of the interquartile range of the Tukey rule. */
  tukeyK: number;
  /** Width of a box and of a violin, as a fraction of the column's slot. */
  boxWidth: number;
  violinWidth: number;
  showMedian: boolean;
  showMean: boolean;
  /** Box: none, outside the whiskers or all; violin: none or all. */
  points: DistributionPoints;
  smoothing: SmoothingLevel;
  /** Violin bandwidth in data units; null = the automatic one of the smoothing level. */
  bandwidth: number | null;
  /** Violin ends: at the smallest and largest value, or following the tails of the kernel. */
  trim: 'sample' | 'tails';
  normalisation: ViolinNormalisationKind;
  showQuartiles: boolean;
  /** Box: notches at the median, as wide as its 95 % confidence interval (median ± 1.58 × IQR / √n); the body is then an outline, with no pattern fill. */
  notched: boolean;
}

/** Paired plots: the rows of a column table are subjects, joined by a line across the columns (spec 7.2, 8.3). */
interface PairOptions {
  /** A subject with a missing value: join the values either side of it (never invent one), or break the line there. */
  bridge: boolean;
  /**
   * Paired plot: the colour of the lines. `subject`: each row has a colour of the chart's palette (the colours after those of the data
   * sets, so a line is not the colour of a column), unless the lines were given a colour of their own; `one`: every line has the one
   * colour of the lines setting.
   */
  lineColour: 'subject' | 'one';
}

/** Colour scales of a heat map (spec 13.1). */
export type HeatPalette =
  | 'gsea'
  | 'bs-blue' | 'bs-indigo' | 'bs-purple' | 'bs-pink' | 'bs-red' | 'bs-orange' | 'bs-yellow' | 'bs-green' | 'bs-teal' | 'bs-cyan' | 'bs-gray'
  | 'md-red' | 'md-pink' | 'md-purple' | 'md-deep-purple'
  | 'pub-green' | 'pub-blue' | 'pub-purple-pink' | 'pub-blue-teal-yellow' | 'pub-purple-orange-yellow' | 'pub-magma'
  | 'cm-viridis' | 'cm-cividis' | 'cm-inferno' | 'cb-rdbu' | 'cb-brbg'
  | 'custom';

/** The user's own scale: low to high, or low, middle, high when `mid` is set (the middle is then at the centre value); all #rrggbb. */
export interface HeatCustomColours {
  low: string;
  mid: string | null;
  high: string;
}

/** A mark over a cell of a special kind: none, a slash, a cross, or an outline in the colour of the text on it. */
export type HeatMark = 'none' | 'slash' | 'cross' | 'outline';

/** Settings of heat maps, one set for the whole chart: colours, normalising, labels (spec 13). */
export interface HeatmapOptions {
  palette: HeatPalette;
  reverse: boolean;
  /** The range the colours cover; null = the smallest and largest value. */
  min: number | null;
  max: number | null;
  /** Diverging scale (green, black, red): the value that is black; null = the middle of the range. */
  centre: number | null;
  normalise: 'none' | 'row' | 'column';
  method: 'zscore' | 'minmax' | 'centre';
  /** What a cell shows of its values: their mean, median, geometric mean, sample SD, SEM, %CV (100 SD / |mean|) or count. Normalising comes after. */
  summary: 'mean' | 'median' | 'geomean' | 'sd' | 'sem' | 'cv' | 'n';
  showValues: boolean;
  /** Digits after the decimal point of the numbers in the cells; null = automatic. */
  decimals: number | null;
  /** Space between cells, pt. */
  cellGapPt: number;
  /** Swap rows and columns. */
  transpose: boolean;
  colourbar: boolean;
  missingColour: string;
  /** Interval colours: the scale in this many equal steps, each one colour; null = a continuous scale. */
  steps: number | null;
  /** Interval colours with the edges set by hand (ascending); they take the place of `steps` while any of them lies inside the range. */
  breaks: number[];
  /** Cells of a special kind look different from each other and from the scale: the mark drawn on them, and the colour of those that are excluded or outside the range (null = the missing colour, and the end colour of the scale). */
  missingMark: HeatMark;
  excludedColour: string | null;
  excludedMark: HeatMark;
  outsideColour: string | null;
  outsideMark: HeatMark;
  /** Size of a cell, pt; null = the cells fill the plotting region (a size too large for it is held at the region). */
  cellWidthPt: number | null;
  cellHeightPt: number | null;
  /** Extra space after each this many rows or columns (null = no groups), and its size, pt. */
  rowGroupSize: number | null;
  colGroupSize: number | null;
  groupGapPt: number;
  /** Only every this many-th label of the rows or columns is written (1 = all). */
  rowLabelEvery: number;
  colLabelEvery: number;
  /** The colour bar: its width, its length as a percentage of the plotting region, the number of ticks wanted (a stepped scale has one at each edge), and its title (null = the automatic one, empty = none). */
  barWidthPt: number;
  barLengthPct: number;
  barTicks: number;
  barTitle: string | null;
  /** The colours of the 'custom' scale; kept while another scale is chosen. */
  customColours: HeatCustomColours;
}

/** How an XY chart shows a linear regression of the Results: which one, and how its line is drawn. */
export interface ChartFit {
  /** The regression analysis the lines come from; null = no line. */
  analysisId: Id | null;
  band: 'none' | 'confidence' | 'prediction';
  /** Carry the curve over the whole X axis rather than over the data. */
  extend: boolean;
  /** Write the fitted parameters on the chart. */
  showParameters: boolean;
}

/** A fitted line as the chart is drawn from it: the chart's choices together with the answer of R to the regression it points to. */
export interface FitSettings {
  /** A regression of the Results is chosen (false draws no line). */
  chosen: boolean;
  /** A straight line from its two coefficients (linear regression), or the curve R calculated point by point (nonlinear regression, polynomial). */
  shape: 'line' | 'curve';
  /** What R answered for the data as it is now; null while there is no answer (the line waits for it). */
  reply: RegressionReply | null;
  /** The request the reply answers, as text (null when the table cannot be fitted). */
  key: string | null;
  band: ChartFit['band'];
  /** Confidence level of the band and of the intervals, as a fraction. */
  level: number;
  extend: boolean;
  showParameters: boolean;
  /** The comparison brackets of the graph, resolved with its fit (both are read from the results of the project). */
  comparisons?: ResolvedComparisons;
}

/** Settings of histograms and cumulative distributions (spec 11), one set for the whole chart. */
export interface HistogramOptions {
  /** Automatic bins, or equal bins of `binWidth`. */
  binning: 'auto' | 'width';
  binWidth: number | null;
  /** An edge the bins line up with; null = multiples of the width. */
  firstEdge: number | null;
  frequency: 'count' | 'fraction' | 'percent' | 'density';
  cumulative: 'off' | 'ascending' | 'descending';
  /** Several data sets: bars over each other, or side by side in each bin. */
  arrangement: 'overlay' | 'side';
  /** Space between bars as a percentage of a bin's width. */
  gapPct: number;
  ecdfDirection: 'atOrBelow' | 'above';
  ecdfUnits: 'fraction' | 'percent' | 'count';
  /** A symbol at each step of the cumulative distribution. */
  ecdfSymbols: boolean;
  /** Carry the curve to both ends of the axis. */
  ecdfExtend: boolean;
}

/** What a label on a bar says: nothing, the plotted value (mean, median...) or the sample size. */
export type BarLabelMode = 'none' | 'value' | 'n';

/** Labels above the bars (spec 19.2 bound values); one setting for the whole chart. */
export interface BarLabels {
  show: BarLabelMode;
  /** Digits after the decimal point of a value; null = automatic (6 significant digits, the whole part in full). */
  decimals: number | null;
  thousands: boolean;
  prefix: string;
  suffix: string;
  sizePt: number;
  /** null = the text colour of the chart. */
  color: string | null;
  /** A second label inside the bar, using the number format and size above; absent = none. */
  inside?: InsideBarLabel;
}

/** Where the label inside a bar sits: against the free end of the bar, or against its baseline. */
export type InsideLabelPosition = 'end' | 'base';

/** The label inside a bar: what it says and where; the number format and size are those of the label beyond the end. */
export interface InsideBarLabel {
  position: InsideLabelPosition;
  show: BarLabelMode;
  /** null = black or white, whichever reads better on the bar as drawn. */
  color: string | null;
}

/** Pattern of a line: solid, dashed or dotted. */
export type LineOrder = 'auto' | 'onTop' | 'underneath';
/** Grouped bars, boxes and violins: the columns of a category stand together (by category), or the columns of a series do, one for each category (by series). */
export type GroupedBy = 'category' | 'series';

/** How the points of an XY series are joined: as the rows run, or from the lowest X to the highest. */
export type LineConnect = 'table' | 'x';
export type LineStyle = 'solid' | 'longDash' | 'dashed' | 'dotted' | 'dashDot' | 'dashDotDot';
/** The frame round the plotting region: none, or a box (spec 6.2 frame.mode). */
export type FrameStyle = 'none' | 'box';

/** Colour, thickness and pattern of the major and the minor gridlines (spec 6.5); shared by the axes. */
export interface GridStyle {
  color: string;
  widthPt: number;
  style: LineStyle;
  minorColor: string;
  minorWidthPt: number;
  minorStyle: LineStyle;
  /** Opacity of the major and of the minor gridlines, 0 to 1. */
  opacity: number;
  minorOpacity: number;
}

/** A range of values left out of a numeric axis: the axis shows what is below and above it, with a gap between. */
export interface AxisBreak {
  from: number;
  to: number;
}

/** The mark on the axis line at a break (spec 6.6). */
export type BreakMark = 'none' | 'slash' | 'doubleSlash';

export interface AxisConfig {
  title: string;
  /** Show the title text; switching it off keeps the text. */
  titleVisible: boolean;
  titleBold: boolean;
  tickBold: boolean;
  /** Extra distance of the title, and of the tick numbers, from the axis, pt. */
  titleOffsetPt: number;
  tickLabelOffsetPt: number;
  visible: boolean;
  lineWidthPt: number;
  tickFontSizePt: number;
  titleFontSizePt: number;
  /** null = automatic. */
  min: number | null;
  max: number | null;
  /** Linear axes: the step between major ticks. Log axes: the step in powers of the base (whole numbers). */
  majorInterval: number | null;
  showGrid: boolean;
  /** Minor gridlines, at the minor ticks (which have to be switched on). */
  showMinorGrid: boolean;
  /** At most two ranges left out of a linear, not reversed axis; ignored on a log axis and on a reversed one. */
  breaks: AxisBreak[];
  breakMark: BreakMark;
  /** While the axis is hidden: a short bar the length of one major tick interval takes its place (spec 6.6). */
  scaleBar: boolean;
  /** Numeric axes only; the category axis has no scale. */
  scale: AxisScaleKind;
  /** Draw the axis the other way round: the largest value where the smallest was (spec 6.1 axis.reverse). */
  reverse: boolean;
  /** Minor ticks between two major ticks: 0 = none. On a log10 axis any number above 0 means 2 to 9 times the power. */
  minorTicks: number;
  tickDirection: TickDirection;
  /** Length of a major tick, pt; minor ticks are half of it. */
  tickLengthPt: number;
  numberFormat: NumberFormatKind;
  /** Angle of the tick labels in degrees, -90 to 90: negative turns the text up to the right, positive down to the right (the labels of a bottom axis hang from their tick); absent = automatic (horizontal, and for category names 45 degrees up when they would overlap). */
  tickAngle?: number;
  /** Digits after the decimal point; null = automatic. */
  decimals: number | null;
  /** Group the digits of large numbers by thousands. */
  thousands: boolean;
  prefix: string;
  suffix: string;
  /** Ticks added at chosen values, between the automatic ones (a threshold, a cut-off); absent = none. A value that has no place on the axis is not drawn. */
  extraTicks?: ExtraTick[];
}

/** Which way the mark of an added tick points: the way the axis' own ticks do, or out, in or both ways. */
export type ExtraTickDirection = 'auto' | 'out' | 'in' | 'both';

/**
 * A tick at a chosen value of an axis. `label` is written instead of the number when it is not empty. Everything else is optional, and absent
 * means: the text is shown, the mark is a major tick pointing the way the axis' ticks do and as thick as the axis line, and the gridline
 * is that of the automatic ticks (drawn while the axis has its gridlines on).
 */
export interface ExtraTick {
  value: number;
  label: string;
  /** false: no text at the tick. */
  showText?: boolean;
  /** Degrees the text is turned, clockwise, from -90 to 90. */
  textAngle?: number;
  /** Extra distance of the text from the axis, pt. */
  textOffsetPt?: number;
  /** false: no mark at the tick. */
  showTick?: boolean;
  /** A minor tick is half as long as a major one. */
  tickSize?: 'major' | 'minor';
  tickDirection?: ExtraTickDirection;
  tickWidthPt?: number;
  /** true: a gridline of its own at the tick, whatever the axis does; false: none. Absent: as the gridlines of the automatic ticks. */
  showGrid?: boolean;
  gridWidthPt?: number;
  gridStyle?: LineStyle;
  gridColor?: string;
  /** The gridline is drawn in front of the data, not behind it. */
  gridOver?: boolean;
}

/** Shape of the colour key in the legend: a wide rectangle or a square. */
export type LegendKeyShape = 'rectangle' | 'square';

export interface LegendConfig {
  visible: boolean;
  keyShape: LegendKeyShape;
  position: LegendPosition;
  fontSizePt: number;
  /** Data sets left out of the legend; the others stay listed. */
  hiddenGroupIds: Id[];
  /** The order of the entries, as series ids (the ids `hiddenGroupIds` uses); the others follow in series order. Absent = series order. Never moves the marks. */
  order?: Id[];
  /** Entries per row, 1 to 6; absent = 1 (one under the other on the right, wrapped to the width on the top and bottom). */
  columns?: number;
  /** Shift of the legend from where its position puts it, pt (right and down are positive); absent = 0. The room the legend takes does not change. */
  offsetXPt?: number;
  offsetYPt?: number;
}

/**
 * Where the columns of a column chart sit (percent of a column's width): the space between two columns, before the
 * first and after the last; null = automatic (the layout the charts always had). The baseline is where the bars begin.
 */
export interface BarLayout {
  gapPct: number | null;
  beforePct: number | null;
  afterPct: number | null;
  /** Bars begin at this value instead of 0 (null = automatic: 0, or the nearest edge of the axis). */
  baseline: number | null;
}

export interface JitterConfig {
  enabled: boolean;
  /** Fraction of the category slot width, 0..1. */
  widthFraction: number;
  /** Beeswarm instead of jitter: the dots are placed sideways, by their heights, so that none touches another. Only with `enabled`; `widthFraction` is then the widest the swarm may be. */
  swarm: boolean;
}

/** A result of a data set that a text or a reference line can be bound to (see model/graph/resultTokens.ts). */
export type ResultStat = 'n' | 'sum' | 'mean' | 'sd' | 'sem' | 'median' | 'min' | 'max';

/** A line across the plotting region at a value of an axis (a threshold, a target, a control level). */
export interface ReferenceLine {
  id: Id;
  /** Which axis the value is on: X (a vertical line) or Y (a horizontal one). */
  axis: 'x' | 'y';
  value: number;
  /**
   * XY charts: an oblique line y = intercept + slope * x across the plot (the identity line is slope 1, intercept 0). Present, the line is drawn
   * from these and `axis` and `value` are not used (they stay 'y' and 0). Never bound to a result.
   */
  slope?: number;
  intercept?: number;
  /** Bound to a result of a data set: the line is drawn at that result, and moves when the data change (`value` is then only what it was last set to). */
  valueFrom?: { stat: ResultStat; groupId: Id };
  color: string;
  widthPt: number;
  style: LineStyle;
  /** How opaque the line and its label are, 0 (invisible) to 1. */
  opacity: number;
  /** Text written beside the line, outside the plotting box. */
  label: string;
  showLabel: boolean;
  /** Where the label stands: at the end of the line (right of a horizontal line, above a vertical one; the default) or at its beginning (left, below). */
  labelAt?: 'end' | 'start';
  /** Drawn in front of the data instead of behind it. Absent = behind. */
  onTop?: boolean;
}

/** A band across the plotting region between two values of an axis (a normal range, a window): X gives a vertical band, Y a horizontal one. */
export interface ShadedRegion {
  id: Id;
  axis: 'x' | 'y';
  /** The two limits, in either order. */
  from: number;
  to: number;
  color: string;
  /** How opaque the band is, 0 (invisible) to 1. */
  opacity: number;
  /** Text written inside the band, at its start. */
  label: string;
  showLabel: boolean;
}

export interface Annotation {
  id: Id;
  text: string;
  /** Position of the text's top-left corner as a fraction of chart width/height. */
  xFrac: number;
  yFrac: number;
  fontSizePt: number;
  color: string;
  /** 0 (invisible) to 1. */
  opacity: number;
  /**
   * Where the text is anchored: absent (the page) = at `xFrac` and `yFrac`; 'data' = at the values `x` and `y` on the axes, so the text
   * follows the axis range, a log scale and breaks. A value that is absent (the X of a chart over categories) falls back to the fraction.
   * `xFrac` and `yFrac` hold the place on the page the text had when it was last moved or anchored.
   */
  anchor?: 'data';
  /** The X and Y value on the axes of a data-anchored text, in the units of the axes. */
  x?: number;
  y?: number;
  /** The whole text bold, italic or underlined; absent = not. (Sub- and superscripts are markup in the text: `_{...}`, `^{...}`.) */
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** One of FONT_FAMILIES; absent = the font of the chart. */
  fontFamily?: string;
  /** How the lines of a text of several lines line up inside its box (whose left edge is the position); absent = left. */
  align?: AnnotationAlign;
  /** Distance between the baselines of two lines, in multiples of the font size; absent = 1.2. */
  lineSpacing?: number;
}

export type AnnotationAlign = 'left' | 'center' | 'right';

/** The kinds of drawing object: a line (straight or with one bend), an ellipse, a rectangle, or a quarter of an ellipse (an arc). */
type DrawingShape = 'line' | 'ellipse' | 'rect' | 'arc';
/**
 * What an end of a line has: nothing, an arrowhead, a bar across it (centred), or a tick to one side. A tick goes to the side below
 * (left of a line that runs up or down) the line; 'tickFlip' to the other side, above (right).
 */
export type LineEnd = 'none' | 'arrow' | 'bar' | 'tick' | 'tickFlip';
/** The way a line runs from its start to its end: straight, across then up or down ('hv'), or up or down then across ('vh'). */
export type LineRoute = 'straight' | 'hv' | 'vh';

/** A point of a drawing object: a fraction of the chart's (or page's) width and height, and, anchored to data, its values on the axes. */
export interface DrawingPoint {
  xFrac: number;
  yFrac: number;
  x?: number;
  y?: number;
}

/**
 * A drawing object on a chart or a layout page: a shape or a line, with an optional text along a line. It is drawn between two points,
 * the start and the end of a line, opposite corners of the box of a shape. Sizes are pt. Anchored to data (charts only), its points
 * follow the axes as a text annotation does; a point whose value is outside the axis range leaves the object out.
 */
export interface Drawing {
  id: Id;
  shape: DrawingShape;
  from: DrawingPoint;
  to: DrawingPoint;
  anchor?: 'data';
  /** Lines: how the line runs (absent = straight) and what its ends have (absent = nothing). */
  route?: LineRoute;
  start?: LineEnd;
  end?: LineEnd;
  /** Lines: the length of an arrowhead, of a bar across an end or of a tick, pt. */
  endSizePt?: number;
  /** Rectangles: the radius of the corners, pt; absent = square corners. */
  cornerPt?: number;
  /** The line (outline) of the object. */
  color: string;
  opacity: number;
  widthPt: number;
  lineStyle: LineStyle;
  /** Closed shapes (ellipse, rectangle): the fill; absent = none. */
  fill?: string;
  fillOpacity?: number;
  /** Lines: a text at the middle of the line (absent = none), and its look. */
  text?: string;
  fontSizePt?: number;
  textColor?: string;
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
  /** Which side of the line the text is on: above (right of a line that runs up or down; the default) or below (left). */
  textSide?: 'above' | 'below';
  /** The distance between the line and the text, pt. */
  textGapPt?: number;
}

/** How the pointwise interval of a survival estimate is built. Log-log keeps it inside 0 to 1; plain is S +/- z SE. */
export type SurvivalBandMethod = 'loglog' | 'plain';

export interface SurvivalOptions {
  /** Draw the confidence band around each curve. */
  band: boolean;
  /** Confidence level, 0 < level < 1. */
  level: number;
  method: SurvivalBandMethod;
  /** Show the number of subjects still at risk under the plot, at the ticks of the time axis. */
  atRisk: boolean;
  /** A symbol at every event time too, not only at the censored subjects. */
  eventSymbols: boolean;
  /** Error bars of one standard error (Greenwood) at every event time. */
  errorBars: boolean;
}

/** The room between the edges of a graph and its plot, pt. */
export interface PlotMargins {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The brackets of comparisons on a column graph: the analysis they come from, which pairs, and what is written. */
export interface ChartComparisons {
  analysisId: Id;
  show: 'significant' | 'all';
  /** The P value itself, asterisks, or the level it is under. */
  label: 'p' | 'asterisks' | 'threshold';
  /** Asterisks of three levels; absent = four. */
  stars?: 'three';
}

/** The comparisons resolved against the project: the pairs when the stored result answers the data as they are. */
export interface ResolvedComparisons extends ChartComparisons {
  state: 'ready' | 'waiting' | 'cannot';
  pairs: Array<{ a: Id; b: Id; p: number }>;
}

export interface Chart {
  id: Id;
  name: string;
  /** A colour the item's row has in the navigator, to find it again; absent = none. */
  highlight?: HighlightColor;
  dataTableId: Id;
  /** The graph this one was made like and still follows: its format settings that this graph has not changed itself (see model/graph/chartLink.ts). */
  linkedTo?: Id;
  type: ChartType;
  /** Chart size in CSS pixels (1 px = 0.75 pt). */
  widthPx: number;
  heightPx: number;
  /**
   * Set only on the copy a page layout draws, never on a saved graph: the least room around the plot, pt of the graph, so that
   * the axes of the graphs in one row or column of the page line up (see alignAxes in model/project/layout.ts).
   */
  layoutMarginsPt?: PlotMargins;
  /** Data sets of the chart's own table that are switched off on this graph. */
  hiddenGroupIds: Id[];
  /** Order of the data sets on the graph (column charts): those listed come first, in this order. */
  groupOrder: Id[];
  /**
   * Data sets from other tables that are plotted on this graph too. `slot` is the colour slot after the table's own
   * colours, fixed when the data set is added so that removing another one does not change it (absent in older files:
   * the position in this list is used).
   */
  extraGroups: Array<{ tableId: Id; groupId: Id; slot?: number }>;
  /** Survival and cumulative-event charts: confidence band and at-risk table. */
  survival: SurvivalOptions;
  /** Shape lock: with 4:3 or square, changing the width or the height moves the other one too. */
  aspect: ChartAspect;
  /** Last palette applied to the data sets (see model/graph/palettes.ts); null = colours set by hand. */
  paletteId: string | null;
  title: string;
  showTitle: boolean;
  titleFontSizePt: number;
  /** Font of every text in the chart (one of FONT_FAMILIES) and the colour of the text. */
  fontFamily: string;
  textColor: string;
  titleBold: boolean;
  /** Extra distance of the chart title from the top edge, pt. */
  titleOffsetPt: number;
  /** Colour of the axis lines, ticks and the frame. */
  axisColor: string;
  /** Opacity of the axis lines, their ticks and the frame, 0 to 1. */
  axisOpacity: number;
  /** Fill of the plotting region and of the whole chart; null = none (transparent). */
  plotColor: string | null;
  pageColor: string | null;
  frame: FrameStyle;
  grid: GridStyle;
  /** Column charts only: horizontal puts the categories on the left and the value axis along the bottom. */
  orientation: ChartOrientation;
  /** Where lines and error bars are drawn relative to the symbols and bars: as the chart type usually does (auto), over them, or under them. */
  lineOrder: LineOrder;
  /** XY lines and areas: join the points in table order (a missing value breaks the line) or in ascending X (a missing Y still breaks it). */
  lineConnect: LineConnect;
  /** Offset traces (chart type `xyOffset`): trace i is lifted by i times this, in Y units; null = automatic (see model/table/offset.ts). */
  traceOffset: number | null;
  /** Volcano plot (chart type `xyVolcano`): what the Y column holds, the thresholds, the colours, which points are labelled, and the reference lines made at the thresholds. */
  volcano: VolcanoOptions;
  /** Grouped bars of side-by-side series: the columns grouped by category (the usual layout) or by series (separated: each series has its own group of columns). */
  groupedBy: GroupedBy;
  /**
   * Lines over categories (a forest plot): the rows (by row id) drawn as a summary diamond, from the lower to the upper limit of the row,
   * centred on its estimate, instead of a marker with a bar. Absent = none. An id of a row that is gone is ignored.
   */
  summaryRows?: Id[];
  /**
   * Bubble charts: a legend of the sizes, a row of reference circles under the plot, on the one scale of the chart. `values` are sizes in the units of the
   * size column (any number above 0); none = the round values below the largest size. Absent = no size legend.
   */
  sizeLegend?: { values: number[] };
  /** Where the axis lines cross, as values on the other axis (null = the low edge): the Y axis at this X, the X axis at this Y. */
  origin: { x: number | null; y: number | null };
  bars: BarLayout;
  barLabels: BarLabels;
  distribution: DistributionOptions;
  pairs: PairOptions;
  heatmap: HeatmapOptions;
  histogram: HistogramOptions;
  fit: ChartFit;
  pie: PieOptions;
  xAxis: AxisConfig;
  yAxis: AxisConfig;
  /** Right Y axis; used only while a data set is bound to it (spec 6.2 L363). */
  y2Axis: AxisConfig;
  legend: LegendConfig;
  /** Legend/axis display names keyed by group ID. Empty/missing = data name. */
  displayNames: Record<Id, string>;
  jitter: JitterConfig;
  /** Chart defaults: the lowest level of the style hierarchy. */
  defaults: ChartStyle;
  layers: ChartLayer[];
  annotations: Annotation[];
  /** Shapes and lines drawn on the chart, over the data and under the texts; absent = none. */
  drawings?: Drawing[];
  /** Column charts of a column table: brackets of the comparisons of an analysis; absent = none. */
  comparisons?: ChartComparisons;
  /** Lines at chosen values of the axes. */
  referenceLines: ReferenceLine[];
  /** XY charts: bands between two values of an axis, behind the data. */
  regions: ShadedRegion[];
  /** XY charts: both axes are drawn with the same length for one unit, so that an identity line runs at 45 degrees; the axis with the larger room is widened to it. Absent = off. */
  equalUnits?: boolean;
  /** IDs of layers (see model/graph/layers.ts) that are not drawn. Hiding changes nothing that is calculated. */
  hiddenLayerIds: Id[];
  /** Layers whose values the axis range is not fitted to (the layer is still drawn); see rangeContribution in model/graph/layers.ts. */
  rangeExcludedLayerIds: Id[];
  /** The order of the data layers, lowest first, once the user has moved one; empty: the order of the chart type. See applyLayerOrder (model/graph/layers.ts). */
  layerOrder: Id[];
  /** Look of single layers, keyed by layer ID (see model/graph/layers.ts); a value that is absent is the series' own. */
  layerStyles: Record<Id, Partial<LayerStyle>>;
}

/**
 * What a part of a chart (a layer) can be given of its own, over the look of its series: a colour, a thickness, a pattern, an
 * opacity and, for points, a symbol. Which of them a kind of layer takes is in STYLABLE_LAYERS (model/graph/layers.ts).
 */
export interface LayerStyle {
  color: string;
  /** Line thickness, or the border thickness of a symbol. */
  widthPt: number;
  lineStyle: LineStyle;
  /** Fill opacity, 0 to 1. */
  opacity: number;
  /** The symbol of a points layer. */
  shape?: SymbolShape;
}

/**
 * The analyses of the Results section: descriptive statistics of each column, the linear regression of an XY table, and the
 * tests (all calculated by R on the server).
 */
export type AnalysisKind = 'descriptive' | 'regression' | 'onesample' | 'twogroup' | 'multigroup' | 'correlation' | 'contingency' | 'matched' | 'logrank' | 'repeated' | 'assumptions' | 'twoway' | 'nonlinear' | 'logistic' | 'multiple' | 'auc' | 'roc' | 'bland' | 'outliers';

/** The procedures of a one-sample test: the t test (about the mean) and the Wilcoxon signed-rank test (about the location). */
export type OneSampleProcedure = 'one_sample_t' | 'wilcoxon_signed_rank' | 'sign_test';
/** The alternative hypothesis: the centre differs from the test value, is below it, or is above it. */
export type TestSides = 'two' | 'less' | 'greater';

/** The settings of a one-sample test. The confidence level is the analysis's `level`. */
export interface OneSampleTest {
  procedure: OneSampleProcedure;
  /** The test value, μ₀. */
  mu: number;
  sides: TestSides;
  /** Holm's adjustment of the p-values over the columns tested, or none. */
  adjust: PAdjust;
  /** The Estimation plot tab (column tables): on unless false. */
  estimation?: boolean;
}

/** The procedures of a test of two groups: the t test (about the means) and the Wilcoxon test (rank-sum, or signed-rank when paired). */
export type TwoGroupProcedure = 'two_sample_t' | 'two_sample_wilcoxon' | 'paired_sign_test';

/**
 * The settings of a test of two groups: the first two columns of the table are the groups, the first minus the second. The
 * confidence level is the analysis's `level`.
 */
export interface TwoGroupTest {
  procedure: TwoGroupProcedure;
  /** Paired: the values of a row of the two columns belong together (the same subject twice); otherwise the groups are independent. */
  paired: boolean;
  /**
   * The variances of independent groups in the t test: Welch's test, which does not assume them equal; Student's, which does;
   * or the one Levene's test of the variances chooses (Student's when p is above 0.05, Welch's otherwise); or, for the categories of a
   * grouped table, Student's test with one SD pooled over all the categories (`pooled`).
   * Not used by paired groups or by the Wilcoxon test.
   */
  variances: 'welch' | 'student' | 'levene' | 'pooled';
  /** The t test's effect size as Hedges' g (Cohen's d with the small-sample correction) instead of Cohen's d. */
  hedges: boolean;
  /** The alternative hypothesis: the first group differs from the second, is below it, or is above it. */
  sides: TestSides;
  /** A grouped table has a comparison for each category: Holm's adjustment of the p-values over the categories, or none. Absent = none. */
  adjust?: PAdjust;
  /** The Estimation plot tab (independent groups of a column table): on unless false. */
  estimation?: boolean;
}

/** The coefficients of a correlation: Pearson's r (linear), Spearman's rho and Kendall's tau (ranks). */
export type CorrelationMethod = 'pearson' | 'spearman' | 'kendall';

/** The settings of a correlation of X with each Y series of an XY table, or of every variable with every other. The confidence level is the analysis's `level`. */
export interface CorrelationTest {
  method: CorrelationMethod;
  /** The alternative hypothesis: the correlation is not 0, is above 0 (positive) or is below 0 (negative). */
  sides: TestSides;
  /** Holm's adjustment of the p-values over the Y series (or the pairs) tested, or none. */
  adjust: PAdjust;
  /** XY tables: X against each Y series (`xy`), or every variable against every other (`all`). Column and grouped tables are always `all`. */
  pairs: 'xy' | 'all';
}

/** The analyses of matched binary outcomes (a 0 or 1 for each subject under each condition): McNemar's test of two conditions, Cochran's Q test of two or more. */
export type MatchedProcedure = 'mcnemar' | 'cochran_q';
/** McNemar's test: the chi-squared test with R's continuity correction, or the exact binomial test of the discordant pairs. */
export type MatchedTestKind = 'chisq' | 'exact';

/** The settings of an analysis of matched binary outcomes of a column table (each column a condition, each row a subject, 1 = the outcome). The confidence level is the analysis's `level`. */
export interface MatchedTest {
  procedure: MatchedProcedure;
  /** McNemar's test: the test. Not used by Cochran's Q test. */
  test: MatchedTestKind;
}

/** The sums of squares of a two-way ANOVA: type II (main effects adjusted for each other) or type III (each effect adjusted for all the others). */
export type TwoWaySs = 'II' | 'III';
/** The comparisons after a two-way ANOVA: the series within each category, the categories within each series, Tukey's test of the main effects, or none. */
export type TwoWayPostHoc = 'none' | 'tukey' | 'series' | 'categories';

/** The settings of a two-way ANOVA of a grouped table (the categories and the series are the two factors, the replicates the values). The confidence level (of the differences) is the analysis's `level`. */
export interface TwoWayTest {
  ssType: TwoWaySs;
  postHoc: TwoWayPostHoc;
  /** The categories (rows) are a repeated factor: the replicates are subjects, measured in every category (a mixed design with the series as the groups of subjects); the sums of squares are then of type III. */
  repeated: boolean;
  /** With repeated measures: keep the subjects that miss some values, by a mixed-effects model (Kenward-Roger F tests) in place of the classical ANOVA that leaves them out; absent = leave them out. */
  keepMissing?: true;
  /** Since 24 December 2026 (contract 89): nested replicates. The categories are experiments (random), the series groups (fixed) and the replicates of a cell the wells of one plate: a mixed-effects model of the variation between experiments, plates and wells. Not with repeated measures; absent = the two-way ANOVA. */
  nested?: true;
}

/** What Levene's test of equal variances is centred on: the median (Brown-Forsythe) or the mean (the original test). */
export type LeveneCenter = 'median' | 'mean';

/** The settings of the assumption checks of a column table. The confidence level (of the ratio of two variances) is the analysis's `level`. */
export interface AssumptionsTest {
  center: LeveneCenter;
}

/** The repeated-measures analyses of the same subjects under three or more conditions: the one-way ANOVA, or the Friedman test (ranks). */
export type RepeatedProcedure = 'rm_anova' | 'friedman' | 'rm_mixed';
/** The pairs of conditions after the test: every pair tested (paired t tests, or paired Wilcoxon tests), or none. */
export type RepeatedPostHoc = 'pairwise' | 'none';

/** The settings of a repeated-measures analysis of a column table (each column a condition, each row a subject). The confidence level is the analysis's `level`. */
export interface RepeatedTest {
  procedure: RepeatedProcedure;
  postHoc: RepeatedPostHoc;
  /** The mixed-effects model only (since 24 December 2026, contract 88): `ar1`, the errors of a subject correlated as phi to the number of steps between the conditions (nlme::gls) in place of one random intercept; absent = the random intercept (compound symmetry). */
  correlation?: 'ar1';
  /** The mixed-effects model only (since 24 December 2026, contract 92): the values are yes/no outcomes (`binomial`, 0 or 1: logistic) or counts (`poisson`) with a random intercept for each subject (lme4::glmer) in place of a normal outcome; never with `correlation`; absent = a normal outcome. */
  family?: 'binomial' | 'poisson';
}

/** How the p-values are adjusted for testing several columns, categories or pairs at once: not at all, or by one of the methods of R's p.adjust. */
export type PAdjust = 'none' | 'holm' | 'bonferroni' | 'hochberg' | 'hommel' | 'bh';

/** The curves of a nonlinear regression: the four-parameter dose-response curve, the same with the Hill slope fixed at 1 or -1 (the sign of the trend), the hyperbola (one-site binding, Michaelis-Menten), exponential decay and growth, and (since 22 December 2026, contract 57) the logistic, Gompertz, Gaussian peak, substrate-inhibition and Weibull growth curves, and (since 22 December 2026, contract 74) the two-phase decay and the two-site binding curve. */
export type NonlinearModel = 'dr4' | 'dr3' | 'dr5' | 'hyperbola' | 'expDecay' | 'expGrowth' | 'logistic' | 'gompertz' | 'gaussian' | 'substrate' | 'weibull' | 'twoPhase' | 'twoSite';
/** The X of a dose-response curve is the concentration, or its base 10 logarithm. */
export type NonlinearXScale = 'conc' | 'log10';

/** The settings of a simple logistic regression of an XY table (every Y 0 or 1). The confidence level is the analysis's `level`. */
export interface LogisticTest {
  /** Also give the X at this probability of an event, in percent (above 0, below 100); the X at 50% is always given. Absent = none. */
  xAt?: number;
  /** Firth's penalised logistic regression (since 22 December 2026, contract 67): finite estimates when an X separates the 0s and 1s. Absent = the ordinary fit. Not with grouped data. */
  firth?: boolean;
  /**
   * Grouped data (since 22 December 2026, contract 66): the Y series are not cases of 0 and 1 but counts, "responders out of n at each dose": the series of the responders and the
   * series of the group sizes. Absent = cases (every Y 0 or 1). The X column is the dose.
   */
  grouped?: { responders: Id; total: Id };
  /** The link of a grouped fit: logit (the default, absent), probit or complementary log-log. Only with `grouped`. */
  link?: DoseLink;
  /** Since 22 December 2026 (contract 79): a quasi-binomial grouped fit (the dispersion estimated, t and F tests); absent = binomial. Only with `grouped`. */
  quasi?: true;
}

/** The link of a dose-response fit of proportions. */
export type DoseLink = 'logit' | 'probit' | 'cloglog';

/** The settings of a multiple linear regression of a column table (or an XY table): one variable on one or more others. */
export interface MultipleTest {
  /** The variable explained: the ID of a column (or of the X column or a Y series of an XY table). */
  dependent: Id;
  /** The predictors, by ID; absent = every other variable of the table. */
  predictors?: Id[];
  /** Since 21 December 2026: fitted through the origin, with no intercept (absent = with an intercept). */
  origin?: true;
  /** Since 21 December 2026: the variable explained is fitted as a power of it (-2, -1, -0.5, 0 = log, 0.5 or 2; absent = 1, as it is; never with the origin). */
  power?: number;
  /** Since 22 December 2026 (contract 59): a logistic regression of the variable explained (every value 0 or 1) instead of least squares; absent = least squares. Never with the origin or a power. */
  logistic?: true;
  /** Since 22 December 2026 (contract 61): a Poisson regression of the variable explained (a count) instead of least squares; absent = least squares. Never with the origin, a power or logistic. */
  poisson?: true;
  /** With poisson: the variable of exposure (time, area, volume; every value above 0) whose log is the offset, so that the model compares rates; absent = none. It is not a predictor. */
  offset?: Id;
  /** Since 22 December 2026 (contract 62): with poisson, quasi-Poisson or the negative binomial for counts that vary more than Poisson allows; absent = Poisson. */
  family?: 'quasipoisson' | 'negbin';
  /** Since 22 December 2026 (contract 63): a Gamma regression (log link) of a positive, right-skewed variable instead of least squares; absent = least squares. Never with the origin, a power, logistic or poisson. */
  gamma?: true;
  /** Since 22 December 2026 (contract 64): a multinomial regression of a variable with 3 to 10 different values (categories coded by numbers) instead of least squares; absent = least squares. Never with the origin, a power, logistic, poisson or gamma. */
  multinomial?: true;
  /** Since 22 December 2026 (contract 78): with logistic, the most groups of the Hosmer-Lemeshow calibration, a whole number from 4 to 20; absent = 10. */
  calibrationGroups?: number;
  /** With multinomial: the value of the variable explained that is the reference category; absent = the smallest. */
  reference?: number;
  /** Since 22 December 2026 (contract 65): an ordinal (proportional-odds) regression of a variable with 3 to 10 different values, ordered by value, instead of least squares; absent = least squares. Never with the origin, a power, logistic, poisson, gamma or multinomial. */
  ordinal?: true;
  /** Since 24 December 2026 (contract 91): a Cox proportional-hazards regression instead of least squares: the variable explained is the follow-up time and `event` holds 1 (the event) or 0 (censored). Never with the origin, a power, logistic, poisson, gamma, multinomial or ordinal. */
  cox?: true;
  /** With cox: the variable that holds the event (1) or the censoring (0); it is not the time and not a predictor. */
  event?: Id;
  /** Since 22 December 2026 (contract 75): with least squares and an intercept, each predictor is centred at its mean and the product of every pair of predictors is added as a term (interactions). Needs 2 or more predictors; never with the origin or another model. */
  interactions?: true;
}

/**
 * Weights of a least-squares fit: fixed (contract 45), each point weighted by 1/Y, 1/Y², 1/X or 1/X² of its own observed value; or, since 22 December 2026 (contract 68), 'power':
 * the variance is σ²|fit|^(2θ) and θ is estimated with the fit (absent = every point counts the same).
 */
export type FitWeighting = '1/y' | '1/y2' | '1/x' | '1/x2' | 'power';

/**
 * The settings of a linear regression of an XY table: whether the line is forced through the origin (0, 0), the intercept being 0; since
 * 21 December 2026 a polynomial in X of `degree` 2 to 10 (absent = 1, the straight line), with or without the origin, and a `power` of Y fitted in
 * place of Y (-2, -1, -0.5, 0 = log Y, 0.5 or 2; absent = 1, Y as it is; never with the origin). Since 21 December 2026 (contract 41) a second model
 * to compare with, fitted to the same points and the same power of Y: its origin and degree (absent = no comparison; never the model fitted).
 */
export interface RegressionTest {
  origin: boolean;
  degree?: number;
  power?: number;
  compareWith?: { origin: boolean; degree?: number };
  /** Since 23 December 2026 (contract 80): compare the lines of the series (F tests of equal slopes, equal heights and coincident lines, the common slope, the vertical gaps); a straight line with an intercept, Y as it is, no weights; absent = not asked. */
  compareLines?: true;
  /** Since 21 December 2026 (contract 45): fixed weights; absent = unweighted. Never with a power of Y. */
  weighting?: FitWeighting;
  /** Since 24 December 2026 (contract 94): growth curves, a mixed-effects model of time: every Y series is a group and each of its replicate columns a subject (X = the time); `random` is a random intercept and slope for each subject or a random intercept only. Never with the other analysis options of this test (they are dropped). */
  growth?: { random: 'slope' | 'intercept' };
  /** Since 22 December 2026 (contract 49): measured Y values whose X is read off the line (unknowns of a standard curve); absent = none. Only for a straight line, with Y as it is and no weights. */
  unknowns?: number[];
  /** Since 22 December 2026 (contract 53): a robust refit of the straight line (M-estimation, MASS::rlm) beside the least-squares fit; absent = none. Only a straight line with Y as it is and no weights. */
  robust?: 'huber' | 'bisquare';
  /** Since 24 December 2026 (contract 95): outliers removed by ROUT before the fit, Q in percent; absent = every point is fitted. Not with weights or a power of Y. */
  rout?: number;
  /** Since 24 December 2026 (contract 95): the fit is by iteratively reweighted least squares with Lorentzian weights instead of least squares (estimates only); only the origin and the degree go with it. Absent = least squares. */
  irls?: true;
  /** Since 25 December 2026: the most steps of the robust fit, 1 to 1000; absent = 200. Only with `irls`. */
  irlsMax?: number;
  /** Since 22 December 2026 (contract 54): the straight line fitted at these quantiles (1 to 9 numbers above 0 and below 1, ascending; quantreg::rq) beside the least-squares fit; absent = none. Only a straight line with Y as it is and no weights. */
  quantiles?: number[];
  /** Since 22 December 2026 (contract 55): a smooth trend with a confidence band (mgcv::gam, REML) beside the least-squares fit; absent = none. Not with weights. */
  smooth?: true;
  /** Since 22 December 2026 (contract 70): the smooth trend by loess (local quadratic) instead of the penalised spline; absent = the spline. Only with `smooth`. */
  smoothMethod?: 'loess';
  /** Since 22 December 2026 (contract 70): the basis dimension of the spline, 4 to 50; absent = 10. Only with `smooth` and the spline. */
  smoothK?: number;
  /** Since 22 December 2026 (contract 70): the span of loess, 0.1 to 1; absent = 0.75. Only with `smooth` and loess. */
  smoothSpan?: number;
  /** Since 22 December 2026 (contract 56): a segmented regression (two straight lines joined at a breakpoint, with the breakpoint and its profile interval) beside the least-squares fit; absent = none. Not with weights. */
  segmented?: true;
  /** Since 22 December 2026 (contract 71): the breakpoint is given at this X instead of searched (it must lie inside the range of X). Only with `segmented`. */
  segmentedAt?: number;
  /** Since 22 December 2026 (contract 71): a jump (a step) at the breakpoint besides the change of slope. Only with `segmented`. */
  segmentedJump?: true;
}

/** The settings of the ROC curve of an XY table (X the score, Y 0 or 1): whether a higher or a lower score goes with the event, and optionally a cutoff to classify at. The confidence level is the analysis's `level`. */
export interface RocTest {
  direction: 'higher' | 'lower';
  cutoff?: number;
  /** Since 22 December 2026 (contract 77): a range of the false positive rate (1 - specificity), 0 <= from < to <= 1, for the partial area under the curve; absent = none. */
  partialAuc?: { from: number; to: number };
}

/**
 * The settings of the Bland-Altman agreement of an XY table (X the first method, each Y series a second one): the scale of the differences, B - A or the ratio B / A (every value above 0; the logarithms are analysed),
 * and the lines of the comparison of the two methods asked for beside it: the Deming regression (the error ratio, the variance of the error of B over that of A, above 0) and the Passing-Bablok regression.
 * Both are absent until asked for. The confidence level is the analysis's `level`.
 */
export interface BlandTest {
  scale: 'difference' | 'ratio';
  deming?: number;
  passingBablok?: boolean;
  /** Since 22 December 2026 (contract 72): the number of resamples (200 to 10000) of a percentile bootstrap of the slope and intercept of the lines asked for; absent = none. Only with `deming` or `passingBablok`. */
  bootstrap?: number;
  /** Since 22 December 2026 (contract 76): the limits of agreement from a regression on the mean (Bland and Altman 1999), which slope with the size of the measurement, beside the usual flat limits; absent = not asked. */
  regressionLimits?: true;
}

/** The settings of the area under the curve of an XY table. */
export interface AucTest {
  /** The Y the area is measured from: area below it counts as negative. */
  baseline: number;
}

/** The tests of outliers: Grubbs' test (the value farthest from the mean, against the normal distribution) or ROUT (robust centre and the false discovery rate). */
export type OutlierMethod = 'grubbs' | 'rout';

/** The settings of the outliers of each column of a column table. */
export interface OutliersTest {
  method: OutlierMethod;
  /** Grubbs' test: the significance level (0 to 0.5). */
  alpha: number;
  /** Grubbs' test: repeat it without the value found until none is found. */
  iterate: boolean;
  /** ROUT: the false discovery rate Q, in percent (0 to 50). */
  q: number;
}

/** A parameter of a nonlinear curve held at a value (`fixed`), or kept between bounds (`lower`, `upper`; either may be left out), by the key of the parameter (`bottom`, `top`, `ec50` or `logec50`, `hill`, `sym`, `bmax`, `kd`, `y0`, `plateau`, `k`). */
export interface ParameterConstraint {
  fixed?: number;
  lower?: number;
  upper?: number;
}

/** The settings of a nonlinear regression of an XY table. The confidence level is the analysis's `level`. */
export interface NonlinearTest {
  model: NonlinearModel;
  /** Dose-response curves only. */
  xScale: NonlinearXScale;
  /** The graphs of the curve get a log X axis. A dose-response curve is also fitted to log10 of the X column (then `xScale` is 'log10'), giving the LogEC50; absent = X as it is. */
  logX?: true;
  /** A dose-response curve also gives the concentration of this percent of the effect (the EC80 for 80), with its interval; absent = none. */
  ecx?: number;
  /** Since 21 December 2026 (contract 41): a second curve fitted to the same points and compared with this one (never the same curve); absent = none. */
  compareWith?: NonlinearModel;
  /** Since 25 December 2026: show whether each parameter is the same in all the series (and give it in the R script); absent = not shown. */
  compareSeries?: true;
  /** Since 21 December 2026 (contract 42): parameters of this curve fixed at a value or kept between bounds, by key; absent = every parameter free. */
  constraints?: Record<string, ParameterConstraint>;
  /** Since 21 December 2026 (contract 43): also give the profile-likelihood interval of each parameter (stats::confint of the nls fit); absent = the t intervals only. */
  profile?: boolean;
  /** Since 21 December 2026 (contract 45): fixed weights (nls weights); absent = unweighted. */
  weighting?: FitWeighting;
  /** Since 24 December 2026 (contract 95): outliers removed by ROUT before the fit, Q in percent; absent = every point is fitted. Not with weights. */
  rout?: number;
  /** Since 24 December 2026 (contract 95): the fit is by iteratively reweighted least squares with Lorentzian weights instead of least squares (estimates only); only the X scale, ECx and constraints go with it. Absent = least squares. */
  irls?: true;
  /** Since 25 December 2026: the most steps of the robust fit, 1 to 1000; absent = 200. Only with `irls`. */
  irlsMax?: number;
  /** Since 24 December 2026 (contract 93): a nonlinear mixed-effects model, every Y series a subject with the same curve; the keys of the parameters that vary between subjects (nlme). Never with the other analysis options of this test (they are dropped). */
  mixed?: { random: string[] };
  /** Since 22 December 2026 (contract 49): measured Y values whose X is read off the curve (unknowns of a standard curve); absent = none. Not with weights. */
  unknowns?: number[];
  /** Since 22 December 2026 (contract 50): the series that is the reference of the relative potency of the other series (dose-response curves, no weights or constraints); absent = none. */
  potency?: { reference: Id };
  /** Since 22 December 2026 (contract 51): the area under the fitted curve between two values of X (the X of the fit); absent = none. */
  area?: { from: number; to: number };
  /** Since 23 December 2026 (contract 81): formulas in the parameters of the curve, each with a delta-method interval (1 to 5, a name and a formula); absent = none. */
  quantities?: Array<{ name: string; formula: string }>;
  /** Since 23 December 2026 (contract 82): the number of bootstrap resamples (200 to 5000) for percentile and BCa intervals of the parameters and the own quantities; absent = none. Not with weights estimated from the data. */
  bootstrap?: number;
  /** Since 22 December 2026 (contract 52): X values (the X of the fit) at which the fitted Y is read, with its intervals; absent = none. */
  predict?: number[];
}

/**
 * The test of a survival table: the log-rank (Mantel-Cox) weights, the Peto-Peto weights (Fleming-Harrington, rho = 1) or the Gehan-Breslow-Wilcoxon weights
 * (the number at risk), which count early events more, or the log-rank test for trend over the groups in their order.
 */
export type LogRankWeights = 'logrank' | 'peto' | 'gehan' | 'trend';

/** The settings of a log-rank analysis of a survival table (the time in the first column, a group in each other column). The confidence level is the analysis's `level`. */
/** The distributions of a parametric survival model. */
export type SurvivalDistribution = 'weibull' | 'lognormal' | 'loglogistic' | 'exponential';

export interface LogRankTest {
  weights: LogRankWeights;
  /** The time up to which the restricted mean survival time (RMST) is calculated; absent = the shortest of the longest times of the groups. */
  rmstTau?: number;
  /** The step of the times of the number-at-risk table; absent = a round step chosen from the longest time. */
  riskStep?: number;
  /** The ID of the group (a column of the table) that the hazard ratios and the RMST differences are against; absent = the first group. */
  reference?: Id;
  /** Since 24 December 2026 (contract 90): a parametric survival model of the group (survival::survreg) beside the Kaplan-Meier and Cox results; absent = none. */
  parametric?: SurvivalDistribution;
}

/**
 * The analyses of a contingency table: the response rate of each group (one proportion with its interval), two groups compared as a 2 x 2 table
 * (risk difference, odds ratio, test), a test of the whole table (chi-squared or Fisher), or the trend of the response over the groups in order.
 */
export type ContingencyProcedure = 'response_rate' | 'two_by_two' | 'table_test' | 'proportion_trend';
/** The test of the two proportions of a 2 x 2 comparison: Fisher's exact test, or the chi-squared test (with Yates' continuity correction, as R does for a 2 x 2 table). */
export type ContingencyComparisonTest = 'fisher' | 'chisq';
/** The confidence interval of a proportion: Clopper-Pearson (exact), Wilson score or Agresti-Coull. */
export type ContingencyInterval = 'clopper_pearson' | 'wilson' | 'agresti_coull';

/**
 * The settings of an analysis of a contingency table (rows are outcomes, columns are groups). The confidence level is the
 * analysis's `level`.
 */
export interface ContingencyTest {
  procedure: ContingencyProcedure;
  /** The outcome that counts as the response: the ID of its row. Absent = the first row. */
  response?: Id;
  /** Response rate: the interval of each group's response rate. */
  interval: ContingencyInterval;
  /** Two groups as a 2 x 2 table (the first two columns), or the whole table: the test, Fisher's exact test or the chi-squared test. */
  comparison: ContingencyComparisonTest;
}

/** The procedures of a test of three or more groups: one-way ANOVA (about the means) and the Kruskal-Wallis test (about the locations). */
export type MultiGroupProcedure = 'anova' | 'kruskal';
/** The test of every pair of groups that follows: Tukey HSD, Games-Howell or pairwise t tests (ANOVA), Dunn's test (Kruskal-Wallis), or none. */
export type PostHoc = 'tukey' | 'games_howell' | 'pairwise_t' | 'dunn' | 'conover' | 'none';

/**
 * The settings of a test of three or more groups: every column of the table is a group. The confidence level (of the intervals
 * of Tukey HSD and Games-Howell) is the analysis's `level`.
 */
export interface MultiGroupTest {
  procedure: MultiGroupProcedure;
  /** ANOVA: the classic F test (assumes equal variances) or Welch's (does not). Not used by the Kruskal-Wallis test. */
  variances: 'classic' | 'welch';
  /** The post-test of every pair of groups, one the procedure allows (see MULTI_GROUP_INFO). */
  postHoc: PostHoc;
  /** The Estimation plot tab (a column table): on unless false. */
  estimation?: boolean;
}

/**
 * The asterisks of a P value: none, four levels (* up to 0.05, ** up to 0.01, *** up to 0.001, **** up to 0.0001), or three
 * (* below 0.05, ** below 0.01, *** below 0.001).
 */
export type StarsConvention = 'none' | 'four' | 'three';

/** An analysis of one data table. Its results are never stored: they are recalculated from the table each time (by R, for a test). */
/** What R answered to a request: the request as JSON text (what the reply is of) and the reply. */
export interface StoredResult {
  key: string;
  reply: unknown;
}

export interface Analysis {
  id: Id;
  name: string;
  /** A colour the item's row has in the navigator, to find it again; absent = none. */
  highlight?: HighlightColor;
  kind: AnalysisKind;
  dataTableId: Id;
  /** Confidence level of the intervals, 0 < level < 1. */
  level: number;
  /** One-sample tests: the settings; absent until they are chosen the first time (the test is not run before). */
  test?: OneSampleTest;
  /** Tests of two groups: the settings; absent until they are chosen the first time (the test is not run before). */
  twoGroup?: TwoGroupTest;
  /** Tests of three or more groups: the settings; absent until they are chosen the first time (the test is not run before). */
  multiGroup?: MultiGroupTest;
  /** Correlations: the settings; absent until they are chosen the first time (the test is not run before). */
  correlation?: CorrelationTest;
  /** Matched binary outcomes: the settings; absent until they are chosen the first time (the analysis is not run before). */
  matched?: MatchedTest;
  /** Nonlinear regression of an XY table: the settings; absent until they are chosen the first time (the analysis is not run before). */
  nonlinear?: NonlinearTest;
  /** Simple logistic regression of an XY table: the settings; absent until they are chosen the first time (the analysis is not run before). */
  logistic?: LogisticTest;
  /** Multiple linear regression: the settings; absent until they are chosen the first time (the analysis is not run before). */
  multiple?: MultipleTest;
  /** Linear regression of an XY table: the settings; absent = the usual line with an intercept (the regression runs without them). Only a line through the origin, a polynomial or a power of Y is written. */
  regression?: RegressionTest;
  /** Area under the curve of an XY table: the settings; absent until they are chosen the first time (the analysis is not run before). */
  auc?: AucTest;
  /** ROC curve of an XY table (X the score, Y 0 or 1): the settings; absent until they are chosen the first time (the analysis is not run before). */
  roc?: RocTest;
  /** Bland-Altman agreement of an XY table: the settings; absent until they are chosen the first time (the analysis is not run before). */
  bland?: BlandTest;
  /** Outliers of each column of a column table: the settings; absent until they are chosen the first time (the analysis is not run before). */
  outliers?: OutliersTest;
  /** Log-rank tests of a survival table: the settings; absent until they are chosen the first time (the analysis is not run before). */
  logRank?: LogRankTest;
  /** Repeated measures: the settings; absent until they are chosen the first time (the analysis is not run before). */
  repeated?: RepeatedTest;
  /** Assumption checks: the settings; absent until they are chosen the first time (the analysis is not run before). */
  assumptions?: AssumptionsTest;
  /** Two-way ANOVA: the settings; absent until they are chosen the first time (the analysis is not run before). */
  twoWay?: TwoWayTest;
  /** Contingency tables: the settings; absent until they are chosen the first time (the analysis is not run before). */
  contingency?: ContingencyTest;
  /**
   * The result of the last run of R for this analysis, kept in the file: the request it answers (as text) and R's reply, as R sent it.
   * The tabs of the analysis are made from the reply; a project opened later shows them without asking R again. It is replaced only
   * when the request changes (another setting, other data). Absent before the first run.
   */
  result?: StoredResult;
  /** The Shapiro-Wilk test of the values, for information. Absent = on for a test, off for descriptive statistics. */
  normality?: boolean;
  /** The Shapiro-Wilk test of the logarithms of the values (lognormality), for information; needs all values above 0. Absent = off. */
  lognormality?: boolean;
  /** The asterisks of the P values shown. Absent = four levels. */
  stars?: StarsConvention;
  /** The significant digits of the numbers shown in the results and the interpretation (2 to 10). Absent = the default of the Settings. */
  precision?: number;
  /** Descriptive statistics: the geometric mean, its SD factor and its interval. Absent = off. */
  geometric?: boolean;
}

/** A layout is a page of graphs: A4, portrait or landscape, with the graphs placed in panels. */
export type PageOrientation = 'portrait' | 'landscape';

/** How the panels are lettered: none, A B C, a b c, I II III, or 1 2 3. */
export type PanelLabelStyle = 'none' | 'A' | 'a' | 'I' | '1';

/** A box on the page in mm from its top left corner. */
export interface FrameMm {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The panel slots of a page: a grid of equal cells, one large panel with a small one inset in its top right corner, or
 * free: boxes placed and sized by the user (a graph is drawn inside its box, centred, with its proportions kept).
 */
export type LayoutArrangement = { kind: 'grid'; cols: number; rows: number } | { kind: 'inset' } | { kind: 'free'; frames: FrameMm[] };

/**
 * How the graphs are sized on the page. The scaling factor of a graph is its size on the page divided by its size in the
 * Graphs section, so equal factors give equal font sizes and line widths. Each graph has the factor at which it would fill
 * its panel. 'smallest': all graphs take the smallest of these, so every one fits. 'largest': all take the largest, so the
 * graph that needs the most room fills its panel and the others, with the same fonts, are cut off where they do not fit.
 * 'fit': each graph keeps its own factor. 'percent': one factor chosen by the user.
 */
export type LayoutScaling = { mode: 'smallest' | 'largest' | 'fit' } | { mode: 'percent'; percent: number };

/**
 * A legend for the whole page: the legends of the graphs, merged, drawn once in a band along the bottom or the right edge
 * of the page. The band takes its room from the panels. Absent on a layout means none.
 */
export interface LayoutLegend {
  position: 'bottom' | 'right';
  /** Size of the text on the page, pt; the keys are scaled with it. */
  fontSizePt: number;
  /** True: the graphs on the page are drawn without their own legend (their plot takes the room). False: they keep it. */
  hideGraphLegends: boolean;
}

/**
 * The parts of an analysis that a panel of a page can show: its table, its Interpretation, the R input, the R output, for a test of groups of a column table the
 * estimation plot, and (since 21 December 2026) for a linear, nonlinear or multiple regression the plots of the residuals.
 */
export type ResultPart = 'table' | 'interpretation' | 'rinput' | 'routput' | 'plot' | 'residualPlots' | 'rocPlots' | 'blandPlots';

/** A part of an analysis on a page (a live link: the text follows the analysis). Its text is shrunk to fit the panel, from `fontSizePt` down. */
export interface LayoutResult {
  /** Local to the layout; it is what `panels` holds. */
  id: Id;
  analysisId: Id;
  part: ResultPart;
  /** Shown above the text; empty = none. */
  title: string;
  /** The largest size of the text, pt. */
  fontSizePt: number;
}

export interface Layout {
  id: Id;
  name: string;
  /** A colour the item's row has in the navigator, to find it again; absent = none. */
  highlight?: HighlightColor;
  orientation: PageOrientation;
  /** Page colour; null = transparent. */
  background: string | null;
  arrangement: LayoutArrangement;
  /** The content of each slot of the arrangement: the ID of a graph, the ID of one of `results`, or null for an empty placeholder. */
  panels: Array<Id | null>;
  /** Parts of analyses held by panels (see model/project/layoutResults.ts); absent = none. Every one is held by a panel. */
  results?: LayoutResult[];
  scaling: LayoutScaling;
  labelStyle: PanelLabelStyle;
  labelSizePt: number;
  showTitle: boolean;
  title: string;
  marginMm: number;
  gapMm: number;
  /** The master legend of the page; absent = none. */
  legend?: LayoutLegend;
  /** Texts placed on the page (positions are fractions of the page's width and height; never anchored to data); absent = none. */
  annotations?: Annotation[];
  /** Shapes and lines on the page (fractions of the page's width and height), under the texts; absent = none. */
  drawings?: Drawing[];
}

export interface Project {
  id: Id;
  name: string;
  dataTables: DataTable[];
  charts: Chart[];
  /** Absent when there are none. */
  analyses?: Analysis[];
  /** Absent when there are none. */
  layouts?: Layout[];
}

/** How numbers are written: by the decimal point, by the decimal comma, or either (a comma is taken as a decimal comma). */
export type DecimalSeparator = 'auto' | 'point' | 'comma';

/** The folders of the navigator: Data Tables, Results, Graphs, Layouts. */
export type FolderKey = 'tables' | 'results' | 'graphs' | 'layouts';



/** Volcano plots: X is a log2 fold change; Y is a p-value, or its -log10 when `yInput` says so. Up: X at or above the fold threshold and p below the threshold; down: the same on the negative side. */
export interface VolcanoOptions {
  yInput: 'p' | 'neglog10';
  /** Of |X|: a point needs at least this fold change to count as up or down. */
  fcThreshold: number;
  /** A point needs a p-value below this to count as up or down. */
  pThreshold: number;
  upColor: string;
  downColor: string;
  nsColor: string;
  /** Which points carry the title of their row: none, or the up and down ones. */
  labels: 'none' | 'significant';
  /** The reference lines made at the thresholds (the two fold lines and the p line); they move with the thresholds for as long as they exist. */
  lineIds: Id[];
}
