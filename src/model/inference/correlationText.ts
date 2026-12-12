import type { Sheet, SheetRow } from '../project/resultSheet';
import { ADJUST_INFO } from './pvalues/adjust';
import type { CorrelationMethod, Id, StarsConvention, TestSides } from '../types';
import { stars } from './display';
import { adjustmentMethods, b, buildInterpretation, r, type Interpretation, type Rich } from './methods';
import { ALPHA, blankRow, ciText, exact, fineDigits, fmt, n, pCell, PRECISION_DEFAULT, pct, pRows, pSentence, pUsed, sheetRows, span, spanExact } from './report';
import { CORRELATION_INFO, correlationHeading, type CorrelationSeries, type CorrelationVariable } from './correlation';

/** What the matrix sheet needs of a variable: its ID, the rows with a value, and whether they vary (not known: assumed to). */
type MatrixVariable = Pick<CorrelationVariable, 'id' | 'count'> & Partial<Pick<CorrelationVariable, 'varies'>>;
import type { CorrelationReply, SeriesResult } from './correlationReply';

/** The results of a correlation as R sent them, as a sheet and as a report to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;
/** What the browser left out of each series (by its ID), for the sheet. */
export type CorrelationLeft = Record<Id, Pick<CorrelationSeries, 'incomplete'>>;

const SIDE_WORDS = { two: 'two-sided', less: 'one-sided, less', greater: 'one-sided, greater' } as const;

/** The variables of a matrix in the order they first appear in the pairs. */
function orderOf(results: readonly SeriesResult[]): Id[] {
  const seen: Id[] = [];
  for (const g of results) for (const id of [g.a, g.b]) if (id !== undefined && !seen.includes(id)) seen.push(id);
  return seen;
}

/**
 * The results sheet of every variable against every other, as tables one under the other: the coefficient, the P value (and the
 * Holm-adjusted one), the symbols of the P value (asterisks or ns) in a table of their own, and the number of pairs of each two
 * variables. The matrix is symmetric and a variable with itself has no result to show, so each table has only the lower left triangle:
 * a row for each variable but the first, a column for each variable but the last, a cell where the column's variable comes before the row's.
 */
function matrixSheet(reply: CorrelationReply, labels: Labels, convention: StarsConvention, precision: number, variables: ReadonlyArray<MatrixVariable>): Sheet {
  const { method, sides } = reply.options;
  const adjust = reply.options.adjust;
  const holm = adjust !== 'none';
  const info = CORRELATION_INFO[method];
  const order = variables.length > 0 ? variables.map((v) => v.id) : orderOf(reply.results);
  const pair = new Map<string, SeriesResult>();
  for (const g of reply.results) {
    if (g.a === undefined || g.b === undefined) continue;
    pair.set(`${g.a}\n${g.b}`, g);
    pair.set(`${g.b}\n${g.a}`, g);
  }
  const name = (id: Id) => labels[id] ?? id;
  const shown = order.slice(0, -1);
  /** A table: a row for each variable but the first, a cell (the screen text and the exact one) for each variable before it. */
  const block = (key: string, title: string, cell: (g: SeriesResult) => [string, string]): SheetRow[] =>
    order.slice(1).map((i, k): SheetRow => {
      const cells = shown.map((j, c): [string, string] => {
        if (c > k) return ['', ''];
        const g = pair.get(`${i}\n${j}`);
        return g ? cell(g) : ['', ''];
      });
      return { key: `${key}:${i}`, label: `${title}: ${name(i)}`, cells: cells.map((c) => c[0]), exact: cells.map((c) => c[1]) };
    });
  const gap = (key: string) => blankRow(key, shown.length);
  /** The symbol of a P value: asterisks or ns by the convention; nothing when there is none. */
  const symbol = (p: number | undefined): [string, string] => (p === undefined ? ['', ''] : [stars(p, convention), stars(p, convention)]);
  const rows: SheetRow[] = [
    ...block('r', info.coefficient, (g) => [n(g.estimate?.value, precision), exact(g.estimate?.value)]),
    gap('g1'),
    ...(holm
      ? [
          ...block('p', 'P value', (g) => (g.p ? [pCell(g.p.raw.value), exact(g.p.raw)] : ['', ''])),
          gap('g2'),
          ...block('padj', `P value, ${ADJUST_INFO[adjust].short}-adjusted`, (g) => (g.p?.adjusted ? [pCell(g.p.adjusted.value), exact(g.p.adjusted)] : ['', ''])),
        ]
      : block('p', `P value (${SIDE_WORDS[sides]})`, (g) => (g.p ? [pCell(g.p.raw.value), exact(g.p.raw)] : ['', '']))),
    // The symbols are a table of their own, of the P values the verdicts use (the adjusted ones with Holm's adjustment).
    ...(convention === 'none' ? [] : [gap('g3'), ...block('s', holm ? 'P value summary (adjusted)' : 'P value summary', (g) => symbol(holm ? g.p?.adjusted?.value : g.p?.raw.value))]),
    gap('g4'),
    ...block('n', 'Number of pairs', (g) => [String(g.n), String(g.n)]),
  ];
  return { corner: `${correlationHeading(method)} matrix`, columns: shown.map((id) => ({ id, label: name(id) })), rows };
}

