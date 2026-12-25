import type { Sheet } from '../../project/resultSheet';
import { layoutOf, subLabels, xySeries } from '../../table/tableLayout';
import type { DataTable, Id } from '../../types';
import { scanColumn } from '../columns';
import { b, buildInterpretation, r, type Rich } from '../methods';
import { exact, n, PRECISION_DEFAULT } from '../report';
import { withSoftware, type Provenance } from '../rReply';
import type { IrlsFit, RoutResult } from './routReply';

/** What ROUT removed, as a table (a tab of the results), its notes and its sentence of the methods. */
type Labels = Record<Id, string>;
type Item = { id: Id; rout?: RoutResult };

/**
 * The tabs of the removed outliers and of the cleaned data, each laid out as the table of data: its rows, its X column and the columns of every series.
 * A position of R counts the points sent: column by column of a series, the rows with both an X and a Y (`positiveX`: and an X above 0, for a fit of log10 X).
 */
export function routTables(results: readonly Item[], table: DataTable, positiveX = false): Array<{ label: string; sheet: Sheet; note: string }> {
  const [xGroup] = table.groups;
  if (!xGroup) return [];
  const xs = scanColumn(xGroup).cells;
  const layout = layoutOf(table);
  const subs = subLabels(layout);
  const series = xySeries(table).map((s) => ({ ...s, cells: s.columns.map((c) => scanColumn(c).cells) }));
  // The cells of the outliers, as "column:row". With a size or an X error beside Y, the whole point of the row goes.
  const out = new Set<string>();
  for (const s of series) {
    const positions = new Set(results.find((g) => g.id === s.id)?.rout?.removed.map((p) => p.position));
    if (positions.size === 0) continue;
    const points: string[][] = [];
    for (const [k, column] of (layout.kind === 'replicates' ? s.columns : s.columns.slice(0, 1)).entries()) {
      s.cells[k].forEach((y, row) => {
        const x = xs[row] ?? null;
        if (x === null || y === null || (positiveX && !(x > 0))) return;
        points.push((layout.kind === 'replicates' ? [column] : s.columns).map((c) => `${c.id}:${row}`));
      });
    }
    for (const p of positions) for (const cell of points[p] ?? []) out.add(cell);
  }
  if (out.size === 0) return [];
  const rows = Math.max(xs.length, ...series.flatMap((s) => s.cells.map((c) => c.length)));
  const columns = [{ id: xGroup.id, label: xGroup.name }, ...series.flatMap((s) => s.columns.map((c, k) => ({ id: c.id, label: s.columns.length > 1 ? `${s.name}: ${subs[k]}` : s.name })))];
  const sheet = (corner: string, removed: boolean): Sheet => ({
    corner,
    columns,
    rows: Array.from({ length: rows }, (_, i) => {
      const x = xs[i] ?? null;
      const cells = [x === null ? '' : String(x), ...series.flatMap((s) => s.columns.map((c, k) => {
        const v = s.cells[k][i] ?? null;
        return v === null || out.has(`${c.id}:${i}`) !== removed ? '' : String(v);
      }))];
      return { key: table.rows[i].id, label: table.rows[i].title.trim() || String(i + 1), cells };
    }),
  });
  return [
    { label: 'Removed outliers', sheet: sheet('Removed by ROUT', true), note: 'These values were left out of the fit: every number, curve and check is that of the points kept. The table of data is not changed, and a graph of it still shows them.' },
    { label: 'Cleaned data', sheet: sheet('Kept by ROUT', false), note: 'The table of data without the removed outliers. Excluded values are blank.' },
  ];
}

/** The row of the results sheet, a cell for each of its columns: how many points ROUT removed from the series. Their values are in tabs of their own. */
export function routRows(columns: ReadonlyArray<RoutResult | undefined>) {
  const q = columns.find((c) => c !== undefined)?.q;
  if (q === undefined) return [];
  const count = columns.map((c) => (!c ? '' : String(c.unavailable !== undefined ? 0 : c.removed.length)));
  return [{ key: 'rout', label: `Outliers removed (ROUT, Q = ${q}%)`, cells: count, exact: count }];
}

/** What the sheet cannot say: why ROUT was not done, or that its robust fit had not settled. `asked`: Q was sent with the request (a server older than contract 95 ignores it). */
export function routNotes(results: readonly Item[], labels: Labels, asked: boolean): Array<{ id: string; label: string; text: string }> {
  if (!asked) return [];
  return results.flatMap((g) => {
    const label = labels[g.id] ?? g.id;
    const id = `rout-${g.id}`;
    if (!g.rout) return { id, label, text: 'ROUT was not done: the R server is older than this option. Every point is fitted.' };
    if (g.rout.unavailable !== undefined) return { id, label, text: `ROUT was not done: ${g.rout.unavailable}. Every point is fitted.` };
    return g.rout.converged === false ? { id, label, text: 'The robust fit of ROUT had not settled after 200 steps.' } : [];
  });
}

