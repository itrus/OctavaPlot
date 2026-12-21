import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { exact, fmt, n, pCell, PRECISION_DEFAULT, pText, sheetRows, type ResultNote } from '../report';
import type { OutliersInput } from './outliers';
import type { OutliersReply, OutliersResult } from './outliersReply';

/** The outliers of each column as R found them, as a sheet and as a report to read: the same formatting as the other analyses. */

type Labels = Record<Id, string>;

const outliersCorner = (reply: Pick<OutliersReply, 'options'>): string =>
  reply.options.method === 'rout' ? `ROUT (Q = ${fmt(reply.options.q ?? NaN)}%)` : `Grubbs' test (alpha = ${fmt(reply.options.alpha ?? NaN)}${reply.options.iterate ? ', repeated' : ''})`;

/**
 * The data split in two, each a table of its own tab: the values that are not outliers (the cleaned data) and the outliers alone, each in its column
 * and its row of the table (a row with no value of the kind is left out). Excluded values are in neither: they were not searched. A column R could
 * not search keeps all its values in the cleaned data.
 */
export function outliersDataSheets(reply: OutliersReply, labels: Labels, input: Pick<OutliersInput, 'columns'>, precision = PRECISION_DEFAULT): { cleaned: Sheet; outliers: Sheet } {
  const outlying = new Map(reply.results.map((g) => [g.id, new Set(g.unavailable === undefined ? g.outliers.map((o) => o.position) : [])]));
  // The rows of the table that hold a value, in the order of the table, and where each column has its value in them.
  const order = new Map<string, { label: string; at: number }>();
  const where = input.columns.map((c) => {
    const byRow = new Map<string, number>();
    c.values.forEach((_, k) => {
      const key = c.index?.[k] !== undefined ? `r${c.index[k]}` : `n${c.rows[k]}`;
      if (!order.has(key)) order.set(key, { label: c.rows[k] ?? `value ${k + 1}`, at: c.index?.[k] ?? order.size });
      byRow.set(key, k);
    });
    return byRow;
  });
  const rows = [...order.entries()].sort((a, b) => a[1].at - b[1].at);
  const columns = input.columns.map((c) => ({ id: c.id, label: labels[c.id] ?? c.label }));
  const sheet = (wantOutliers: boolean): Sheet => ({
    corner: 'Row',
    columns,
    rows: rows.flatMap(([key, { label }]) => {
      const at = input.columns.map((c, j) => {
        const k = where[j].get(key);
        return k !== undefined && (outlying.get(c.id)?.has(k) ?? false) === wantOutliers ? c.values[k] : undefined;
      });
      if (at.every((v) => v === undefined)) return [];
      return [{ key, label, cells: at.map((v) => (v === undefined ? '' : fmt(v, precision))), exact: at.map((v) => (v === undefined ? '' : String(v))) }];
    }),
  });
  return { cleaned: sheet(false), outliers: sheet(true) };
}

/** The sheet: a column for each column of the table with the number of its outliers, the mean and SD with and without them, and the numbers of the method. */
export function outliersSheet(reply: OutliersReply, labels: Labels, precision = PRECISION_DEFAULT): Sheet {
  const items = reply.results;
  const { row, gap } = sheetRows(items);
  const ok = (f: (g: OutliersResult) => string) => (g: OutliersResult) => (g.unavailable === undefined ? f(g) : '');
  const grubbs = reply.options.method === 'grubbs';
  const first = (g: OutliersResult) => g.steps?.[0];
  return {
    corner: outliersCorner(reply),
    columns: items.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })),
    rows: [
      row('n', 'Number of values', (g) => String(g.n)),
      row('count', 'Outliers found', ok((g) => String(g.outliers.length))),
      gap('g1'),
      row('mean', 'Mean, all values', (g) => n(g.describe.mean, precision), (g) => exact(g.describe.mean)),
      row('sd', 'SD, all values', (g) => n(g.describe.sd, precision), (g) => exact(g.describe.sd)),
      row('kn', 'Values without the outliers', ok((g) => String(g.kept?.n ?? ''))),
      row('kmean', 'Mean without the outliers', ok((g) => n(g.kept?.describe.mean, precision)), ok((g) => exact(g.kept?.describe.mean))),
      row('ksd', 'SD without the outliers', ok((g) => n(g.kept?.describe.sd, precision)), ok((g) => exact(g.kept?.describe.sd))),
      gap('g2'),
      ...(grubbs
        ? [
            row('gvalue', 'Farthest value from the mean', ok((g) => n(first(g)?.value, precision)), ok((g) => exact(first(g)?.value))),
            row('G', 'G = |value − mean| / SD', ok((g) => n(first(g)?.G, precision)), ok((g) => exact(first(g)?.G))),
            row('crit', 'Critical G', ok((g) => n(first(g)?.critical, precision)), ok((g) => exact(first(g)?.critical))),
            row('p', 'P value', ok((g) => (first(g) ? pCell(first(g)!.p.value) : '')), ok((g) => exact(first(g)?.p))),
            ...(reply.options.iterate ? [row('steps', 'Steps of the test', ok((g) => String(g.steps?.length ?? 0)))] : []),
          ]
        : [
            row('centre', 'Robust centre', ok((g) => n(g.robust?.centre, precision)), ok((g) => exact(g.robust?.centre))),
            row('rsdr', 'Robust SD of the residuals (RSDR)', ok((g) => n(g.robust?.rsdr, precision)), ok((g) => exact(g.robust?.rsdr))),
            row('tested', 'Farthest values tested', ok((g) => String(g.robust?.tested ?? ''))),
          ]),
    ],
  };
}

