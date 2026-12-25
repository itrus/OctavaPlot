import { sanitizeComparisons } from '../model/graph/comparisons';
import { DEFAULT_IRLS_MAX, normalIrlsMax } from '../model/inference/rout/rout';
import { normalRandom } from '../model/inference/nlmixed/nlmixed';
import { checkSettings } from '../model/options/settingSchema';
import { CHART_SCHEMA, STYLE_SCHEMA } from '../model/project/chartSchema';
import { ANNOTATION_LINE_SPACING, CHART_PX_MAX, createChart, DEFAULT_STYLE, DEFAULT_SURVIVAL, TYPE_PRESETS } from '../model/defaults';
import { LABEL_DECIMALS_LIMITS, LABEL_FONT_LIMITS, LABEL_OFFSET_LIMITS } from '../model/options/pointLabelOptions';
import { CHART_TYPES, chartTypeSuits } from '../model/graph/chartTypes';
import { defaultChartTypeFor } from '../model/graph/chartGallery';
import { sanitizeFillKeys } from '../model/graph/fill';
import { LINE_STYLE_VALUES, sanitizeAxis } from '../model/graph/axis';
import { DEFAULT_PALETTE_ID, paletteById } from '../model/graph/palettes';
import { analysisTypeInfo } from '../model/project/analysis';
import { sanitizeLayerStyles } from '../model/graph/layers';
import { sanitizeLegendLayout, withoutLegendLayout } from '../model/graph/legendEntries';
import { FONT_FAMILIES, sanitizeLook, SYMBOL_SHAPES } from '../model/graph/look';
import { drawingFraction } from '../model/options/drawingOptions';
import { clampDrawing, DRAWING_LIMITS } from '../model/graph/drawingPresets';
import { sanitizeOrder } from '../model/table/groupOrder';
import { sanitizeSummary, sanitizeSummaryPatch } from '../model/graph/summary';
import { RESULT_STATS } from '../model/graph/resultTokens';
import { defaultLayout, sanitizeLayout } from '../model/project/layout';
import { checkProjectSize, parseTable, writeProject, arr, fail, obj, str } from './tableCodec';
import { isObj, type Obj } from '../util/isObj';
import { highlightOf } from '../model/project/highlight';
import { FILE_FORMAT, FILE_VERSION, migrateRead, migrateShape, upgradeToCurrent } from './migrate';
import { DEFAULT_ONE_SAMPLE_TEST } from '../model/inference/oneSample';
import { isWeighting } from '../model/inference/models/weighting';
import { normalSegmentedAt, normalSmoothK, normalSmoothSpan } from '../model/inference/regressionSettings';
import { normalUnknowns } from '../model/inference/unknowns/unknowns';
import { normalRobust } from '../model/inference/robust/robust';
import { normalRout } from '../model/inference/rout/rout';
import { normalQuantiles } from '../model/inference/quantile/quantile';
import { normalPotency } from '../model/inference/potency/potency';
import { normalArea } from '../model/inference/area/area';
import { normalQuantities } from '../model/inference/quantities/quantities';
import { normalNlBootstrap } from '../model/inference/bootstrap/bootstrap';
import { MAX_POLYNOMIAL_DEGREE, normalRegressionTest, regressionTestWritten, Y_POWERS } from '../model/inference/regression';
import { DEFAULT_TWO_GROUP_TEST } from '../model/inference/twoGroup';
import { DEFAULT_MULTI_GROUP_TEST, MULTI_GROUP_INFO } from '../model/inference/multiGroup';
import { DEFAULT_CORRELATION_TEST } from '../model/inference/correlation';
import { DEFAULT_CONTINGENCY_TEST } from '../model/inference/contingency/contingency';
import { hasResultTexts } from '../model/project/layoutResults';
import { DEFAULT_MATCHED_TEST } from '../model/inference/matched';
import { DEFAULT_NONLINEAR_TEST, irlsNonlinear, NONLINEAR_INFO, normalConstraints } from '../model/inference/nonlinear/nonlinear';
import { DEFAULT_AUC_TEST } from '../model/inference/auc/auc';
import { DEFAULT_ROC_TEST, validPartialRange } from '../model/inference/roc/roc';
import { keptCalibrationGroups } from '../model/inference/multiple/multiple';
import { DEFAULT_BLAND_TEST, normalBootstrap } from '../model/inference/bland/bland';
import { DEFAULT_OUTLIERS_TEST } from '../model/inference/outliers/outliers';
import { DEFAULT_LOGRANK_TEST } from '../model/inference/survival/logrank';
import { DEFAULT_REPEATED_TEST } from '../model/inference/repeated/repeated';
import { DEFAULT_ASSUMPTIONS_TEST } from '../model/inference/assumptions/assumptions';
import { DEFAULT_TWO_WAY_TEST } from '../model/inference/twoway/twoway';
import type { RegressionTest, Analysis, AnalysisKind, Chart, ChartLayer, Drawing, DrawingPoint, LineEnd, LineStyle, Layout, ChartType, OneSampleTest, TestSides, TwoGroupTest, MultiGroupTest, CorrelationTest, ContingencyTest, MatchedTest, LogRankTest, NonlinearTest, LogisticTest, MultipleTest, AucTest, RocTest, BlandTest, OutliersTest, RepeatedTest, AssumptionsTest, TwoWayTest, PAdjust, SurvivalOptions, SurvivalDistribution, DataTable, Id, Project, ResultStat, SummarySpec } from '../model/types';
import { clamp, isHex } from '../model/sanitize';
import { isPrecision } from '../model/inference/report';
import { isStarsConvention } from '../model/inference/display';

/** The envelope of a project file (.oplot): this format, and the version written (earlier ones are read: see migrate.ts). */
const FORMAT = FILE_FORMAT;
const VERSION = FILE_VERSION;
/** Autosave in the browser's storage; the same text as a file. */
export const AUTOSAVE_KEY = 'octavaplot:project:autosave';
/** Where recovery text that this build cannot read is kept; see backupAutosave. */
export const AUTOSAVE_UNREADABLE_KEY = 'octavaplot:project:autosave:unreadable';
export const AUTOSAVE_BACKUP_KEY = 'octavaplot:project:autosave:backup';

export function stringifyProject(project: Project): string {
  return writeProject(project, { format: FORMAT, version: VERSION });
}

/**
 * The normality and lognormality tests and the asterisks of an analysis calculated by R, and the result kept from its last run (the request
 * and R's reply); a value that cannot be read is dropped (the default applies, a result is calculated again), with a note.
 */
function parseDisplayOptions(o: Obj, path: string, notes: string[]): Pick<Analysis, 'normality' | 'lognormality' | 'stars' | 'precision' | 'geometric' | 'result'> {
  const out: Pick<Analysis, 'normality' | 'lognormality' | 'stars' | 'precision' | 'geometric' | 'result'> = {};
  if (o.result !== undefined) {
    const r = o.result;
    // The key is the request as JSON text (an object) and the reply an object: anything else is not a result of R.
    const requestOk = isObj(r) && typeof r.key === 'string' && (() => { try { return isObj(JSON.parse(r.key as string)); } catch { return false; } })();
    if (isObj(r) && requestOk && isObj(r.reply)) out.result = { key: r.key as string, reply: r.reply };
    else notes.push(`${path}.result could not be read and was dropped; the analysis is calculated again.`);
  }
  if (o.geometric !== undefined) {
    if (typeof o.geometric === 'boolean') out.geometric = o.geometric;
    else notes.push(`${path}.geometric had an invalid value and was reset to the default.`);
  }
  if (o.normality !== undefined) {
    if (typeof o.normality === 'boolean') out.normality = o.normality;
    else notes.push(`${path}.normality had an invalid value and was reset to the default.`);
  }
  if (o.lognormality !== undefined) {
    if (typeof o.lognormality === 'boolean') out.lognormality = o.lognormality;
    else notes.push(`${path}.lognormality had an invalid value and was reset to the default.`);
  }
  if (o.stars !== undefined) {
    if (isStarsConvention(o.stars)) out.stars = o.stars;
    else notes.push(`${path}.stars had an invalid value and was reset to the default.`);
  }
  if (o.precision !== undefined) {
    if (isPrecision(o.precision)) out.precision = o.precision;
    else notes.push(`${path}.precision had an invalid value and was reset to the default.`);
  }
  return out;
}

/** A guard for a value that is one of these. */
const oneOf = <T extends string>(...values: readonly T[]) => (v: unknown): v is T => values.includes(v as T);
const isSides = oneOf<TestSides>('two', 'less', 'greater');
const isAdjust = oneOf<PAdjust>('none', 'holm', 'bonferroni', 'hochberg', 'hommel', 'bh');

/** The settings of a test as stored: `pick` reads one, and a setting that cannot be read takes its default, with a note. */
function testReader<T extends object>(raw: unknown, defaults: T, path: string, notes: string[]) {
  const r = isObj(raw) ? raw : {};
  if (raw !== undefined && !isObj(raw)) notes.push(`${path} could not be read; the test has the default settings.`);
  const pick = <K extends keyof T & string>(key: K, ok: (v: unknown) => v is T[K]): T[K] => {
    if (r[key] === undefined) return defaults[key];
    if (ok(r[key])) return r[key];
    notes.push(`${path}.${key} had an invalid value and was reset to ${String(defaults[key])}.`);
    return defaults[key];
  };
  return { r, pick };
}

/** The settings of a one-sample test; a setting that cannot be read takes its default, with a note. */
function parseOneSampleTest(raw: unknown, path: string, notes: string[]): OneSampleTest {
  const { pick } = testReader(raw, DEFAULT_ONE_SAMPLE_TEST, path, notes);
  return {
    procedure: pick('procedure', oneOf<OneSampleTest['procedure']>('one_sample_t', 'wilcoxon_signed_rank', 'sign_test')),
    mu: pick('mu', (v): v is number => typeof v === 'number' && Number.isFinite(v)),
    sides: pick('sides', isSides),
    adjust: pick('adjust', isAdjust),
    ...((raw as Record<string, unknown> | null)?.estimation === false ? { estimation: false } : {}),
  };
}

/** The settings of a test of two groups; a setting that cannot be read takes its default, with a note. */
function parseTwoGroupTest(raw: unknown, path: string, notes: string[]): TwoGroupTest {
  const { r, pick } = testReader(raw, DEFAULT_TWO_GROUP_TEST, path, notes);
  const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';
  return {
    procedure: pick('procedure', oneOf<TwoGroupTest['procedure']>('two_sample_t', 'two_sample_wilcoxon', 'paired_sign_test')),
    paired: pick('paired', isBoolean),
    // Files written before the variances were a choice have equalVariance: true or false.
    variances: r.variances === undefined && typeof r.equalVariance === 'boolean' ? (r.equalVariance ? 'student' : 'welch') : pick('variances', oneOf<TwoGroupTest['variances']>('welch', 'student', 'levene', 'pooled')),
    hedges: pick('hedges', isBoolean),
    sides: pick('sides', isSides),
    // Holm over the categories of a grouped table; an older file may have it for a column table, where it changes nothing.
    adjust: pick('adjust', isAdjust),
    // Written only when switched off: absent means on.
    ...(r.estimation === false ? { estimation: false } : {}),
  };
}

