import { rString, scriptNames, nlsParts } from '../rScript';
import { NONLINEAR_INFO } from '../nonlinear/nonlinear';
import type { NlMixedRequest } from './nlmixed';

/** The R script of the nonlinear mixed-effects model (contract 93): nls on all the points for the start, then nlme::nlme, the same random effects and likelihood-ratio test as the server. */
export function nlMixedRScript(request: NlMixedRequest, labels: Record<string, string>, tableName: string): string {
  const series = request.input.series;
  const { names, note } = scriptNames(series.map((s) => s.id), labels);
  const { model, xScale, random } = request.options;
  const log = xScale === 'log10';
  const parts = nlsParts(model, log);
  const keys = parts.items.map(([k]) => k);
  const hill = model === 'dr3' ? [`# The Hill slope of the three-parameter curve is fixed at +1 or -1 by the direction of the points.`] : [];
  return [
    `# OctavaPlot: nonlinear mixed-effects model of the ${series.length} series of ${rString(tableName)} (each a subject): ${NONLINEAR_INFO[model].equation}`,
    `# The same curve for every subject; ${random.map(rString).join(', ')} ${random.length === 1 ? 'varies' : 'vary'} between subjects (a normal random effect each, independent), the other parameters are shared. nlme, maximum likelihood.`,
    ...(log ? ['# X is the base 10 logarithm of the concentration.'] : []),
    ...hill,
    ...note,
    'library(nlme)',
    '',
    'd <- rbind(',
    ...series.map((s, i) => `  data.frame(subject = ${rString(names[s.id])}, x = c(${s.x.join(', ')}), y = c(${s.y.join(', ')}))${i < series.length - 1 ? ',' : ''}`),
    ')',
    ...(parts.keep ? [`d <- subset(d, ${parts.keep})   # the points the curve can take`] : []),
    'd$subject <- factor(d$subject, levels = unique(d$subject))',
    'x <- d$x; y <- d$y',
    '',
    '# The start: the least-squares fit to all the points together.',
    `fit0 <- nls(y ~ ${parts.rhs}, data = d, start = ${parts.start}, control = nls.control(maxiter = 500, scaleOffset = 1e-6 * max(abs(y))))`,
    '',
    `m <- nlme(y ~ ${parts.rhs}, data = d,`,
    `          fixed = list(${keys.map((k) => `${k} ~ 1`).join(', ')}), random = pdDiag(${random.join(' + ')} ~ 1), groups = ~ subject,`,
    `          start = coef(fit0)[c(${keys.map(rString).join(', ')})], method = "ML",`,
    '          control = nlmeControl(maxIter = 200, pnlsMaxIter = 50, msMaxIter = 200, returnObject = FALSE))',
    'print(summary(m))',
    'print(coef(m))   # the parameters of each subject',
    `print(intervals(m, level = ${request.options.level}))`,
    '',
    `chi <- max(0, 2 * (as.numeric(logLik(m)) - as.numeric(logLik(fit0))))`,
    `cat("Random effects against no subject effect: chi-squared =", chi, "on ${random.length} df, P =", pchisq(chi, ${random.length}, lower.tail = FALSE), "(conservative)\\n")`,
    '',
  ].join('\n');
}
