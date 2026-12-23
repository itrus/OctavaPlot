import { rString, scriptNames } from '../rScript';
import type { GrowthRequest } from './growth';

/** The R script of growth curves with random slopes (contract 94): lme4::lmer, then Kenward and Roger's slopes, their differences and the test of the interaction, as the server does. */
export function growthRScript(request: GrowthRequest, labels: Record<string, string>, tableName: string): string {
  const groups = request.input.groups;
  const { names, note } = scriptNames(groups.map((g) => g.id), labels);
  const slope = request.options.random === 'slope';
  const several = groups.length > 1;
  const bar = slope ? '(time | subject)' : '(1 | subject)';
  const rows = groups.flatMap((g) => g.subjects.map((s, j) => (s.x.length === 0 ? null : `  data.frame(group = ${rString(names[g.id])}, subject = ${rString(`${names[g.id]}/${j + 1}`)}, time = c(${s.x.join(', ')}), y = c(${s.y.join(', ')}))`)).filter((x): x is string => x !== null));
  return [
    `# OctavaPlot: growth curves of ${rString(tableName)}: a mixed-effects model of the values over time, each replicate column a subject, ${slope ? 'a random intercept and slope' : 'a random intercept'} for each subject (lme4, REML), Kenward-Roger tests (pbkrtest).`,
    ...note,
    'library(lme4)',
    'library(pbkrtest)',
    '',
    'd <- rbind(',
    rows.join(',\n'),
    ')',
    `d$group <- factor(d$group, levels = c(${groups.map((g) => rString(names[g.id])).join(', ')}))`,
    'd$subject <- factor(d$subject)',
    '',
    `m <- lmer(y ~ ${several ? 'time * group' : 'time'} + ${bar}, data = d, REML = TRUE)`,
    'print(summary(m), correlation = FALSE)',
    ...(slope ? ['# The random slope against a random intercept only (maximum likelihood; conservative on 2 df):', `m1 <- update(m, REML = FALSE); m0 <- lmer(y ~ ${several ? 'time * group' : 'time'} + (1 | subject), data = d, REML = FALSE)`, 'chi <- max(0, 2 * (as.numeric(logLik(m1)) - as.numeric(logLik(m0)))); pchisq(chi, 2, lower.tail = FALSE)'] : []),
    '',
    '# The slope of each group (and its value at time 0) with the Kenward-Roger covariance and degrees of freedom:',
    'beta <- fixef(m); V <- as.matrix(vcovAdj(m))',
    `mm <- function(t, g) model.matrix(${several ? '~ time * group' : '~ time'}, data.frame(time = t, group = factor(g, levels = levels(d$group))))[1, ]`,
    'contrast <- function(L) { est <- sum(L * beta); se <- sqrt(drop(L %*% V %*% L)); df <- get_Lb_ddf(m, matrix(L, 1)); c(estimate = est, se = se, df = df, t = est / se, p = 2 * pt(-abs(est / se), df), lower = est - qt(1 - (1 - ' + request.options.level + ') / 2, df) * se, upper = est + qt(1 - (1 - ' + request.options.level + ') / 2, df) * se) }',
    'slope_of <- function(g) mm(1, g) - mm(0, g)',
    'print(t(sapply(levels(d$group), function(g) contrast(slope_of(g)))))',
    ...(several ? [
      '',
      '# The slope of each group minus that of the first, and the F test of the time-by-group interaction:',
      'ref <- levels(d$group)[1]',
      'print(t(sapply(levels(d$group)[-1], function(g) contrast(slope_of(g) - slope_of(ref)))))   # a P value for each pair is adjusted by Holm\'s method when there are three or more groups',
      `print(KRmodcomp(m, lmer(y ~ time + group + ${bar}, data = d, REML = TRUE)))`,
    ] : []),
    '',
  ].join('\n');
}