/** The settings of a correlation; a setting that cannot be read takes its default, with a note. */
function parseCorrelationTest(raw: unknown, path: string, notes: string[]): CorrelationTest {
  const { pick } = testReader(raw, DEFAULT_CORRELATION_TEST, path, notes);
  return {
    method: pick('method', oneOf<CorrelationTest['method']>('pearson', 'spearman', 'kendall')),
    sides: pick('sides', isSides),
    adjust: pick('adjust', isAdjust),
    pairs: pick('pairs', oneOf<CorrelationTest['pairs']>('xy', 'all')),
  };
}

/** The settings of an analysis of matched binary outcomes; a setting that cannot be read takes its default, with a note. */
function parseMatchedTest(raw: unknown, path: string, notes: string[]): MatchedTest {
  const { pick } = testReader(raw, DEFAULT_MATCHED_TEST, path, notes);
  return {
    procedure: pick('procedure', oneOf<MatchedTest['procedure']>('mcnemar', 'cochran_q')),
    test: pick('test', oneOf<MatchedTest['test']>('chisq', 'exact')),
  };
}

/** The settings of a two-way ANOVA; a setting that cannot be read takes its default, with a note. */
function parseTwoWayTest(raw: unknown, path: string, notes: string[]): TwoWayTest {
  const { pick } = testReader(raw, DEFAULT_TWO_WAY_TEST, path, notes);
  const test: TwoWayTest = {
    ssType: pick('ssType', oneOf<TwoWayTest['ssType']>('II', 'III')),
    postHoc: pick('postHoc', oneOf<TwoWayTest['postHoc']>('none', 'tukey', 'series', 'categories')),
    repeated: pick('repeated', (v): v is boolean => typeof v === 'boolean'),
  };
  const nest = isObj(raw) ? raw.nested : undefined;
  if (nest !== undefined) {
    if (nest !== true) notes.push(`${path}.nested could not be read (true); the two-way ANOVA is used.`);
    else if (test.repeated) notes.push(`${path}.nested was left out: it does not go with repeated measures.`);
    else return { ...test, postHoc: 'none', nested: true };
  }
  const keep = isObj(raw) ? raw.keepMissing : undefined;
  if (keep === undefined) return test;
  if (keep !== true) notes.push(`${path}.keepMissing could not be read (true); the subjects with missing values are left out.`);
  else if (!test.repeated) notes.push(`${path}.keepMissing was left out: it needs repeated measures.`);
  else return { ...test, postHoc: 'none', keepMissing: true };
  return test;
}

/** The settings of the assumption checks; a setting that cannot be read takes its default, with a note. */
function parseAssumptionsTest(raw: unknown, path: string, notes: string[]): AssumptionsTest {
  const { pick } = testReader(raw, DEFAULT_ASSUMPTIONS_TEST, path, notes);
  return { center: pick('center', oneOf<AssumptionsTest['center']>('median', 'mean')) };
}

/** The settings of the outliers; a setting that cannot be read takes its default, with a note. */
function parseOutliersTest(raw: unknown, path: string, notes: string[]): OutliersTest {
  const { pick } = testReader(raw, DEFAULT_OUTLIERS_TEST, path, notes);
  return {
    method: pick('method', oneOf<OutliersTest['method']>('grubbs', 'rout')),
    alpha: pick('alpha', (v): v is number => typeof v === 'number' && v > 0 && v <= 0.5),
    iterate: pick('iterate', (v): v is boolean => typeof v === 'boolean'),
    q: pick('q', (v): v is number => typeof v === 'number' && v > 0 && v <= 50),
  };
}

/** The settings of a repeated-measures analysis; a setting that cannot be read takes its default, with a note. */
function parseRepeatedTest(raw: unknown, path: string, notes: string[]): RepeatedTest {
  const { pick } = testReader(raw, DEFAULT_REPEATED_TEST, path, notes);
  const test: RepeatedTest = {
    procedure: pick('procedure', oneOf<RepeatedTest['procedure']>('rm_anova', 'friedman', 'rm_mixed')),
    postHoc: pick('postHoc', oneOf<RepeatedTest['postHoc']>('pairwise', 'none')),
  };
  const cor = isObj(raw) ? raw.correlation : undefined;
  const fam = isObj(raw) ? raw.family : undefined;
  let out = test;
  if (fam !== undefined) {
    if (fam !== 'binomial' && fam !== 'poisson') notes.push(`${path}.family could not be read (binomial or poisson); the values are taken as numbers with a normal error.`);
    else if (test.procedure !== 'rm_mixed') notes.push(`${path}.family was left out: it needs the mixed-effects model.`);
    else out = { ...test, family: fam };
  }
  if (cor === undefined) return out;
  if (cor !== 'ar1') notes.push(`${path}.correlation could not be read (ar1); the random intercept is used.`);
  else if (test.procedure !== 'rm_mixed') notes.push(`${path}.correlation was left out: it needs the mixed-effects model.`);
  else if (out.family !== undefined) notes.push(`${path}.correlation was left out: it cannot be combined with family.`);
  else return { ...out, correlation: 'ar1' };
  return out;
}

/** The most steps of a robust fit (since 25 December 2026): a whole number from 1 to 1000, or none. */
function irlsSteps(raw: unknown, path: string, notes: string[]): { irlsMax?: number } {
  const v = isObj(raw) ? raw.irlsMax : undefined;
  const irlsMax = normalIrlsMax(v);
  if (v !== undefined && v !== DEFAULT_IRLS_MAX && irlsMax === undefined) notes.push(`${path}.irlsMax could not be read (a whole number from 1 to 1000); 200 steps are used.`);
  return irlsMax === undefined ? {} : { irlsMax };
}

/** The settings of a nonlinear regression; a setting that cannot be read takes its default, with a note (an ECx outside 0 to 100 is left out). */
function parseNonlinearTest(raw: unknown, path: string, notes: string[]): NonlinearTest {
  const { pick } = testReader(raw, DEFAULT_NONLINEAR_TEST, path, notes);
  const ecx = isObj(raw) ? raw.ecx : undefined;
  const okEcx = typeof ecx === 'number' && Number.isFinite(ecx) && ecx > 0 && ecx < 100;
  if (ecx !== undefined && !okEcx) notes.push(`${path}.ecx had an invalid value and was left out.`);
  const model = pick('model', oneOf<NonlinearTest['model']>('dr4', 'dr3', 'dr5', 'hyperbola', 'expDecay', 'expGrowth', 'logistic', 'gompertz', 'gaussian', 'substrate', 'weibull', 'twoPhase', 'twoSite'));
  // The curve to compare with (since 21 December 2026): another curve, or none.
  const cw = isObj(raw) ? raw.compareWith : undefined;
  const okCompare = typeof cw === 'string' && Object.prototype.hasOwnProperty.call(NONLINEAR_INFO, cw) && cw !== model;
  if (cw !== undefined && !okCompare) notes.push(`${path}.compareWith could not be read (another curve of the analysis); no curve is compared.`);
  const xScale = pick('xScale', oneOf<NonlinearTest['xScale']>('conc', 'log10'));
  // A log X axis (since 25 December 2026): true or absent.
  const lx = isObj(raw) ? raw.logX : undefined;
  if (lx !== undefined && lx !== true) notes.push(`${path}.logX could not be read (true); the X axis is not made logarithmic.`);
  const log = lx === true ? { logX: true as const } : {};
  // The comparison of the series (since 25 December 2026): true or absent.
  const cs = isObj(raw) ? raw.compareSeries : undefined;
  if (cs !== undefined && cs !== true) notes.push(`${path}.compareSeries could not be read (true); the series are not compared.`);
  // Fixed or bounded parameters (since 21 December 2026): only the parameters of the curve, only finite numbers.
  const raw0 = isObj(raw) ? raw.constraints : undefined;
  let constraints: NonlinearTest['constraints'];
  if (raw0 !== undefined) {
    const given: Record<string, { fixed?: number; lower?: number; upper?: number }> = {};
    if (isObj(raw0)) {
      for (const [k, v] of Object.entries(raw0)) {
        if (!isObj(v)) continue;
        const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
        given[k] = { fixed: num(v.fixed), lower: num(v.lower), upper: num(v.upper) };
      }
    }
    constraints = normalConstraints({ model, xScale, constraints: given });
    const written = isObj(raw0) ? Object.keys(raw0).length : 0;
    if (!isObj(raw0) || written > Object.keys(constraints ?? {}).length) notes.push(`${path}.constraints had entries that could not be read (a parameter of the curve with a fixed value or bounds); they were left out.`);
  }
  // Profile-likelihood intervals (since 21 December 2026): true or absent.
  const pf = isObj(raw) ? raw.profile : undefined;
  if (pf !== undefined && typeof pf !== 'boolean') notes.push(`${path}.profile could not be read (true or false); the intervals are not profiled.`);
  // Fixed weights (since 21 December 2026): one of the four, or none.
  const wg = isObj(raw) ? raw.weighting : undefined;
  if (wg !== undefined && !isWeighting(wg)) notes.push(`${path}.weighting could not be read (1/y, 1/y2, 1/x, 1/x2 or power); the fit is not weighted.`);
  // Outliers removed by ROUT before the fit (since 24 December 2026): Q in percent, not with weights.
  const ro = isObj(raw) ? raw.rout : undefined;
  const rout = normalRout(ro);
  if (ro !== undefined && rout === undefined) notes.push(`${path}.rout could not be read (a percent above 0 and at most 10); no outliers are removed.`);
  if (rout !== undefined && isWeighting(wg)) notes.push(`${path}.rout was left out: ROUT is not offered with weights.`);
  // Unknowns of a standard curve (since 22 December 2026): finite numbers, not with weights.
  const uk = isObj(raw) ? raw.unknowns : undefined;
  const unknowns = normalUnknowns(uk);
  if (uk !== undefined && !unknowns) notes.push(`${path}.unknowns could not be read (1 to 1000 finite numbers); no unknowns are read off the curve.`);
  if (unknowns && isWeighting(wg)) notes.push(`${path}.unknowns was left out: a weighted fit gives no unknowns.`);
  // Relative potency (since 22 December 2026): the ID of the reference series; it is checked against the table when the analysis runs.
  const po = isObj(raw) ? raw.potency : undefined;
  const potency = normalPotency(po);
  if (po !== undefined && !potency) notes.push(`${path}.potency could not be read (the ID of the reference series); no relative potency is given.`);
  // Area under the fitted curve (since 22 December 2026): two finite numbers, from below to.
  const ar = isObj(raw) ? raw.area : undefined;
  const area = normalArea(ar);
  if (ar !== undefined && !area) notes.push(`${path}.area could not be read (finite from and to, from below to); no area is given.`);
  const qn = isObj(raw) ? raw.quantities : undefined;
  const quantities = normalQuantities(qn);
  if (qn !== undefined && !quantities) notes.push(`${path}.quantities could not be read (1 to 5 entries with a name and a formula); no own quantities are given.`);
  const bs = isObj(raw) ? raw.bootstrap : undefined;
  const bootstrap = normalNlBootstrap(bs);
  if (bs !== undefined && bootstrap === undefined) notes.push(`${path}.bootstrap could not be read (a whole number from 200 to 5000); no bootstrap is run.`);
  if (bootstrap !== undefined && wg === 'power') notes.push(`${path}.bootstrap was left out: it is not offered with weights estimated from the data.`);
  const pd = isObj(raw) ? raw.predict : undefined;
  const predict = normalUnknowns(pd);
  if (pd !== undefined && !predict) notes.push(`${path}.predict could not be read (1 to 1000 finite numbers); no Y is read at chosen X.`);
  // A nonlinear mixed-effects model (since 24 December 2026): the parameters that vary between subjects; the other analysis options do not apply to it.
  const mx = isObj(raw) ? raw.mixed : undefined;
  if (mx !== undefined) {
    const given = isObj(mx) && Array.isArray(mx.random) ? mx.random.filter((k): k is string => typeof k === 'string') : [];
    const random = normalRandom(given, model, xScale);
    if (!isObj(mx) || !Array.isArray(mx.random) || given.some((k) => !random.includes(k))) notes.push(`${path}.mixed.random could not be read in full (parameters of the curve); the parameters kept are ${random.join(', ')}.`);
    const dropped = ['irls', 'rout', 'compareWith', 'constraints', 'profile', 'weighting', 'unknowns', 'potency', 'area', 'quantities', 'bootstrap', 'predict', 'ecx'].filter((k) => isObj(raw) && raw[k] !== undefined);
    if (dropped.length > 0) notes.push(`${path} has a mixed-effects model, which has no ${dropped.join(', ')}; they were left out.`);
    return { model, xScale, ...log, mixed: { random } };
  }
  const irls = isObj(raw) ? raw.irls : undefined;
  if (irls !== undefined && irls !== true) notes.push(`${path}.irls could not be read (true); the fit is by least squares.`);
  if (irls === true) return irlsNonlinear({ model, xScale, ...log, ...irlsSteps(raw, path, notes), ...(okEcx ? { ecx } : {}), ...(constraints ? { constraints } : {}) });
  return { model, xScale, ...log, ...(rout !== undefined && !isWeighting(wg) ? { rout } : {}), ...(predict ? { predict } : {}), ...(area ? { area } : {}), ...(quantities ? { quantities } : {}), ...(bootstrap !== undefined && wg !== 'power' ? { bootstrap } : {}), ...(potency ? { potency } : {}), ...(okEcx ? { ecx } : {}), ...(okCompare ? { compareWith: cw as NonlinearTest['model'] } : {}), ...(constraints ? { constraints } : {}), ...(pf === true ? { profile: true } : {}), ...(cs === true ? { compareSeries: true as const } : {}), ...(isWeighting(wg) ? { weighting: wg } : {}), ...(unknowns && !isWeighting(wg) ? { unknowns } : {}) };
}