/**
 * The results sheet: X against each Y, one column for each Y series and one row for each number; or every variable against every
 * other, the matrices of the coefficient, the P value and the number of pairs (`variables`: the variables as the browser sent them).
 */
export function correlationSheet(
  reply: CorrelationReply,
  labels: Labels,
  left: CorrelationLeft = {},
  convention: StarsConvention = 'four',
  precision = PRECISION_DEFAULT,
  variables: ReadonlyArray<MatrixVariable> = [],
): Sheet {
  if (reply.options.design === 'matrix') return matrixSheet(reply, labels, convention, precision, variables);
  const { method, level, sides } = reply.options;
  const gs = reply.results;
  const info = CORRELATION_INFO[method];
  const { row, gap } = sheetRows(gs);
  const rows: SheetRow[] = [
    row('n', 'Number of pairs', (g) => String(g.n)),
    row('left', 'Cells left out: X or Y empty or excluded', (g) => String(left[g.id]?.incomplete ?? 0)),
    gap('g1'),
    row('r', info.coefficient, (g) => n(g.estimate?.value, precision), (g) => exact(g.estimate?.value)),
    ...(method === 'kendall' ? [] : [row('ci', `${pct(level)} CI of ${info.symbol}${method === 'spearman' ? ' (approximate)' : ''}`, (g) => span(g.estimate?.interval, precision), (g) => spanExact(g.estimate?.interval))]),
    ...(method === 'pearson' ? [row('r2', 'r squared', (g) => n(g.effect?.value, precision), (g) => exact(g.effect?.value))] : []),
    gap('g2'),
    row('stat', gs.find((g) => g.statistic)?.statistic?.name ?? 'Statistic', (g) => n(g.statistic?.value, precision), (g) => exact(g.statistic?.value)),
    ...(method === 'pearson' ? [row('df', 'df', (g) => n(g.statistic?.df[0], precision), (g) => exact(g.statistic?.df[0]))] : []),
    ...pRows(row, { sides, adjust: reply.options.adjust, convention, calculation: true }),
  ];
  return { corner: correlationHeading(method), columns: gs.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })), rows };
}

/**
 * What R said about a series or a pair besides its numbers: why there is no result (for a pair of a matrix that has no variation,
 * which of its variables is the same in every row used) and R's warnings.
 */
export function correlationNotes(g: SeriesResult, labels: Labels = {}): string[] {
  const name = (id: string | undefined) => (id === undefined ? '' : labels[id] ?? id);
  const constant = g.unavailableCode === 'constant_x' ? name(g.a) : g.unavailableCode === 'constant_y' ? name(g.b) : '';
  const why = g.a !== undefined && g.b !== undefined && constant !== '' ? `${constant} has the same value in every row used` : g.unavailable;
  return [...(why ? [`No test: ${why}.`] : []), ...g.warnings.map((w) => `R: ${w}.`)];
}

