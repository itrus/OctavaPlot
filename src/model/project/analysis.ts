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
    description: 'Explains one column of a column table (or of an XY table) by several others with lm in R, on the rows where all have a value: each coefficient with its error, t test, confidence interval and variance inflation factor, R squared, adjusted R squared and the F test of the model; or, when the variable explained is 0 or 1, a logistic regression with glm: the adjusted odds ratios with profile-likelihood intervals and a likelihood-ratio test of each predictor. Calculated by R.',
  },
  {
    kind: 'roc',
    label: 'ROC curve',
    description: 'How well a score separates two outcomes, from an XY table (X the score, each Y series 0 for no event and 1 for an event) with R: the ROC curve, the area under it (AUC, equal to the Mann-Whitney statistic) with DeLong\'s standard error, confidence interval and test against 0.5, the best cutoff by Youden\'s index, and the sensitivity, specificity, predictive values and accuracy at a cutoff with exact (Clopper-Pearson) intervals. Calculated by R.',
  },
  {
    kind: 'bland',
    label: 'Bland-Altman agreement',
    description: 'How well two methods agree, from an XY table (X the first method, each Y series a second method measuring the same samples) with R: the bias (mean difference) with its confidence interval and t test, the 95% limits of agreement with their intervals, the proportional bias (the difference against the mean), a test of normality of the differences and the Bland-Altman plot; on the ratio scale for errors that grow with the size. Options can add the Deming and Passing-Bablok regressions of B on A (slope and intercept with intervals, and a comparison plot). Calculated by R.',
  },
  {
    kind: 'auc',
    label: 'Area under the curve',
    description: 'Measures the area between each Y series of an XY table and a baseline by the trapezoidal rule, on the mean Y at each X: the net area and the areas above and below the baseline, with a standard error and confidence interval when every X has replicates, and the highest and lowest points. Calculated by R.',
  },
];

export const isAnalysisKind = (v: unknown): v is AnalysisKind => ANALYSIS_TYPES.some((a) => a.kind === v);

export const analysisTypeInfo = (kind: AnalysisKind): AnalysisTypeInfo => ANALYSIS_TYPES.find((a) => a.kind === kind) ?? ANALYSIS_TYPES[0];

/** An entry of the Analyze menu and of the New analysis window: one analysis, or a family of several (a submenu in the menu, a choice under it in the window). */
export interface AnalysisEntry {
  /** The kind, for an entry of one kind; the name of the family (not a kind) for a family. */
  id: string;
  label: string;
  description: string;
  /** What the window asks under a family ("Which test?"). */
  ask: string;
  kinds: readonly AnalysisKind[];
}

/** The families: analyses that belong together, so that the menu does not list them all at once. Each is one entry; an analysis in none stands alone. */
const FAMILIES: readonly AnalysisEntry[] = [
  {
    id: 'checks',
    label: 'Data checks',
    ask: 'Which check?',
    description: 'The assumptions of the tests (normality, equal variances) and the outliers of each column. You choose which next. Calculated by R.',
    kinds: ['assumptions', 'outliers'],
  },
  {
    id: 'groups',
    label: 'Tests of groups',
    ask: 'Which test?',
    description: 'One sample against a value, two groups, three or more groups, two factors, or repeated measures: t tests, Wilcoxon, ANOVA, Kruskal-Wallis and Friedman, with post-tests. You choose which next. Calculated by R.',
    kinds: ['onesample', 'twogroup', 'multigroup', 'twoway', 'repeated'],
  },
  {
    id: 'regressions',
    label: 'Regression',
    ask: 'Which regression?',
    description: 'A line, a curve, the probability of an event, or one column explained by several others. You choose which next. Calculated by R.',
    kinds: ['regression', 'nonlinear', 'logistic', 'multiple'],
  },
  {
    id: 'proportions',
    label: 'Counts and proportions',
    ask: 'Which analysis?',
    description: 'The response rate and comparison of the groups of a contingency table, or the same subjects under two or more conditions. You choose which next. Calculated by R.',
    kinds: ['contingency', 'matched'],
  },
];

/**
 * The entries in the order of the menu (eight instead of eighteen): the analyses that belong together are one entry each, a family, whose members
 * come under it; the others stand alone. Every analysis is reachable through exactly one entry.
 */
export const ANALYSIS_ENTRIES: readonly AnalysisEntry[] = (() => {
  const single = (kind: AnalysisKind): AnalysisEntry => {
    const info = analysisTypeInfo(kind);
    return { id: kind, label: info.label, description: info.description, ask: '', kinds: [kind] };
  };
  const family = (id: string): AnalysisEntry => {
    const found = FAMILIES.find((f) => f.id === id);
    if (!found) throw new Error(`No family of analyses named ${id}`);
    return found;
  };
  return [single('descriptive'), family('checks'), family('groups'), single('correlation'), family('regressions'), family('proportions'), single('logrank'), single('roc'), single('bland'), single('auc')];
})();

/** The entry that an analysis is reached through: its own, or its family's. */
export const entryOfKind = (kind: AnalysisKind): AnalysisEntry => ANALYSIS_ENTRIES.find((e) => e.kinds.includes(kind)) ?? ANALYSIS_ENTRIES[0];


/** Table types a column analysis applies to: those whose columns hold measured values. Counts and 1/0 flags are not. */
export const analysisApplies = (kind: TableKind): boolean => kind === 'column' || kind === 'xy' || kind === 'grouped';

/**
 * Whether an analysis of this kind can be made of a table of this type: a linear regression needs the X and Y of an XY table, a correlation an XY, column or grouped table, a
 * one-sample test or a test of two or more groups a column table (one sample in each column).
 */
export const analysisKindApplies = (analysis: AnalysisKind, table: TableKind): boolean =>
  analysis === 'regression' || analysis === 'nonlinear' || analysis === 'logistic' || analysis === 'auc' || analysis === 'roc' || analysis === 'bland' ? table === 'xy' : analysis === 'multiple' ? table === 'column' || table === 'xy' : analysis === 'logrank' ? table === 'survival' : analysis === 'repeated' || analysis === 'assumptions' || analysis === 'outliers' ? table === 'column' : analysis === 'twoway' ? table === 'grouped' : analysis === 'correlation' ? table === 'xy' || table === 'column' || table === 'grouped' : analysis === 'contingency' ? table === 'contingency' : analysis === 'matched' ? table === 'column' || table === 'contingency' : analysis === 'onesample' || analysis === 'twogroup' || analysis === 'multigroup' ? table === 'column' || table === 'grouped' : analysisApplies(table);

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