/** The settings of a logistic regression; an extra probability outside 0 to 100 is left out, with a note. */
function parseLogisticTest(raw: unknown, path: string, notes: string[]): LogisticTest {
  if (!isObj(raw)) {
    notes.push(`${path} could not be read; the analysis has the default settings.`);
    return {};
  }
  const xAt = raw.xAt;
  const ok = typeof xAt === 'number' && Number.isFinite(xAt) && xAt > 0 && xAt < 100;
  if (xAt !== undefined && !ok) notes.push(`${path}.xAt had an invalid value and was left out.`);
  const g = raw.grouped;
  const grouped = isObj(g) && typeof g.responders === 'string' && g.responders !== '' && typeof g.total === 'string' && g.total !== '' && g.responders !== g.total ? { responders: g.responders, total: g.total } : undefined;
  if (g !== undefined && !grouped) notes.push(`${path}.grouped could not be read and was left out.`);
  const link = raw.link === 'probit' || raw.link === 'cloglog' ? raw.link : undefined;
  if (raw.link !== undefined && raw.link !== 'logit' && !link) notes.push(`${path}.link had an invalid value and was left out.`);
  if (raw.firth !== undefined && typeof raw.firth !== 'boolean') notes.push(`${path}.firth could not be read and was left out.`);
  const firth = raw.firth === true && !grouped;
  if (raw.quasi !== undefined && typeof raw.quasi !== 'boolean') notes.push(`${path}.quasi could not be read and was left out.`);
  else if (raw.quasi === true && !grouped) notes.push(`${path}.quasi was left out: it is for grouped data.`);
  const quasi = raw.quasi === true && !!grouped;
  return { ...(ok ? { xAt } : {}), ...(firth ? { firth: true } : {}), ...(grouped ? { grouped } : {}), ...(grouped && link ? { link } : {}), ...(quasi ? { quasi: true as const } : {}) };
}

/**
 * The settings of a multiple regression. Without a variable to explain they cannot be used: they are dropped, with a note, and the analysis asks for
 * them again; predictors that cannot be read are dropped too (every other variable is then a predictor). IDs that are not in the table are kept: the
 * analysis says so when it is opened.
 */
function parseMultipleTest(raw: unknown, path: string, notes: string[]): MultipleTest | undefined {
  if (!isObj(raw) || typeof raw.dependent !== 'string' || raw.dependent === '') {
    notes.push(`${path} could not be read; the settings must be chosen again.`);
    return undefined;
  }
  const dependent = raw.dependent;
  const origin = raw.origin === true;
  if (raw.origin !== undefined && typeof raw.origin !== 'boolean') notes.push(`${path}.origin could not be read; the model has an intercept.`);
  const w = raw.power;
  let power = typeof w === 'number' && (w === 1 || Y_POWERS.includes(w)) ? w : 1;
  if (w !== undefined && !(typeof w === 'number' && (w === 1 || Y_POWERS.includes(w)))) notes.push(`${path}.power could not be read (one of -2, -1, -0.5, 0, 0.5, 1 and 2); the variable is fitted as it is.`);
  if (origin && power !== 1) {
    notes.push(`${path}.power was left out: a power is not fitted through the origin.`);
    power = 1;
  }
  const logistic = raw.logistic === true;
  if (raw.logistic !== undefined && typeof raw.logistic !== 'boolean') notes.push(`${path}.logistic could not be read (true or false); the model is least squares.`);
  if (logistic && (origin || power !== 1)) {
    notes.push(`${path}.origin and power were left out: a logistic regression has neither.`);
    power = 1;
  }
  const poisson = !logistic && raw.poisson === true;
  if (raw.poisson !== undefined && typeof raw.poisson !== 'boolean') notes.push(`${path}.poisson could not be read (true or false); the model is least squares.`);
  if (poisson && (origin || power !== 1)) {
    notes.push(`${path}.origin and power were left out: a Poisson regression has neither.`);
    power = 1;
  }
  const gamma = !logistic && !poisson && raw.gamma === true;
  if (raw.gamma !== undefined && typeof raw.gamma !== 'boolean') notes.push(`${path}.gamma could not be read (true or false); the model is least squares.`);
  if (gamma && (origin || power !== 1)) {
    notes.push(`${path}.origin and power were left out: a Gamma regression has neither.`);
    power = 1;
  }
  const multinomial = !logistic && !poisson && !gamma && raw.multinomial === true;
  if (raw.multinomial !== undefined && typeof raw.multinomial !== 'boolean') notes.push(`${path}.multinomial could not be read (true or false); the model is least squares.`);
  if (multinomial && (origin || power !== 1)) {
    notes.push(`${path}.origin and power were left out: a multinomial regression has neither.`);
    power = 1;
  }
  const ordinal = !logistic && !poisson && !gamma && !multinomial && raw.ordinal === true;
  if (raw.ordinal !== undefined && typeof raw.ordinal !== 'boolean') notes.push(`${path}.ordinal could not be read (true or false); the model is least squares.`);
  if (ordinal && (origin || power !== 1)) {
    notes.push(`${path}.origin and power were left out: an ordinal regression has neither.`);
    power = 1;
  }
  const cox = !logistic && !poisson && !gamma && !multinomial && !ordinal && raw.cox === true;
  if (raw.cox !== undefined && typeof raw.cox !== 'boolean') notes.push(`${path}.cox could not be read (true or false); the model is least squares.`);
  if (cox && (origin || power !== 1)) {
    notes.push(`${path}.origin and power were left out: a Cox regression has neither.`);
    power = 1;
  }
  const event = cox && typeof raw.event === 'string' && raw.event !== '' && raw.event !== dependent ? raw.event : undefined;
  if (raw.event !== undefined && !cox) notes.push(`${path}.event was left out: it is for a Cox regression.`);
  else if (cox && event === undefined) notes.push(`${path}.event could not be read (the ID of the variable that holds the event, not the time); choose it in Options.`);
  const reference = multinomial && typeof raw.reference === 'number' && Number.isFinite(raw.reference) ? raw.reference : undefined;
  if (raw.reference !== undefined && reference === undefined) notes.push(`${path}.reference ${multinomial ? 'could not be read (a number: a value of the variable explained); the smallest value is the reference' : 'was left out: it is for a multinomial regression'}.`);
  const offset = poisson && typeof raw.offset === 'string' && raw.offset !== '' && raw.offset !== dependent ? raw.offset : undefined;
  if (raw.offset !== undefined && !poisson) notes.push(`${path}.offset was left out: it is for a Poisson regression.`);
  else if (poisson && raw.offset !== undefined && offset === undefined) notes.push(`${path}.offset could not be read (the ID of a variable that is not the one explained); the counts are not offset.`);
  const family: 'quasipoisson' | 'negbin' | undefined = poisson && raw.family === 'quasipoisson' ? 'quasipoisson' : poisson && raw.family === 'negbin' ? 'negbin' : undefined;
  if (raw.family !== undefined && raw.family !== 'poisson' && family === undefined) notes.push(`${path}.family ${poisson ? 'could not be read (quasipoisson or negbin); the counts are Poisson' : 'was left out: it is for a Poisson regression'}.`);
  const cgRaw = raw.calibrationGroups;
  const cg = logistic ? keptCalibrationGroups(cgRaw) : undefined;
  if (cgRaw !== undefined && !(logistic && (cg !== undefined || cgRaw === 10))) notes.push(`${path}.calibrationGroups ${logistic ? 'could not be read (a whole number from 4 to 20); ten groups are used' : 'was left out: it is for a logistic regression'}.`);
  const extra = logistic ? { logistic: true as const, ...(cg !== undefined ? { calibrationGroups: cg } : {}) } : gamma ? { gamma: true as const } : multinomial ? { multinomial: true as const, ...(reference !== undefined ? { reference } : {}) } : ordinal ? { ordinal: true as const } : cox ? { cox: true as const, ...(event ? { event } : {}) } : poisson ? { poisson: true as const, ...(offset ? { offset } : {}), ...(family ? { family } : {}) } : { ...(origin ? { origin: true as const } : {}), ...(power !== 1 ? { power } : {}) };
  const plain = !logistic && !poisson && !gamma && !multinomial && !ordinal && !cox;
  if (raw.interactions !== undefined && raw.interactions !== true && raw.interactions !== false) notes.push(`${path}.interactions could not be read (true or false); there are no interactions.`);
  if (raw.interactions === true && (!plain || origin)) notes.push(`${path}.interactions was left out: it is for a least-squares fit with an intercept.`);
  const inter = raw.interactions === true && plain && !origin ? { interactions: true as const } : {};
  const p = raw.predictors;
  if (p === undefined) return { dependent, ...extra, ...inter };
  const predictors = Array.isArray(p) ? p.filter((x): x is string => typeof x === 'string' && x !== '' && x !== dependent) : [];
  if (!Array.isArray(p) || predictors.length === 0 || predictors.length !== p.length || new Set(predictors).size !== predictors.length) {
    notes.push(`${path}.predictors could not be read; every other variable is a predictor.`);
    return { dependent, ...extra, ...inter };
  }
  return { dependent, predictors, ...extra, ...inter };
}

/**
 * The settings of a linear regression: only the origin, a polynomial (`degree` 2 to 10) and a `power` of Y are written; anything else is the usual line,
 * with a note when it was not a setting this version knows. A power with the origin is dropped, with a note: the server fits no power of Y through the origin.
 */
