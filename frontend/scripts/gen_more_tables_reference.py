"""Reference values for the prevalence ratio, continuous outcome, hazard ratio and diagnostic tests tables: statsmodels for the models
(Poisson with HC0 robust errors, OLS, Cox with Breslow ties), its survdiff for the log-rank test, and SciPy and plain formulas for the
diagnostic measures (Wilson intervals, AUC from ranks, DeLong's variance). The data are made up.
Run: python scripts/gen_more_tables_reference.py > src/lib/datastudio/__tests__/more-tables-reference.json"""
import json
import numpy as np, pandas as pd, scipy, scipy.stats as st, statsmodels, statsmodels.api as sm, statsmodels.formula.api as smf
from statsmodels.duration.hazard_regression import PHReg
from statsmodels.duration.survfunc import survdiff
from statsmodels.stats.proportion import proportion_confint

rng = np.random.default_rng(20270102)
n = 300
age = np.round(rng.normal(50, 12, n)).clip(18, 90)
sex = rng.choice(["Female", "Male"], n)
region = rng.choice(["Central", "East", "North", "West"], n, p=[0.45, 0.3, 0.2, 0.05])
water = rng.choice(["Piped", "Well", "River"], n, p=[0.6, 0.37, 0.03])
# A common yes/no outcome; no one drinking river water has it.
lp = -1.6 + 0.02 * (age - 50) + 0.35 * (sex == "Male") + 0.4 * (region == "North")
y = (rng.random(n) < np.exp(lp).clip(0, 0.95)).astype(float)
y[water == "River"] = 0
# A measurement.
score = 60 + 0.25 * age + 4 * (sex == "Male") - 3 * (region == "East") + 5 * (region == "North") + rng.normal(0, 8, n)
# Follow-up: hazard rises with age and is higher in men; censored at a random time; no event in "River".
haz = 0.02 * np.exp(0.03 * (age - 50) + 0.5 * (sex == "Male") + 0.3 * (region == "West"))
t_ev = rng.exponential(1 / haz); t_c = rng.uniform(5, 60, n)
time = np.round(np.minimum(t_ev, t_c), 1).clip(0.1, None); died = (t_ev <= t_c).astype(float)
died[water == "River"] = 0
d = pd.DataFrame(dict(y=y, score=score.round(1), time=time, died=died, age=age, sex=sex, region=region, water=water))
for c, k in [("age", 12), ("y", 4), ("score", 6)]: d.loc[rng.choice(n, k, replace=False), c] = np.nan

R = 'C(region, Treatment("East"))'
def est(m, expo=True):
    ci = m.conf_int(); f = np.exp if expo else (lambda x: x)
    return {k: [float(f(m.params[k])), float(f(ci.loc[k, 0])), float(f(ci.loc[k, 1])), float(m.pvalues[k])] for k in m.params.index if k != "Intercept"}
pois = lambda f, data: smf.glm(f, data=data, family=sm.families.Poisson()).fit(cov_type="HC0", tol=1e-12)
def wald_terms(m): w = m.wald_test_terms(scalar=True).table; return {k: float(w.loc[k, "pvalue"]) for k in w.index if k != "Intercept"}

# Prevalence ratios: crude, one factor at a time ("River" has no one with the outcome, so it is left out of the crude and adjusted fits).
pr_d = d.dropna(subset=["y"])
pr = {"crude": {"age": est(pois("y ~ age", pr_d.dropna(subset=["age"]))), "sex": est(pois("y ~ C(sex)", pr_d)), "region": est(pois(f"y ~ {R}", pr_d)),
                "water": est(pois("y ~ C(water)", pr_d[pr_d.water != "River"]))}}
use = pr_d.dropna(subset=["age"]); kept = use[use.water != "River"]
adj = pois(f"y ~ age + C(sex) + {R} + C(water)", kept)
pr |= {"adjusted": est(adj), "adjusted_n": int(adj.nobs), "set_aside": int(len(use) - len(kept)), "terms": wald_terms(adj), "aic": float(adj.aic)}

# Continuous outcome.
sc = d.dropna(subset=["score"])
ols = lambda f, data: smf.ols(f, data=data).fit()
a = ols(f"score ~ age + C(sex) + {R} + C(water)", sc.dropna(subset=["age"]))
lin = {"crude": {"age": est(ols("score ~ age", sc.dropna(subset=["age"])), False), "sex": est(ols("score ~ C(sex)", sc), False), "region": est(ols(f"score ~ {R}", sc), False), "water": est(ols("score ~ C(water)", sc), False)},
       "anova_region": [float(ols(f"score ~ {R}", sc).fvalue), float(ols(f"score ~ {R}", sc).f_pvalue)], "ttest_sex": list(map(float, st.ttest_ind(sc.score[sc.sex == "Male"], sc.score[sc.sex == "Female"]))),
       "adjusted": est(a, False), "adjusted_n": int(a.nobs), "r2": float(a.rsquared), "adj_r2": float(a.rsquared_adj), "f": [float(a.fvalue), float(a.f_pvalue)],
       "terms": {k: float(v) for k, v in a.wald_test_terms(scalar=True).table["pvalue"].items() if k != "Intercept"}}
