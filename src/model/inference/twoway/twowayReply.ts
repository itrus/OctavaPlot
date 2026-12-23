import type { TwoWayPostHoc, TwoWaySs } from '../../types';
import { readTestPart, type ComparisonTestResult, type Part } from '../contingency/contingencyReply';
import { need, num, readInterval, readNormality, readNum, readTestReply, ShapeError, str, strings, type NormalityResult, type RInterval, type RNum, type TestReply } from '../rReply';
import { isObj } from '../../../util/isObj';

/** Reading the reply of R to a two-way ANOVA request (protocol 1, scripts/plumber2.R), on the readers of rReply.ts and contingencyReply.ts. */

interface TwoWayCellResult {
  id: string;
  row: string;
  column: string;
  n: number;
  mean: RNum;
  sd: RNum;
}

export type TwoWayTermName = 'row' | 'column' | 'interaction';

/** One line of the ANOVA table: a main effect or the interaction. */
export interface TwoWayTerm {
  term: TwoWayTermName;
  ss: RNum;
  df: RNum;
  /** The degrees of freedom of the error term this effect is tested against (the residuals, or with repeated measures the subjects for the groups). */
  dfError: RNum;
  /** Repeated measures: the effect is within subjects (the categories and the interaction), so sphericity applies to it. */
  within?: boolean;
  ms: RNum;
  f: RNum;
  p: RNum;
  partialEtaSquared: RNum;
  etaSquared: RNum;
}

interface TwoWayAnova {
  terms: TwoWayTerm[];
  /** Repeated measures: the variation between the subjects of a group, the error of the groups. */
  subjects?: { ss: RNum; df: RNum; ms: RNum };
  residuals: { ss: RNum; df: RNum; ms: RNum };
  ssType: TwoWaySs;
}

/** A sphericity correction of a design with repeated measures: the epsilon, and the corrected degrees of freedom and p of the categories and of the interaction. */
interface MixedCorrection {
  epsilon: RNum;
  row: { df: [RNum, RNum]; p: RNum };
  interaction: { df: [RNum, RNum]; p: RNum };
}

/** A comparison of two levels of a factor by Tukey's test (the difference second minus first). */
interface TukeyRow {
  a: string;
  b: string;
  difference: RNum;
  interval: RInterval;
  level: number;
  p: RNum;
}

/** A comparison of two cells by a t test with the pooled error of the model, with its Holm-adjusted p. */
interface SimpleRow {
  a: string;
  b: string;
  difference: RNum;
  interval: RInterval;
  level: number;
  statistic: RNum;
  p: { raw: RNum; adjusted: RNum };
}

/** The mixed-effects model that kept the subjects with missing values: its variance components, and how many values and subjects it used. */
interface TwoWayModel {
  sdSubjects: RNum;
  sdResidual: RNum;
  /** The share of the variance between subjects in the variance of a single value. */
  icc: RNum;
  singular: boolean;
  values: number;
  missing: number;
  subjects: number;
}

export interface TwoWayResult {
  id: string;
  /** The values (independent cells), or the subjects of a design with repeated measures. */
  n: number;
  /** "mixed": repeated measures on the categories (the series are groups of subjects). */
  design?: 'mixed';
  rows: string[];
  columns: string[];
  balanced: boolean;
  cells: TwoWayCellResult[];
  anova: Part<TwoWayAnova>;
  levene?: Part<ComparisonTestResult>;
  residualNormality?: NormalityResult;
  /** Repeated measures: Mauchly's test of sphericity and the corrections of the categories and the interaction. */
  sphericity?: Part<{ name: string; W: RNum; p: RNum }>;
  greenhouseGeisser?: Part<MixedCorrection>;
  huynhFeldt?: Part<MixedCorrection>;
  /** Tukey's test of each main effect. */
  tukey?: Part<Array<{ factor: 'row' | 'column'; comparisons: TukeyRow[] }>>;
  /** The series within each category (or the categories within each series) compared. */
  simple?: { by: string; comparisons: SimpleRow[]; skipped?: Array<{ a: string; b: string; unavailable: string }> };
  /** Present when the subjects with missing values were kept: the ANOVA table is then the Kenward-Roger F tests of a mixed-effects model (no sums of squares). */
  model?: TwoWayModel;
  warnings: string[];
  output: string;
}