function parseRegressionTest(raw: unknown, path: string, notes: string[]): { regression?: RegressionTest } {
  if (!isObj(raw) || (raw.origin !== undefined && typeof raw.origin !== 'boolean')) {
    notes.push(`${path} could not be read; the line has an intercept.`);
    return {};
  }
  const d = raw.degree;
  const degree = typeof d === 'number' && Number.isInteger(d) && d >= 1 && d <= MAX_POLYNOMIAL_DEGREE ? d : undefined;
  if (d !== undefined && degree === undefined) notes.push(`${path}.degree could not be read (a whole number from 1 to ${MAX_POLYNOMIAL_DEGREE}); the line is straight.`);
  const w = raw.power;
  let power = typeof w === 'number' && (w === 1 || Y_POWERS.includes(w)) ? w : undefined;
  if (w !== undefined && power === undefined) notes.push(`${path}.power could not be read (one of -2, -1, -0.5, 0, 0.5, 1 and 2); Y is fitted as it is.`);
  const origin = raw.origin === true;
  if (origin && power !== undefined && power !== 1) {
    notes.push(`${path}.power was left out: a power of Y is not fitted through the origin.`);
    power = undefined;
  }
  // The model to compare with (since 21 December 2026): its origin and degree; one that cannot be read, or that is the model fitted, is left out with a note.
  const cw = raw.compareWith;
  let compareWith: RegressionTest['compareWith'];
  if (cw !== undefined) {
    const cd = isObj(cw) ? cw.degree : undefined;
    const ok = isObj(cw) && (cw.origin === undefined || typeof cw.origin === 'boolean') && (cd === undefined || (typeof cd === 'number' && Number.isInteger(cd) && cd >= 1 && cd <= MAX_POLYNOMIAL_DEGREE));
    if (ok) compareWith = { origin: cw.origin === true, ...(typeof cd === 'number' && cd > 1 ? { degree: cd } : {}) };
    else notes.push(`${path}.compareWith could not be read (an origin and a degree from 1 to ${MAX_POLYNOMIAL_DEGREE}); no model is compared.`);
  }
  const wg = raw.weighting;
  if (wg !== undefined && !isWeighting(wg)) notes.push(`${path}.weighting could not be read (1/y, 1/y2, 1/x, 1/x2 or power); the fit is not weighted.`);
  const uk = raw.unknowns;
  const unknowns = normalUnknowns(uk);
  if (uk !== undefined && !unknowns) notes.push(`${path}.unknowns could not be read (1 to 1000 finite numbers); no unknowns are read off the line.`);
  const rb = raw.robust;
  const robust = normalRobust(rb);
  if (rb !== undefined && !robust) notes.push(`${path}.robust could not be read (huber or bisquare); no robust fit is made.`);
  const rout = normalRout(raw.rout);
  if (raw.rout !== undefined && rout === undefined) notes.push(`${path}.rout could not be read (a percent above 0 and at most 10); no outliers are removed.`);
  if (raw.irls !== undefined && raw.irls !== true) notes.push(`${path}.irls could not be read (true); the fit is by least squares.`);
  const sm = raw.smooth;
  if (sm !== undefined && sm !== true) notes.push(`${path}.smooth could not be read (true); no smooth trend is made.`);
  const smoothMethod = raw.smoothMethod === 'loess' ? ('loess' as const) : undefined;
  if (raw.smoothMethod !== undefined && smoothMethod === undefined) notes.push(`${path}.smoothMethod could not be read (loess); the spline is used.`);
  const smoothK = normalSmoothK(raw.smoothK);
  if (raw.smoothK !== undefined && smoothK === undefined) notes.push(`${path}.smoothK could not be read (a whole number from 4 to 50); k = 10 is used.`);
  const smoothSpan = normalSmoothSpan(raw.smoothSpan);
  if (raw.smoothSpan !== undefined && smoothSpan === undefined) notes.push(`${path}.smoothSpan could not be read (0.1 to 1); the span 0.75 is used.`);
  const sg = raw.segmented;
  if (sg !== undefined && sg !== true) notes.push(`${path}.segmented could not be read (true); no segmented regression is made.`);
  const segmentedAt = normalSegmentedAt(raw.segmentedAt);
  if (raw.segmentedAt !== undefined && segmentedAt === undefined) notes.push(`${path}.segmentedAt could not be read (a number); the breakpoint is searched.`);
  if (raw.segmentedJump !== undefined && raw.segmentedJump !== true) notes.push(`${path}.segmentedJump could not be read (true); no jump is fitted.`);
  if (raw.compareLines !== undefined && raw.compareLines !== true) notes.push(`${path}.compareLines could not be read (true); the lines are not compared.`);
  const qs = raw.quantiles;
  const quantiles = normalQuantiles(qs);
  if (qs !== undefined && !quantiles) notes.push(`${path}.quantiles could not be read (1 to 9 numbers above 0 and below 1); no quantile regression is made.`);
  // Growth curves (since 24 December 2026): the random effects; no other option goes with them.
  const gw = raw.growth;
  const growth = isObj(gw) && (gw.random === 'slope' || gw.random === 'intercept') ? { random: gw.random as 'slope' | 'intercept' } : undefined;
  if (gw !== undefined && !growth) notes.push(`${path}.growth could not be read (random: slope or intercept); no growth curves are fitted.`);
  if (growth) {
    const dropped = Object.keys(raw).filter((k) => k !== 'growth' && !(k === 'origin' && raw.origin !== true));
    if (dropped.length > 0) notes.push(`${path} has growth curves, which have no ${dropped.join(', ')}; they were left out.`);
    return { regression: { origin: false, growth } };
  }
  const test = normalRegressionTest({ origin, ...(raw.irls === true ? { irls: true as const, ...irlsSteps(raw, path, notes) } : {}), ...(rout !== undefined ? { rout } : {}), ...(raw.compareLines === true ? { compareLines: true as const } : {}), ...(sm === true ? { smooth: true as const, ...(smoothMethod ? { smoothMethod } : {}), ...(smoothK !== undefined ? { smoothK } : {}), ...(smoothSpan !== undefined ? { smoothSpan } : {}) } : {}), ...(sg === true ? { segmented: true as const, ...(segmentedAt !== undefined ? { segmentedAt } : {}), ...(raw.segmentedJump === true ? { segmentedJump: true as const } : {}) } : {}), ...(quantiles ? { quantiles } : {}), ...(robust ? { robust } : {}), ...(degree !== undefined ? { degree } : {}), ...(power !== undefined ? { power } : {}), ...(isWeighting(wg) ? { weighting: wg } : {}), ...(compareWith ? { compareWith } : {}), ...(unknowns ? { unknowns } : {}) });
  if (sm === true && !test.smooth) notes.push(`${path}.smooth was left out: a smooth trend is not made from a weighted fit.`);
  if (sg === true && !test.segmented) notes.push(`${path}.segmented was left out: a segmented regression is not made from a weighted fit.`);
  if (raw.compareLines === true && !test.compareLines) notes.push(`${path}.compareLines was left out: lines are compared for a straight line with an intercept, fitted to Y as it is, without weights.`);
  if (quantiles && !test.quantiles) notes.push(`${path}.quantiles was left out: a quantile regression is for a straight line fitted to Y as it is, without weights.`);
  if (rout !== undefined && test.rout === undefined) notes.push(`${path}.rout was left out: ROUT is not offered with weights or a power of Y.`);
  if (robust && !test.robust) notes.push(`${path}.robust was left out: a robust fit is for a straight line fitted to Y as it is, without weights.`);
  if (unknowns && !test.unknowns) notes.push(`${path}.unknowns was left out: unknowns are read off a straight line fitted to Y as it is, without weights.`);
  if (isWeighting(wg) && !test.weighting) notes.push(`${path}.weighting was left out: fixed weights are not used with a power of Y.`);
  if (compareWith && !test.compareWith) notes.push(`${path}.compareWith was left out: it is the model fitted, or a line through the origin with a power of Y.`);
  return regressionTestWritten(test) ? { regression: test } : {};
}

/** The settings of the area under the curve; a baseline that is not a finite number is reset to 0, with a note. */
function parseAucTest(raw: unknown, path: string, notes: string[]): AucTest {
  const { pick } = testReader(raw, DEFAULT_AUC_TEST, path, notes);
  return { baseline: pick('baseline', (v): v is number => typeof v === 'number' && Number.isFinite(v)) };
}

/** The settings of a Bland-Altman analysis; a scale that cannot be read is "difference", an error ratio that is not above 0 or a Passing-Bablok setting that is not true is left out, with a note. */
function parseBlandTest(raw: unknown, path: string, notes: string[]): BlandTest {
  const { r, pick } = testReader(raw, DEFAULT_BLAND_TEST, path, notes);
  const out: BlandTest = { scale: pick('scale', oneOf<BlandTest['scale']>('difference', 'ratio')) };
  if (r.deming !== undefined) {
    if (typeof r.deming === 'number' && Number.isFinite(r.deming) && r.deming > 0) out.deming = r.deming;
    else notes.push(`${path}.deming had an invalid value (an error ratio above 0) and was left out.`);
  }
  if (r.passingBablok !== undefined) {
    if (r.passingBablok === true) out.passingBablok = true;
    else if (r.passingBablok !== false) notes.push(`${path}.passingBablok had an invalid value and was left out.`);
  }
  if (r.regressionLimits !== undefined) {
    if (r.regressionLimits === true) out.regressionLimits = true;
    else if (r.regressionLimits !== false) notes.push(`${path}.regressionLimits had an invalid value and was left out.`);
  }
  if (r.bootstrap !== undefined) {
    const k = normalBootstrap(r.bootstrap);
    if (k === undefined) notes.push(`${path}.bootstrap had an invalid value (a whole number from 200 to 10000) and was left out.`);
    else if (out.deming === undefined && out.passingBablok !== true) notes.push(`${path}.bootstrap was left out: it gives intervals to the Deming or Passing-Bablok regression, and neither is asked for.`);
    else out.bootstrap = k;
  }
  return out;
}

/** The settings of a ROC curve; a direction that cannot be read is "higher", a cutoff that is not a finite number is left out, with a note. */
function parseRocTest(raw: unknown, path: string, notes: string[]): RocTest {
  const { pick } = testReader(raw, DEFAULT_ROC_TEST, path, notes);
  const direction = pick('direction', oneOf<RocTest['direction']>('higher', 'lower'));
  const cutoff = isObj(raw) ? raw.cutoff : undefined;
  const ok = typeof cutoff === 'number' && Number.isFinite(cutoff);
  if (cutoff !== undefined && !ok) notes.push(`${path}.cutoff had an invalid value and was left out.`);
  const pa = isObj(raw) ? raw.partialAuc : undefined;
  const paOk = isObj(pa) && validPartialRange({ from: pa.from, to: pa.to });
  if (pa !== undefined && !paOk) notes.push(`${path}.partialAuc had an invalid value and was left out.`);
  return { direction, ...(ok ? { cutoff } : {}), ...(paOk ? { partialAuc: { from: pa.from as number, to: pa.to as number } } : {}) };
}

/** The settings of a log-rank analysis; a setting that cannot be read takes its default, with a note. */
/** The parametric survival model of a log-rank analysis: one of the four distributions, or left out with a note. */
function readParametric(raw: unknown, path: string, notes: string[]): { parametric?: SurvivalDistribution } {
  if (!isObj(raw) || raw.parametric === undefined) return {};
  if (raw.parametric === 'weibull' || raw.parametric === 'lognormal' || raw.parametric === 'loglogistic' || raw.parametric === 'exponential') return { parametric: raw.parametric };
  notes.push(`${path}.parametric had an invalid value and was left out.`);
  return {};
}

