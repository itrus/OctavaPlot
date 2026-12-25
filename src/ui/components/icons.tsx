import type { ReactNode } from 'react';
import type { InspectorPage } from '../../state/inspectorNav';

/** Small 16 px line icons; they inherit the text colour and are hidden from assistive technology (buttons keep their text). */
function Icon({ children }: { children: ReactNode }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const NewProjectIcon = () => (
  <Icon>
    <path d="M9.5 1.8H4.2a1 1 0 0 0-1 1v10.4a1 1 0 0 0 1 1h7.6a1 1 0 0 0 1-1V5.1z" />
    <path d="M9.5 1.8v3.3h3.3M8 7.6v3.8M6.1 9.5h3.8" />
  </Icon>
);

export const OpenProjectIcon = () => (
  <Icon>
    <path d="M1.8 12.8V3.6a1 1 0 0 1 1-1h3l1.4 1.6h5a1 1 0 0 1 1 1v1.2" />
    <path d="M1.8 12.8l1.7-5.2a1 1 0 0 1 1-.7h9.5a.7.7 0 0 1 .7.9l-1.5 4.7a1 1 0 0 1-1 .7H2.8" />
  </Icon>
);

export const SaveProjectIcon = () => (
  <Icon>
    <path d="M3 2.2h7.8l2.2 2.2v8.4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3.2a1 1 0 0 1 1-1z" />
    <path d="M5 2.2v3.4h5V2.2M4.8 13.8V9h6.4v4.8" />
  </Icon>
);

/** Arrow into a tray: bring a file in. */
export const ImportIcon = () => (
  <Icon>
    <path d="M8 10V2M4.8 6.8 8 10l3.2-3.2M2.5 13.5h11" />
  </Icon>
);

/** Arrow out of a tray: send a file out (also used for chart export). */
export const ExportIcon = () => (
  <Icon>
    <path d="M8 2v8M4.8 5.2 8 2l3.2 3.2M2.5 13.5h11" />
  </Icon>
);

/** Gear. */
export const SettingsIcon = () => (
  <Icon>
    <circle cx="8" cy="8" r="2.2" />
    <path d="M8 1.6v1.7M8 12.7v1.7M1.6 8h1.7M12.7 8h1.7M3.5 3.5l1.2 1.2M11.3 11.3l1.2 1.2M12.5 3.5l-1.2 1.2M4.7 11.3l-1.2 1.2" />
  </Icon>
);

/** Three sliders: the options of an analysis (the gear is the app's Settings). */
export const OptionsIcon = () => (
  <Icon>
    <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
    <circle cx="5.5" cy="4" r="1.5" fill="var(--panel, #fff)" />
    <circle cx="10.5" cy="8" r="1.5" fill="var(--panel, #fff)" />
    <circle cx="7" cy="12" r="1.5" fill="var(--panel, #fff)" />
  </Icon>
);

/** Counterclockwise circular arrow: put things back as they were. */
export const ResetIcon = () => (
  <Icon>
    <path d="M2.6 8a5.4 5.4 0 1 0 1.7-3.9" />
    <path d="M2.4 1.8v3.3h3.3" />
  </Icon>
);

/** Circled i. */
export const InfoIcon = () => (
  <Icon>
    <circle cx="8" cy="8" r="6.3" />
    <path d="M8 7.2V11.2" />
    <circle cx="8" cy="4.9" r="0.5" fill="currentColor" />
  </Icon>
);

/** The GitHub mark (from Octicons), filled: the link to the source code. */
export const GitHubIcon = () => (
  <Icon>
    <path fill="currentColor" stroke="none" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
  </Icon>
);

/** Waste bin: delete. */
export const DeleteIcon = () => (
  <Icon>
    <path d="M2.5 4.2h11M6 4.2V2.6h4v1.6M4 4.2l.6 9a1 1 0 0 0 1 .9h4.8a1 1 0 0 0 1-.9l.6-9M6.6 6.8v4.6M9.4 6.8v4.6" />
  </Icon>
);

/** A column with a plus: add a group, series or outcome. */
export const AddColumnIcon = () => (
  <Icon>
    <rect x="2.5" y="2.5" width="5" height="11" rx="1" />
    <path d="M11.5 6v4M9.5 8h4" />
  </Icon>
);

/** A small table with a header row: the type of a data table. */
export const TableTypeIcon = () => (
  <Icon>
    <rect x="2" y="2.5" width="12" height="11" rx="1" />
    <path d="M2 6.2h12M6 6.2v7.3M10 6.2v7.3" />
  </Icon>
);

/** An eye, crossed out: leave the selected values out of charts and calculations. */
export const ExcludeIcon = () => (
  <Icon>
    <path d="M1.8 8s2.2-4 6.2-4 6.2 4 6.2 4-2.2 4-6.2 4-6.2-4-6.2-4z" />
    <circle cx="8" cy="8" r="1.8" />
    <path d="M3 13 13 3" />
  </Icon>
);

/** An eye: use the selected values again. */
export const IncludeIcon = () => (
  <Icon>
    <path d="M1.8 8s2.2-4 6.2-4 6.2 4 6.2 4-2.2 4-6.2 4-6.2-4-6.2-4z" />
    <circle cx="8" cy="8" r="1.8" />
  </Icon>
);

/** Two bars of different height with a bracket and a star over them: the tests of groups. */
const TestGroupsIcon = () => (
  <Icon>
    <path d="M2 14h12" />
    <path d="M3 14V9.5h3.2V14M9.8 14V6.5H13V14" />
    <path d="M4.6 7.4V4.4h6.8v1.2" />
    <path d="M8 .9v2M7 1.9h2" />
  </Icon>
);

/** One bar against a dashed line: the test of one sample against a value. */
const OneSampleIcon = () => (
  <Icon>
    <path d="M2 14h12" />
    <path d="M5.8 14V7.5h4.4V14" />
    <path d="M2 4.6h12" strokeDasharray="1.8 1.6" />
  </Icon>
);

/** Two bars: the test of two groups. */
const TwoGroupsIcon = () => (
  <Icon>
    <path d="M2 14h12" />
    <path d="M3.2 14V6.8h3.4V14M9.4 14V9.6h3.4V14" />
  </Icon>
);

/** Three bars: the test of three or more groups. */
const ManyGroupsIcon = () => (
  <Icon>
    <path d="M2 14h12" />
    <path d="M2.6 14V8.2h2.6V14M6.7 14V4.6h2.6V14M10.8 14V9.8h2.6V14" />
  </Icon>
);

/** A box with its median and whiskers: descriptive statistics (the quartiles, the median and the range). */
const DescriptiveIcon = () => (
  <Icon>
    <rect x="4.5" y="5" width="7" height="6" rx=".6" />
    <path d="M4.5 8h7M8 5V2.2M8 11v2.8M6 2.2h4M6 13.8h4" />
  </Icon>
);

/** Axes with points along a rising line: a correlation. */
const CorrelationIcon = () => (
  <Icon>
    <path d="M2.5 2.5v11h11" />
    <path d="M4.2 11.6l7.6-6.6" />
    <circle cx="5" cy="10.2" r=".9" fill="currentColor" stroke="none" />
    <circle cx="7.2" cy="9.4" r=".9" fill="currentColor" stroke="none" />
    <circle cx="8.6" cy="6.6" r=".9" fill="currentColor" stroke="none" />
    <circle cx="11.2" cy="6.2" r=".9" fill="currentColor" stroke="none" />
  </Icon>
);

/** Two crossing lines of means, a factorial design with an interaction: the two-way ANOVA. */
const TwoWayIcon = () => (
  <Icon>
    <path d="M2.5 2.5v11h11" strokeOpacity=".45" />
    <path d="M4 11l8-6" />
    <path d="M4 6l8 5" strokeOpacity=".6" />
    <circle cx="4" cy="11" r="1" fill="currentColor" stroke="none" />
    <circle cx="12" cy="5" r="1" fill="currentColor" stroke="none" />
    <circle cx="4" cy="6" r="1" fill="currentColor" stroke="none" />
    <circle cx="12" cy="11" r="1" fill="currentColor" stroke="none" />
  </Icon>
);

/** A bell curve with a point beyond its tail: assumption checks, outliers. */
const AssumptionsIcon = () => (
  <Icon>
    <path d="M2.5 13h11" strokeOpacity=".45" />
    <path d="M3 13c1.5 0 2-1 3-4.5s1.5-4.5 2-4.5 1 1 2 4.5 1.5 4.5 3 4.5" />
    <circle cx="13" cy="6" r="1" fill="currentColor" stroke="none" />
  </Icon>
);

/** One subject's line across three conditions, with the others behind it: repeated measures. */
const RepeatedIcon = () => (
  <Icon>
    <path d="M2.5 2.5v11h11" strokeOpacity=".45" />
    <path d="M4 10l4-2 4-4M4 11.5l4-1 4-3.5" strokeOpacity=".5" />
    <path d="M4 8.5l4-3 4 1" />
    <circle cx="4" cy="8.5" r="1" fill="currentColor" stroke="none" />
    <circle cx="8" cy="5.5" r="1" fill="currentColor" stroke="none" />
    <circle cx="12" cy="6.5" r="1" fill="currentColor" stroke="none" />
  </Icon>
);

/** Two stepped survival curves: the log-rank test. */
const LogRankIcon = () => (
  <Icon>
    <path d="M2.5 2.5v11h11" strokeOpacity=".45" />
    <path d="M3 3.5h2.5v2.5h2v2.5h2.5v3h3" />
    <path d="M3 3.5h1.5v3h2.5v3h2v2.5h4" strokeOpacity=".6" />
  </Icon>
);

/** Pairs of points joined from one side to the other: matched outcomes. */
const MatchedIcon = () => (
  <Icon>
    <path d="M3.5 2.5v11M12.5 2.5v11" strokeOpacity=".45" />
    <path d="M3.5 5l9 6M3.5 10l9-3.6M3.5 12l9-8" />
    <circle cx="3.5" cy="5" r="1" fill="currentColor" stroke="none" />
    <circle cx="3.5" cy="10" r="1" fill="currentColor" stroke="none" />
    <circle cx="3.5" cy="12" r="1" fill="currentColor" stroke="none" />
    <circle cx="12.5" cy="11" r="1" fill="currentColor" stroke="none" />
    <circle cx="12.5" cy="6.4" r="1" fill="currentColor" stroke="none" />
    <circle cx="12.5" cy="4" r="1" fill="currentColor" stroke="none" />
  </Icon>
);

/** A table of two rows and two columns: the analyses of counts. */
const ContingencyIcon = () => (
  <Icon>
    <rect x="2.5" y="2.5" width="11" height="11" rx="1" />
    <path d="M8 2.5v11M2.5 8h11" />
  </Icon>
);

/** Axes with a sigmoid curve through points: a nonlinear regression (dose-response). */
const NonlinearIcon = () => (
  <Icon>
    <path d="M2.5 2.5v11h11" />
    <path d="M3.5 12.2C6.5 12.2 6.4 4.8 12.8 4.4" />
    <circle cx="4.6" cy="11.9" r=".9" />
    <circle cx="8" cy="8.3" r=".9" />
    <circle cx="11.6" cy="4.7" r=".9" />
  </Icon>
);

/** Axes with an S-shaped curve between two rows of points (the 0s and the 1s): a logistic regression. */
const LogisticIcon = () => (
  <Icon>
    <path d="M2.5 2.5v11h11" />
    <path d="M3.5 11.2C8 11.2 7.5 4.8 12.8 4.8" />
    <circle cx="4.6" cy="12" r=".8" />
    <circle cx="7" cy="12" r=".8" />
    <circle cx="9" cy="4" r=".8" />
    <circle cx="11.6" cy="4" r=".8" />
  </Icon>
);

/** Three variables joined to one: a multiple regression. */
const MultipleIcon = () => (
  <Icon>
    <circle cx="3.5" cy="3.5" r="1.3" />
    <circle cx="3.5" cy="8" r="1.3" />
    <circle cx="3.5" cy="12.5" r="1.3" />
    <circle cx="12.5" cy="8" r="1.6" />
    <path d="M4.8 4.1L10.9 7.4M4.8 8h6.1M4.8 11.9l6.1-3.3" />
  </Icon>
);

/** Axes with a curve and the area under it hatched: the area under the curve. */
const AucIcon = () => (
  <Icon>
    <path d="M2.5 2.5v11h11" />
    <path d="M3.5 12C5.5 4 8 4 12.8 10" />
    <path d="M5.5 12.5V8.2M8 12.5V5.6M10.5 12.5V7.6" strokeWidth="1" />
  </Icon>
);

/** Axes with the rising curve of a ROC and its diagonal: the ROC curve. */
const RocIcon = () => (
  <Icon>
    <path d="M2.5 2.5v11h11" />
    <path d="M3 13L13 3" strokeOpacity=".45" strokeDasharray="1.5 1.5" />
    <path d="M3.4 12.6V6.2C3.4 4 5 3.6 12.8 3.6" />
  </Icon>
);

/** Axes with a horizontal bias line between two dashed limits, and scattered points: the Bland-Altman plot. */
const BlandIcon = () => (
  <Icon>
    <path d="M2.5 2.5v11h11" />
    <path d="M3.5 8.4h9.5" />
    <path d="M3.5 4.6h9.5M3.5 12.2h9.5" strokeOpacity=".5" strokeDasharray="1.5 1.5" />
    <circle cx="5.4" cy="7" r=".8" />
    <circle cx="8" cy="9.4" r=".8" />
    <circle cx="10.6" cy="7.8" r=".8" />
  </Icon>
);

/** A column of points with one far above the others, circled: an outlier. */
const OutliersIcon = () => (
  <Icon>
    <circle cx="8" cy="13" r=".9" />
    <circle cx="8" cy="11" r=".9" />
    <circle cx="8" cy="9.4" r=".9" />
    <circle cx="8" cy="3.5" r=".9" />
    <circle cx="8" cy="3.5" r="2.3" strokeWidth="1" />
  </Icon>
);

/** Axes with a straight line through points: a linear regression. */
export const RegressionIcon = () => (
  <Icon>
    <path d="M2.5 2.5v11h11" />
    <path d="M4.5 11.5L12.5 4.5" />
    <circle cx="6" cy="9" r=".9" />
    <circle cx="8.5" cy="8.6" r=".9" />
    <circle cx="11" cy="5.6" r=".9" />
  </Icon>
);

/** Many rows with a plus: add a large block of rows. */
export const AddManyRowsIcon = () => (
  <Icon>
    <path d="M2.5 2.5h11M2.5 5.5h11M2.5 8.5h6" />
    <path d="M11.5 9.5v4M9.5 11.5h4" />
  </Icon>
);

/** The pages of the inspector rail. */
const GraphPageIcon = () => (
  <Icon>
    <rect x="2" y="2.5" width="12" height="11" rx="1.2" />
    <path d="M2 5.6h12M5.4 5.6v7.9" />
  </Icon>
);

/** The pages of a layout's inspector: the sheet, and the boxes on it. */
const SheetPageIcon = () => (
  <Icon>
    <path d="M3.6 1.8h6.6l2.4 2.4v10H3.6z" />
    <path d="M10.2 1.8v2.4h2.4" />
  </Icon>
);

const PanelsPageIcon = () => (
  <Icon>
    <rect x="2.2" y="2.2" width="5" height="5" rx=".8" />
    <rect x="8.8" y="2.2" width="5" height="5" rx=".8" />
    <rect x="2.2" y="8.8" width="11.6" height="5" rx=".8" />
  </Icon>
);

const PlotPageIcon = () => (
  <Icon>
    <path d="M2.2 2.4v11.2h11.6" />
    <path d="M5 11V8.4M8 11V5.2M11 11V7" />
  </Icon>
);

const AxesPageIcon = () => (
  <Icon>
    <path d="M3 2.4v10.6h10.6" />
    <path d="M3 5.2h1.6M3 8h1.6M6 13v-1.6M9 13v-1.6M12 13v-1.6" />
  </Icon>
);

const LegendPageIcon = () => (
  <Icon>
    <rect x="2.2" y="3" width="3" height="3" rx=".6" />
    <rect x="2.2" y="9.4" width="3" height="3" rx=".6" />
    <path d="M7.4 4.5h6.2M7.4 10.9h6.2" />
  </Icon>
);

const AnalysisPageIcon = () => (
  <Icon>
    <rect x="2.6" y="1.8" width="10.8" height="12.4" rx="1.2" />
    <path d="M5 4.6h6M5.2 7.6h1M8 7.6h1M10.8 7.6h.2M5.2 10.4h1M8 10.4h1M10.8 10.4h.2" />
  </Icon>
);

const NotesPageIcon = () => (
  <Icon>
    <path d="M2.6 3h10.8v7.2H8.4L5.4 13v-2.8H2.6z" />
    <path d="M5 5.6h6M5 7.6h3.6" />
  </Icon>
);

/** The cross of a close button: larger than the other icons and drawn with a heavier line, so that it is easy to see and to hit. */
export const CloseIcon = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
  </svg>
);

