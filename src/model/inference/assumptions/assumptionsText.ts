import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import type { AssumptionsInput } from './assumptions';
import type { AssumptionsColumnResult, AssumptionsReply, AssumptionsResult } from './assumptionsReply';
import type { ComparisonTestResult, Part } from '../contingency/contingencyReply';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, PRECISION_DEFAULT, pct, pText, sheetRows, span, spanExact, type ResultNote } from '../report';

/** The results of the assumption checks as R sent them, as a sheet and as a report to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;
type Col = { id: string; label: string; column: AssumptionsColumnResult | undefined };

const list = (values: readonly number[], precision: number): string => (values.length === 0 ? '' : values.map((v) => fmt(v, precision)).join(', '));

export function assumptionsSheet(reply: AssumptionsReply, labels: Labels, precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  if (!g) return { corner: 'Assumption checks', columns: [], rows: [] };
  const cols: Col[] = [...g.columns.map((c) => ({ id: c.id, label: labels[c.id] ?? c.id, column: c })), { id: g.id, label: 'Comparison', column: undefined }];
  const { row, gap } = sheetRows(cols);
  const by = (f: (c: AssumptionsColumnResult) => string) => (c: Col) => (c.column ? f(c.column) : '');
  const only = (f: () => string) => (c: Col) => (c.column ? '' : f());
  const sw = (c: AssumptionsColumnResult) => (c.normality.unavailable === undefined ? c.normality : undefined);
  const v = g.variances.unavailable === undefined ? g.variances : undefined;
  const test = (t: Part<ComparisonTestResult> | undefined): ComparisonTestResult | undefined => (t && t.unavailable === undefined ? t : undefined);
  const lev = test(v?.levene);
  const bar = test(v?.bartlett);
  const fli = test(v?.fligner);
  const ks = g.distribution && g.distribution.unavailable === undefined ? g.distribution : undefined;
  const ratio = g.varianceRatio && g.varianceRatio.unavailable === undefined ? g.varianceRatio : undefined;
  const dfText = (t: { statistic?: { df: Array<{ value: number }> } } | undefined) => (t?.statistic ? t.statistic.df.map((x) => fmt(x.value, precision)).join(', ') : '');
  return {
    corner: 'Assumption checks',
    columns: cols.map((c) => ({ id: c.id, label: c.label })),
    rows: [
      row('n', 'Number of values', by((c) => String(c.n))),
      gap('g1'),
      row('w', 'Shapiro-Wilk W', by((c) => n(sw(c)?.W, precision)), by((c) => exact(sw(c)?.W))),
      row('wp', 'Shapiro-Wilk P value', by((c) => (sw(c)?.p ? pCell(sw(c)?.p?.value ?? NaN) : '')), by((c) => exact(sw(c)?.p))),
      gap('g2'),
      row('lower', 'Lower fence (Q1 − 1.5 IQR)', by((c) => n(c.outliers.lower, precision)), by((c) => exact(c.outliers.lower))),
      row('upper', 'Upper fence (Q3 + 1.5 IQR)', by((c) => n(c.outliers.upper, precision)), by((c) => exact(c.outliers.upper))),
      row('out', 'Outliers', by((c) => String(c.outliers.count))),
      row('ext', 'Extreme outliers (beyond 3 IQR)', by((c) => String(c.outliers.extreme))),
      row('outv', 'Outlying values', by((c) => list(c.outliers.values, precision))),
      ...(v
        ? [
            gap('g3'),
            row('levene', lev?.name ?? 'Levene\'s test', only(() => (lev?.statistic ? `${lev.statistic.name} = ${n(lev.statistic.value, precision)}` : ''))),
            row('levenedf', 'Levene df', only(() => dfText(lev))),
            row('levenep', 'Levene P value', only(() => (lev?.p ? pCell(lev.p.value) : '')), only(() => exact(lev?.p))),
            row('bartlettp', "Bartlett's test, P value", only(() => (bar?.p ? pCell(bar.p.value) : '')), only(() => exact(bar?.p))),
            row('flignerp', 'Fligner-Killeen test, P value', only(() => (fli?.p ? pCell(fli.p.value) : '')), only(() => exact(fli?.p))),
          ]
        : []),
      ...(ratio
        ? [
            row('ratio', 'Variance ratio (first over second)', only(() => n(ratio.ratio, precision)), only(() => exact(ratio.ratio))),
            row('ratioci', `${pct(ratio.level)} CI of the ratio`, only(() => span(ratio.interval, precision)), only(() => spanExact(ratio.interval))),
            row('ratiop', 'F test, P value', only(() => pCell(ratio.p.value)), only(() => exact(ratio.p))),
          ]
        : []),
      ...(ks ? [gap('g4'), row('ks', 'Kolmogorov-Smirnov D', only(() => n(ks.statistic?.value, precision)), only(() => exact(ks.statistic?.value))), row('ksp', 'Kolmogorov-Smirnov P value', only(() => pCell(ks.p.value)), only(() => exact(ks.p)))] : []),
    ],
  };
}

/** What R said besides its numbers, and what the browser left out, one line each. */
export function assumptionsNotes(g: AssumptionsResult | undefined, input: Pick<AssumptionsInput, 'notes'>, labels: Labels = {}): ResultNote[] {
  const out: ResultNote[] = input.notes.map((text) => ({ id: 'general', label: 'Table', text }));
  if (!g) return out;
  for (const c of g.columns) if (c.normality.unavailable) out.push({ id: c.id, label: labels[c.id] ?? c.id, text: `No Shapiro-Wilk test: ${c.normality.unavailable}.` });
  const vr = g.variances;
  if (vr.unavailable !== undefined) out.push({ id: g.id, label: 'Variances', text: `No comparison of variances: ${vr.unavailable}.` });
  else
    for (const [name, t] of [['Levene', vr.levene], ['Bartlett', vr.bartlett], ['Fligner-Killeen', vr.fligner]] as const) if (t.unavailable !== undefined) out.push({ id: g.id, label: name, text: `No test: ${t.unavailable}.` });
  if (g.varianceRatio?.unavailable) out.push({ id: g.id, label: 'F test', text: `No F test: ${g.varianceRatio.unavailable}.` });
  if (g.distribution?.unavailable) out.push({ id: g.id, label: 'Kolmogorov-Smirnov', text: `No test: ${g.distribution.unavailable}.` });
  for (const w of g.warnings) out.push({ id: g.id, label: 'Test', text: `R: ${w.replace(/\s+/g, ' ')}.` });
  return out;
}

