/** The R lines of the robust fit alone (contract 95, options.irls), in base R; the scripts around them are built in rScript.ts. */

const IRLS_FUNCTION: readonly string[] = [
  '# Iteratively reweighted least squares with Lorentzian weights 1 / (1 + (residual / RSDR)^2), RSDR = the 68.27th percentile of |residual| times n / (n - K).',
  '# `fitter(w)` gives the fitted values of the fit with the weights w (NULL: unweighted, the start); K parameters. NULL: too few points, or every y the same.',
  'irls <- function(y, K, fitter) {',
  '  n <- length(y); if (n < K + 2) return(NULL)',
  '  floor_s <- 1e-8 * max(abs(y - median(y))); if (!(floor_s > 0)) return(NULL)',
  '  rsdr <- function(f) max(floor_s, quantile(abs(y - f), 0.6827, names = FALSE) * n / (n - K))',
  '  f <- fitter(NULL)',
  '  for (it in 1:200) { s <- rsdr(f); nf <- fitter(1 / (1 + ((y - f) / s)^2)); done <- max(abs(nf - f)) <= 1e-6 * s; f <- nf; if (done) break }',
  '  s <- rsdr(f)',
  '  list(fitted = f, rsdr = s, weight = 1 / (1 + ((y - f) / s)^2))',
  '}',
];

/** The function with the most steps asked for (200 when none is). */
export const irlsFunction = (max = 200): string[] => IRLS_FUNCTION.map((line) => line.replace('1:200', `1:${max}`));

/**
 * The R functions of a curve that must survive a strong outlier, as the server does: a fit that fails is tried from other starting values and by the port
 * algorithm, with the parameters that must be positive held above 0; and a robust fit that cannot start from all the points starts from the curve fitted with
 * one point left out.
 */
export const NLS_FALLBACKS: readonly string[] = [
  'above_zero <- function(p) ifelse(p %in% c("ec50", "kd", "km", "ki", "kslow", "kd1", "dk", "dkd"), 1e-300, ifelse(p == "sym", 1e-3, -Inf))',
  'try_nls <- function(formula, data, start, weights = rep(1, nrow(data)), ...) {   # NULL when no start converges',
  '  starts <- list(start)',
  '  for (q in intersect(c("hill", "sym"), names(start))) for (k in c(3, 1/3, if (q == "hill") -1)) starts <- c(starts, list(replace(start, q, list(start[[q]] * k))))',
  '  data$.w <- weights',
  '  for (s in starts) for (port in c(FALSE, TRUE)) {',
  '    more <- list(...)',
  '    if (port && is.null(more$algorithm)) more <- list(algorithm = "port", lower = above_zero(names(s)))',
  '    m <- tryCatch(do.call("nls", c(list(formula, data = data, start = s, weights = data$.w, control = nls.control(maxiter = 500, scaleOffset = 1e-6 * max(abs(data$y)))), more)), error = function(e) NULL, warning = function(w) NULL)',
  '    if (!is.null(m)) return(m)',
  '  }',
  '  NULL',
  '}',
  'start_without_one <- function(formula, data, start, ...) {   # the best, by its median absolute residual over all the points, of the fits with one point left out',
  '  best <- NULL; spread <- Inf',
  '  for (i in seq_len(nrow(data))) {',
  '    m <- try_nls(formula, data[-i, ], start, ...)',
  '    if (is.null(m)) next',
  '    s <- median(abs(data$y - predict(m, newdata = data)))',
  '    if (is.finite(s) && s < spread) { spread <- s; best <- m }',
  '  }',
  '  best',
  '}',
];

