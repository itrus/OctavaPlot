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

/** Axes with a curve: fit a curve. */
export const FitCurveIcon = () => (
  <Icon>
    <path d="M2.5 2.5v11h11" />
    <path d="M4.5 11c2-.2 3-2 4-4s2-3 3.5-3.2" />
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