/** The Interpretation: each column (normality, outliers), the equality of variances, the F and Kolmogorov-Smirnov tests, then the methods. */
export function assumptionsInterpretation(reply: AssumptionsReply, labels: Labels, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const g = reply.results[0];
  const F = (v: number) => fmt(v, precision);
  const name = (id: string) => b(labels[id] ?? id);
  const columnItems: Rich[] = (g?.columns ?? []).map((c): Rich => {
    const nm = c.normality;
    const normal = nm.unavailable === undefined && nm.p ? (nm.p.value <= ALPHA ? `the Shapiro-Wilk test rejected normality (W = ${F(nm.W?.value ?? NaN)}, ${pText(nm.p.value)})` : `the Shapiro-Wilk test did not reject normality (W = ${F(nm.W?.value ?? NaN)}, ${pText(nm.p.value)})`) : `no Shapiro-Wilk test (${nm.unavailable ?? 'not calculated'})`;
    const o = c.outliers;
    const outliers = o.count === 0 ? 'no outliers' : `${o.count} ${o.count === 1 ? 'outlier' : 'outliers'}${o.extreme > 0 ? ` (${o.extreme} extreme)` : ''}: ${o.values.map(F).join(', ')}`;
    return r`${name(c.id)} (n = ${c.n}): ${normal}; ${outliers}.`;
  });
  const items: Rich[] = [];
  if (g) {
    const v = g.variances;
    if (v.unavailable === undefined) {
      for (const t of [v.levene, v.bartlett, v.fligner]) {
        if (t.unavailable !== undefined) continue;
        const stat = t.statistic ? `${t.statistic.name}(${t.statistic.df.map((x) => F(x.value)).join(', ')}) = ${F(t.statistic.value.value)}, ` : '';
        items.push([`${t.name}: the variances ${t.p.value <= ALPHA ? 'differed statistically significantly' : 'did not differ statistically significantly'} among the ${v.groups.length} columns (${stat}${pText(t.p.value)}).`]);
      }
    } else items.push([`No comparison of variances, because ${v.unavailable}.`]);
    const ra = g.varianceRatio;
    if (ra && ra.unavailable === undefined) items.push([`F test of two variances: the ratio (first over second) was ${F(ra.ratio.value)} (${pct(ra.level)} CI [${F(ra.interval[0].value)}, ${F(ra.interval[1].value)}]; F(${ra.statistic.df.map((x) => F(x.value)).join(', ')}) = ${F(ra.statistic.value.value)}, ${pText(ra.p.value)}).`]);
    const ks = g.distribution;
    if (ks && ks.unavailable === undefined) items.push([`${ks.name}: the two columns ${ks.p.value <= ALPHA ? 'differed statistically significantly in distribution' : 'did not differ statistically significantly in distribution'} (D = ${F(ks.statistic?.value.value ?? NaN)}, ${pText(ks.p.value)}).`]);
  }
  const center = reply.options.center;
  const methods: Rich[] = [
    r`Each column was checked on its own: the ${b('Shapiro-Wilk test')} of normality, and ${b('outliers')} by Tukey's fences: values more than 1.5 times the interquartile range beyond the quartiles are outliers, more than 3 times extreme (quartiles of type 7).`,
    r`The equality of variances of the columns was tested by ${b("Levene's test")} (the analysis of variance of the absolute deviations from the ${center}${center === 'median' ? ', the Brown-Forsythe version' : ''}), ${b("Bartlett's test")} (sensitive to non-normal data) and the ${b('Fligner-Killeen test')} (robust to it).`,
    ...(g?.varianceRatio ? [r`For two columns the ${b('F test')} of the ratio of the variances (${b('var.test')}) and the two-sample ${b('Kolmogorov-Smirnov test')} (${b('ks.test')}) of whether they have one distribution were added.`] : []),
  ];
  return buildInterpretation({ heading, items, before: [{ heading: 'Columns', items: columnItems }], tested: [], methods, software: reply.provenance, usesRstatix: false });
}
