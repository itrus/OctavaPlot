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
    description: 'Tests whether each column of a column table (or each category and series of a grouped table) is centred on a value you give: the t test (mean, with Cohen\'s d) or the Wilcoxon signed-rank test (pseudo-median), with confidence intervals and a Shapiro-Wilk test for information. Calculated by R; it runs again when the table or the options change.',
  },
  {
    kind: 'twogroup',
    label: 'Test of two groups',
    description: 'Compares the first two columns of a column table (or the first two series in each category of a grouped table, with a Holm adjustment over the categories if you choose): the t test (Welch\'s or Student\'s, with Cohen\'s d or Hedges\' g) or the Wilcoxon (Mann-Whitney) test, independent or paired, with confidence intervals, calculated by R (rstatix).',
  },
  {
    kind: 'multigroup',
    label: 'Test of three or more groups',
    description: "Compares every column of a column table (or the series in each category of a grouped table, one test per category): one-way ANOVA (classic or Welch's, with eta squared) or the Kruskal-Wallis test, then Tukey HSD, Games-Howell, pairwise t tests or Dunn's test for every pair of groups. Calculated by R (rstatix).",
  },
  {
    kind: 'correlation',
    label: 'Correlation',
    description: "Correlates the X column of an XY table with each Y series, or every column, or series, with every other (a matrix, for column, grouped and XY tables): Pearson's r (with r squared and a confidence interval), Spearman's rho (with an approximate interval) or Kendall's tau, with the p-value, one- or two-sided. Calculated by R (rstatix).",
  },
  {
    kind: 'matched',
    label: 'Matched binary outcomes',
    description: "Compares outcomes of the same subjects under two or more conditions, from a column table of 0 and 1 (each column a condition, each row a subject): McNemar's test (exact or chi-squared, with the discordant pairs and their odds ratio) for two conditions, Cochran's Q test for two or more. McNemar's test also reads a contingency table as a 2 × 2 table of pair counts. Calculated by R.",
  },
  {
    kind: 'contingency',
    label: 'Contingency table analysis',
    description: 'Analyses a contingency table (rows are outcomes, columns are groups of subjects): the response rate of each group, with a Clopper-Pearson, Wilson score or Agresti-Coull confidence interval. Calculated by R.',
  },
  {
    kind: 'twoway',
    label: 'Two-way ANOVA',
    description: 'Analyses a grouped table with replicates as two factors, the categories (rows) and the series: the effect of each factor and of their interaction (type II or III sums of squares, F tests, partial eta squared), Levene\'s test of the cells and the Shapiro-Wilk test of the residuals, and the comparisons after it (the series within each category or the categories within each series, Holm-adjusted; or Tukey\'s test of the main effects). Calculated by R.',
  },
  {
    kind: 'assumptions',
    label: 'Assumption checks',
    description: 'Checks the columns of a column table before a test: the Shapiro-Wilk test and the outliers (Tukey\'s fences) of each column, and the equality of the variances of the columns (Levene\'s, Bartlett\'s and the Fligner-Killeen tests); for two columns also the F test of the ratio of the variances and the Kolmogorov-Smirnov test of whether they have one distribution. Calculated by R.',
  },
  {
    kind: 'outliers',
    label: 'Outliers',
    description: 'Finds the outliers of each column of a column table: ROUT (a robust centre, then the farthest values tested with a false discovery rate Q; more than one can be found) or Grubbs\' test (the value farthest from the mean, once or repeated; assumes a normal distribution). Lists each outlier by row, and the mean and SD without them. Calculated by R.',
  },
  {
    kind: 'repeated',
    label: 'Repeated measures',
    description: 'Compares the same subjects under three or more conditions, from a column table (each column a condition, each row a subject): the one-way repeated-measures ANOVA, with Mauchly\'s test of sphericity and the Greenhouse-Geisser and Huynh-Feldt corrections, the mixed-effects model (which keeps subjects with missing values), or the Friedman test, with every pair of conditions tested (paired t or Wilcoxon tests, Holm adjustment). Calculated by R.',
  },
  {
    kind: 'logrank',
    label: 'Log-rank test',
    description: 'Compares the survival curves of the groups of a survival table (the time in the first column, 1 for an event and 0 for a censored subject in the column of its group): the log-rank test or the Peto-Peto test, the events and median survival of each group, the hazard ratio of two groups (Cox model) or every pair of groups with a Holm adjustment. Calculated by R (survival).',
  },
  {
    kind: 'nonlinear',
    label: 'Nonlinear regression',
    description: 'Fits a curve to each Y series of an XY table with nls in R: a dose-response curve (four parameters, or three with the Hill slope fixed) with EC50, span and any ECx, a hyperbola (one-site binding, Michaelis-Menten), or exponential decay or growth. Coefficients with their errors and intervals, R squared, and, for two or more series, the F test of whether each parameter (or the whole curve) is the same in all. Calculated by R.',
  },
  {
    kind: 'regression',
    label: 'Linear regression',
    description: 'Fits a straight line to each Y series of an XY table with lm in R: the intercept and slope with their errors, t tests and confidence intervals, R squared, and the analysis of variance table. A graph of the table can draw the line with its confidence or prediction band. Calculated by R.',
  },
  {
    kind: 'logistic',
    label: 'Logistic regression',
    description: "Fits the probability of an event (Y = 1 rather than 0) to X for each Y series of an XY table with glm in R: the coefficients with Wald tests and profile-likelihood intervals, the odds ratio of one unit of X, the X at 50% probability (and another you choose), the likelihood-ratio test and Tjur's R squared. Calculated by R.",
  },
  {
    kind: 'multiple',
    label: 'Multiple regression',
    description: 'Explains one column of a column table (or of an XY table) by several others with lm in R, on the rows where all have a value: each coefficient with its error, t test, confidence interval and variance inflation factor, R squared, adjusted R squared and the F test of the model. Calculated by R.',
  },
  {
    kind: 'auc',
    label: 'Area under the curve',
    description: 'Measures the area between each Y series of an XY table and a baseline by the trapezoidal rule, on the mean Y at each X: the net area and the areas above and below the baseline, with a standard error and confidence interval when every X has replicates, and the highest and lowest points. Calculated by R.',
  },
];