function parseLogRankTest(raw: unknown, path: string, notes: string[]): LogRankTest {
  const { pick } = testReader(raw, DEFAULT_LOGRANK_TEST, path, notes);
  const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const read = (key: 'rmstTau' | 'riskStep'): { [k in typeof key]?: number } => {
    if (!isObj(raw) || raw[key] === undefined) return {};
    if (positive(raw[key])) return { [key]: raw[key] };
    notes.push(`${path}.${key} had an invalid value and was left out.`);
    return {};
  };
  return { weights: pick('weights', oneOf<LogRankTest['weights']>('logrank', 'peto', 'gehan', 'trend')), ...read('rmstTau'), ...read('riskStep'), ...readParametric(raw, path, notes), ...(isObj(raw) && typeof raw.reference === 'string' && raw.reference !== '' ? { reference: raw.reference } : {}) };
}

/** The settings of a contingency analysis; a setting that cannot be read takes its default, with a note (a response that is not an ID is left out). */
function parseContingencyTest(raw: unknown, path: string, notes: string[]): ContingencyTest {
  const { r, pick } = testReader(raw, DEFAULT_CONTINGENCY_TEST, path, notes);
  const out: ContingencyTest = {
    procedure: pick('procedure', oneOf<ContingencyTest['procedure']>('response_rate', 'two_by_two', 'table_test', 'proportion_trend')),
    interval: pick('interval', oneOf<ContingencyTest['interval']>('clopper_pearson', 'wilson', 'agresti_coull')),
    comparison: pick('comparison', oneOf<ContingencyTest['comparison']>('fisher', 'chisq')),
  };
  if (r.response !== undefined) {
    if (typeof r.response === 'string' && r.response !== '') out.response = r.response;
    else notes.push(`${path}.response had an invalid value and was left out (the first row is the response).`);
  }
  return out;
}

/** The settings of a test of three or more groups; a setting that cannot be read takes its default, with a note (a post-test the procedure does not allow too). */
function parseMultiGroupTest(raw: unknown, path: string, notes: string[]): MultiGroupTest {
  const { pick } = testReader(raw, DEFAULT_MULTI_GROUP_TEST, path, notes);
  const procedure = pick('procedure', oneOf<MultiGroupTest['procedure']>('anova', 'kruskal'));
  const variances = pick('variances', oneOf<MultiGroupTest['variances']>('classic', 'welch'));
  const postHoc = pick('postHoc', oneOf<MultiGroupTest['postHoc']>('tukey', 'games_howell', 'pairwise_t', 'dunn', 'conover', 'none'));
  const off = (raw as Record<string, unknown> | null)?.estimation === false ? { estimation: false } : {};
  if (!MULTI_GROUP_INFO[procedure].postHoc.includes(postHoc)) {
    notes.push(`${path}.postHoc: ${postHoc} does not go with ${procedure}; ${MULTI_GROUP_INFO[procedure].postHoc[0]} is used.`);
    return { procedure, variances, postHoc: MULTI_GROUP_INFO[procedure].postHoc[0], ...off };
  }
  return { procedure, variances, postHoc, ...off };
}

/** Stored survival options merged over the defaults; a level outside 0 to 1 or an unknown method falls back. */
function parseSurvival(raw: unknown): SurvivalOptions {
  const r = isObj(raw) ? raw : {};
  return {
    band: typeof r.band === 'boolean' ? r.band : DEFAULT_SURVIVAL.band,
    level: typeof r.level === 'number' && r.level > 0 && r.level < 1 ? r.level : DEFAULT_SURVIVAL.level,
    method: r.method === 'plain' || r.method === 'loglog' ? r.method : DEFAULT_SURVIVAL.method,
    atRisk: typeof r.atRisk === 'boolean' ? r.atRisk : DEFAULT_SURVIVAL.atRisk,
    eventSymbols: typeof r.eventSymbols === 'boolean' ? r.eventSymbols : DEFAULT_SURVIVAL.eventSymbols,
    errorBars: typeof r.errorBars === 'boolean' ? r.errorBars : DEFAULT_SURVIVAL.errorBars,
  };
}

/** Enum-valued style keys; an invalid stored value is dropped (the default applies) and noted. */
const STYLE_ENUMS: Record<string, readonly string[]> = {
  symbolShape: SYMBOL_SHAPES.map((o) => o.value),
  lineStyle: LINE_STYLE_VALUES,
  errorDirection: ['both', 'positive', 'negative'],
  errorCap: ['bar', 'none'],
  axisBinding: ['primary', 'secondary'],
  pointLabelSource: ['rowTitle', 'value'],
  pointLabelPlacement: ['above-right', 'above', 'below', 'left', 'right', 'centre', 'custom'],
  pointLabelCollision: ['keep', 'hide', 'repel'],
};

const LABEL_BOOLEANS = ['showPointLabels', 'pointLabelLeader', 'pointLabelBold', 'pointLabelItalic'] as const;
const LABEL_RANGES: Record<string, { min: number; max: number }> = {
  pointLabelFontSizePt: LABEL_FONT_LIMITS,
  pointLabelOffsetXPt: LABEL_OFFSET_LIMITS,
  pointLabelOffsetYPt: LABEL_OFFSET_LIMITS,
};

/** Label keys: wrong types are dropped (the default applies), out-of-range numbers are clamped. */
function cleanLabelKeys(out: Obj, path: string, notes: string[]): void {
  const reset = (key: string) => {
    delete out[key];
    notes.push(`${path}.${key} had an invalid value and was reset to the default.`);
  };
  const has = (key: string) => Object.prototype.hasOwnProperty.call(out, key);
  for (const key of LABEL_BOOLEANS) if (has(key) && typeof out[key] !== 'boolean') reset(key);
  for (const [key, r] of Object.entries(LABEL_RANGES)) {
    if (!has(key)) continue;
    const v = out[key];
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = Math.min(r.max, Math.max(r.min, v));
    else reset(key);
  }
  if (has('pointLabelColor') && out.pointLabelColor !== null) {
    const c = out.pointLabelColor;
    if (!isHex(c)) reset('pointLabelColor');
  }
  if (has('pointLabelDecimals') && out.pointLabelDecimals !== null) {
    const d = out.pointLabelDecimals;
    if (typeof d === 'number' && Number.isFinite(d)) {
      out.pointLabelDecimals = Math.min(LABEL_DECIMALS_LIMITS.max, Math.max(LABEL_DECIMALS_LIMITS.min, Math.round(d)));
    } else reset('pointLabelDecimals');
  }
}

/** The one pipeline every raw defaults/style/override object passes through. */
function cleanStyle(raw: unknown, path: string, notes: string[]): Obj {
  const out: Obj = isObj(raw) ? checkSettings(raw, STYLE_SCHEMA, path, notes) : {};
  for (const [key, allowed] of Object.entries(STYLE_ENUMS)) {
    if (!Object.prototype.hasOwnProperty.call(out, key)) continue;
    const v = out[key];
    if (typeof v === 'string' && allowed.includes(v)) continue;
    delete out[key];
    notes.push(`${path}.${key} had an invalid value and was reset to the default.`);
  }
  for (const key of OPACITY_KEYS) if (typeof out[key] === 'number') out[key] = Math.min(1, Math.max(0, out[key] as number));
  cleanLabelKeys(out, path, notes);
  const { style, dropped } = sanitizeFillKeys(out);
  for (const key of dropped) notes.push(`${path}.${key} had an invalid value and was reset to the default.`);
  return style;
}

/** Style keys that hold an opacity: a number outside 0 to 1 is pulled to the nearest end. */
const OPACITY_KEYS = ['barOpacity', 'barBorderOpacity', 'symbolFillOpacity', 'symbolBorderOpacity', 'errorOpacity', 'lineOpacity'] as const;

/** Override maps keyed by group or object ID; non-object entries and __proto__ are skipped. */
function cleanOverrideMap(raw: unknown, path: string, notes: string[]): Record<Id, Obj> {
  const out: Record<Id, Obj> = {};
  if (!isObj(raw)) return out;
  for (const key of Object.keys(raw)) {
    if (key === '__proto__' || !isObj(raw[key])) continue;
    out[key] = cleanStyle(raw[key], `${path}.${key}`, notes);
  }
  return out;
}

function parseLayer(l: Obj, lp: string, notes: string[]): ChartLayer {
  const style = cleanStyle(l.style, `${lp}.style`, notes);
  const groupOverrides = cleanOverrideMap(l.groupOverrides, `${lp}.groupOverrides`, notes);
  const objectOverrides = cleanOverrideMap(l.objectOverrides, `${lp}.objectOverrides`, notes);
  let summary: SummarySpec;
  const groupSummary: Record<Id, Partial<SummarySpec>> = {};
  if (isObj(l.summary)) {
    summary = sanitizeSummary(l.summary);
    if (Object.keys(sanitizeSummaryPatch(l.summary)).length < Object.keys(l.summary).length) {
      notes.push(`${lp}.summary had invalid entries that were reset to the defaults.`);
    }
    if (isObj(l.groupSummary)) {
      for (const gid of Object.keys(l.groupSummary)) {
        if (gid === '__proto__' || !isObj(l.groupSummary[gid])) continue;
        const patch = sanitizeSummaryPatch(l.groupSummary[gid]);
        if (Object.keys(patch).length < Object.keys(l.groupSummary[gid] as Obj).length) {
          notes.push(`${lp}.groupSummary.${gid} had invalid entries that were dropped.`);
        }
        if (Object.keys(patch).length > 0) groupSummary[gid] = patch;
      }
    }
  } else {
    summary = sanitizeSummary(undefined);
  }
  return {
    style,
    groupOverrides,
    objectOverrides,
    summary,
    groupSummary,
  } as ChartLayer;
}

/** Display names are strings keyed by object ID; anything else is dropped and noted. */
function cleanDisplayNames(raw: unknown, path: string, notes: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (raw === undefined) return out;
  if (!isObj(raw)) {
    notes.push(`${path} was not a list of names and was reset.`);
    return out;
  }
  for (const key of Object.keys(raw)) {
    if (key === '__proto__') continue;
    if (typeof raw[key] === 'string') out[key] = raw[key] as string;
    else notes.push(`${path}.${key} was not text and was dropped.`);
  }
  return out;
}

const finiteOr = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Annotations: every field checked; an entry that cannot be read, or repeats an ID, is dropped and noted. */
/**
 * The entries of a list of a chart or page, read one by one: an entry that is not an object, has no ID or one used before, or that
 * `readOne` cannot read (null) is dropped, with a note. A list that is not a list is reset, with a note; a missing list is empty.
 */
function cleanList<T extends { id: string }>(raw: unknown, path: string, notes: string[], readOne: (o: Obj & { id: string }, at: string) => T | null): T[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    notes.push(`${path} was not a list and was reset.`);
    return [];
  }
  const out: T[] = [];
  const seen = new Set<string>();
  raw.forEach((o, i) => {
    const at = `${path}[${i}]`;
    const item = isObj(o) && typeof o.id === 'string' && o.id !== '' && !seen.has(o.id) ? readOne(o as Obj & { id: string }, at) : null;
    if (!item) {
      notes.push(`${at} could not be read and was dropped.`);
      return;
    }
    seen.add(item.id);
    out.push(item);
  });
  return out;
}

