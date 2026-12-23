import type { Sheet } from '../../project/resultSheet';
import type { Id, StarsConvention } from '../../types';
import type { TwoWayInput } from './twoway';
import type { TwoWayReply, TwoWayResult, TwoWayTerm, TwoWayTermName } from './twowayReply';
import { stars } from '../display';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import { ALPHA, exact, fmt, n, pCell, PRECISION_DEFAULT, pct, pText, sheetRows, type ResultNote } from '../report';

/** The results of a two-way ANOVA (independent cells, or with repeated measures on the categories) as R sent them, as a sheet and as a report to read: the same formatting as the other tests. */

type Labels = Record<Id, string>;

/** What the terms are called: the categories are the rows of the grouped table, the series its columns; with repeated measures the categories are within subjects and the series the groups of subjects. */
const TERM_NAME: Record<TwoWayTermName, string> = { row: 'Categories', column: 'Series', interaction: 'Categories × series' };
const MIXED_NAME: Record<TwoWayTermName, string> = { row: 'Categories (within subjects)', column: 'Series (between subjects)', interaction: 'Categories × series' };

/** The shorter names of the columns of the sheet of a design with repeated measures. */
const MIXED_SHEET_NAME: Record<TwoWayTermName, string> = { row: 'Categories (within)', column: 'Series (between)', interaction: 'Categories × series' };

const levelLabel = (id: string, labels: Labels): string => labels[id] ?? id;

/** The columns of the sheet: the terms of the ANOVA table, the errors, and one for the values that belong to none. */
type Col = { id: string; label: string; term: TwoWayTerm | undefined; kind: 'term' | 'subjects' | 'residuals' | 'other' };

