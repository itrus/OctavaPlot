import type { SurvivalDistribution } from '../../types';
import type { SheetRow } from '../../project/resultSheet';
import { isObj } from '../../../util/isObj';
import { b, r, type Rich } from '../methods';
import { exact, fmt, n, pCell, pct, pText, span, spanExact } from '../report';
import { need, num, readInterval, readNum, ShapeError, str, type RInterval, type RNum } from '../rReply';

/**
 * Parametric survival models (contract 90, plan item 8.1): survival::survreg of the group, as an option of the log-rank analysis. Reading R's `parametric`
 * part, and what the sheet, the Interpretation and the R script say of it.
 */

export const SURVIVAL_DISTRIBUTIONS: readonly SurvivalDistribution[] = ['weibull', 'lognormal', 'loglogistic', 'exponential'];

/** What each distribution is called, and what the dialog says of it. */
export const SURVIVAL_DISTRIBUTION_INFO: Record<SurvivalDistribution, { label: string; word: string }> = {
  weibull: { label: 'Weibull (the hazard rises or falls steadily with time; also proportional hazards)', word: 'Weibull' },
  lognormal: { label: 'Log-normal (the hazard rises, then falls)', word: 'log-normal' },
  loglogistic: { label: 'Log-logistic (the hazard rises, then falls; heavier tail)', word: 'log-logistic' },
  exponential: { label: 'Exponential (a constant hazard; the Weibull with shape 1)', word: 'exponential' },
};

interface ParametricGroup {
  id: string;
  /** The model's median survival time with its delta-method interval. */
  median: { value: RNum; interval: RInterval };
  /** Absent for the reference group: the time of the group over the reference's (an accelerated-failure-time ratio, above 1 = longer survival). */
  timeRatio?: { value: RNum; interval: RInterval; z: RNum; p: RNum };
  /** Weibull and exponential only, where the model is also a proportional-hazards model: the hazard of the group over the reference's. */
  hazardRatio?: { value: RNum; interval: RInterval };
}

interface DistributionRow {
  name: SurvivalDistribution;
  logLik: RNum;
  parameters: number;
  aic: RNum;
  deltaAic: RNum;
}

export interface ParametricFit {
  distribution: SurvivalDistribution;
  groups: ParametricGroup[];
  logLik: RNum;
  parameters: number;
  aic: RNum;
  bic: RNum;
  /** The likelihood-ratio test of the groups (the model with no group against this one). */
  lrTest: { chiSquare: RNum; df: number; p: RNum };
  /** The scale (not for the exponential, where it is fixed at 1), and for the Weibull the shape 1 / scale. */
  scale?: { value: RNum; interval: RInterval };
  shape?: { value: RNum; interval: RInterval };
  /** The four distributions fitted to the same data, to compare by AIC. */
  distributions: DistributionRow[];
}

/** The model of R's reply, or why there is none. */
export type Parametric = ParametricFit | { distribution: SurvivalDistribution; unavailable: string };

const DISTRIBUTION = (v: unknown, at: string): SurvivalDistribution => need(SURVIVAL_DISTRIBUTIONS.find((d) => d === v), at);

export function readParametric(v: unknown, at: string): Parametric | undefined {
  if (v === undefined) return undefined;
  if (!isObj(v)) throw new ShapeError(at);
  const distribution = DISTRIBUTION(v.distribution, `${at}.distribution`);
  if (typeof v.unavailable === 'string') return { distribution, unavailable: v.unavailable };
  const iv = (x: unknown, w: string) => ({ value: readNum(isObj(x) ? x.value : undefined, `${w}.value`), interval: readInterval(isObj(x) ? x.interval : undefined, `${w}.interval`) });
  const lr = v.lrTest;
  if (!isObj(lr)) throw new ShapeError(`${at}.lrTest`);
  return {
    distribution,
    groups: (Array.isArray(v.groups) ? v.groups : []).map((g, k): ParametricGroup => {
      const w = `${at}.groups[${k}]`;
      if (!isObj(g)) throw new ShapeError(w);
      const tr = g.timeRatio;
      return {
        id: need(str(g.id), `${w}.id`),
        median: iv(g.median, `${w}.median`),
        ...(isObj(tr) ? { timeRatio: { ...iv(tr, `${w}.timeRatio`), z: readNum(tr.z, `${w}.timeRatio.z`), p: readNum(tr.p, `${w}.timeRatio.p`) } } : {}),
        ...(isObj(g.hazardRatio) ? { hazardRatio: iv(g.hazardRatio, `${w}.hazardRatio`) } : {}),
      };
    }),
    logLik: readNum(v.logLik, `${at}.logLik`),
    parameters: need(num(v.parameters), `${at}.parameters`),
    aic: readNum(v.aic, `${at}.aic`),
    bic: readNum(v.bic, `${at}.bic`),
    lrTest: { chiSquare: readNum(lr.chiSquare, `${at}.lrTest.chiSquare`), df: need(num(lr.df), `${at}.lrTest.df`), p: readNum(lr.p, `${at}.lrTest.p`) },
    ...(v.scale !== undefined ? { scale: iv(v.scale, `${at}.scale`) } : {}),
    ...(v.shape !== undefined ? { shape: iv(v.shape, `${at}.shape`) } : {}),
    distributions: (Array.isArray(v.distributions) ? v.distributions : []).map((d, k): DistributionRow => {
      const w = `${at}.distributions[${k}]`;
      if (!isObj(d)) throw new ShapeError(w);
      return { name: DISTRIBUTION(d.name, `${w}.name`), logLik: readNum(d.logLik, `${w}.logLik`), parameters: need(num(d.parameters), `${w}.parameters`), aic: readNum(d.aic, `${w}.aic`), deltaAic: readNum(d.deltaAic, `${w}.deltaAic`) };
    }),
  };
}