export function cleanAnnotations(raw: unknown, path: string, notes: string[]): Chart['annotations'] {
  return cleanList(raw, path, notes, (a, at) => {
    const text = typeof a.text === 'string' ? a.text : typeof a.text === 'number' && Number.isFinite(a.text) ? String(a.text) : '';
    const color = isHex(a.color) ? a.color : '#000000';
    const size = finiteOr(a.fontSizePt, 24);
    // A data anchor needs at least one value on the axes; without one the text stays where the page puts it.
    const hasX = typeof a.x === 'number' && Number.isFinite(a.x);
    const hasY = typeof a.y === 'number' && Number.isFinite(a.y);
    if (a.anchor === 'data' && !hasX && !hasY) notes.push(`${at} was anchored to data without a value and was placed on the page.`);
    return {
      id: a.id,
      text,
      xFrac: clamp(a.xFrac, 0, 1, 0.5),
      yFrac: clamp(a.yFrac, 0, 1, 0.5),
      fontSizePt: size > 0 ? size : 24,
      color,
      opacity: clamp(a.opacity, 0, 1, 1),
      ...(a.anchor === 'data' && (hasX || hasY) ? { anchor: 'data' as const, ...(hasX ? { x: a.x as number } : {}), ...(hasY ? { y: a.y as number } : {}) } : {}),
      // The look of the text: each is optional and written only when it is not the default; a value that cannot be read is left out.
      ...(a.bold === true ? { bold: true } : {}),
      ...(a.italic === true ? { italic: true } : {}),
      ...(a.underline === true ? { underline: true } : {}),
      ...(typeof a.fontFamily === 'string' && FONT_FAMILIES.some((f) => f.value === a.fontFamily) ? { fontFamily: a.fontFamily } : {}),
      ...(a.align === 'center' || a.align === 'right' ? { align: a.align } : {}),
      ...(typeof a.lineSpacing === 'number' && Number.isFinite(a.lineSpacing) ? { lineSpacing: Math.min(ANNOTATION_LINE_SPACING.max, Math.max(ANNOTATION_LINE_SPACING.min, a.lineSpacing)) } : {}),
    };
  });
}

const DRAWING_SHAPES: ReadonlyArray<Drawing['shape']> = ['line', 'ellipse', 'rect', 'arc'];
const LINE_ENDS: ReadonlyArray<LineEnd> = ['none', 'arrow', 'bar', 'tick', 'tickFlip'];

/**
 * Drawing objects (shapes and lines): every field checked, each optional one written only when it is not the default; an entry without
 * a readable ID, shape or points, or one that repeats an ID, is dropped and noted. `page` (a layout) never anchors an object to data.
 */
export function cleanDrawings(raw: unknown, path: string, notes: string[], page = false): Drawing[] {
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const frac = (v: unknown) => drawingFraction(v as number);
  const point = (v: unknown): DrawingPoint | null => (isObj(v) && num(v.xFrac) && num(v.yFrac) ? { xFrac: frac(v.xFrac), yFrac: frac(v.yFrac), ...(!page && num(v.x) ? { x: v.x } : {}), ...(!page && num(v.y) ? { y: v.y } : {}) } : null);
  return cleanList(raw, path, notes, (d, at): Drawing | null => {
    const from = point(d.from);
    const to = point(d.to);
    if (!DRAWING_SHAPES.includes(d.shape as Drawing['shape']) || !from || !to) return null;
    const limit = (key: keyof typeof DRAWING_LIMITS, v: unknown) => (num(v) ? { [key]: clampDrawing(key, v) } : {});
    const end = (v: unknown) => (LINE_ENDS.includes(v as LineEnd) && v !== 'none' ? (v as LineEnd) : undefined);
    const line = d.shape === 'line';
    const start = line ? end(d.start) : undefined;
    const finish = line ? end(d.end) : undefined;
    const anchored = !page && d.anchor === 'data' && [from, to].every((q) => q.x !== undefined || q.y !== undefined);
    if (!page && d.anchor === 'data' && !anchored) notes.push(`${at} was anchored to data without values and was placed on the page.`);
    const plain = (q: DrawingPoint): DrawingPoint => ({ xFrac: q.xFrac, yFrac: q.yFrac });
    return {
      id: d.id,
      shape: d.shape as Drawing['shape'],
      from: anchored ? from : plain(from),
      to: anchored ? to : plain(to),
      ...(anchored ? { anchor: 'data' as const } : {}),
      ...(line && (d.route === 'hv' || d.route === 'vh') ? { route: d.route } : {}),
      ...(start ? { start } : {}),
      ...(finish ? { end: finish } : {}),
      ...(line ? limit('endSizePt', d.endSizePt) : {}),
      ...(d.shape === 'rect' ? limit('cornerPt', d.cornerPt) : {}),
      color: isHex(d.color) ? d.color : '#000000',
      opacity: clamp(d.opacity, 0, 1, 1),
      widthPt: num(d.widthPt) ? clampDrawing('widthPt', d.widthPt) : 1,
      lineStyle: LINE_STYLE_VALUES.includes(d.lineStyle as LineStyle) ? (d.lineStyle as LineStyle) : 'solid',
      ...((d.shape === 'ellipse' || d.shape === 'rect') && isHex(d.fill) ? { fill: d.fill, ...(num(d.fillOpacity) ? { fillOpacity: clamp(d.fillOpacity, 0, 1, 1) } : {}) } : {}),
      ...(line && typeof d.text === 'string'
        ? {
            text: d.text,
            ...limit('fontSizePt', d.fontSizePt),
            ...(isHex(d.textColor) ? { textColor: d.textColor } : {}),
            ...(typeof d.fontFamily === 'string' && FONT_FAMILIES.some((f) => f.value === d.fontFamily) ? { fontFamily: d.fontFamily } : {}),
            ...(d.bold === true ? { bold: true } : {}),
            ...(d.italic === true ? { italic: true } : {}),
            ...(d.textSide === 'below' ? { textSide: 'below' as const } : {}),
            ...limit('textGapPt', d.textGapPt),
          }
        : {}),
    };
  });
}

/** Reference lines: every field checked; an entry that cannot be read (or repeats an ID) is dropped and noted. */
function cleanReferenceLines(raw: unknown, path: string, notes: string[]): Chart['referenceLines'] {
  return cleanList(raw, path, notes, (l, at): Chart['referenceLines'][number] | null => {
    if ((l.axis !== 'x' && l.axis !== 'y') || typeof l.value !== 'number' || !Number.isFinite(l.value)) return null;
    const width = finiteOr(l.widthPt, 2);
    // A binding to a result is read whole or not at all: the line then keeps its value.
    const vf = l.valueFrom;
    const from = isObj(vf) && RESULT_STATS.some((s) => s.id === vf.stat) && typeof vf.groupId === 'string' && vf.groupId !== '' ? { stat: vf.stat as ResultStat, groupId: vf.groupId } : undefined;
    if (vf !== undefined && vf !== null && !from) notes.push(`${at}.valueFrom could not be read and was dropped.`);
    // An oblique line needs both numbers; with one of them unreadable it is a line at its value, as before, and says so.
    const oblique = typeof l.slope === 'number' && Number.isFinite(l.slope) && typeof l.intercept === 'number' && Number.isFinite(l.intercept);
    if ((l.slope !== undefined || l.intercept !== undefined) && !oblique) notes.push(`${at} had a slope or an intercept that could not be read; it is a line at its value.`);
    return {
      id: l.id,
      axis: l.axis,
      value: l.value,
      ...(oblique ? { slope: l.slope as number, intercept: l.intercept as number } : from ? { valueFrom: from } : {}),
      color: isHex(l.color) ? l.color : '#000000',
      widthPt: width > 0 && width <= 40 ? width : 2,
      style: LINE_STYLE_VALUES.find((v) => v === l.style) ?? 'dashed',
      opacity: clamp(l.opacity, 0, 1, 1),
      label: typeof l.label === 'string' ? l.label : '',
      showLabel: l.showLabel === true,
      ...(l.labelAt === 'start' ? { labelAt: 'start' as const } : {}),
      ...(l.onTop === true ? { onTop: true } : {}),
    };
  });
}

/** Shaded regions: every field checked; an entry that cannot be read (or repeats an ID) is dropped and noted. */
function cleanRegions(raw: unknown, path: string, notes: string[]): Chart['regions'] {
  return cleanList(raw, path, notes, (r): Chart['regions'][number] | null => {
    if ((r.axis !== 'x' && r.axis !== 'y') || typeof r.from !== 'number' || !Number.isFinite(r.from) || typeof r.to !== 'number' || !Number.isFinite(r.to)) return null;
    return {
      id: r.id,
      axis: r.axis,
      from: r.from,
      to: r.to,
      color: isHex(r.color) ? r.color : '#4f81bd',
      opacity: clamp(r.opacity, 0, 1, 0.25),
      label: typeof r.label === 'string' ? r.label : '',
      showLabel: r.showLabel === true,
    };
  });
}


/**
 * Data sets taken from other tables. An entry that cannot be read, or a data set listed twice, refuses the file (which
 * of two copies is meant would be a guess). An entry whose table or data set no longer exists is dropped, with a note: the
 * data set is gone, so the graph never showed it.
 */
function parseExtraGroups(raw: unknown, path: string, tables: DataTable[], notes: string[]): Chart['extraGroups'] {
  if (raw === undefined) return [];
  const seen = new Set<string>();
  const out: Chart['extraGroups'] = [];
  arr(raw, path).forEach((e, i) => {
    const ep = `${path}[${i}]`;
    const o = obj(e, ep);
    const tableId = str(o.tableId, `${ep}.tableId`);
    const groupId = str(o.groupId, `${ep}.groupId`);
    const table = tables.find((t) => t.id === tableId);
    const key = JSON.stringify([tableId, groupId]);
    if (seen.has(key)) fail(ep, 'lists the same data set twice');
    seen.add(key);
    if (!table || !table.groups.some((g) => g.id === groupId)) {
      notes.push(`${ep} named a data set that does not exist (${table ? 'missing data set' : 'missing data table'}) and was dropped.`);
      return;
    }
    out.push({ tableId, groupId, ...(Number.isInteger(o.slot) && (o.slot as number) >= 0 ? { slot: o.slot as number } : {}) });
  });
  return out;
}