export function twoWaySheet(reply: TwoWayReply, labels: Labels, convention: StarsConvention = 'four', precision = PRECISION_DEFAULT): Sheet {
  const g = reply.results[0];
  const corner = g?.model ? 'Two-way mixed-effects model' : g?.design === 'mixed' ? 'Two-way ANOVA, repeated measures' : 'Two-way ANOVA';
  if (!g || g.anova.unavailable !== undefined) return { corner, columns: [], rows: [] };
  const a = g.anova;
  const mixed = g.design === 'mixed';
  const model = g.model;
  const names = mixed ? MIXED_SHEET_NAME : TERM_NAME;
  const cols: Col[] = [
    ...a.terms.map((t) => ({ id: t.term, label: names[t.term], term: t, kind: 'term' as const })),
    ...(a.subjects ? [{ id: 'subjects', label: 'Subjects', term: undefined, kind: 'subjects' as const }] : []),
    ...(model ? [] : [{ id: 'residuals', label: 'Residuals', term: undefined, kind: 'residuals' as const }]),
    { id: 'value', label: 'Value', term: undefined, kind: 'other' },
  ];
  const { row, gap } = sheetRows(cols);
  const errorOf = (c: Col) => (c.kind === 'subjects' ? a.subjects : c.kind === 'residuals' ? a.residuals : undefined);
  const by = (f: (t: TwoWayTerm) => string, err?: (e: { ss: { value: number }; df: { value: number }; ms: { value: number } }) => string) => (c: Col) => {
    if (c.term) return f(c.term);
    const e = errorOf(c);
    return e && err ? err(e as never) : '';
  };
  const other = (f: () => string) => (c: Col) => (c.kind === 'other' ? f() : '');
  const num = (x: { value: number }) => fmt(x.value, precision);
  const lev = g.levene && g.levene.unavailable === undefined ? g.levene : undefined;
  const sw = g.residualNormality && g.residualNormality.unavailable === undefined ? g.residualNormality : undefined;
  const sph = g.sphericity && g.sphericity.unavailable === undefined ? g.sphericity : undefined;
  const gg = g.greenhouseGeisser && g.greenhouseGeisser.unavailable === undefined ? g.greenhouseGeisser : undefined;
  const hf = g.huynhFeldt && g.huynhFeldt.unavailable === undefined ? g.huynhFeldt : undefined;
  const corrected = (c: { row: { p: { value: number } }; interaction: { p: { value: number } } } | undefined, which: 'row' | 'interaction') => (c ? pCell(c[which].p.value) : '');
  const simple = g.simple?.comparisons ?? [];
  const tukey = g.tukey && !('unavailable' in g.tukey) ? g.tukey : [];
  return {
    corner,
    columns: cols.map((c) => ({ id: c.id, label: c.label })),
    rows: [
      ...(model ? [] : [row('ss', `Sum of squares (type ${a.ssType})`, by((t) => n(t.ss, precision), (e) => num(e.ss)), by((t) => exact(t.ss)))]),
      row('df', 'df', by((t) => n(t.df, precision), (e) => num(e.df))),
      ...(mixed ? [row('dfe', model ? 'df (error, Kenward-Roger)' : 'df (error)', by((t) => n(t.dfError, precision)))] : []),
      ...(model ? [] : [row('ms', 'Mean square', by((t) => n(t.ms, precision), (e) => num(e.ms)), by((t) => exact(t.ms)))]),
      row('f', 'F', by((t) => n(t.f, precision)), by((t) => exact(t.f))),
      row('p', 'P value', by((t) => pCell(t.p.value)), by((t) => exact(t.p))),
      ...(gg ? [row('ggp', 'P value, Greenhouse-Geisser', by((t) => (t.within ? corrected(gg, t.term === 'row' ? 'row' : 'interaction') : '')))] : []),
      ...(hf ? [row('hfp', 'P value, Huynh-Feldt', by((t) => (t.within ? corrected(hf, t.term === 'row' ? 'row' : 'interaction') : '')))] : []),
      ...(convention === 'none' ? [] : [row('stars', 'P value summary', by((t) => stars(t.p.value, convention)))]),
      gap('g1'),
      ...(model
        ? [
            row('sdsub', 'SD between subjects', other(() => n(model.sdSubjects, precision)), other(() => exact(model.sdSubjects))),
            row('sdres', 'SD within subjects (residual)', other(() => n(model.sdResidual, precision)), other(() => exact(model.sdResidual))),
            row('icc', 'Intraclass correlation (ICC)', other(() => n(model.icc, precision)), other(() => exact(model.icc))),
          ]
        : [
            row('peta', 'Partial eta squared', by((t) => n(t.partialEtaSquared, precision)), by((t) => exact(t.partialEtaSquared))),
            row('eta', 'Eta squared', by((t) => n(t.etaSquared, precision)), by((t) => exact(t.etaSquared))),
          ]),
      ...(sph || gg ? [gap('g5')] : []),
      ...(sph ? [row('mauchly', "Mauchly's W", other(() => n(sph.W, precision)), other(() => exact(sph.W))), row('mauchlyp', "Mauchly's test, P value", other(() => pCell(sph.p.value)), other(() => exact(sph.p)))] : []),
      ...(gg ? [row('gge', 'Greenhouse-Geisser epsilon', other(() => n(gg.epsilon, precision)), other(() => exact(gg.epsilon)))] : []),
      ...(hf ? [row('hfe', 'Huynh-Feldt epsilon', other(() => n(hf.epsilon, precision)), other(() => exact(hf.epsilon)))] : []),
      ...(lev || sw ? [gap('g2')] : []),
      ...(lev?.statistic ? [row('levene', "Levene's test of the cells, F", other(() => n(lev.statistic?.value, precision)), other(() => exact(lev.statistic?.value))), row('levenep', "Levene's test of the cells, P value", other(() => pCell(lev.p.value)), other(() => exact(lev.p)))] : []),
      ...(sw?.W && sw.p ? [row('sw', 'Shapiro-Wilk W of the residuals', other(() => n(sw.W, precision)), other(() => exact(sw.W))), row('swp', 'Shapiro-Wilk P value of the residuals', other(() => pCell(sw.p?.value ?? NaN)), other(() => exact(sw.p)))] : []),
      ...(simple.length > 0 ? [gap('g3'), ...simple.map((c, i) => row(`simple${i}`, `${levelLabel(c.a, labels)} vs ${levelLabel(c.b, labels)}: P value (Holm)`, other(() => pCell(c.p.adjusted.value)), other(() => exact(c.p.adjusted))))] : []),
      ...(tukey.length > 0
        ? [gap('g4'), ...tukey.flatMap((f) => f.comparisons.map((c, i) => row(`tukey-${f.factor}-${i}`, `Tukey, ${f.factor === 'row' ? 'categories' : 'series'}: ${levelLabel(c.a, labels)} vs ${levelLabel(c.b, labels)}: P value`, other(() => pCell(c.p.value)), other(() => exact(c.p)))))]
        : []),
    ],
  };
}