/** The fit when there is one. */
export const parametricFit = (p: Parametric | undefined): ParametricFit | undefined => (p && !('unavailable' in p) ? p : undefined);

type HasGroup = { group: { id: string } | undefined };
type Row<C> = (key: string, label: string, cell: (c: C) => string, full?: (c: C) => string, more?: Partial<SheetRow>) => SheetRow;

/** The rows of the sheet: each group's model median, time ratio and hazard ratio, then the scale, the likelihood-ratio test and the AIC of the distributions. */
export function parametricRows<C extends HasGroup>(p: ParametricFit, ref: string, labels: Record<string, string>, level: number, row: Row<C>, gap: (key: string) => SheetRow, only: (f: () => string) => (c: C) => string, precision: number): SheetRow[] {
  const word = SURVIVAL_DISTRIBUTION_INFO[p.distribution].word;
  const of = (c: C) => (c.group ? p.groups.find((x) => x.id === c.group?.id) : undefined);
  const L = pct(level);
  const hr = p.groups.some((x) => x.hazardRatio);
  return [
    gap('gpar'),
    row('pmed', `Median survival, ${word} model`, (c) => n(of(c)?.median.value, precision), (c) => exact(of(c)?.median.value)),
    row('pmedci', `${L} CI of the model median`, (c) => span(of(c)?.median.interval, precision), (c) => spanExact(of(c)?.median.interval)),
    row('ptr', `Time ratio (against ${labels[ref] ?? ref}; above 1 = longer survival)`, (c) => (c.group?.id === ref ? '1 (reference)' : of(c)?.timeRatio ? n(of(c)?.timeRatio?.value, precision) : ''), (c) => (of(c)?.timeRatio ? exact(of(c)?.timeRatio?.value) : '')),
    row('ptrci', `${L} CI of the time ratio`, (c) => (of(c)?.timeRatio ? span(of(c)?.timeRatio?.interval, precision) : ''), (c) => (of(c)?.timeRatio ? spanExact(of(c)?.timeRatio?.interval) : '')),
    row('ptrp', 'Wald test of the time ratio (P value)', (c) => (of(c)?.timeRatio ? pCell(of(c)?.timeRatio?.p.value ?? NaN) : ''), (c) => (of(c)?.timeRatio ? exact(of(c)?.timeRatio?.p) : '')),
    ...(hr
      ? [
          row('phr', `Hazard ratio, ${word} model (against ${labels[ref] ?? ref})`, (c) => (c.group?.id === ref ? '1 (reference)' : of(c)?.hazardRatio ? n(of(c)?.hazardRatio?.value, precision) : ''), (c) => (of(c)?.hazardRatio ? exact(of(c)?.hazardRatio?.value) : '')),
          row('phrci', `${L} CI of the hazard ratio`, (c) => (of(c)?.hazardRatio ? span(of(c)?.hazardRatio?.interval, precision) : ''), (c) => (of(c)?.hazardRatio ? spanExact(of(c)?.hazardRatio?.interval) : '')),
        ]
      : []),
    ...(p.shape ? [row('pshape', `Weibull shape (${L} CI ${span(p.shape.interval, precision)})`, only(() => n(p.shape?.value, precision)), only(() => exact(p.shape?.value)))] : []),
    ...(p.scale ? [row('pscale', `Scale (${L} CI ${span(p.scale.interval, precision)})`, only(() => n(p.scale?.value, precision)), only(() => exact(p.scale?.value)))] : []),
    row('plr', 'Likelihood-ratio test of the groups (chi-squared, df)', only(() => `${n(p.lrTest.chiSquare, precision)}, ${p.lrTest.df}`), only(() => exact(p.lrTest.chiSquare))),
    row('plrp', 'Likelihood-ratio test: P value', only(() => pCell(p.lrTest.p.value)), only(() => exact(p.lrTest.p))),
    row('paic', 'AIC of the model', only(() => n(p.aic, precision)), only(() => exact(p.aic))),
    ...p.distributions.map((d) => row(`paic-${d.name}`, `AIC, ${SURVIVAL_DISTRIBUTION_INFO[d.name].word}${d.name === p.distribution ? ' (the model)' : ''}`, only(() => n(d.aic, precision)), only(() => exact(d.aic)), { indent: true })),
  ];
}