/** The sentence of the methods, or undefined when ROUT was done on no series. */
export function routMethods(results: readonly Item[]): Rich | undefined {
  const done = results.flatMap((g) => (g.rout && g.rout.unavailable === undefined ? [g.rout] : []));
  if (done.length === 0) return undefined;
  const removed = done.reduce((sum, g) => sum + g.removed.length, 0);
  return r`Before the fit, outliers were identified by ${b('ROUT')} (Q = ${done[0].q}%): the model was first fitted by iteratively reweighted least squares with Lorentzian weights, and the points farthest from that robust fit were tested with the false discovery rate Q. ${removed === 0 ? 'No point was an outlier.' : `${removed} ${removed === 1 ? 'point was' : 'points were'} removed, and the model was fitted to the others by least squares. The standard errors, intervals and P values do not allow for this selection.`}`;
}

type Value = { value: number; reason?: string };
interface IrlsItem {
  id: Id;
  n: number;
  coefficients: ReadonlyArray<{ name: string; estimate: Value }>;
  derived?: ReadonlyArray<{ name: string; value: Value }>;
  irls?: IrlsFit;
  unavailable?: string;
  warnings: readonly string[];
  output: string;
}

/**
 * The results of a robust fit (contract 95): the estimates of every series and the weight of each point. There are no standard errors, so no intervals, tests or
 * checks. A result with no `irls` and no reason is from a server that does not know the method and fitted by least squares: it is said, and not shown as robust.
 */
export function irlsContent(results: readonly IrlsItem[], labels: Labels, heading: string, rInput: string, provenance: Provenance, precision = PRECISION_DEFAULT, xName = 'X') {
  const name = (g: IrlsItem) => labels[g.id] ?? g.id;
  const old = results.some((g) => !g.irls && g.unavailable === undefined);
  const have = old ? [] : results;
  const names = [...new Set(have.flatMap((g) => g.coefficients.map((c) => c.name)))];
  const derived = [...new Set(have.flatMap((g) => (g.derived ?? []).map((d) => d.name)))];
  const row = (key: string, label: string, of: (g: IrlsItem) => Value | undefined) => ({ key, label, cells: results.map((g) => { const v = of(g); return v ? n(v, precision) : ''; }), exact: results.map((g) => { const v = of(g); return v ? exact(v) : ''; }) });
  const sheet: Sheet = {
    corner: `${heading}, robust fit (IRLS)`,
    columns: results.map((g) => ({ id: g.id, label: name(g) })),
    rows: [
      { key: 'n', label: 'Number of points', cells: results.map((g) => String(g.n)), exact: results.map((g) => String(g.n)) },
      ...names.map((c, i) => row(`c${i}`, c, (g) => g.coefficients.find((x) => x.name === c)?.estimate)),
      ...derived.map((d, i) => row(`d${i}`, d, (g) => g.derived?.find((x) => x.name === d)?.value)),
      row('rsdr', 'Robust SD of the residuals (RSDR)', (g) => g.irls?.rsdr),
      ...(have.some((g) => g.irls?.iterations !== undefined) ? [row('steps', 'Iterations', (g) => (g.irls?.iterations === undefined ? undefined : { value: g.irls.iterations }))] : []),
    ],
  };
  const tables = have.flatMap((g) => (g.irls ? [{
    label: results.length > 1 ? `Robust weights: ${name(g)}` : 'Robust weights',
    sheet: {
      corner: 'Final weight of each point',
      columns: [{ id: 'x', label: xName }, { id: 'y', label: 'Y' }, { id: 'f', label: 'Fitted' }, { id: 'r', label: 'Residual' }, { id: 'w', label: 'Weight' }],
      rows: g.irls.points.map((p) => ({ key: `p${p.position}`, label: `Point ${p.position + 1}`, cells: [p.x, p.y, p.fitted, p.residual, p.weight].map((v) => n(v, precision)), exact: [p.x, p.y, p.fitted, p.residual, p.weight].map(exact) })),
    },
    note: 'A weight of 1 means the point counts fully; the smaller the weight, the less the point pulls the fit.',
  }] : []));
  const items: Rich[] = results.map((g) => (g.unavailable !== undefined || old
    ? r`${b(name(g))}: no robust fit${g.unavailable === undefined ? '' : `, because ${g.unavailable}`}.`
    : r`${b(name(g))}: ${g.coefficients.map((c) => `${c.name} = ${n(c.estimate, precision)}`).join(', ')} (${g.n} points).`));
  const methods: Rich[] = [r`A ${b(heading.toLowerCase())} was fitted to each series by ${b('iteratively reweighted least squares')} with Lorentzian weights 1 / (1 + (residual / RSDR)²), RSDR being the 68.27th percentile of the absolute residuals times n / (n − K). Points far from the fit count less. A robust fit of this kind gives no standard errors, confidence intervals or P values, and no checks of the fit were made.`];
  return {
    sheet,
    interpretation: buildInterpretation({ heading: `${heading} (robust)`, items, after: [], tested: [], methods, software: provenance, usesRstatix: false, usesLmtest: false }),
    tables,
    rInput,
    rOutput: withSoftware(results.map((g) => `# ${name(g)}\n${g.output.trim()}`).join('\n\n'), provenance, rInput),
    banner: old ? 'The R server is older than the robust fitting method: nothing is shown. Choose Least squares in Options, or update the server.' : undefined,
    notes: results.flatMap((g) => [...(g.unavailable !== undefined ? [`No fit: ${g.unavailable}.`] : []), ...(old ? [] : g.warnings)].map((text) => ({ id: g.id, label: name(g), text }))),
  };
}