from statsmodels.stats.diagnostic import het_breuschpagan
lin["breusch_pagan"] = float(het_breuschpagan(a.resid, a.model.exog)[0])

# Hazard ratios (Breslow ties), crude and adjusted; "River" has no events, so it is left out.
def cox(formula, data):
    m = PHReg.from_formula(formula, data=data, status=data["died"], ties="breslow").fit(method="newton", tol=1e-12)
    names = m.model.exog_names; ci = m.conf_int()
    return {k: [float(np.exp(m.params[i])), float(np.exp(ci[i, 0])), float(np.exp(ci[i, 1])), float(m.pvalues[i])] for i, k in enumerate(names)}, m
cx = d.copy()
hr = {"crude": {"age": cox("time ~ age", cx.dropna(subset=["age"]))[0], "sex": cox("time ~ C(sex)", cx)[0], "region": cox(f"time ~ {R}", cx)[0], "water": cox("time ~ C(water)", cx[cx.water != "River"])[0]}}
def logrank(col):
    r = survdiff(cx["time"], cx["died"], cx[col]); return [float(r[0]), float(r[1])]
hr["logrank"] = {c: logrank(c) for c in ["sex", "region", "water"]}
ua = cx.dropna(subset=["age"]); ka = ua[ua.water != "River"]
ha, hm = cox(f"time ~ age + C(sex) + {R} + C(water)", ka)
hr |= {"adjusted": ha, "adjusted_n": int(len(ka)), "events": int(ka.died.sum()), "set_aside": int(len(ua) - len(ka)), "llr": float(2 * (hm.llf - PHReg.from_formula(f"time ~ age", data=ka, status=ka["died"], ties="breslow").loglike(np.zeros(1))))}

# Diagnostic tests against a reference standard.
dis = (rng.random(n) < 0.3)
t1 = np.where(dis, rng.random(n) < 0.85, rng.random(n) < 0.12)
t2 = np.where(dis, rng.random(n) < 0.7, rng.random(n) < 0.05)
t3 = np.where(dis, rng.choice(["Reactive", "Non-reactive", "Indeterminate"], n, p=[0.8, 0.15, 0.05]), rng.choice(["Reactive", "Non-reactive", "Indeterminate"], n, p=[0.1, 0.85, 0.05]))
t4 = np.round(np.where(dis, rng.normal(7, 1.5, n), rng.normal(5, 1.5, n)), 1)
dx = pd.DataFrame(dict(ref=np.where(dis, "Positive", "Negative"), t1=np.where(t1, "Yes", "No"), t2=np.where(t2, "Yes", "No"), t3=t3, t4=t4))
dx.loc[rng.choice(n, 10, replace=False), "t2"] = None
def auc_delong(score, y):
    pos, neg = score[y == 1], score[y == 0]; m, k = len(pos), len(neg)
    psi = (pos[:, None] > neg[None, :]) + 0.5 * (pos[:, None] == neg[None, :])
    v10, v01 = psi.mean(1), psi.mean(0)
    return float(psi.mean()), float(np.sqrt(v10.var(ddof=1) / m + v01.var(ddof=1) / k))
def diag(col, pos):
    g = dx.dropna(subset=[col]); y = (g.ref == "Positive").to_numpy(); t = (g[col] == pos).to_numpy()
    tp, fp, fn, tn = int((t & y).sum()), int((t & ~y).sum()), int((~t & y).sum()), int((~t & ~y).sum())
    w = lambda x, m: [x / m, *map(float, proportion_confint(x, m, alpha=0.05, method="wilson"))]
    auc = st.mannwhitneyu(t[y].astype(float), t[~y].astype(float)).statistic / (y.sum() * (~y).sum())
    return {"n": len(g), "cells": [tp, fp, fn, tn], "sens": w(tp, tp + fn), "spec": w(tn, tn + fp), "ppv": w(tp, tp + fp), "npv": w(tn, tn + fn), "acc": w(tp + tn, len(g)), "auc": [float(auc), auc_delong(t.astype(float), y.astype(int))[1]]}
yy = (dx.ref == "Positive").astype(int).to_numpy()
tests = {"t1": diag("t1", "Yes"), "t2": diag("t2", "Yes"), "t3": diag("t3", "Reactive"), "t4": {"n": n, "auc": list(auc_delong(dx.t4.to_numpy(), yy))}}

num = lambda s: [None if pd.isna(v) else (float(v) if not isinstance(v, str) else v) for v in s]
print(json.dumps({"versions": {"statsmodels": statsmodels.__version__, "scipy": scipy.__version__}, "data": {c: num(d[c]) for c in d}, "tests_data": {c: num(dx[c]) for c in dx},
                  "pr": pr, "lin": lin, "hr": hr, "tests": tests}))