/** The kinds that the one entry "Tests of groups" stands for: one sample against a value, two groups, three or more groups. */
const GROUP_KINDS: readonly AnalysisKind[] = ['onesample', 'twogroup', 'multigroup'];

/** An entry of the Analyze menu and of the New analysis window: one analysis, or a choice among several kinds (asked in the window). */
export interface AnalysisEntry {
  /** The kind, for an entry of one kind; "groups" for the tests of groups. */
  id: string;
  label: string;
  description: string;
  kinds: readonly AnalysisKind[];
}

/** The entries in the order of the menu: the three tests of groups are one entry, the other analyses one each. */
export const ANALYSIS_ENTRIES: readonly AnalysisEntry[] = ANALYSIS_TYPES.flatMap((a, i): AnalysisEntry[] => {
  if (!GROUP_KINDS.includes(a.kind)) return [{ id: a.kind, label: a.label, description: a.description, kinds: [a.kind] }];
  // The first of the group kinds stands for all three.
  if (ANALYSIS_TYPES.findIndex((x) => GROUP_KINDS.includes(x.kind)) !== i) return [];
  return [{ id: 'groups', label: 'Tests of groups', description: 'One sample against a value, two groups, or three or more groups: the t test, the Wilcoxon and Mann-Whitney tests, one-way ANOVA and Kruskal-Wallis with post-tests, of a column table or a grouped table with values or replicates. You choose which one next. Calculated by R.', kinds: GROUP_KINDS }];
});

export const analysisTypeInfo = (kind: AnalysisKind): AnalysisTypeInfo => ANALYSIS_TYPES.find((a) => a.kind === kind) ?? ANALYSIS_TYPES[0];

/** Table types a column analysis applies to: those whose columns hold measured values. Counts and 1/0 flags are not. */
export const analysisApplies = (kind: TableKind): boolean => kind === 'column' || kind === 'xy' || kind === 'grouped';

/**
 * Whether an analysis of this kind can be made of a table of this type: a linear regression needs the X and Y of an XY table, a correlation an XY, column or grouped table, a
 * one-sample test or a test of two or more groups a column table (one sample in each column).
 */
export const analysisKindApplies = (analysis: AnalysisKind, table: TableKind): boolean =>
  analysis === 'regression' || analysis === 'nonlinear' || analysis === 'logistic' || analysis === 'auc' ? table === 'xy' : analysis === 'multiple' ? table === 'column' || table === 'xy' : analysis === 'logrank' ? table === 'survival' : analysis === 'repeated' || analysis === 'assumptions' || analysis === 'outliers' ? table === 'column' : analysis === 'twoway' ? table === 'grouped' : analysis === 'correlation' ? table === 'xy' || table === 'column' || table === 'grouped' : analysis === 'contingency' ? table === 'contingency' : analysis === 'matched' ? table === 'column' || table === 'contingency' : analysis === 'onesample' || analysis === 'twogroup' || analysis === 'multigroup' ? table === 'column' || table === 'grouped' : analysisApplies(table);

/** Whether an entry of the menu has an analysis that can be made of a table of this type. */
export const entryApplies = (entry: AnalysisEntry, table: TableKind): boolean => entry.kinds.some((k) => analysisKindApplies(k, table));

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