/** Four corners pointing outwards: fit to the window (100%). */
export const FitWindowIcon = () => (
  <Icon>
    <path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" />
  </Icon>
);

/** An arrow pointer: the tool that selects what is clicked. */
export const PointerIcon = () => (
  <Icon>
    <path d="M4 2.5l8 5.2-3.6.8 2 3.7-1.6.8-2-3.7L4 12z" />
  </Icon>
);

/** A capital T: the tool that places a text on the chart. */
export const TextToolIcon = () => (
  <Icon>
    <path d="M3 3.5h10M8 3.5V13M6 13h4" />
  </Icon>
);

/** Curved arrows, counterclockwise and clockwise: undo and redo. */
export const UndoIcon = () => (
  <Icon>
    <path d="M3 3v4h4" />
    <path d="M3.4 7A5.2 5.2 0 1 1 4.6 11.6" />
  </Icon>
);
export const RedoIcon = () => (
  <Icon>
    <path d="M13 3v4H9" />
    <path d="M12.6 7A5.2 5.2 0 1 0 11.4 11.6" />
  </Icon>
);

/** The icon of each page of a graph's inspector: on its rail and in the Format menu. */
export const GRAPH_PAGE_ICONS: Record<InspectorPage, () => ReactNode> = {
  graph: GraphPageIcon,
  plot: PlotPageIcon,
  axes: AxesPageIcon,
  legend: LegendPageIcon,
  analysis: AnalysisPageIcon,
  notes: NotesPageIcon,
  export: ExportIcon,
};