/** The Interpretation's sentences about the model. */
export function parametricItems(p: ParametricFit, ref: string, labels: Record<string, string>, level: number, precision: number): Rich[] {
  const F = (v: number) => fmt(v, precision);
  const word = SURVIVAL_DISTRIBUTION_INFO[p.distribution].word;
  const name = (id: string) => b(labels[id] ?? id);
  const items: Rich[] = [];
  for (const x of p.groups) {
    if (!x.timeRatio) continue;
    const tr = x.timeRatio;
    const longer = tr.value.value > 1;
    items.push(r`${word[0].toUpperCase()}${word.slice(1)} model, ${name(x.id)} against ${name(ref)}: time ratio ${F(tr.value.value)} (${pct(level)} CI [${F(tr.interval[0].value)}, ${F(tr.interval[1].value)}], ${pText(tr.p.value)}); survival times ${tr.p.value <= 0.05 ? 'were' : 'were not statistically significantly'} ${longer ? 'longer' : 'shorter'}, by a factor of ${F(longer ? tr.value.value : 1 / tr.value.value)}${tr.p.value <= 0.05 ? '' : ' (an estimate; the interval holds 1)'}.${x.hazardRatio ? ` Hazard ratio ${F(x.hazardRatio.value.value)} (${pct(level)} CI [${F(x.hazardRatio.interval[0].value)}, ${F(x.hazardRatio.interval[1].value)}]).` : ''}`);
  }
  items.push([`The likelihood-ratio test of the groups in the ${word} model: chi-squared(${p.lrTest.df}) = ${F(p.lrTest.chiSquare.value)}, ${pText(p.lrTest.p.value)}.${p.shape ? ` The Weibull shape is ${F(p.shape.value.value)} (${pct(level)} CI ${F(p.shape.interval[0].value)} to ${F(p.shape.interval[1].value)}): the hazard ${p.shape.value.value > 1 ? 'rises' : p.shape.value.value < 1 ? 'falls' : 'is constant'} with time.` : ''}`]);
  const best = p.distributions.reduce((a, d) => (d.aic.value < a.aic.value ? d : a), p.distributions[0]);
  if (best) items.push([`By AIC the distribution that fits best is the ${SURVIVAL_DISTRIBUTION_INFO[best.name].word} (${F(best.aic.value)}); ${p.distributions.filter((d) => d !== best).map((d) => `${SURVIVAL_DISTRIBUTION_INFO[d.name].word} ${F(d.deltaAic.value - best.deltaAic.value)} higher`).join(', ')}. Differences of AIC under about 2 do not separate them.`]);
  return items;
}

/** The methods paragraph. */
export function parametricMethods(p: ParametricFit, level: number): Rich {
  const word = SURVIVAL_DISTRIBUTION_INFO[p.distribution].word;
  return r`A ${b('parametric survival model')} was fitted (${b('survreg')}, ${b(`${word} distribution`)}): the logarithm of the survival time is a constant plus a coefficient for each group (an ${b('accelerated failure time')} model), so the ${b('time ratio')} of a group is the exponential of its coefficient, with a Wald interval at ${b(pct(level))}. The ${b('median')} is the model's own, with a delta-method interval. ${p.distribution === 'weibull' || p.distribution === 'exponential' ? 'This distribution is also a proportional-hazards model, so a hazard ratio is given too (exp(−coefficient / scale)). ' : ''}The groups are tested by the likelihood ratio against a model with no group effect, and the four distributions are compared by AIC. Unlike the Kaplan-Meier curve, the model gives a survival time beyond the last event, which is an extrapolation that holds only as far as the distribution does.`;
}

/** The R script of the model: survreg, its time ratios, hazard ratios, medians, likelihood-ratio test and the AIC of the four distributions. */
export function parametricScript(distribution: SurvivalDistribution): string[] {
  const ph = distribution === 'weibull' || distribution === 'exponential';
  return [
    '',
    `# The parametric survival model (contract 90): survreg with the group as a factor; the reference group is the intercept (${SURVIVAL_DISTRIBUTION_INFO[distribution].word} distribution).`,
    `m <- survreg(Surv(time, event) ~ group, data = d2, dist = "${distribution}")`,
    'print(summary(m))',
    'cat("Time ratio of each group over the reference:", exp(coef(m)[-1]), "\\n")',
    ...(ph ? ['cat("Hazard ratio (the proportional-hazards form), exp(-coefficient / scale):", exp(-coef(m)[-1] / m$scale), "\\n")'] : []),
    'cat("Likelihood-ratio chi-squared of the groups:", 2 * (m$loglik[2] - m$loglik[1]), "on", length(coef(m)) - 1, "df\\n")',
    'print(predict(m, newdata = data.frame(group = factor(levels(d2$group), levels = levels(d2$group))), type = "quantile", p = 0.5))   # the median of each group',
    'for (dd in c("weibull", "lognormal", "loglogistic", "exponential")) cat(dd, "AIC:", AIC(survreg(Surv(time, event) ~ group, data = d2, dist = dd)), "\\n")',
  ];
}
