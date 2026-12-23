import { isObj } from '../../../util/isObj';
import { need, num, readColumn, readInterval, readNum, readTestReply, ShapeError, str, strings, type RInterval, type RNum } from '../rReply';

/** Reading the reply of R to a ROC curve (protocol 1, procedure "roc", scripts/plumber2.R), on the readers of rReply.ts. */

/** A proportion with its Clopper-Pearson interval: x of n. */
export interface RocProportion {
  x: number;
  n: number;
  value: RNum;
  interval: RInterval;
}

/** The classification of the points at a cutoff, and the measures of it. */
export interface RocMeasures {
  /** The cutoff: a score at or beyond it, in the direction of the analysis, is called positive. */
  cutoff?: RNum;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  sensitivity: RocProportion;
  specificity: RocProportion;
  ppv: RocProportion;
  npv: RocProportion;
  accuracy: RocProportion;
  positiveLikelihoodRatio: RNum;
  negativeLikelihoodRatio: RNum;
  youdenJ: RNum;
}

/** The points of the curve, from (0, 0) to (1, 1): the false positive rate, the true positive rate and the cutoff that gives them (none at the first). */
interface RocCurve {
  fpr: number[];
  tpr: number[];
  threshold: number[];
}

/** The partial area under the curve over a range of the false positive rate: the area, McClish's standardised value, and their percentile bootstrap intervals (contract 77). */
export interface PartialAuc {
  from: number;
  to: number;
  area: RNum;
  standardised: RNum;
  areaInterval: RInterval;
  standardisedInterval: RInterval;
  replicates: number;
}

export interface RocResult {
  id: string;
  n: number;
  positives?: number;
  negatives?: number;
  direction?: 'higher' | 'lower';
  /** The area under the curve, the Mann-Whitney statistic U, and DeLong's standard error, interval and z test of AUC = 0.5. */
  auc?: RNum;
  u?: RNum;
  se?: RNum;
  interval?: RInterval;
  z?: RNum;
  p?: RNum;
  curve?: RocCurve;
  /** The cutoff that maximises Youden's J, with its measures. */
  youden?: RocMeasures;
  /** The measures at the cutoff of the options (absent when none was asked for). */
  atCutoff?: RocMeasures;
  partialAuc?: PartialAuc;
  unavailable?: string;
  unavailableCode?: 'too_few_points' | 'not_binary' | 'constant_y' | 'error';
  warnings: string[];
  output: string;
}

const readProportion = (v: unknown, at: string): RocProportion => {
  if (!isObj(v)) throw new ShapeError(at);
  return { x: need(num(v.x), `${at}.x`), n: need(num(v.n), `${at}.n`), value: readNum(v.value, `${at}.value`), interval: readInterval(v.interval, `${at}.interval`) };
};

const readMeasures = (v: unknown, at: string): RocMeasures => {
  if (!isObj(v)) throw new ShapeError(at);
  return {
    ...(v.cutoff !== undefined ? { cutoff: readNum(v.cutoff, `${at}.cutoff`) } : {}),
    tp: need(num(v.tp), `${at}.tp`), fp: need(num(v.fp), `${at}.fp`), tn: need(num(v.tn), `${at}.tn`), fn: need(num(v.fn), `${at}.fn`),
    sensitivity: readProportion(v.sensitivity, `${at}.sensitivity`), specificity: readProportion(v.specificity, `${at}.specificity`),
    ppv: readProportion(v.ppv, `${at}.ppv`), npv: readProportion(v.npv, `${at}.npv`), accuracy: readProportion(v.accuracy, `${at}.accuracy`),
    positiveLikelihoodRatio: readNum(v.positiveLikelihoodRatio, `${at}.positiveLikelihoodRatio`), negativeLikelihoodRatio: readNum(v.negativeLikelihoodRatio, `${at}.negativeLikelihoodRatio`),
    youdenJ: readNum(v.youdenJ, `${at}.youdenJ`),
  };
};

function readResult(g: unknown, i: number): RocResult {
  const at = `results[${i}]`;
  if (!isObj(g)) throw new ShapeError(at);
  const out: RocResult = { id: need(str(g.id), `${at}.id`), n: need(num(g.n), `${at}.n`), warnings: strings(g.warnings), output: str(g.output) ?? '' };
  if (typeof g.positives === 'number') out.positives = g.positives;
  if (typeof g.negatives === 'number') out.negatives = g.negatives;
  if (g.direction === 'higher' || g.direction === 'lower') out.direction = g.direction;
  for (const k of ['auc', 'u', 'se', 'z', 'p'] as const) if (g[k] !== undefined) out[k] = readNum(g[k], `${at}.${k}`);
  if (g.interval !== undefined) out.interval = readInterval(g.interval, `${at}.interval`);
  if (isObj(g.curve)) out.curve = { fpr: readColumn(g.curve.fpr, `${at}.curve.fpr`), tpr: readColumn(g.curve.tpr, `${at}.curve.tpr`), threshold: readColumn(g.curve.threshold, `${at}.curve.threshold`) };
  if (g.youden !== undefined) out.youden = readMeasures(g.youden, `${at}.youden`);
  if (g.atCutoff !== undefined) out.atCutoff = readMeasures(g.atCutoff, `${at}.atCutoff`);
  if (isObj(g.partialAuc)) {
    const p = g.partialAuc, a = `${at}.partialAuc`;
    out.partialAuc = { from: need(num(p.from), `${a}.from`), to: need(num(p.to), `${a}.to`), area: readNum(p.area, `${a}.area`), standardised: readNum(p.standardised, `${a}.standardised`),
      areaInterval: readInterval(p.areaInterval, `${a}.areaInterval`), standardisedInterval: readInterval(p.standardisedInterval, `${a}.standardisedInterval`), replicates: need(num(p.replicates), `${a}.replicates`) };
  }
  if (typeof g.unavailable === 'string') out.unavailable = g.unavailable;
  const code = (['too_few_points', 'not_binary', 'constant_y', 'error'] as const).find((c) => c === g.unavailableCode);
  if (code) out.unavailableCode = code;
  return out;
}

/** The reply as typed values, or what about its shape this version cannot read. */
export const readRocReply = (reply: unknown) =>
  readTestReply(reply, ['roc'] as const, (o): { level: number; direction: 'higher' | 'lower'; cutoff?: number; partialAuc?: { from: number; to: number } } => ({
    level: need(num(o.level), 'options.level'),
    direction: o.direction === 'lower' ? 'lower' : 'higher',
    ...(typeof o.cutoff === 'number' ? { cutoff: o.cutoff } : {}),
    ...(isObj(o.partialAuc) && typeof o.partialAuc.from === 'number' && typeof o.partialAuc.to === 'number' ? { partialAuc: { from: o.partialAuc.from, to: o.partialAuc.to } } : {}),
  }), readResult);
export type RocReply = Extract<ReturnType<typeof readRocReply>, { ok: true }>['reply'];

/** What the ROC curve of a series is drawn from (chart/export/rocPlot.ts). */
export interface RocPlotFit {
  label: string;
  fpr: number[];
  tpr: number[];
  threshold: number[];
  auc: number;
  /** The point of the best cutoff and of the chosen cutoff: false positive rate, true positive rate and the cutoff. */
  best?: { fpr: number; tpr: number; cutoff: number };
  chosen?: { fpr: number; tpr: number; cutoff: number };
}