/** What R said besides its numbers, and what the browser left out, one line each. */
export function twoWayNotes(g: TwoWayResult | undefined, input: Pick<TwoWayInput, 'notes'>): ResultNote[] {
  const out: ResultNote[] = input.notes.map((text) => ({ id: 'general', label: 'Table', text }));
  if (!g) return out;
  if (g.anova.unavailable !== undefined) out.push({ id: g.id, label: 'ANOVA', text: `No ANOVA: ${g.anova.unavailable}.` });
  if (g.levene?.unavailable !== undefined) out.push({ id: g.id, label: 'Levene', text: `No test of the cells: ${g.levene.unavailable}.` });
  if (g.residualNormality?.unavailable) out.push({ id: g.id, label: 'Residuals', text: `No Shapiro-Wilk test of the residuals: ${g.residualNormality.unavailable}.` });
  if (g.sphericity?.unavailable !== undefined && g.design === 'mixed') out.push({ id: g.id, label: 'Sphericity', text: `No test of sphericity: ${g.sphericity.unavailable}.` });
  if (g.tukey && 'unavailable' in g.tukey) out.push({ id: g.id, label: 'Tukey', text: `No Tukey comparisons: ${g.tukey.unavailable}.` });
  for (const s of g.simple?.skipped ?? []) out.push({ id: g.id, label: `${s.a} vs ${s.b}`, text: `No comparison: ${s.unavailable}.` });
  for (const w of g.warnings) out.push({ id: g.id, label: 'Test', text: `R: ${w.replace(/\s+/g, ' ')}.` });
  return out;
}