export type TwoWayReply = TestReply<'twoway', { level: number; ssType: TwoWaySs; postHoc: TwoWayPostHoc; repeated: boolean; mixedModel: boolean }, TwoWayResult>;

function readModel(v: unknown, at: string): TwoWayModel | undefined {
  if (!isObj(v)) return undefined;
  return { sdSubjects: readNum(v.sdSubjects, `${at}.sdSubjects`), sdResidual: readNum(v.sdResidual, `${at}.sdResidual`), icc: readNum(v.icc, `${at}.icc`), singular: v.singular === true, values: need(num(v.values), `${at}.values`), missing: need(num(v.missing), `${at}.missing`), subjects: need(num(v.subjects), `${at}.subjects`) };
}

function readCell(c: unknown, at: string): TwoWayCellResult {
  if (!isObj(c)) throw new ShapeError(at);
  return { id: need(str(c.id), `${at}.id`), row: need(str(c.row), `${at}.row`), column: need(str(c.column), `${at}.column`), n: need(num(c.n), `${at}.n`), mean: readNum(c.mean, `${at}.mean`), sd: readNum(c.sd, `${at}.sd`) };
}

function readTerm(t: unknown, at: string, residualDf: RNum): TwoWayTerm {
  if (!isObj(t)) throw new ShapeError(at);
  const term = t.term === 'row' || t.term === 'column' || t.term === 'interaction' ? t.term : undefined;
  return {
    term: need(term, `${at}.term`),
    ss: readNum(t.ss, `${at}.ss`), df: readNum(t.df, `${at}.df`), dfError: t.dfError === undefined ? residualDf : readNum(t.dfError, `${at}.dfError`), ...(t.within === true ? { within: true } : {}), ms: readNum(t.ms, `${at}.ms`), f: readNum(t.f, `${at}.f`), p: readNum(t.p, `${at}.p`),
    partialEtaSquared: readNum(t.partialEtaSquared, `${at}.partialEtaSquared`), etaSquared: readNum(t.etaSquared, `${at}.etaSquared`),
  };
}

function readAnova(v: unknown, at: string): Part<TwoWayAnova> {
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  const r = v.residuals;
  if (!isObj(r)) throw new ShapeError(`${at}.residuals`);
  const residuals = { ss: readNum(r.ss, `${at}.residuals.ss`), df: readNum(r.df, `${at}.residuals.df`), ms: readNum(r.ms, `${at}.residuals.ms`) };
  const sub = isObj(v.subjects) ? v.subjects : undefined;
  return {
    terms: (Array.isArray(v.terms) ? v.terms : []).map((t, k) => readTerm(t, `${at}.terms[${k}]`, residuals.df)),
    ...(sub ? { subjects: { ss: readNum(sub.ss, `${at}.subjects.ss`), df: readNum(sub.df, `${at}.subjects.df`), ms: readNum(sub.ms, `${at}.subjects.ms`) } } : {}),
    residuals,
    ssType: v.ssType === 'II' ? 'II' : 'III',
  };
}

function readMixedCorrection(v: unknown, at: string): Part<MixedCorrection> | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  const part = (w: unknown, where: string): { df: [RNum, RNum]; p: RNum } => {
    if (!isObj(w)) throw new ShapeError(where);
    const df = Array.isArray(w.df) ? w.df : [];
    return { df: [readNum(df[0], `${where}.df`), readNum(df[1], `${where}.df`)], p: readNum(w.p, `${where}.p`) };
  };
  return { epsilon: readNum(v.epsilon, `${at}.epsilon`), row: part(v.row, `${at}.row`), interaction: part(v.interaction, `${at}.interaction`) };
}