/** The note under the sheet: how the interval of Spearman's rho was calculated, that Kendall's tau has none, and, for a matrix, which rows each pair uses. */
export function correlationFootnote(method: CorrelationMethod, design: 'xy' | 'matrix' = 'xy'): string | undefined {
  const parts = [
    method === 'spearman' ? 'The interval of rho is an approximation (Fisher z with the Bonett-Wright standard error), not an exact interval.' : method === 'kendall' ? "There is no confidence interval of Kendall's tau." : '',
    design === 'matrix' ? 'Each pair uses the rows where both values are present; the last table has the number of pairs. Each table shows the lower left triangle only: the matrix is symmetric and a variable with itself has no result.' : '',
  ].filter((p) => p !== '');
  return parts.length === 0 ? undefined : parts.join(' ');
}

/**
 * What to say of the pairs of a matrix that could not be tested, by why: fewer than 3 rows with both values; a variable that is the
 * same in every row used (named, with how many pairs it spoils); another reason. Empty when every pair was tested.
 */
function untestedWords(untested: readonly SeriesResult[], name: (id: string) => string): string {
  const plural = (k: number) => (k === 1 ? 'pair' : 'pairs');
  const code = (g: SeriesResult) => g.unavailableCode ?? (g.n < 3 ? 'too_few_pairs' : 'error');
  const few = untested.filter((g) => code(g) === 'too_few_pairs').length;
  const flat = untested.filter((g) => code(g) === 'constant_x' || code(g) === 'constant_y');
  const flatNames = [...new Set(flat.map((g) => name((code(g) === 'constant_x' ? g.a : g.b) ?? '')))];
  const other = untested.length - few - flat.length;
  const list = flatNames.length <= 1 ? flatNames.join('') : `${flatNames.slice(0, -1).join(', ')} and ${flatNames[flatNames.length - 1]}`;
  const parts = [
    ...(few > 0 ? [`${few} ${plural(few)} had fewer than 3 rows with both values.`] : []),
    ...(flat.length > 0 ? [`${list} had the same value in every row used, so ${flat.length} ${plural(flat.length)} with ${flatNames.length === 1 ? 'it' : 'them'} could not be tested.`] : []),
    ...(other > 0 ? [`${other} ${plural(other)} could not be tested.`] : []),
  ];
  return parts.length === 0 ? '' : ` ${parts.join(' ')}`;
}

const sidesWords = (sides: TestSides) => (sides === 'two' ? 'two-sided' : `one-sided (alternative: a ${sides === 'greater' ? 'positive' : 'negative'} correlation)`);

/** The words for what the test found, by the sides and the sign of the coefficient (the adjusted p-value decides when there is one). */
function relationWords(sides: TestSides, significant: boolean, coefficient: number): string {
  if (sides === 'two') return significant ? `a statistically significant ${coefficient < 0 ? 'negative' : 'positive'} correlation` : 'no statistically significant correlation';
  const kind = sides === 'greater' ? 'positive' : 'negative';
  return significant ? `a statistically significant ${kind} correlation` : `no statistically significant ${kind} correlation`;
}

/**
 * The Interpretation of a correlation, in the style of a report ("Dose vs. Response (n = 10 pairs): a statistically significant
 * positive correlation (r = 0.981, 95% CI [0.917, 0.996], t(8) = 14.16, p < .001, r² = 0.962)"), with the names in bold: for X
 * against each Y, a bullet for each series; for every variable against every other, how many pairs were significant and a bullet
 * for each of those. Then the methods (the test and its options in bold, how the p-values and the interval were calculated, the
 * pooled or averaged replicates, the adjustment, the software) and the references.
 */
