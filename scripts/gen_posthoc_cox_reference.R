# Reference values for Data Studio marginal means, adjusted pairwise comparisons and the Cox proportional-hazards test.
# Run: Rscript scripts/gen_posthoc_cox_reference.R > frontend/src/lib/datastudio/__tests__/posthoc-cox-reference.json
suppressMessages({ library(emmeans); library(survival); library(jsonlite) })
set.seed(20271)
n <- 84
A <- factor(sample(c("a1", "a2", "a3"), n, replace = TRUE, prob = c(.4, .35, .25)))
B <- factor(sample(c("b1", "b2"), n, replace = TRUE, prob = c(.6, .4)))
x <- round(rnorm(n, 50, 10), 1)
y <- round(10 + 2 * (A == "a2") + 4 * (A == "a3") + 1.5 * (B == "b2") + (A == "a3") * (B == "b2") + 0.2 * x + rnorm(n, 0, 3), 2)
options(contrasts = c("contr.sum", "contr.poly"))
emm_out <- function(model, f, adjust, level = 0.95) {
  e <- emmeans(model, f, level = level)
  s <- summary(e)
  pr <- summary(pairs(e, adjust = adjust), infer = TRUE, level = level)
  list(means = list(level = as.character(s[[f]]), emm = s$emmean, se = s$SE, df = s$df, lo = s$lower.CL, hi = s$upper.CL),
       pairs = list(contrast = as.character(pr$contrast), diff = pr$estimate, se = pr$SE, t = pr$t.ratio, p = pr$p.value, lo = pr$lower.CL, hi = pr$upper.CL))
}
m_int <- lm(y ~ A * B)
m_anc <- lm(y ~ A + B + x)
anova_ref <- list(
  data = list(y = y, A = as.character(A), B = as.character(B), x = x),
  interaction_A_tukey = emm_out(m_int, "A", "tukey"),
  interaction_B_bonf = emm_out(m_int, "B", "bonferroni"),
  ancova_A_tukey = emm_out(m_anc, "A", "tukey"),
  ancova_A_bonf90 = emm_out(m_anc, "A", "bonferroni", 0.90)
)
set.seed(20272)
m <- 120
g <- factor(sample(c("g1", "g2", "g3"), m, replace = TRUE))
z <- round(rnorm(m), 2)
rate <- exp(0.5 * z + 0.4 * (g == "g2") - 0.3 * (g == "g3"))
tt <- ceiling(rexp(m, rate) * 10 * (1 + (z > 0) * 0.8 * runif(m))) # rounded, so tied times occur; z effect drifts
cens <- ceiling(runif(m, 5, 40))
time <- pmin(tt, cens); status <- as.integer(tt <= cens)
options(contrasts = c("contr.treatment", "contr.poly"))
fit <- coxph(Surv(time, status) ~ z + g, ties = "breslow")
zp <- cox.zph(fit, transform = "km", terms = TRUE)
cox_ref <- list(data = list(time = time, status = status, z = z, g = as.character(g)), beta = unname(coef(fit)),
  zph = list(term = rownames(zp$table), chisq = unname(zp$table[, "chisq"]), df = unname(zp$table[, "df"]), p = unname(zp$table[, "p"])))
cat(toJSON(list(versions = list(R = R.version.string, emmeans = as.character(packageVersion("emmeans")), survival = as.character(packageVersion("survival"))),
  anova = anova_ref, cox = cox_ref), digits = NA, auto_unbox = TRUE))