/** The Interpretation: each cell, the three effects of the ANOVA, the assumptions, the comparisons, then the methods. */
export function twoWayInterpretation(reply: TwoWayReply, labels: Labels, heading: string, precision = PRECISION_DEFAULT): Interpretation {
  const g = reply.results[0];
  const mixed = g?.design === 'mixed';
  const F = (v: number) => fmt(v, precision);
  const name = (id: string) => b(levelLabel(id, labels));
  const cellItems: Rich[] = (g?.cells ?? []).map((c): Rich => r`${name(c.id)}: mean ${F(c.mean.value)}${Number.isFinite(c.sd.value) ? ` (SD ${F(c.sd.value)})` : ''}, n = ${c.n}.`);
  const items: Rich[] = [];
  if (g) {
    if (g.anova.unavailable === undefined) {
      const a = g.anova;
      const names = mixed ? MIXED_NAME : TERM_NAME;
      for (const t of a.terms) {
        const significant = t.p.value <= ALPHA;
        items.push([`${names[t.term]}: the ${t.term === 'interaction' ? 'interaction' : 'effect'} ${significant ? 'was' : 'was not'} statistically significant (F(${F(t.df.value)}, ${F(t.dfError.value)}) = ${F(t.f.value)}, ${pText(t.p.value)}${g.model ? '' : `; partial eta squared = ${F(t.partialEtaSquared.value)}`}).`]);
      }
      const inter = a.terms.find((t) => t.term === 'interaction');
      if (inter && inter.p.value <= ALPHA) items.push(['Because the interaction was statistically significant, the effect of each factor depends on the level of the other; the main effects should be read with care.']);
    } else items.push([`No ANOVA, because ${g.anova.unavailable}.`]);
    if (g.model) items.push([`The model kept ${g.model.subjects} subjects and ${g.model.values} values (${g.model.missing} missing): the SD between subjects was ${F(g.model.sdSubjects.value)}, the residual SD ${F(g.model.sdResidual.value)}, and the intraclass correlation ${F(g.model.icc.value)}.`]);
    if (mixed && !g.model) {
      const sph = g.sphericity;
      if (sph && sph.unavailable === undefined) {
        const gg = g.greenhouseGeisser && g.greenhouseGeisser.unavailable === undefined ? g.greenhouseGeisser : undefined;
        items.push([`Mauchly's test ${sph.p.value <= ALPHA ? 'rejected' : 'did not reject'} sphericity (W = ${F(sph.W.value)}, ${pText(sph.p.value)})${gg ? `; with the Greenhouse-Geisser correction (epsilon = ${F(gg.epsilon.value)}) the categories ${pText(gg.row.p.value)} and the interaction ${pText(gg.interaction.p.value)}` : ''}.`]);
      }
    }
    if (g.levene && g.levene.unavailable === undefined && g.levene.statistic) items.push([`Levene's test of the ${g.cells.length} cells: the variances ${g.levene.p.value <= ALPHA ? 'differed statistically significantly' : 'did not differ statistically significantly'} (F(${g.levene.statistic.df.map((x) => F(x.value)).join(', ')}) = ${F(g.levene.statistic.value.value)}, ${pText(g.levene.p.value)}).`]);
    const sw = g.residualNormality;
    if (sw && sw.unavailable === undefined && sw.W && sw.p) items.push([`Shapiro-Wilk test of the residuals: ${sw.p.value <= ALPHA ? 'normality was rejected' : 'normality was not rejected'} (W = ${F(sw.W.value)}, ${pText(sw.p.value)}).`]);
    const diff = (c: { a: string; b: string; difference: { value: number }; interval: [{ value: number }, { value: number }]; level: number }) => `${F(c.difference.value)} (${pct(c.level)} CI [${F(c.interval[0].value)}, ${F(c.interval[1].value)}])`;
    for (const c of g.simple?.comparisons ?? []) items.push(r`${name(c.a)} against ${name(c.b)}: difference ${diff(c)}, ${pText(c.p.adjusted.value)} (Holm-adjusted).`);
    if (g.tukey && !('unavailable' in g.tukey)) for (const f of g.tukey) for (const c of f.comparisons) items.push(r`${f.factor === 'row' ? 'Categories' : 'Series'}, ${name(c.a)} against ${name(c.b)}: difference ${diff(c)}, ${pText(c.p.value)} (Tukey).`);
  }
  const type = reply.options.ssType;
  const post = reply.options.postHoc;
  const methods: Rich[] = g?.model
    ? [
        r`The values were analysed by a ${b('mixed-effects model')} (${b('lmer')}, restricted maximum likelihood) with the categories, the series and their interaction as fixed effects (sum-to-zero contrasts) and a random intercept for each subject, so the subjects that miss some values keep the values they have. Each effect was tested by the ${b('Kenward-Roger')} F test (${b('KRmodcomp')}), which adjusts the denominator degrees of freedom for the small sample; with complete data it equals the F test of the classical mixed ANOVA. The model assumes the same correlation between any two categories of a subject (compound symmetry) and does not test sphericity.`,
      ]
    : mixed
    ? [
        r`The values were analysed by a ${b('two-way analysis of variance with repeated measures')} (a mixed design): the series are the ${b('between-subjects')} factor (each replicate is a subject belonging to one series) and the categories the ${b('within-subjects')} factor (every subject is measured in every category)${g?.balanced === false ? ', with different numbers of subjects in the series' : ''}. The groups are tested on the means of the subjects against the variation between subjects; the categories and the interaction against the residual variation within subjects (type III sums of squares: the categories are tested on the unweighted mean of the series). The partial eta squared is SS / (SS + SS(error)).`,
        r`${b("Mauchly's test")} (${b('mauchly.test')}) tests sphericity, the equality of the variances of the differences between categories; when it does not hold the degrees of freedom of the categories and the interaction are multiplied by the ${b('Greenhouse-Geisser')} or ${b('Huynh-Feldt')} epsilon.`,
        ...(post === 'series'
          ? [r`The ${b('groups were compared in each category')} by Welch t tests, and the p-values were adjusted by ${b("Holm's method")} over all the comparisons.`]
          : post === 'categories'
            ? [r`The ${b('categories were compared within each group')} by paired t tests, and the p-values were adjusted by ${b("Holm's method")} over all the comparisons.`]
            : []),
      ]
    : [
        r`The values were analysed by a ${b('two-way analysis of variance')} (a linear model with the categories, the series and their interaction${g?.balanced === false ? ', for an unbalanced design' : ''}): ${b(`type ${type}`)} sums of squares${type === 'III' ? ' (each effect adjusted for all the others, with sum-to-zero contrasts)' : ' (the main effects adjusted for each other, not for the interaction)'}, F tests on the residual degrees of freedom, and the partial eta squared SS / (SS + SS(error)). Levene's test of the cells and the Shapiro-Wilk test of the residuals check the assumptions.`,
        ...(post === 'series' || post === 'categories'
          ? [r`The ${post === 'series' ? 'series were compared within each category' : 'categories were compared within each series'} by ${b('t tests')} with the pooled error of the model (its residual degrees of freedom), and the p-values were adjusted by ${b("Holm's method")} over all the comparisons.`]
          : post === 'tukey'
            ? [r`The levels of each main effect were compared by ${b("Tukey's honest significant difference")} test (${b('TukeyHSD')}; the Tukey-Kramer form when the numbers of values differ).`]
            : []),
      ];
  return buildInterpretation({ heading, items, before: [{ heading: 'Cells', items: cellItems }], tested: [], methods, software: reply.provenance, usesRstatix: false, usesMixed: g?.model !== undefined });
}