/** What R said besides its numbers, and what the browser left out, one line each. */
export function outliersNotes(reply: OutliersReply, labels: Labels, input: Pick<OutliersInput, 'notes'>): ResultNote[] {
  const out: ResultNote[] = input.notes.map((text) => ({ id: 'general', label: 'Table', text }));
  for (const g of reply.results) {
    const label = labels[g.id] ?? g.id;
    if (g.unavailable) out.push({ id: g.id, label, text: `Not searched: ${g.unavailable}.` });
    for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  }
  if (reply.results.some((g) => g.outliers.length > 0)) out.push({ id: 'general', label: 'Outliers', text: 'To leave an outlier out of the graphs and the other analyses, select its cell in the table and choose Exclude (Format menu): it stays in the table.' });
  return out;
}

/** The Interpretation: the number of outliers of each column (the values and their rows are in the Outliers tab), then the methods. */
export function outliersInterpretation(reply: OutliersReply, labels: Labels, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const grubbs = reply.options.method === 'grubbs';
  const items: Rich[] = reply.results.map((g): Rich => {
    const name = b(labels[g.id] ?? g.id);
    if (g.unavailable) return r`${name}: not searched, because ${g.unavailable}.`;
    const found = g.outliers.length;
    const without = g.kept && found > 0 ? `; without ${found === 1 ? 'it' : 'them'} the mean is ${F(g.kept.describe.mean.value)} (SD ${F(g.kept.describe.sd.value)}, n = ${g.kept.n}) instead of ${F(g.describe.mean.value)} (SD ${F(g.describe.sd.value)}, n = ${g.n})` : '';
    const steps = grubbs && g.steps && g.steps.length > 0 ? ` ${g.steps.map((s) => `G = ${F(s.G.value)} for ${F(s.value.value)} among ${s.n} values (critical ${F(s.critical.value)}, ${pText(s.p.value)})${s.outlier ? ': an outlier' : ''}`).join('; ')}.` : '';
    const robust = !grubbs && g.robust ? ` Robust centre ${F(g.robust.centre.value)}, RSDR ${F(g.robust.rsdr.value)}.` : '';
    return found === 0
      ? r`${name}: no outlier among ${g.n} values.${steps}${robust}`
      : r`${name}: ${found} ${found === 1 ? 'outlier' : 'outliers'} among ${g.n} values (the Outliers tab gives ${found === 1 ? 'it' : 'them'} with ${found === 1 ? 'its row' : 'their rows'})${without}.${steps}${robust}`;
  });
  const methods: Rich[] = grubbs
    ? [
        r`Each column was searched by ${b("Grubbs' test")} (Grubbs, 1969), two-sided, at ${b(`alpha = ${fmt(reply.options.alpha ?? NaN)}`)}: G is the distance of the value farthest from the mean in SDs, and its p-value is 2n times the upper tail of the t distribution on n − 2 degrees of freedom at t = √(n (n − 2) G² / ((n − 1)² − n G²)).${reply.options.iterate ? ' The test was repeated without each outlier found until none was found or 3 values remained.' : ' It finds one outlier at most.'} It assumes that the other values are from a normal distribution, and one outlier can hide another.`,
      ]
    : [
        r`Each column was searched by the ${b('ROUT method')} (Motulsky and Brown, 2006) with ${b(`Q = ${fmt(reply.options.q ?? NaN)}%`)}: the robust centre of the column was fitted from the median by iteratively reweighted least squares with Lorentzian weights 1 / (1 + (r / RSDR)²), where RSDR, the robust SD of the residuals, is their 68.27th percentile times n / (n − 1); then the 30% of the values farthest from it (at least one) were tested, each by its two-sided p-value on n − 1 degrees of freedom, with Benjamini and Hochberg's false discovery rate Q. This is the ROUT procedure of a curve with a constant for the curve; other programs may differ in details such as the start of the fit and how many values are tested.`,
      ];
  methods.push(['An outlier test says that a value is unlikely if the others describe the population; it does not say that the value is wrong. A value should be left out only with a reason, and said so.']);
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
