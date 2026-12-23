import { rString, scriptNames } from '../rScript';
import type { NestedRequest } from './nested';

/** The R script of the nested-replicates model (contract 89): lme4 and pbkrtest, the same model, F test and Kenward-Roger contrasts as the server. */
export function nestedRScript(request: NestedRequest, labels: Record<string, string>, tableName: string): string {
  const cells = request.input.cells;
  const rows = [...new Set(cells.map((c) => c.row))];
  const cols = [...new Set(cells.map((c) => c.column))];
  const rowNames = scriptNames(rows, labels);
  const colNames = scriptNames(cols, labels);
  const level = request.options.level;
  return [
    `# OctavaPlot: nested replicates of ${rString(tableName)}: wells in plates (a plate = one group in one experiment) in experiments, with lme4 and pbkrtest.`,
    '# The categories (rows) are experiments, the series (columns) the groups; the values of a cell are its wells.',
    ...rowNames.note,
    ...colNames.note,
    'library(lme4)',
    'library(pbkrtest)',
    '',
    'd <- rbind(',
    ...cells.map((c, i) => `  data.frame(experiment = ${rString(rowNames.names[c.row])}, group = ${rString(colNames.names[c.column])}, y = c(${c.values.join(', ')}))${i < cells.length - 1 ? ',' : ''}`),
    ')',
    `d$experiment <- factor(d$experiment, levels = ${`c(${rows.map((x) => rString(rowNames.names[x])).join(', ')})`})`,
    `d$group <- factor(d$group, levels = ${`c(${cols.map((x) => rString(colNames.names[x])).join(', ')})`})`,
    'd$plate <- interaction(d$experiment, d$group, drop = TRUE)   # one plate for each group in each experiment',
    '',
    '# Each value = the mean of its group + a random level of its experiment + a random level of its plate + the error of the well, by REML.',
    'ctl <- lmerControl(optimizer = "bobyqa", optCtrl = list(rhoend = 1e-10))',
    'm <- lmer(y ~ 0 + group + (1 | experiment) + (1 | plate), data = d, REML = TRUE, control = ctl)',
    'print(summary(m), correlation = FALSE)',
    'vc <- as.data.frame(VarCorr(m)); print(transform(vc, share = vcov / sum(vcov)))   # what each level adds',
    '',
    '# The Kenward-Roger F test of the groups.',
    'print(KRmodcomp(m, lmer(y ~ 1 + (1 | experiment) + (1 | plate), data = d, REML = TRUE, control = ctl)))',
    '',
    '# A contrast L of the means with the Kenward-Roger covariance and degrees of freedom.',
    'beta <- fixef(m); V <- as.matrix(vcovAdj(m)); k <- length(beta)',
    'kr <- function(L) {',
    '  est <- sum(L * beta); se <- sqrt(drop(L %*% V %*% L)); df <- get_Lb_ddf(m, matrix(L, 1))',
    `  h <- qt(1 - (1 - ${level}) / 2, df) * se`,
    '  c(estimate = est, se = se, df = df, lower = est - h, upper = est + h, t = est / se, p = 2 * pt(-abs(est / se), df))',
    '}',
    'means <- t(sapply(seq_len(k), function(j) kr(replace(numeric(k), j, 1))))[, 1:5]',
    'rownames(means) <- levels(d$group)',
    'naive <- tapply(d$y, d$group, function(v) sd(v) / sqrt(length(v)))   # the SE if every well were independent',
    'print(cbind(means, se.naive = naive))',
    '',
    '# Every pair of groups (second minus first), Kenward-Roger t tests, with a Holm adjustment.',
    'pairs <- combn(k, 2)',
    'out <- t(apply(pairs, 2, function(p) kr(replace(numeric(k), c(p[2], p[1]), c(1, -1)))))',
    'out <- data.frame(first = levels(d$group)[pairs[1, ]], second = levels(d$group)[pairs[2, ]], out)',
    'out$p.holm <- p.adjust(out$p, "holm")',
    'print(out, row.names = FALSE)',
    '',
  ].join('\n');
}
