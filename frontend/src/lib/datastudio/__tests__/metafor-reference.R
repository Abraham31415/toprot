# Generates metafor-reference.json, the expected values for meta.test.ts.
# Run with R 4.5.1 and metafor 5.2.1 (install.packages(c("metafor", "jsonlite"))):
#   Rscript metafor-reference.R > metafor-reference.json
# If metafor is installed in a separate library, add it with R_LIBS=<path> (which keeps the default libraries).
suppressMessages(library(metafor))
fit <- function(es, method) { r <- rma(yi, vi, data=es, method=method, test="z"); p <- predict(r)
  list(method=method, est=unname(coef(r)), se=r$se, ci_lb=r$ci.lb, ci_ub=r$ci.ub, z=r$zval, p=r$pval, tau2=r$tau2, I2=r$I2, H2=r$H2, Q=r$QE, Qp=r$QEp, k=r$k,
       pi_lb=if (is.null(p$pi.lb)) NA else p$pi.lb, pi_ub=if (is.null(p$pi.ub)) NA else p$pi.ub) }
out <- list()
b <- dat.bcg
for (m in c("RR","OR","RD")) { es <- escalc(measure=m, ai=tpos, bi=tneg, ci=cpos, di=cneg, data=b)
  out[[paste0("bcg_",m)]] <- list(data=list(ai=b$tpos, bi=b$tneg, ci=b$cpos, di=b$cneg, study=paste(b$author, b$year)), yi=as.numeric(es$yi), vi=as.numeric(es$vi),
    fits=lapply(c("EE","DL","REML"), function(x) fit(es, x))) }
n <- dat.normand1999
for (m in c("MD","SMD")) { es <- escalc(measure=m, m1i=m1i, sd1i=sd1i, n1i=n1i, m2i=m2i, sd2i=sd2i, n2i=n2i, data=n)
  out[[paste0("normand_",m)]] <- list(data=list(m1=n$m1i, sd1=n$sd1i, n1=n$n1i, m2=n$m2i, sd2=n$sd2i, n2=n$n2i, study=as.character(n$source)), yi=as.numeric(es$yi), vi=as.numeric(es$vi),
    fits=lapply(c("EE","DL","REML"), function(x) fit(es, x))) }
# A zero cell: metafor adds 1/2 to all four cells of a table with a zero (to="only0").
z <- data.frame(ai=c(0,3,5), bi=c(20,17,15), ci=c(2,6,9), di=c(18,14,11))
es <- escalc(measure="OR", ai=ai, bi=bi, ci=ci, di=di, data=z)
out[["zero_OR"]] <- list(data=as.list(z), yi=as.numeric(es$yi), vi=as.numeric(es$vi), fits=lapply(c("EE","DL","REML"), function(x) fit(es, x)))
out[["_meta"]] <- list(R=R.version.string, metafor=as.character(packageVersion("metafor")))
cat(jsonlite::toJSON(out, auto_unbox=TRUE, digits=NA, na="null"))