/** The robust fit of one series `d` by the curve `rhs`: leaves `m` (the last weighted fit) and `got` (NULL, with `why`, when there is none). */
function robustCurve(rhs: string, start: string, extra: string): string[] {
  const args = `y ~ ${rhs}, d`;
  return [
    `  s0 <- ${start}`,
    `  m <- try_nls(${args}, s0${extra})`,
    `  if (is.null(m)) m <- start_without_one(${args}, s0${extra})`,
    '  why <- if (is.null(m)) "the curve could not be fitted, even with a point left out" else "too few points, or every y the same"',
    '  got <- if (is.null(m)) NULL else tryCatch(irls(y, length(coef(m)), function(w) {',
    '    if (is.null(w)) return(as.numeric(predict(m, newdata = d)))',
    `    next_fit <- try_nls(${args}, as.list(coef(m)), weights = w${extra})`,
    '    if (is.null(next_fit)) stop("the robust fit did not converge")',
    '    m <<- next_fit',
    '    as.numeric(predict(m, newdata = d))',
    '  }), error = function(e) { why <<- conditionMessage(e); NULL })',
  ];
}

const WEIGHTS = '  print(data.frame(x = d$x, y = d$y, fitted = got$fitted, residual = d$y - got$fitted, weight = got$weight), digits = 7)';

/** The loop over the series for a line (degree 1) or a polynomial: x is scaled before the powers are taken and the coefficients converted to those of the powers of x. */
export function irlsLineLoop(origin: boolean, degree: number): string[] {
  const powers = origin ? `seq_len(${degree})` : `0:${degree}`;
  return [
    'for (name in names(series)) {',
    '  d <- series[[name]]',
    '  cat("\\n#", name, "\\n")',
    origin ? '  if (!any(d$x != 0)) { cat("no fit: every x equal to 0\\n"); next }' : '  if (length(unique(d$x)) < 2) { cat("no fit: every x the same\\n"); next }',
    origin ? '  c0 <- 0; s0 <- max(abs(d$x))' : '  c0 <- mean(d$x); s0 <- sd(d$x)',
    `  X <- outer((d$x - c0) / s0, ${powers}, "^")`,
    '  got <- irls(d$y, ncol(X), function(w) as.numeric(if (is.null(w)) lm.fit(X, d$y)$fitted.values else lm.wfit(X, d$y, w)$fitted.values))',
    '  if (is.null(got)) { cat("no fit: too few points, or every y the same\\n"); next }',
    `  tm <- matrix(0, ${degree + 1}, ${degree + 1})             # from the coefficients of the scaled x to those of the powers of x`,
    `  for (k in 0:${degree}) for (j in 0:k) tm[j + 1, k + 1] <- choose(k, j) * (-c0)^(k - j) / s0^k`,
    ...(origin ? ['  tm <- tm[-1, -1, drop = FALSE]'] : []),
    '  beta <- drop(tm %*% lm.wfit(X, d$y, got$weight)$coefficients)',
    origin
      ? `  names(beta) <- ${degree === 1 ? '"x"' : `c("x", paste0("x^", 2:${degree}))`}`
      : `  names(beta) <- ${degree === 1 ? 'c("Intercept", "x")' : `c("Intercept", "x", paste0("x^", 2:${degree}))`}`,
    '  print(beta, digits = 7)',
    '  cat("RSDR:", got$rsdr, "\\n")',
    WEIGHTS,
    '}',
    '',
  ];
}

/** The loop over the series for a curve: each step is nls with the Lorentzian weights, from the estimates before it. `derived`: lines that print values computed from `est`. */
export function irlsCurveLoop(rhs: string, start: string, extra: string, keep: string | null, derived: readonly string[]): string[] {
  return [
    ...NLS_FALLBACKS,
    'for (name in names(series)) {',
    '  d <- series[[name]]',
    ...(keep ? [`  d <- subset(d, ${keep})                  # the curve is not defined elsewhere`] : []),
    '  cat("\\n#", name, "\\n")',
    '  x <- d$x; y <- d$y',
    ...robustCurve(rhs, start, extra),
    '  if (is.null(got)) { cat("no fit:", why, "\\n"); next }   # the other series are still fitted',
    '  est <- coef(m)                              # no standard errors: those of the weighted nls would not be those of a robust fit',
    '  print(est, digits = 7)',
    ...derived,
    '  cat("RSDR:", got$rsdr, "\\n")',
    WEIGHTS,
    '}',
    '',
  ];
}