/** The icon of each page of a layout's inspector: on its rail and in the Format menu. */
export const LAYOUT_PAGE_ICONS: Record<'page' | 'panels' | 'graphs' | 'legend' | 'notes' | 'export', () => ReactNode> = {
  page: SheetPageIcon,
  panels: PanelsPageIcon,
  graphs: GraphPageIcon,
  legend: LegendPageIcon,
  notes: NotesPageIcon,
  export: ExportIcon,
};

/** A tick in a circle: the data checks (the assumptions of the tests, the outliers). */
const ChecksIcon = () => (
  <Icon>
    <circle cx="8" cy="8" r="5.8" />
    <path d="M5.2 8.2l2 2 3.6-4.2" />
  </Icon>
);

/** A straight line and a curve over the same axes: the regressions (line, curve, logistic, multiple). */
const RegressionsIcon = () => (
  <Icon>
    <path d="M2.5 2.5v11h11" />
    <path d="M3.8 11.4l8.4-4.6" strokeOpacity=".55" />
    <path d="M3.6 12.2C7 12.2 7.6 4.6 12.8 4.2" />
  </Icon>
);

/** A pie with two slices marked out: counts and proportions. */
const ProportionsIcon = () => (
  <Icon>
    <circle cx="8" cy="8" r="5.6" />
    <path d="M8 8V2.4M8 8l4.8 2.9" />
  </Icon>
);

/** The icon of each entry of the Analyze menu and of the New analysis window, by the ID of the entry (see model/project/analysis.ts). */
export const ANALYSIS_ICONS: Readonly<Record<string, () => ReactNode>> = {
  descriptive: DescriptiveIcon,
  checks: ChecksIcon,
  groups: TestGroupsIcon,
  correlation: CorrelationIcon,
  regressions: RegressionsIcon,
  proportions: ProportionsIcon,
  logrank: LogRankIcon,
  auc: AucIcon,
  roc: RocIcon,
  bland: BlandIcon,
};

/** The icon of each analysis that is chosen under a family (a submenu of the menu, a choice in the window), by its kind. */
export const KIND_ICONS: Readonly<Record<string, () => ReactNode>> = {
  assumptions: AssumptionsIcon,
  outliers: OutliersIcon,
  onesample: OneSampleIcon,
  twogroup: TwoGroupsIcon,
  multigroup: ManyGroupsIcon,
  twoway: TwoWayIcon,
  repeated: RepeatedIcon,
  regression: RegressionIcon,
  nonlinear: NonlinearIcon,
  logistic: LogisticIcon,
  multiple: MultipleIcon,
  contingency: ContingencyIcon,
  matched: MatchedIcon,
};