function readSphericity(v: unknown, at: string): TwoWayResult['sphericity'] {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw new ShapeError(at);
  if (typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  return { name: str(v.name) ?? '', W: readNum(v.W, `${at}.W`), p: readNum(v.p, `${at}.p`) };
}

function readTukey(v: unknown, at: string): TwoWayResult['tukey'] {
  if (v === undefined) return undefined;
  if (isObj(v) && typeof v.unavailable === 'string') return { unavailable: v.unavailable };
  if (!Array.isArray(v)) throw new ShapeError(at);
  return v.map((f, k) => {
    if (!isObj(f) || (f.factor !== 'row' && f.factor !== 'column')) throw new ShapeError(`${at}[${k}]`);
    return {
      factor: f.factor,
      comparisons: (Array.isArray(f.comparisons) ? f.comparisons : []).map((c, j) => {
        if (!isObj(c)) throw new ShapeError(`${at}[${k}].comparisons[${j}]`);
        return { a: need(str(c.a), `${at}.a`), b: need(str(c.b), `${at}.b`), difference: readNum(c.difference, `${at}.difference`), interval: readInterval(c.interval, `${at}.interval`), level: need(num(c.level), `${at}.level`), p: readNum(c.p, `${at}.p`) };
      }),
    };
  });
}

function readSimple(v: unknown, at: string): TwoWayResult['simple'] {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw new ShapeError(at);
  return {
    by: str(v.by) ?? '',
    skipped: (Array.isArray(v.skipped) ? v.skipped : []).flatMap((x) => (isObj(x) && typeof x.a === 'string' && typeof x.b === 'string' ? [{ a: x.a, b: x.b, unavailable: str(x.unavailable) ?? '' }] : [])),
    comparisons: (Array.isArray(v.comparisons) ? v.comparisons : []).map((c, j) => {
      if (!isObj(c) || !isObj(c.p)) throw new ShapeError(`${at}.comparisons[${j}]`);
      return { a: need(str(c.a), `${at}.a`), b: need(str(c.b), `${at}.b`), difference: readNum(c.difference, `${at}.difference`), interval: readInterval(c.interval, `${at}.interval`), level: need(num(c.level), `${at}.level`), statistic: readNum(c.statistic, `${at}.statistic`), p: { raw: readNum(c.p.raw, `${at}.p.raw`), adjusted: readNum(c.p.adjusted, `${at}.p.adjusted`) } };
    }),
  };
}

function readTwoWay(g: unknown, i: number): TwoWayResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const tukey = readTukey(g.tukey, `${at}.tukey`);
  const simple = readSimple(g.simple, `${at}.simple`);
  const sphericity = readSphericity(g.sphericity, `${at}.sphericity`);
  const gg = readMixedCorrection(g.greenhouseGeisser, `${at}.greenhouseGeisser`);
  const hf = readMixedCorrection(g.huynhFeldt, `${at}.huynhFeldt`);
  const model = readModel(g.model, `${at}.model`);
  return {
    id: need(str(g.id), `${at}.id`),
    n: need(num(g.n), `${at}.n`),
    ...(g.design === 'mixed' ? { design: 'mixed' as const } : {}),
    rows: strings(g.rows),
    columns: strings(g.columns),
    balanced: g.balanced === true,
    cells: (Array.isArray(g.cells) ? g.cells : []).map((c, k) => readCell(c, `${at}.cells[${k}]`)),
    anova: readAnova(g.anova, `${at}.anova`),
    ...(g.levene === undefined ? {} : { levene: readTestPart(g.levene, `${at}.levene`) }),
    ...(isObj(g.residualNormality) ? { residualNormality: readNormality(g.residualNormality, `${at}.residualNormality`) } : {}),
    ...(sphericity ? { sphericity } : {}),
    ...(gg ? { greenhouseGeisser: gg } : {}),
    ...(hf ? { huynhFeldt: hf } : {}),
    ...(tukey ? { tukey } : {}),
    ...(simple ? { simple } : {}),
    ...(model ? { model } : {}),
    warnings: strings(g.warnings),
    output: str(g.output) ?? '',
  };
}

const SS: readonly TwoWaySs[] = ['II', 'III'];
const POST_HOCS: readonly TwoWayPostHoc[] = ['none', 'tukey', 'series', 'categories'];

/** The reply to a two-way ANOVA request as typed values, or what about its shape this version cannot read. */
export const readTwoWayReply = (reply: unknown) =>
  readTestReply(reply, ['twoway'] as const, (o): TwoWayReply['options'] => ({ level: need(num(o.level), 'options.level'), ssType: need(SS.find((s) => s === o.ssType), 'options.ssType'), postHoc: need(POST_HOCS.find((p) => p === o.postHoc), 'options.postHoc'), repeated: o.repeated === true, mixedModel: o.mixedModel === true }), readTwoWay);