function parseChart(raw: unknown, path: string, tables: DataTable[], notes: string[]): Chart {
  const c0 = obj(raw, path);
  const dataTableId = str(c0.dataTableId, `${path}.dataTableId`);
  if (!tables.some((t) => t.id === dataTableId)) fail(`${path}.dataTableId`, 'refers to a missing data table');
  if (typeof c0.type !== 'string' || !CHART_TYPES.some((t) => t.type === c0.type)) fail(`${path}.type`, `must be one of ${CHART_TYPES.map((t) => t.type).join(', ')}`);
  const base = createChart(dataTableId, undefined, c0.type as ChartType);
  // Styles and layers have their own checks below.
  const c = checkSettings(c0, CHART_SCHEMA, path, notes);
  // The print width of earlier builds (docs/FILE_FORMAT.md): not read, and not written back.
  delete c.printWidthMm;
  // Comparison brackets joined to data sets were removed (14 November 2026): those of an older file are dropped, with a note. Brackets are now drawn with Graphics.
  if (Array.isArray(c.brackets) && c.brackets.length > 0) notes.push(`${path}.brackets: ${c.brackets.length} comparison bracket${c.brackets.length === 1 ? ' was' : 's were'} dropped; draw brackets with Graphics on the graph's toolbar.`);
  delete c.brackets;
  // Merged over the defaults: a value that is missing or not valid takes the default.
  const defaults = cleanStyle(c.defaults, `${path}.defaults`, notes);
  // A graph has one data layer (see dataLayer in model/graph/style.ts); migrate.ts cut a file's others, with a note.
  const rawLayers = arr(c.layers, `${path}.layers`);
  if (rawLayers.length === 0) fail(`${path}.layers`, 'must contain at least one layer');
  const layers = [parseLayer(obj(rawLayers[0], `${path}.layers[0]`), `${path}.layers[0]`, notes)];
  const legendIn = isObj(c.legend) ? c.legend : {};
  const chart: Chart = {
    ...base,
    ...(c as Partial<Chart>),
    // No larger than the editor allows: a huge size from a hand-edited file would make an export fail or hang.
    widthPx: typeof c.widthPx === 'number' ? Math.min(CHART_PX_MAX, c.widthPx) : base.widthPx,
    heightPx: typeof c.heightPx === 'number' ? Math.min(CHART_PX_MAX, c.heightPx) : base.heightPx,
    groupOrder: sanitizeOrder(c.groupOrder),
    hiddenGroupIds: Array.isArray(c.hiddenGroupIds) ? c.hiddenGroupIds.filter((id): id is string => typeof id === 'string') : [],
    survival: parseSurvival(c.survival),
    extraGroups: parseExtraGroups(c.extraGroups, `${path}.extraGroups`, tables, notes),
    aspect: c.aspect === '4:3' || c.aspect === '3:4' || c.aspect === '1:1' ? c.aspect : 'free',
    paletteId: typeof c.paletteId === 'string' ? (paletteById(c.paletteId) ? c.paletteId : (notes.push(`${path}.paletteId names a palette this version does not have ("${c.paletteId}"); the default palette is used.`), DEFAULT_PALETTE_ID)) : null,
    ...sanitizeLook(c, base),
    xAxis: sanitizeAxis({ ...base.xAxis, ...(isObj(c.xAxis) ? c.xAxis : {}) }, base.xAxis),
    yAxis: sanitizeAxis({ ...base.yAxis, ...(isObj(c.yAxis) ? c.yAxis : {}) }, base.yAxis),
    y2Axis: sanitizeAxis({ ...base.y2Axis, ...(isObj(c.y2Axis) ? c.y2Axis : {}) }, base.y2Axis),
    legend: {
      ...base.legend,
      ...withoutLegendLayout(legendIn),
      keyShape: legendIn.keyShape === 'square' ? 'square' : 'rectangle',
      hiddenGroupIds: Array.isArray(legendIn.hiddenGroupIds) ? legendIn.hiddenGroupIds.filter((id): id is string => typeof id === 'string') : [],
      ...sanitizeLegendLayout(legendIn),
    },
    // `bySubject` of older files (dots grouped by subject) was removed and is not read.
    jitter: (({ bySubject: _bySubject, ...j }) => ({ ...base.jitter, ...j }))(isObj(c.jitter) ? c.jitter : {}),
    defaults: { ...DEFAULT_STYLE, ...defaults },
    displayNames: cleanDisplayNames(c.displayNames, `${path}.displayNames`, notes),
    annotations: cleanAnnotations(c.annotations, `${path}.annotations`, notes),
    ...((drawings) => (drawings.length > 0 ? { drawings } : {}))(cleanDrawings(c.drawings, `${path}.drawings`, notes)),
    comparisons: sanitizeComparisons(c.comparisons),
    referenceLines: cleanReferenceLines(c.referenceLines, `${path}.referenceLines`, notes),
    regions: cleanRegions(c.regions, `${path}.regions`, notes),
    ...(c.equalUnits === true ? { equalUnits: true } : { equalUnits: undefined }),
    layerStyles: (() => {
      const r = sanitizeLayerStyles(c.layerStyles);
      if (r.dropped > 0) notes.push(`${path}.layerStyles: ${r.dropped} setting${r.dropped === 1 ? '' : 's'} could not be read and ${r.dropped === 1 ? 'was' : 'were'} dropped.`);
      return r.styles;
    })(),
    hiddenLayerIds: Array.isArray(c.hiddenLayerIds) ? c.hiddenLayerIds.filter((id): id is string => typeof id === 'string') : [],
    rangeExcludedLayerIds: Array.isArray(c.rangeExcludedLayerIds) ? c.rangeExcludedLayerIds.filter((id): id is string => typeof id === 'string') : [],
    layerOrder: Array.isArray(c.layerOrder) ? [...new Set(c.layerOrder.filter((id): id is string => typeof id === 'string'))] : [],
    layers,
  };
  // A highlight this version does not know is dropped.
  const highlight = highlightOf(c.highlight);
  if (highlight) chart.highlight = highlight;
  else delete chart.highlight;
  if (!(chart.widthPx > 0) || !(chart.heightPx > 0)) fail(`${path}`, 'must have positive widthPx and heightPx');
  return chart;
}