export function correlationInterpretation(reply: CorrelationReply, labels: Labels, xLabel: string, pooled: boolean, precision = PRECISION_DEFAULT, averaged = false): Interpretation {
  const { method, level, sides } = reply.options;
  const matrix = reply.options.design === 'matrix';
  const gs = reply.results;
  const F = (v: number) => fmt(v, precision);
  const fine = (v: number) => fmt(v, fineDigits(precision));
  const info = CORRELATION_INFO[method];
  const name = (id: string) => labels[id] ?? id;
  const tested = gs.filter((g) => !g.unavailable && g.p);

  /** The finding of one series or pair, after its heading. */
  const finding = (g: SeriesResult, head: Rich): Rich => {
    if (g.unavailable || !g.p || !g.statistic || !g.estimate) return [...head, `: no test, because ${g.unavailable ?? 'R gave no result'}.`];
    const e = g.estimate;
    const significant = pUsed(g) <= ALPHA;
    const df = g.statistic.df[0] ? `(${F(g.statistic.df[0].value)})` : '';
    const hasInterval = method !== 'kendall' && Number.isFinite(e.interval[0].value) && Number.isFinite(e.interval[1].value);
    const parts = [
      `${info.symbol} = ${fine(e.value.value)}`,
      ...(hasInterval ? [ciText(level, e.interval, precision)] : []),
      `${g.statistic.name}${df} = ${F(g.statistic.value.value)}`,
      pSentence(g.p, method !== 'pearson', reply.options.adjust),
      ...(g.effect && Number.isFinite(g.effect.value.value) ? [`r² = ${fine(g.effect.value.value)}`] : []),
    ];
    return [...head, `: ${relationWords(sides, significant, e.value.value)} (${parts.join(', ')}).`];
  };

  const variables = matrix ? orderOf(gs).length : 0;
  let items: Rich[];
  if (matrix) {
    const significant = tested.filter((g) => pUsed(g) <= ALPHA);
    const missing = untestedWords(gs.filter((g) => g.unavailable || !g.p), name);
    const summary =
      significant.length === 0
        ? `No pair of the ${variables} variables was statistically significantly correlated (${tested.length} pair${tested.length === 1 ? '' : 's'} tested).${missing}`
        : `Of the ${tested.length} pair${tested.length === 1 ? '' : 's'} of the ${variables} variables tested, ${significant.length} ${significant.length === 1 ? 'was' : 'were'} statistically significantly correlated (listed below).${missing}`;
    items = [[summary], ...significant.map((g) => finding(g, r`${b(name(g.a ?? ''))} vs. ${b(name(g.b ?? ''))} (n = ${g.n} pairs)`))];
  } else {
    items = gs.map((g) => finding(g, r`${b(xLabel)} vs. ${b(name(g.id))} (n = ${g.n} pairs)`));
  }

  const k = gs.length;
  const methods: Rich[] = [];
  const common = (what: string) =>
    matrix
      ? r`The association between each pair of the ${variables} variables was tested by ${b(what)}, ${b(sidesWords(sides))}`
      : r`The association between ${b(xLabel)} and ${k === 1 ? 'the' : `each of the ${k}`} Y series was tested by ${b(what)}, ${b(sidesWords(sides))}`;
  if (method === 'pearson') {
    methods.push([...common("Pearson's correlation"), ' with ', { bold: `${pct(level)} confidence intervals` }, " from Fisher's z transformation. The test assumes that the pairs are sampled from a bivariate normal distribution; r squared is the square of r."]);
  } else if (method === 'spearman') {
    methods.push([...common("Spearman's rank correlation"), '. The p-values are exact without ties up to 9 pairs, use an Edgeworth series approximation from 10 to 1289 pairs, and a t approximation with ties. The ', { bold: `${pct(level)} confidence interval` }, " of rho is an approximation (Fisher's z with the Bonett-Wright standard error), not an exact interval."]);
  } else {
    methods.push([...common("Kendall's rank correlation (tau-b)"), '. The p-values are exact below 50 pairs without ties and use the normal approximation otherwise. There is no confidence interval.']);
  }
  if (pooled) methods.push(['The replicates of a series were pooled: each replicate is a separate point, paired with the X value of its row, so the points are not all independent.']);
  if (averaged) methods.push(['The replicates of a series were averaged for each row, so that a series has one value in each row and each pair is a row.']);
  methods.push([matrix ? 'Each pair used the rows where both values were present.' : 'A row with the X or the Y value empty or excluded was left out of the pairs.']);
  methods.push(...adjustmentMethods(reply.options.adjust, tested.length, matrix ? 'comparison' : 'series'));
  return buildInterpretation({ heading: `${correlationHeading(method)}${matrix ? ' matrix' : ''}`, items, tested: [], methods, software: reply.provenance, usesRstatix: true });
}
