# For strd.test.ts: fits the NIST nonlinear datasets with the fitting function of the R server (nl_fit in scripts/plumber2.R: stats::nls with the
# controls of the server, then the port algorithm if that fails), from each of NIST's starting values, and gives the residual sum of squares at the
# certified estimates (a check of the model as the test wrote it).
#   Rscript strdNonlinear.R <scripts/plumber2.R> <jobs.json> <out.json>
# Each job: id, rhs (the right-hand side of the formula, response y), data (columns), certified (the estimates by name) and starts (a list of named starts).
args <- commandArgs(trailingOnly = TRUE)
server <- new.env()
sys.source(args[1], envir = server)
jobs <- jsonlite::fromJSON(args[2], simplifyVector = FALSE)
out <- lapply(jobs, function(j) {
  data <- as.data.frame(lapply(j$data, function(v) as.numeric(unlist(v))))
  curve <- parse(text = j$rhs)[[1]]
  at_certified <- sum((data$y - eval(curve, c(as.list(data), lapply(j$certified, as.numeric))))^2)
  fits <- lapply(j$starts, function(s) {
    ft <- server$nl_fit(j$rhs, data, lapply(s, as.numeric))
    if (is.null(ft$fit)) return(list(error = ft$error))
    m <- ft$fit
    sm <- summary(m)
    list(estimate = as.list(stats::coef(m)), se = as.list(sm$coefficients[, 2]), rss = sum(stats::resid(m)^2), sigma = sm$sigma, df = sm$df[2],
         port = any(grepl("port", ft$warnings)), iterations = m$convInfo$finIter)
  })
  list(id = j$id, rssAtCertified = at_certified, fits = fits)
})
writeLines(jsonlite::toJSON(out, auto_unbox = TRUE, digits = NA, null = "null"), args[3])
