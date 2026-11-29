import { withoutExcluded } from '../table/exclusion';
import { layoutOf, subLabels, tableSeriesWidth, xySeries } from '../table/tableLayout';
import { leadingColumns } from '../graph/chartTypes';
import type { Analysis, AnalysisKind, DataTable, Id, Project, TableKind } from '../types';

interface AnalysisTypeInfo {
  kind: AnalysisKind;
  label: string;
  description: string;
}

/** The analyses that can be added; each belongs to the Results section of the project. */
export const ANALYSIS_TYPES: readonly AnalysisTypeInfo[] = [
  {
    kind: 'descriptive',
    label: 'Descriptive statistics',
    description: 'Number of values, quartiles, median, range, mean, SD, SEM, coefficient of variation, geometric mean and SD factor, skewness, kurtosis, sum and confidence intervals, for each column of the table. Calculated by R.',
  },
  {
    kind: 'onesample',
    label: 'One-sample test',
    description: 'Tests whether each column of a column table is centred on a value you give: the t test (mean, with Cohen\'s d) or the Wilcoxon signed-rank test (pseudo-median), with confidence intervals and a Shapiro-Wilk test for information. Calculated by R; it runs again when the table or the options change.',
  },
  {
    kind: 'twogroup',
    label: 'Test of two groups',
    description: 'Compares the first two columns of a column table: the t test (Welch\'s or Student\'s, with Cohen\'s d or Hedges\' g) or the Wilcoxon (Mann-Whitney) test, independent or paired, with confidence intervals, calculated by R (rstatix).',
  },
  {
    kind: 'multigroup',
    label: 'Test of three or more groups',
    description: "Compares every column of a column table: one-way ANOVA (classic or Welch's, with eta squared) or the Kruskal-Wallis test, then Tukey HSD, Games-Howell, pairwise t tests or Dunn's test for every pair of groups. Calculated by R (rstatix).",
  },
  {
    kind: 'correlation',
    label: 'Correlation',
    description: "Correlates the X column of an XY table with each Y series, or every column, or series, with every other (a matrix, for column, grouped and XY tables): Pearson's r (with r squared and a confidence interval), Spearman's rho (with an approximate interval) or Kendall's tau, with the p-value, one- or two-sided. Calculated by R (rstatix).",
  },
  {
    kind: 'survival',
    label: 'Survival summary',
    description: 'For each group of a survival table: the number of subjects, events and censored, and the median survival time from the Kaplan-Meier estimate (or "Not reached").',
  },
  {
    kind: 'curvefit',
    label: 'Curve fit',
    description: 'Fits a line, a polynomial, an exponential, a peak or a dose-response (logistic) curve to each Y series of an XY table, with the parameters, their errors and confidence intervals, and the goodness of fit. A graph of the table can draw the curve and its band.',
  },
];

export const analysisTypeInfo = (kind: AnalysisKind): AnalysisTypeInfo => ANALYSIS_TYPES.find((a) => a.kind === kind) ?? ANALYSIS_TYPES[0];

/** Table types a column analysis applies to: those whose columns hold measured values. Counts and 1/0 flags are not. */
export const analysisApplies = (kind: TableKind): boolean => kind === 'column' || kind === 'xy' || kind === 'grouped';

/**
 * Whether an analysis of this kind can be made of a table of this type: a curve fit needs the X and Y of an XY table, a correlation an XY, column or grouped table, a
 * survival summary a survival table, a one-sample test or a test of two or more groups a column table (one sample in each column).
 */
export const analysisKindApplies = (analysis: AnalysisKind, table: TableKind): boolean =>
  analysis === 'curvefit' ? table === 'xy' : analysis === 'correlation' ? table === 'xy' || table === 'column' || table === 'grouped' : analysis === 'survival' ? table === 'survival' : analysis === 'onesample' || analysis === 'twogroup' || analysis === 'multigroup' ? table === 'column' : analysisApplies(table);

export const analysesOf = (p: Pick<Project, 'analyses'>): Analysis[] => p.analyses ?? [];

/** One column of a table as analysed: its label and its values (null = empty cell). */
interface AnalysisColumn {
  id: Id;
  label: string;
  values: Array<number | null>;
}

/**
 * The columns a column analysis covers: every data column of a column table; the X column and every Y column of an XY
 * table; every column of a grouped table. With sub-columns each is analysed on its own and labelled with its series.
 */
export function analysisColumns(source: DataTable): AnalysisColumn[] {
  const table = withoutExcluded(source);
  if (!analysisApplies(table.kind)) return [];
  const col = (g: DataTable['groups'][number], label: string): AnalysisColumn => ({ id: g.id, label, values: g.observations.map((o) => o.value) });
  if (table.kind === 'column') return table.groups.map((g) => col(g, g.name));
  const out: AnalysisColumn[] = table.groups.slice(0, leadingColumns(table.kind)).map((g) => col(g, g.name));
  const width = tableSeriesWidth(table);
  const subs = subLabels(layoutOf(table));
  for (const s of xySeries(table)) {
    s.columns.forEach((g, k) => out.push(col(g, width > 1 ? `${s.name} ${subs[k] ?? g.name}` : s.name)));
  }
  return out;
}