/** Parses a project file; notes lists values that were sanitised on load. */
export function parseProjectWithNotes(text: string): { project: Project; notes: string[] } {
  const notes: string[] = [];
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Invalid project file: not valid JSON.');
  }
  const env = obj(json, 'file');
  if (env.format !== FORMAT) fail('format', `must be "${FORMAT}"`);
  const p = upgradeToCurrent(env, notes);
  migrateShape(p, notes);
  const rawTables = arr(p.dataTables, 'project.dataTables');
  checkProjectSize(rawTables);
  const dataTables = rawTables.map((t, i) => parseTable(t, `project.dataTables[${i}]`));
  const tableIds = new Set(dataTables.map((t) => t.id));
  if (tableIds.size !== dataTables.length) fail('project.dataTables', 'has two tables with the same ID');
  const charts = arr(p.charts, 'project.charts').map((c, i) => parseChart(c, `project.charts[${i}]`, dataTables, notes));
  if (new Set(charts.map((c) => c.id)).size !== charts.length) fail('project.charts', 'has two graphs with the same ID');
  if (dataTables.length === 0) fail('project.dataTables', 'must contain at least one table');
  // Analyses refer to tables by ID. Each must be readable and have an ID of its own, or the file is refused. One whose table no
  // longer exists is dropped, with a note (its results were of that table). A confidence level that cannot be read is reset, with a note.
  const analyses: Analysis[] = [];
  const analysisIds = new Set<string>();
  arr(p.analyses === undefined ? [] : p.analyses, 'project.analyses').forEach((a, i) => {
    const ap = `project.analyses[${i}]`;
    const o = obj(a, ap);
    const id = str(o.id, `${ap}.id`);
    if (id === '') fail(`${ap}.id`, 'must not be empty');
    if (analysisIds.has(id)) fail(`${ap}.id`, 'is duplicated');
    analysisIds.add(id);
    // A short-lived development build had the estimation plot as an analysis of its own; it is now a tab of the tests of groups.
    if (o.kind === 'estimation') {
      notes.push(`${ap} ("${typeof o.name === 'string' ? o.name : 'Estimation plot'}") was an estimation plot analysis, which is now a tab of the tests of two groups and of three or more groups, and was dropped.`);
      return;
    }
    if (o.kind !== 'descriptive' && o.kind !== 'regression' && o.kind !== 'curvefit' && o.kind !== 'survival' && o.kind !== 'onesample' && o.kind !== 'twogroup' && o.kind !== 'multigroup' && o.kind !== 'correlation' && o.kind !== 'contingency' && o.kind !== 'matched' && o.kind !== 'logrank' && o.kind !== 'nonlinear' && o.kind !== 'logistic' && o.kind !== 'multiple' && o.kind !== 'auc' && o.kind !== 'roc' && o.kind !== 'bland' && o.kind !== 'outliers' && o.kind !== 'repeated' && o.kind !== 'assumptions' && o.kind !== 'twoway') fail(`${ap}.kind`, 'must be descriptive, regression, onesample, twogroup, multigroup, correlation, contingency, matched, logrank, nonlinear, logistic, multiple, auc, roc, bland, outliers, repeated, assumptions or twoway (curvefit and survival are read from older files)');
    // Files written before 29 November 2026 may hold curve fits (now a linear regression: the straight line of lm in R) and survival summaries (no longer an analysis).
    if (o.kind === 'survival') {
      notes.push(`${ap} ("${typeof o.name === 'string' ? o.name : 'Survival summary'}") was a survival summary, which is no longer an analysis, and was dropped.`);
      return;
    }
    if (o.kind === 'curvefit' && o.model !== undefined && o.model !== 'linear') notes.push(`${ap} ("${typeof o.name === 'string' ? o.name : 'Curve fit'}") was a fit of the model "${String(o.model)}"; curve fits are now a linear regression (a straight line, calculated by R), so it was read as one.`);
    const kind: AnalysisKind = o.kind === 'curvefit' ? 'regression' : o.kind;
    const dataTableId = str(o.dataTableId, `${ap}.dataTableId`);
    const table = dataTables.find((t) => t.id === dataTableId);
    if (!table) {
      notes.push(`${ap} ("${typeof o.name === 'string' ? o.name : kind}") was of a data table that does not exist and was dropped.`);
      return;
    }
    let level = 0.95;
    if (o.level !== undefined) {
      if (typeof o.level === 'number' && o.level > 0 && o.level < 1) level = o.level;
      else notes.push(`${ap}.level had an invalid value and was reset to 0.95.`);
    }
    const name = typeof o.name === 'string' && o.name !== '' ? o.name : analysisTypeInfo(kind).label;
    const highlight = highlightOf(o.highlight);
    if (kind === 'descriptive') {
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes) });
      return;
    }
    if (kind === 'onesample') {
      if (table.kind !== 'column' && table.kind !== 'grouped') fail(`${ap}.dataTableId`, 'must be a column table (or a grouped table) for a one-sample test');
      // A test without settings has not been run yet: its view asks for them.
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(o.test === undefined ? {} : { test: parseOneSampleTest(o.test, `${ap}.test`, notes) }) });
      return;
    }
    if (kind === 'twogroup') {
      if (table.kind !== 'column' && table.kind !== 'grouped') fail(`${ap}.dataTableId`, 'must be a column table (or a grouped table) for a test of two groups');
      // A test without settings has not been run yet: its view asks for them.
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(o.twoGroup === undefined ? {} : { twoGroup: parseTwoGroupTest(o.twoGroup, `${ap}.twoGroup`, notes) }) });
      return;
    }
    if (kind === 'correlation') {
      if (table.kind !== 'xy' && table.kind !== 'column' && table.kind !== 'grouped') fail(`${ap}.dataTableId`, 'must be an XY, column or grouped table for a correlation');
      // A correlation without settings has not been run yet: its view asks for them.
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(o.correlation === undefined ? {} : { correlation: parseCorrelationTest(o.correlation, `${ap}.correlation`, notes) }) });
      return;
    }
    if (kind === 'matched') {
      if (table.kind !== 'column' && table.kind !== 'contingency') fail(`${ap}.dataTableId`, 'must be a column table (or a contingency table of pair counts) for matched binary outcomes');
      // An analysis without settings has not been run yet: its view asks for them.
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(o.matched === undefined ? {} : { matched: parseMatchedTest(o.matched, `${ap}.matched`, notes) }) });
      return;
    }
    if (kind === 'twoway') {
      if (table.kind !== 'grouped') fail(`${ap}.dataTableId`, 'must be a grouped table for a two-way ANOVA');
      // An analysis without settings has not been run yet: its view asks for them.
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(o.twoWay === undefined ? {} : { twoWay: parseTwoWayTest(o.twoWay, `${ap}.twoWay`, notes) }) });
      return;
    }
    if (kind === 'outliers') {
      if (table.kind !== 'column') fail(`${ap}.dataTableId`, 'must be a column table for outliers');
      // An analysis without settings has not been run yet: its view asks for them.
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(o.outliers === undefined ? {} : { outliers: parseOutliersTest(o.outliers, `${ap}.outliers`, notes) }) });
      return;
    }
    if (kind === 'assumptions') {
      if (table.kind !== 'column') fail(`${ap}.dataTableId`, 'must be a column table for assumption checks');
      // An analysis without settings has not been run yet: its view asks for them.
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(o.assumptions === undefined ? {} : { assumptions: parseAssumptionsTest(o.assumptions, `${ap}.assumptions`, notes) }) });
      return;
    }
    if (kind === 'repeated') {
      if (table.kind !== 'column') fail(`${ap}.dataTableId`, 'must be a column table for a repeated-measures analysis');
      // An analysis without settings has not been run yet: its view asks for them.
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(o.repeated === undefined ? {} : { repeated: parseRepeatedTest(o.repeated, `${ap}.repeated`, notes) }) });
      return;
    }
    if (kind === 'nonlinear') {
      if (table.kind !== 'xy') fail(`${ap}.dataTableId`, 'must be an XY table for a nonlinear regression');
      // An analysis without settings has not been run yet: its view asks for them.
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(o.nonlinear === undefined ? {} : { nonlinear: parseNonlinearTest(o.nonlinear, `${ap}.nonlinear`, notes) }) });
      return;
    }
    if (kind === 'logistic' || kind === 'auc' || kind === 'roc' || kind === 'bland') {
      if (table.kind !== 'xy') fail(`${ap}.dataTableId`, kind === 'logistic' ? 'must be an XY table for a logistic regression' : kind === 'roc' ? 'must be an XY table for a ROC curve' : kind === 'bland' ? 'must be an XY table for a Bland-Altman analysis' : 'must be an XY table for the area under the curve');
      // An analysis without settings has not been run yet: its view asks for them.
      const settings = kind === 'logistic' ? (o.logistic === undefined ? {} : { logistic: parseLogisticTest(o.logistic, `${ap}.logistic`, notes) }) : kind === 'bland' ? (o.bland === undefined ? {} : { bland: parseBlandTest(o.bland, `${ap}.bland`, notes) }) : kind === 'roc' ? (o.roc === undefined ? {} : { roc: parseRocTest(o.roc, `${ap}.roc`, notes) }) : o.auc === undefined ? {} : { auc: parseAucTest(o.auc, `${ap}.auc`, notes) };
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...settings });
      return;
    }
    if (kind === 'multiple') {
      if (table.kind !== 'column' && table.kind !== 'xy') fail(`${ap}.dataTableId`, 'must be a column or XY table for a multiple regression');
      // An analysis without settings has not been run yet: its view asks for them.
      const multiple = o.multiple === undefined ? undefined : parseMultipleTest(o.multiple, `${ap}.multiple`, notes);
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(multiple ? { multiple } : {}) });
      return;
    }
    if (kind === 'logrank') {
      if (table.kind !== 'survival') fail(`${ap}.dataTableId`, 'must be a survival table for a log-rank test');
      // An analysis without settings has not been run yet: its view asks for them.
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(o.logRank === undefined ? {} : { logRank: parseLogRankTest(o.logRank, `${ap}.logRank`, notes) }) });
      return;
    }
    if (kind === 'contingency') {
      if (table.kind !== 'contingency') fail(`${ap}.dataTableId`, 'must be a contingency table for a contingency analysis');
      // An analysis without settings has not been run yet: its view asks for them.
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(o.contingency === undefined ? {} : { contingency: parseContingencyTest(o.contingency, `${ap}.contingency`, notes) }) });
      return;
    }
    if (kind === 'multigroup') {
      if (table.kind !== 'column' && table.kind !== 'grouped') fail(`${ap}.dataTableId`, 'must be a column table (or a grouped table) for a test of three or more groups');
      // A test without settings has not been run yet: its view asks for them.
      analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...parseDisplayOptions(o, ap, notes), ...(o.multiGroup === undefined ? {} : { multiGroup: parseMultiGroupTest(o.multiGroup, `${ap}.multiGroup`, notes) }) });
      return;
    }
    // A linear regression applies to an XY table; its result, when there is one, is read like the other analyses'.
    if (table.kind !== 'xy') fail(`${ap}.dataTableId`, 'must be an XY table for a linear regression');
    analyses.push({ id, name, ...(highlight ? { highlight } : {}), kind, dataTableId, level, ...(o.kind === 'regression' ? { ...parseDisplayOptions(o, ap, notes), ...(o.regression === undefined ? {} : parseRegressionTest(o.regression, `${ap}.regression`, notes)) } : {}) });
  });
  migrateRead({ dataTables, charts }, notes);
  // A link refers to another graph: one to a graph that is missing, to itself, or round in a circle back to itself is dropped.
  // Only the graph's own link is judged: a graph further along whose link is broken loses that link, not this one.
  const linkOf = new Map(charts.map((c) => [c.id, typeof c.linkedTo === 'string' ? c.linkedTo : undefined]));
  for (const [ci, c] of charts.entries()) {
    const target = c.linkedTo;
    if (target === undefined) continue;
    let at: string | undefined = typeof target === 'string' && linkOf.has(target) ? target : c.id;
    const seen = new Set<string>();
    while (at !== undefined && at !== c.id && !seen.has(at)) {
      seen.add(at);
      at = linkOf.get(at);
    }
    if (at === c.id) {
      notes.push(`project.charts[${ci}].linkedTo ("${c.name}") referred to a graph that is missing, to itself or round in a circle; the link was removed.`);
      delete c.linkedTo;
    }
  }
  // Layouts refer to graphs by ID: a panel whose graph is gone is emptied, with a note. A layout must be an object with an ID.
  const chartIds = new Set(charts.map((c) => c.id));
  const layouts: Layout[] = arr(p.layouts === undefined ? [] : p.layouts, 'project.layouts').map((l, li) => {
    const lp = `project.layouts[${li}]`;
    const o = obj(l, lp);
    const id = str(o.id, `${lp}.id`);
    const made = sanitizeLayout(o, defaultLayout(id, typeof o.name === 'string' && o.name.trim() !== '' ? o.name.trim() : 'Layout', { showTitle: false }));
    // A part of an analysis on the page is kept when its analysis exists and has such parts; otherwise it is dropped and its panel emptied.
    const keptResults = (made.results ?? []).filter((r, ri) => {
      const a = analyses.find((x) => x.id === r.analysisId);
      if (a && hasResultTexts(a.kind)) return true;
      notes.push(`${lp}.results[${ri}] was a part of an analysis that is missing or has no such parts and was dropped.`);
      return false;
    });
    const resultIds = new Set(keptResults.map((r) => r.id));
    const panels = made.panels.map((pid, pi) => {
      if (pid === null || chartIds.has(pid) || resultIds.has(pid)) return pid;
      notes.push(`${lp}.panels[${pi}] referred to a graph that is missing and was emptied.`);
      return null;
    });
    // The texts of the page are checked as a graph's are; a page has no axes, so a text is always placed on the page.
    const annotations = cleanAnnotations(o.annotations, `${lp}.annotations`, notes).map(({ anchor: _a, x: _x, y: _y, ...rest }) => rest);
    const drawings = cleanDrawings(o.drawings, `${lp}.drawings`, notes, true);
    const { annotations: _raw, drawings: _rawDrawings, results: _rawResults, ...withoutTexts } = made;
    return { ...withoutTexts, panels, ...(keptResults.length > 0 ? { results: keptResults } : {}), ...(annotations.length > 0 ? { annotations } : {}), ...(drawings.length > 0 ? { drawings } : {}) };
  });
  if (new Set(layouts.map((l) => l.id)).size !== layouts.length) fail('project.layouts', 'has two layouts with the same ID');
  // A chart type that does not suit its table's type (a hand-edited file) is switched to the table's default chart
  // type, so a graph is never drawn with the wrong reading of the columns.
  for (const [ci, c] of charts.entries()) {
    const kind = dataTables.find((t) => t.id === c.dataTableId)?.kind ?? 'column';
    if (!chartTypeSuits(c.type, kind)) {
      const fixed = defaultChartTypeFor(kind);
      notes.push(`project.charts[${ci}].type ("${c.name}") was a ${c.type} chart of a ${kind} table; it was changed to ${fixed}.`);
      c.type = fixed;
      c.layers = c.layers.map((l) => ({ ...l, style: { ...l.style, ...TYPE_PRESETS[fixed] } }));
    }
  }
  const project: Project = {
    id: str(p.id, 'project.id'),
    name: typeof p.name === 'string' ? p.name : 'Untitled project',
    dataTables,
    charts,
    ...(analyses.length > 0 ? { analyses } : {}),
    ...(layouts.length > 0 ? { layouts } : {}),
  };
  return { project, notes };
}

export const parseProject = (text: string): Project => parseProjectWithNotes(text).project;

/** What the recovery copy kept in the browser holds: nothing, a project (with what was reset on reading it), or text this build cannot read. */
export type AutosaveRead = { kind: 'none' } | { kind: 'restored'; project: Project; notes: string[] } | { kind: 'unreadable' };

export function readAutosave(): AutosaveRead {
  let text: string | null = null;
  try {
    text = localStorage.getItem(AUTOSAVE_KEY);
  } catch {
    return { kind: 'none' };
  }
  if (!text) return { kind: 'none' };
  try {
    return { kind: 'restored', ...parseProjectWithNotes(text) };
  } catch {
    return { kind: 'unreadable' };
  }
}

export function loadAutosave(): Project | null {
  const r = readAutosave();
  return r.kind === 'restored' ? r.project : null;
}

/**
 * Keeps a copy of the autosave as it was when the app started, apart from the one that the next edits will overwrite. Text that this build
 * cannot read (a newer version, an earlier shape of the tables, a damaged copy) goes under a key of its own, which no later start replaces:
 * it may be the only copy of someone's work.
 */
export function backupAutosave(read?: AutosaveRead): BackupOutcome {
  let text: string | null;
  try {
    text = localStorage.getItem(AUTOSAVE_KEY);
  } catch {
    return 'none'; // storage is unavailable: nothing to protect
  }
  if (!text) return 'none';
  // The text is parsed once at start-up: the caller that has read it (readAutosave) passes the result, which says whether this build can read it.
  let readable = true;
  if (read) readable = read.kind === 'restored';
  else {
    try {
      parseProject(text);
    } catch {
      readable = false;
    }
  }
  try {
    if (readable) {
      // The project is loaded from this text, so a backup that cannot be written loses nothing.
      localStorage.setItem(AUTOSAVE_BACKUP_KEY, text);
      return 'kept';
    }
    const earlier = localStorage.getItem(AUTOSAVE_UNREADABLE_KEY);
    if (earlier === text) return 'kept';
    // A different text already set aside may be other work: it is never replaced.
    if (earlier) return 'held';
    localStorage.setItem(AUTOSAVE_UNREADABLE_KEY, text);
    return 'kept';
  } catch {
    // Unreadable text that could not be set aside: the next autosave would overwrite the only copy.
    return readable ? 'kept' : 'held';
  }
}

/**
 * What backupAutosave did. "held": text this build cannot read could not be set aside (storage refused it, or the place for it
 * holds other work), so it must not be overwritten.
 */
export type BackupOutcome = 'none' | 'kept' | 'held';
